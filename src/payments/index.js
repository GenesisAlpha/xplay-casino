'use strict';

const config = require('../config');
const {
  getDb,
  withTransaction,
  getBalance,
  getAllBalances,
  recordTransaction,
  getUserRealDepositedCents,
} = require('../db');
const { sendDepositConfirmedEmail, sendWithdrawStatusEmail } = require('../email/resend');
const { evaluateFraudRisk } = require('../routes/llm');
const { getPackageById } = require('./packages');
const misticpay = require('./providers/misticpay');
const stripe = require('./providers/stripe');
const pixgo = require('./providers/pixgo');
const { cryptoUsdt, pixManual, sepaManual, demoInstant } = require('./providers/fallback');

const PROVIDERS = {
  misticpay,
  pixgo,
  stripe,
  crypto_usdt: cryptoUsdt,
  pix_manual: pixManual,
  sepa_manual: sepaManual,
  demo_instant: demoInstant,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fmtEmailMoney(cents, currency) {
  const curr = currency === 'EUR' ? 'EUR' : 'BRL';
  const locale = curr === 'EUR' ? 'pt-PT' : 'pt-BR';
  return new Intl.NumberFormat(locale, { style: 'currency', currency: curr }).format(cents / 100);
}

/**
 * Returns customer-facing payment methods.
 * Deduplicates MisticPay + PixGo in BRL so players see a single "PIX Instantâneo" option
 * (highest-priority live provider), while the backend fallback chain keeps both.
 */
function getMethodsForCurrency(currency) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const rawList = Object.values(PROVIDERS)
    .map((p) => p.getMetadata())
    .filter((m) => m.currencies.includes(curr) && m.status !== 'unavailable')
    .sort((a, b) => (a.priority[curr] || 99) - (b.priority[curr] || 99));

  let seenPrimaryPix = false;
  const deduped = [];
  for (const m of rawList) {
    if (curr === 'BRL' && (m.id === 'misticpay' || m.id === 'pixgo')) {
      if (seenPrimaryPix) continue;
      seenPrimaryPix = true;
    }
    deduped.push({
      id: m.id,
      name: m.name,
      shortName: m.shortName,
      status: m.status,
      badge: m.badge,
      eta: m.eta,
      feeLabel: m.feeLabel,
      role: m.role,
      description: m.description,
    });
  }
  return deduped;
}

function getAllProvidersHealth() {
  return Object.values(PROVIDERS).map((p) => {
    const m = p.getMetadata();
    return { id: m.id, name: m.shortName, currencies: m.currencies, status: m.status, role: m.role };
  });
}

function getProviderChain(currency, preferredProviderId) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const available = Object.values(PROVIDERS)
    .map((p) => p.getMetadata())
    .filter((m) => m.currencies.includes(curr) && m.status !== 'unavailable')
    .sort((a, b) => (a.priority[curr] || 99) - (b.priority[curr] || 99))
    .map((m) => PROVIDERS[m.id])
    .filter(Boolean);

  if (!preferredProviderId) return available;
  const preferred = PROVIDERS[preferredProviderId];
  if (!preferred) return available;
  const meta = preferred.getMetadata();
  if (!meta.currencies.includes(curr) || meta.status === 'unavailable') return available;
  return [preferred, ...available.filter((p) => p.PROVIDER_ID !== preferred.PROVIDER_ID)];
}

async function initiateDeposit({ user, currency, amountCents, preferredProvider, packageId, cpf, fullName }) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const limits = config.CURRENCY_CONFIG[curr];

  let pkg = null;
  let effectiveAmountCents = amountCents;
  if (packageId) {
    pkg = getPackageById(packageId);
    if (!pkg) {
      throw Object.assign(new Error('Pacote de créditos inválido.'), { status: 400 });
    }
    effectiveAmountCents = pkg.paidCents;
  }

  if (!effectiveAmountCents || effectiveAmountCents < limits.minDepositCents) {
    throw Object.assign(new Error('valor_abaixo_minimo'), {
      status: 400,
      message: `Depósito mínimo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.minDepositCents).toFixed(2)}.`,
    });
  }
  if (effectiveAmountCents > limits.maxDepositCents) {
    throw Object.assign(new Error('valor_acima_maximo'), {
      status: 400,
      message: `Depósito máximo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.maxDepositCents).toFixed(2)}.`,
    });
  }

  const db = getDb();

  // Persist optional CPF / full_name on user profile when valid
  let normalizedCpf = user.cpf || null;
  let normalizedName = user.full_name || null;
  if (cpf !== undefined && String(cpf).trim() !== '') {
    const check = pixgo.validateCpfCnpj(cpf);
    if (!check.ok) {
      throw Object.assign(new Error('CPF ou CNPJ inválido. Confira os dígitos informados.'), { status: 400 });
    }
    normalizedCpf = check.digits;
    db.prepare('UPDATE users SET cpf = ? WHERE id = ?').run(normalizedCpf, user.id);
  }
  if (fullName !== undefined && String(fullName).trim().length >= 2) {
    normalizedName = String(fullName).trim().slice(0, 120);
    db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(normalizedName, user.id);
  }

  const chain = getProviderChain(curr, preferredProvider);
  if (chain.length === 0) {
    throw Object.assign(new Error('sem_provedor_disponivel'), {
      status: 503,
      message: `Nenhum método de pagamento disponível para ${curr} no momento.`,
    });
  }

  const now = config.nowISO();
  const requestedId = chain[0].PROVIDER_ID;
  const insertRes = db
    .prepare(
      `INSERT INTO payments (user_id, type, direction, currency, amount_cents, provider, status, created_at, updated_at)
       VALUES (?, 'deposit', 'deposit', ?, ?, ?, 'pending', ?, ?)`
    )
    .run(user.id, curr, effectiveAmountCents, requestedId, now, now);
  const paymentId = Number(insertRes.lastInsertRowid);

  let chosenProvider = null;
  let fallbackFrom = null;
  let providerPayload = null;
  const errors = [];

  for (let i = 0; i < chain.length; i++) {
    const provider = chain[i];
    try {
      const res = await provider.createDeposit({
        user: { ...user, cpf: normalizedCpf, full_name: normalizedName },
        currency: curr,
        amountCents: effectiveAmountCents,
        paymentId,
        cpf: normalizedCpf,
        fullName: normalizedName,
        packageTitle: pkg ? pkg.title : undefined,
      });
      chosenProvider = provider.PROVIDER_ID;
      fallbackFrom = i > 0 ? requestedId : null;
      providerPayload = res;
      break;
    } catch (err) {
      errors.push({ provider: provider.PROVIDER_ID, error: err.message });
      if (err.retryable === false) {
        db.prepare("UPDATE payments SET status = 'rejected', metadata_json = ?, updated_at = ? WHERE id = ?").run(
          JSON.stringify({ errors }),
          config.nowISO(),
          paymentId
        );
        throw Object.assign(new Error(err.message), { status: err.status || 400 });
      }
    }
  }

  if (!chosenProvider || !providerPayload) {
    db.prepare("UPDATE payments SET status = 'rejected', metadata_json = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify({ errors }),
      config.nowISO(),
      paymentId
    );
    throw Object.assign(new Error('todos_provedores_falharam'), {
      status: 502,
      message: 'Não foi possível gerar a cobrança no momento. Tente novamente.',
    });
  }

  const meta = {
    mode: providerPayload.mode,
    instructions: providerPayload.instructions,
    expiresAt: providerPayload.expiresAt || null,
    fallbackErrors: errors.length > 0 ? errors : undefined,
    walletAddress: providerPayload.walletAddress || undefined,
    network: providerPayload.network || undefined,
    estimatedUsdt: providerPayload.estimatedUsdt || undefined,
    beneficiary: providerPayload.beneficiary || undefined,
    packageId: pkg ? pkg.id : undefined,
    packageTitle: pkg ? pkg.title : undefined,
    bonusCents: pkg ? pkg.bonusCents : 0,
    totalCents: pkg ? pkg.totalCents : effectiveAmountCents,
    rolloverMultiplier: pkg ? pkg.rolloverMultiplier : 1,
    qrImageUrl: providerPayload.qrImageUrl || undefined,
  };

  db.prepare(
    `UPDATE payments
     SET provider = ?, fallback_from = ?, external_reference = ?, checkout_url = ?, pix_code = ?, metadata_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    chosenProvider,
    fallbackFrom,
    providerPayload.externalReference,
    providerPayload.checkoutUrl || null,
    providerPayload.pixCode || null,
    JSON.stringify(meta),
    config.nowISO(),
    paymentId
  );

  if (providerPayload.autoComplete && config.ALLOW_DEMO_PAYMENTS) {
    const settled = confirmPaymentById({
      paymentId,
      eventId: `instant-${paymentId}`,
      rawPayload: { auto: true, provider: chosenProvider },
    });
    return {
      payment: settled.payment,
      providerPayload,
      fallbackFrom,
      balance: settled.balance,
      balances: settled.balances,
      bonusCredited: settled.bonusCredited || 0,
    };
  }

  const saved = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  return {
    payment: serializePayment(saved),
    providerPayload,
    fallbackFrom,
  };
}

function serializePayment(row) {
  let meta = {};
  try {
    meta = row.metadata_json ? JSON.parse(row.metadata_json) : {};
  } catch (_) {
    meta = {};
  }
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    currency: row.currency || 'EUR',
    amount: config.centsToUnits(row.amount_cents),
    bonusAmount: meta.bonusCents ? config.centsToUnits(meta.bonusCents) : 0,
    packageId: meta.packageId || null,
    provider: row.provider,
    fallbackFrom: row.fallback_from || null,
    externalReference: row.external_reference || null,
    checkoutUrl: row.checkout_url || null,
    pixCode: row.pix_code || null,
    status: row.status,
    meta,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function confirmPaymentById({ paymentId, eventId = null, rawPayload = null }) {
  let depositNotifyEmail = null;
  let withdrawNotifyEmail = null;

  const result = withTransaction((db) => {
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
    if (!payment) {
      throw Object.assign(new Error('pagamento_nao_encontrado'), { status: 404 });
    }
    if (eventId) {
      const existingEvent = db
        .prepare('SELECT id FROM payment_webhook_events WHERE event_id = ?')
        .get(String(eventId));
      if (existingEvent) {
        const balances = getAllBalances(payment.user_id, db);
        return {
          alreadyProcessed: true,
          payment: serializePayment(payment),
          balance: config.centsToUnits(balances[payment.currency] || 0),
          balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
          bonusCredited: 0,
        };
      }
    }

    if (payment.status === 'completed') {
      const balances = getAllBalances(payment.user_id, db);
      return {
        alreadyProcessed: true,
        payment: serializePayment(payment),
        balance: config.centsToUnits(balances[payment.currency] || 0),
        balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
        bonusCredited: 0,
      };
    }

    if (payment.status !== 'pending') {
      throw Object.assign(new Error('status_pagamento_invalido'), { status: 400 });
    }

    const now = config.nowISO();
    if (eventId) {
      db.prepare(
        'INSERT INTO payment_webhook_events (provider, event_id, payload_json, processed_at) VALUES (?, ?, ?, ?)'
      ).run(payment.provider, String(eventId), rawPayload ? JSON.stringify(rawPayload) : null, now);
    }

    db.prepare("UPDATE payments SET status = 'completed', updated_at = ? WHERE id = ?").run(now, payment.id);

    let meta = {};
    try { meta = payment.metadata_json ? JSON.parse(payment.metadata_json) : {}; } catch (_) {}

    let bonusCents = 0;
    const curr = config.normalizeCurrency(payment.currency, 'BRL');
    const owner = db.prepare('SELECT id, username, email, referred_by FROM users WHERE id = ?').get(payment.user_id);

    if (payment.type === 'deposit') {
      let newBalanceCents = getBalance(payment.user_id, curr, db) + payment.amount_cents;
      const friendlyLabel = PROVIDERS[payment.provider]?.getMetadata()?.shortName || 'Carteira';
      recordTransaction(
        payment.user_id,
        {
          currency: curr,
          type: 'deposit',
          amountCents: payment.amount_cents,
          balanceAfterCents: newBalanceCents,
          reference: payment.external_reference || `pay-${payment.id}`,
          description: meta.packageTitle
            ? `Pacote ${meta.packageTitle} via ${friendlyLabel}`
            : `Depósito via ${friendlyLabel}`,
          metadata: { paymentId: payment.id, provider: payment.provider, packageId: meta.packageId || null },
        },
        db
      );

      if (Number(meta.bonusCents) > 0) {
        bonusCents = Math.round(Number(meta.bonusCents));
        const rolloverMult = Number(meta.rolloverMultiplier) > 0 ? Number(meta.rolloverMultiplier) : 30;
        newBalanceCents += bonusCents;
        recordTransaction(
          payment.user_id,
          {
            currency: curr,
            type: 'bonus',
            amountCents: bonusCents,
            balanceAfterCents: newBalanceCents,
            reference: `bonus-pay-${payment.id}`,
            description: meta.packageTitle
              ? `Bônus Pacote ${meta.packageTitle}`
              : 'Bônus de Depósito',
            metadata: { paymentId: payment.id, packageId: meta.packageId || null, rolloverMultiplier: rolloverMult },
          },
          db
        );
        db.prepare(
          'UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?'
        ).run(bonusCents * rolloverMult, payment.user_id);
      } else {
        // 1x AML rollover on raw (non-package) deposits
        db.prepare(
          'UPDATE users SET bonus_wagering_remaining_cents = bonus_wagering_remaining_cents + ? WHERE id = ?'
        ).run(payment.amount_cents, payment.user_id);
      }

      // Affiliate CPA trigger (R$ 5,00 once when referred user deposits >= R$ 20,00 BRL)
      if (owner && owner.referred_by && owner.referred_by !== owner.id && curr === 'BRL' && payment.amount_cents >= 2000) {
        db.prepare(
          `INSERT OR IGNORE INTO affiliate_commissions
             (referrer_id, referred_user_id, kind, currency, amount_cents, reference, status, created_at)
           VALUES (?, ?, 'cpa', 'BRL', 500, ?, 'available', ?)`
        ).run(owner.referred_by, owner.id, `cpa-user-${owner.id}`, now);
      }

      if (owner && owner.email) {
        depositNotifyEmail = {
          to: owner.email,
          username: owner.username,
          paidLabel: fmtEmailMoney(payment.amount_cents, curr),
          bonusLabel: bonusCents > 0 ? fmtEmailMoney(bonusCents, curr) : null,
          newBalanceLabel: fmtEmailMoney(newBalanceCents, curr),
        };
      }
    } else if (payment.type === 'withdraw' && owner && owner.email) {
      withdrawNotifyEmail = {
        to: owner.email,
        username: owner.username,
        status: 'approved',
        amountLabel: fmtEmailMoney(payment.amount_cents, curr),
        destination: meta.destination || '',
      };
    }

    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    const balances = getAllBalances(payment.user_id, db);
    return {
      alreadyProcessed: false,
      payment: serializePayment(updated),
      balance: config.centsToUnits(balances[updated.currency] || 0),
      balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
      bonusCredited: config.centsToUnits(bonusCents),
    };
  });

  if (depositNotifyEmail) sendDepositConfirmedEmail(depositNotifyEmail).catch(() => {});
  if (withdrawNotifyEmail) sendWithdrawStatusEmail(withdrawNotifyEmail).catch(() => {});

  return result;
}

function confirmPaymentByReference({ provider, externalReference, eventId, rawPayload }) {
  const db = getDb();
  const row = db
    .prepare('SELECT id FROM payments WHERE provider = ? AND external_reference = ?')
    .get(provider, String(externalReference));
  if (!row) {
    throw Object.assign(new Error('referencia_nao_encontrada'), { status: 404 });
  }
  return confirmPaymentById({ paymentId: row.id, eventId, rawPayload });
}

function markPaymentStatusByReference({ provider, externalReference, targetStatus, eventId, rawPayload }) {
  const allowed = new Set(['rejected', 'refunded']);
  if (!allowed.has(targetStatus)) return { ignored: true };
  return withTransaction((db) => {
    const row = db
      .prepare('SELECT * FROM payments WHERE provider = ? AND external_reference = ?')
      .get(provider, String(externalReference));
    if (!row) return { ignored: true, reason: 'referencia_nao_encontrada' };
    if (eventId) {
      const existingEvent = db
        .prepare('SELECT id FROM payment_webhook_events WHERE event_id = ?')
        .get(String(eventId));
      if (existingEvent) return { alreadyProcessed: true, payment: serializePayment(row) };
      db.prepare(
        'INSERT INTO payment_webhook_events (provider, event_id, payload_json, processed_at) VALUES (?, ?, ?, ?)'
      ).run(provider, String(eventId), rawPayload ? JSON.stringify(rawPayload) : null, config.nowISO());
    }
    if (row.status === targetStatus) return { alreadyProcessed: true, payment: serializePayment(row) };
    let meta = {};
    try { meta = row.metadata_json ? JSON.parse(row.metadata_json) : {}; } catch (_) {}
    meta.webhookStatus = targetStatus;
    db.prepare('UPDATE payments SET status = ?, metadata_json = ?, updated_at = ? WHERE id = ?').run(
      targetStatus,
      JSON.stringify(meta),
      config.nowISO(),
      row.id
    );
    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(row.id);
    return { alreadyProcessed: false, payment: serializePayment(updated) };
  });
}

async function checkAndSyncPaymentStatus(paymentId, requestingUser) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!row) throw Object.assign(new Error('pagamento_nao_encontrado'), { status: 404 });
  if (row.user_id !== requestingUser.id && requestingUser.role !== 'admin') {
    throw Object.assign(new Error('acesso_negado'), { status: 403 });
  }

  if (row.status === 'pending' && row.external_reference) {
    let check = null;
    if (row.provider === 'misticpay' && misticpay.getStatus() === 'live') {
      check = await misticpay.checkPaymentStatus(row.external_reference);
      if (check.status === 'completed' && check.valueCents && Math.abs(check.valueCents - row.amount_cents) > 1) {
        check = { status: 'pending', mismatch: true, raw: check.raw };
      }
    } else if (row.provider === 'pixgo' && pixgo.getStatus() === 'live') {
      check = await pixgo.checkPaymentStatus(row.external_reference);
    }

    if (check && (check.status === 'completed' || check.status === 'paid')) {
      const confirmed = confirmPaymentById({
        paymentId: row.id,
        eventId: `${row.provider}-poll-${row.external_reference}`,
        rawPayload: check.raw || { polled: true },
      });
      return {
        status: confirmed.payment.status,
        payment: confirmed.payment,
        balance: confirmed.balance,
        balances: confirmed.balances,
        bonusCredited: confirmed.bonusCredited,
      };
    }
    if (check && (check.status === 'expired' || check.status === 'cancelled' || check.status === 'rejected')) {
      markPaymentStatusByReference({
        provider: row.provider,
        externalReference: row.external_reference,
        targetStatus: 'rejected',
        eventId: `${row.provider}-poll-exp-${row.external_reference}`,
        rawPayload: check.raw || { polled: true, status: check.status },
      });
    } else if (check && check.status === 'refunded') {
      markPaymentStatusByReference({
        provider: row.provider,
        externalReference: row.external_reference,
        targetStatus: 'refunded',
        eventId: `${row.provider}-poll-ref-${row.external_reference}`,
        rawPayload: check.raw || { polled: true, status: check.status },
      });
    }
  }

  const latest = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  const rawBalances = getAllBalances(latest.user_id, db);
  const balances = Object.fromEntries(Object.entries(rawBalances).map(([k, v]) => [k, config.centsToUnits(v)]));
  return {
    status: latest.status,
    payment: serializePayment(latest),
    balance: balances[latest.currency] || 0,
    balances,
  };
}

function rejectPaymentById(paymentId, reason = 'recusado_admin') {
  let withdrawNotifyEmail = null;

  const updatedPayment = withTransaction((db) => {
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
    if (!payment) throw Object.assign(new Error('pagamento_nao_encontrado'), { status: 404 });
    if (payment.status !== 'pending') throw Object.assign(new Error('pagamento_nao_pendente'), { status: 400 });

    const now = config.nowISO();
    const newStatus = payment.type === 'withdraw' ? 'refunded' : 'rejected';
    let meta = {};
    try { meta = payment.metadata_json ? JSON.parse(payment.metadata_json) : {}; } catch (_) {}
    meta.rejectReason = reason;

    db.prepare('UPDATE payments SET status = ?, metadata_json = ?, updated_at = ? WHERE id = ?').run(
      newStatus,
      JSON.stringify(meta),
      now,
      payment.id
    );

    if (payment.type === 'withdraw') {
      const curr = config.normalizeCurrency(payment.currency, 'BRL');
      const newBalanceCents = getBalance(payment.user_id, curr, db) + payment.amount_cents;
      recordTransaction(
        payment.user_id,
        {
          currency: curr,
          type: 'refund',
          amountCents: payment.amount_cents,
          balanceAfterCents: newBalanceCents,
          reference: `refund-pay-${payment.id}`,
          description: `Estorno de saque #${payment.id}`,
          metadata: { reason, paymentId: payment.id },
        },
        db
      );
      const owner = db.prepare('SELECT username, email FROM users WHERE id = ?').get(payment.user_id);
      if (owner && owner.email) {
        withdrawNotifyEmail = {
          to: owner.email,
          username: owner.username,
          status: 'rejected',
          amountLabel: fmtEmailMoney(payment.amount_cents, curr),
          destination: meta.destination || '',
          reason,
        };
      }
    }

    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    return serializePayment(updated);
  });

  if (withdrawNotifyEmail) sendWithdrawStatusEmail(withdrawNotifyEmail).catch(() => {});
  return updatedPayment;
}

/**
 * Manual KYC Withdrawal Escrow:
 * - Strictly NEVER calls any automatic payout API.
 * - Enforces min withdrawal (R$ 100 BRL / € 25 EUR), 1st real deposit gate, and 0 remaining rollover.
 * - Collects & stores simplified KYC (fullName, CPF, email, address, whatsapp, PIX key).
 * - Triggers non-blocking Qwen2.5-7b risk assessment for Admin review queue.
 */
function requestWithdraw({ user, currency, amountCents, method, destination, kyc = {} }) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const limits = config.CURRENCY_CONFIG[curr];

  if (!amountCents || amountCents < limits.minWithdrawCents) {
    throw Object.assign(new Error('valor_abaixo_minimo'), {
      status: 400,
      message: `Saque mínimo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.minWithdrawCents).toFixed(2).replace('.', ',')}.`,
    });
  }
  if (amountCents > limits.maxWithdrawCents) {
    throw Object.assign(new Error('valor_acima_maximo'), {
      status: 400,
      message: `Saque máximo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.maxWithdrawCents).toFixed(2).replace('.', ',')}.`,
    });
  }

  const dest = String(destination || '').trim();
  if (!dest || dest.length < 4 || dest.length > 160) {
    throw Object.assign(new Error('destino_invalido'), {
      status: 400,
      message: 'Informe uma chave PIX, IBAN ou carteira USDT válida.',
    });
  }

  const fullName = String(kyc.fullName || user.full_name || '').trim().slice(0, 120);
  const rawCpf = String(kyc.cpf || user.cpf || '').trim();
  const email = String(kyc.email || user.email || '').trim().toLowerCase();
  const address = String(kyc.address || user.address || '').trim().slice(0, 240);
  const whatsappRaw = String(kyc.whatsapp || user.whatsapp || '').trim();
  const whatsappDigits = whatsappRaw.replace(/\D+/g, '');

  if (fullName.length < 4) {
    throw Object.assign(new Error('kyc_nome'), { status: 400, message: 'Informe seu nome completo para validação KYC.' });
  }
  let cpfNormalized = rawCpf;
  if (curr === 'BRL') {
    const check = pixgo.validateCpfCnpj(rawCpf);
    if (!check.ok) {
      throw Object.assign(new Error('kyc_cpf'), { status: 400, message: 'Informe um CPF ou CNPJ válido para saque.' });
    }
    cpfNormalized = check.digits;
  } else if (rawCpf.length < 5) {
    throw Object.assign(new Error('kyc_doc'), { status: 400, message: 'Informe seu documento de identificação.' });
  }
  if (!EMAIL_RE.test(email)) {
    throw Object.assign(new Error('kyc_email'), { status: 400, message: 'Informe um e-mail válido.' });
  }
  if (address.length < 8) {
    throw Object.assign(new Error('kyc_morada'), { status: 400, message: 'Informe sua morada / endereço completo.' });
  }
  if (whatsappDigits.length < 9) {
    throw Object.assign(new Error('kyc_whatsapp'), { status: 400, message: 'Informe um número de WhatsApp válido com DDD/DDI.' });
  }

  const provider =
    curr === 'BRL'
      ? method === 'crypto_usdt' ? 'crypto_usdt' : 'misticpay'
      : method === 'crypto_usdt' ? 'crypto_usdt' : 'sepa_manual';

  const result = withTransaction((db) => {
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    const realDepCents = getUserRealDepositedCents(user.id, curr, db);
    if (realDepCents < limits.minRealDepositForWithdrawCents) {
      throw Object.assign(new Error('deposito_real_obrigatorio'), {
        status: 400,
        message: `Realize pelo menos um depósito real mínimo de ${limits.symbol} ${config.centsToUnits(limits.minRealDepositForWithdrawCents).toFixed(2).replace('.', ',')} antes de solicitar saque.`,
      });
    }

    const wageringRem = Number(freshUser?.bonus_wagering_remaining_cents || 0);
    if (wageringRem > 0) {
      throw Object.assign(new Error('rollover_pendente'), {
        status: 400,
        message: `Você ainda possui ${limits.symbol} ${config.centsToUnits(wageringRem).toFixed(2).replace('.', ',')} de rollover pendente antes do saque.`,
      });
    }

    const bal = getBalance(user.id, curr, db);
    if (bal < amountCents) {
      throw Object.assign(new Error('saldo_insuficiente'), {
        status: 400,
        message: 'Saldo insuficiente nesta moeda para realizar o saque.',
      });
    }

    // Persist verified KYC profile info for convenience on next requests
    db.prepare('UPDATE users SET full_name = ?, cpf = ?, address = ?, whatsapp = ? WHERE id = ?').run(
      fullName,
      cpfNormalized,
      address,
      whatsappRaw,
      user.id
    );

    const newBalanceCents = bal - amountCents;
    const now = config.nowISO();
    const kycRecord = { fullName, cpf: cpfNormalized, email, address, whatsapp: whatsappRaw };
    const payRes = db
      .prepare(
        `INSERT INTO payments (user_id, type, direction, currency, amount_cents, provider, external_reference, metadata_json, status, created_at, updated_at)
         VALUES (?, 'withdraw', 'withdraw', ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        user.id,
        curr,
        amountCents,
        provider,
        `WD_${Date.now()}_${user.id}`,
        JSON.stringify({
          method: method || provider,
          destination: dest,
          manualApproval: true,
          kyc: kycRecord,
        }),
        now,
        now
      );
    const paymentId = Number(payRes.lastInsertRowid);

    recordTransaction(
      user.id,
      {
        currency: curr,
        type: 'withdraw',
        amountCents: -amountCents,
        balanceAfterCents: newBalanceCents,
        reference: `wd-${paymentId}`,
        description: 'Solicitação de saque (validação KYC)',
        metadata: { paymentId, destination: dest },
      },
      db
    );

    const saved = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
    const balances = getAllBalances(user.id, db);
    return {
      payment: serializePayment(saved),
      balance: config.centsToUnits(newBalanceCents),
      balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
      _riskPayload: {
        paymentId,
        userId: user.id,
        username: freshUser.username,
        currency: curr,
        amount: config.centsToUnits(amountCents),
        realDeposited: config.centsToUnits(realDepCents),
        destination: dest,
        kyc: kycRecord,
      },
    };
  });

  const riskPayload = result._riskPayload;
  delete result._riskPayload;

  // Non-blocking Resend notification
  sendWithdrawStatusEmail({
    to: email,
    username: user.username,
    status: 'requested',
    amountLabel: fmtEmailMoney(amountCents, curr),
    destination: dest,
  }).catch(() => {});

  // Non-blocking AI fraud check (qwen2.5-7b) attached to payment metadata for Admin KYC queue
  evaluateFraudRisk(riskPayload)
    .then((riskAssessment) => {
      const db = getDb();
      const row = db.prepare('SELECT metadata_json FROM payments WHERE id = ?').get(riskPayload.paymentId);
      if (!row) return;
      let meta = {};
      try { meta = row.metadata_json ? JSON.parse(row.metadata_json) : {}; } catch (_) {}
      meta.riskAssessment = riskAssessment;
      db.prepare('UPDATE payments SET metadata_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(meta),
        config.nowISO(),
        riskPayload.paymentId
      );
    })
    .catch(() => {});

  return result;
}

module.exports = {
  PROVIDERS,
  getMethodsForCurrency,
  getAllProvidersHealth,
  initiateDeposit,
  confirmPaymentById,
  confirmPaymentByReference,
  markPaymentStatusByReference,
  checkAndSyncPaymentStatus,
  rejectPaymentById,
  requestWithdraw,
  serializePayment,
};
