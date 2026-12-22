'use strict';

const config = require('../config');
const { getDb, withTransaction, getBalance, getAllBalances, recordTransaction } = require('../db');
const stripe = require('./providers/stripe');
const pixgo = require('./providers/pixgo');
const { cryptoUsdt, pixManual, sepaManual, demoInstant } = require('./providers/fallback');

const PROVIDERS = {
  stripe,
  pixgo,
  crypto_usdt: cryptoUsdt,
  pix_manual: pixManual,
  sepa_manual: sepaManual,
  demo_instant: demoInstant,
};

function getMethodsForCurrency(currency) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const list = Object.values(PROVIDERS)
    .map((p) => p.getMetadata())
    .filter((m) => m.currencies.includes(curr) && m.status !== 'unavailable')
    .sort((a, b) => (a.priority[curr] || 99) - (b.priority[curr] || 99))
    .map((m) => ({
      id: m.id,
      name: m.name,
      shortName: m.shortName,
      status: m.status,
      badge: m.badge,
      eta: m.eta,
      feeLabel: m.feeLabel,
      role: m.role,
      description: m.description,
    }));
  return list;
}

function getAllProvidersHealth() {
  return Object.values(PROVIDERS).map((p) => {
    const m = p.getMetadata();
    return { id: m.id, name: m.shortName, currencies: m.currencies, status: m.status, role: m.role };
  });
}

function getProviderChain(currency, preferredProviderId) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const available = getMethodsForCurrency(curr).map((m) => PROVIDERS[m.id]).filter(Boolean);
  if (!preferredProviderId) return available;
  const preferred = PROVIDERS[preferredProviderId];
  if (!preferred) return available;
  const meta = preferred.getMetadata();
  if (!meta.currencies.includes(curr)) return available;
  return [preferred, ...available.filter((p) => p.PROVIDER_ID !== preferred.PROVIDER_ID)];
}

async function initiateDeposit({ user, currency, amountCents, preferredProvider }) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const limits = config.CURRENCY_CONFIG[curr];
  if (!amountCents || amountCents < limits.minDepositCents) {
    throw Object.assign(new Error('valor_abaixo_minimo'), {
      status: 400,
      message: `Deposito minimo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.minDepositCents).toFixed(2)}.`,
    });
  }
  if (amountCents > limits.maxDepositCents) {
    throw Object.assign(new Error('valor_acima_maximo'), {
      status: 400,
      message: `Deposito maximo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.maxDepositCents).toFixed(2)}.`,
    });
  }

  const db = getDb();
  const chain = getProviderChain(curr, preferredProvider);
  if (chain.length === 0) {
    throw Object.assign(new Error('sem_provedor_disponivel'), {
      status: 503,
      message: `Nenhum metodo de pagamento disponivel para ${curr} no momento.`,
    });
  }

  // Reserve a payment row first to have a stable numeric paymentId for idempotency keys
  const now = config.nowISO();
  const requestedId = chain[0].PROVIDER_ID;
  const insertRes = db
    .prepare(
      `INSERT INTO payments (user_id, type, direction, currency, amount_cents, provider, status, created_at, updated_at)
       VALUES (?, 'deposit', 'deposit', ?, ?, ?, 'pending', ?, ?)`
    )
    .run(user.id, curr, amountCents, requestedId, now, now);
  const paymentId = Number(insertRes.lastInsertRowid);

  let chosenProvider = null;
  let fallbackFrom = null;
  let providerPayload = null;
  const errors = [];

  for (let i = 0; i < chain.length; i++) {
    const provider = chain[i];
    try {
      const res = await provider.createDeposit({ user, currency: curr, amountCents, paymentId });
      chosenProvider = provider.PROVIDER_ID;
      fallbackFrom = i > 0 ? requestedId : null;
      providerPayload = res;
      break;
    } catch (err) {
      errors.push({ provider: provider.PROVIDER_ID, error: err.message });
      if (err.retryable === false) break;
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
      message: 'Nao foi possivel gerar a cobranca no momento. Tente novamente.',
    });
  }

  // Update payment record with winning provider (or fallback!)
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
    JSON.stringify({
      mode: providerPayload.mode,
      instructions: providerPayload.instructions,
      expiresAt: providerPayload.expiresAt || null,
      fallbackErrors: errors.length > 0 ? errors : undefined,
      walletAddress: providerPayload.walletAddress || undefined,
      network: providerPayload.network || undefined,
      estimatedUsdt: providerPayload.estimatedUsdt || undefined,
      beneficiary: providerPayload.beneficiary || undefined,
    }),
    config.nowISO(),
    paymentId
  );

  // If instant sandbox demo provider, settle immediately in one atomic transaction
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
  return withTransaction((db) => {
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

    if (payment.type === 'deposit') {
      const curr = config.normalizeCurrency(payment.currency, 'BRL');
      const newBalanceCents = getBalance(payment.user_id, curr, db) + payment.amount_cents;
      const friendlyLabel = PROVIDERS[payment.provider]?.getMetadata()?.shortName || 'Carteira';
      recordTransaction(
        payment.user_id,
        {
          currency: curr,
          type: 'deposit',
          amountCents: payment.amount_cents,
          balanceAfterCents: newBalanceCents,
          reference: payment.external_reference || `pay-${payment.id}`,
          description: `Depósito via ${friendlyLabel}`,
          metadata: { paymentId: payment.id, provider: payment.provider },
        },
        db
      );
    }

    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    const balances = getAllBalances(payment.user_id, db);
    return {
      alreadyProcessed: false,
      payment: serializePayment(updated),
      balance: config.centsToUnits(balances[updated.currency] || 0),
      balances: Object.fromEntries(Object.entries(balances).map(([k, v]) => [k, config.centsToUnits(v)])),
    };
  });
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

function rejectPaymentById(paymentId, reason = 'recusado_admin') {
  return withTransaction((db) => {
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
    }

    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    return serializePayment(updated);
  });
}

function requestWithdraw({ user, currency, amountCents, method, destination }) {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const limits = config.CURRENCY_CONFIG[curr];
  if (!amountCents || amountCents < limits.minWithdrawCents) {
    throw Object.assign(new Error('valor_abaixo_minimo'), {
      status: 400,
      message: `Saque minimo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.minWithdrawCents).toFixed(2)}.`,
    });
  }
  if (amountCents > limits.maxWithdrawCents) {
    throw Object.assign(new Error('valor_acima_maximo'), {
      status: 400,
      message: `Saque maximo em ${curr}: ${limits.symbol} ${config.centsToUnits(limits.maxWithdrawCents).toFixed(2)}.`,
    });
  }
  const dest = String(destination || '').trim();
  if (!dest || dest.length < 4 || dest.length > 160) {
    throw Object.assign(new Error('destino_invalido'), {
      status: 400,
      message: 'Informe uma chave PIX, IBAN ou carteira USDT valida.',
    });
  }

  const provider =
    curr === 'BRL'
      ? method === 'crypto_usdt' ? 'crypto_usdt' : 'pixgo'
      : method === 'crypto_usdt' ? 'crypto_usdt' : 'sepa_manual';

  return withTransaction((db) => {
    const bal = getBalance(user.id, curr, db);
    if (bal < amountCents) {
      throw Object.assign(new Error('saldo_insuficiente'), {
        status: 400,
        message: 'Saldo insuficiente nesta moeda para realizar o saque.',
      });
    }
    const newBalanceCents = bal - amountCents;
    const now = config.nowISO();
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
        JSON.stringify({ method: method || provider, destination: dest }),
        now,
        now
      );
    const paymentId = Number(payRes.lastInsertRowid);

    const friendlyLabel = PROVIDERS[provider]?.getMetadata()?.shortName || 'Carteira';
    recordTransaction(
      user.id,
      {
        currency: curr,
        type: 'withdraw',
        amountCents: -amountCents,
        balanceAfterCents: newBalanceCents,
        reference: `wd-${paymentId}`,
        description: `Solicitação de saque (${friendlyLabel})`,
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
    };
  });
}

module.exports = {
  PROVIDERS,
  getMethodsForCurrency,
  getAllProvidersHealth,
  initiateDeposit,
  confirmPaymentById,
  confirmPaymentByReference,
  rejectPaymentById,
  requestWithdraw,
  serializePayment,
};
