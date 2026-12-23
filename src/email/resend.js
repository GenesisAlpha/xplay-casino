'use strict';

const config = require('../config');

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function wrapTemplate(title, preheader, bodyHtml) {
  const safeTitle = escapeHtml(title);
  const safePre = escapeHtml(preheader);
  const appHost = config.APP_URL.replace(/^https?:\/\//, '');
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title></head>
<body style="margin:0;padding:0;background:#060910;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f3f6fc;">
  <div style="display:none;max-height:0;overflow:hidden;">${safePre}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#060910;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#0f1626;border:1px solid rgba(245,184,46,0.28);border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid rgba(255,255,255,0.08);background:linear-gradient(125deg,#0d1424 0%,#151b2b 100%);">
              <div style="display:inline-block;width:34px;height:34px;line-height:34px;text-align:center;border-radius:9px;background:linear-gradient(135deg,#ffd363,#cf8a05);color:#0b0d12;font-weight:900;font-size:18px;vertical-align:middle;margin-right:10px;">X</div>
              <span style="font-size:18px;font-weight:800;letter-spacing:-0.02em;vertical-align:middle;color:#f3f6fc;">XPlay Orbia</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;border-top:1px solid rgba(255,255,255,0.07);color:#64748b;font-size:12px;text-align:center;">
              XPlay Orbia · +18 · Jogue com responsabilidade · <a href="${escapeHtml(config.APP_URL)}" style="color:#f5b82e;text-decoration:none;">${escapeHtml(appHost)}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendEmail({ to, subject, html }) {
  const recipient = String(to || '').trim();
  if (!recipient) return { sent: false, reason: 'destinatario_ausente' };

  const apiKey = config.RESEND?.apiKey || '';
  const from = config.RESEND?.from || 'XPlay Orbia <noreply@orbia.live>';

  if (!apiKey) {
    console.log(`[email:dry-run] to=${recipient} subject="${subject}"`);
    return { sent: false, dryRun: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [recipient], subject, html }),
      signal: controller.signal,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.warn(`[email:resend] HTTP ${resp.status}`, data.message || data.name || '');
      return { sent: false, status: resp.status, error: data.message || 'resend_error' };
    }
    return { sent: true, id: data.id || null };
  } catch (err) {
    console.warn('[email:resend] erro ao enviar:', err.message);
    return { sent: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

function sendWelcomeEmail({ to, username, bonusAmountLabel }) {
  const safeUser = escapeHtml(username);
  const bonusBlock = bonusAmountLabel
    ? `<div style="margin:18px 0;padding:16px;border-radius:12px;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);text-align:center;">
         <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#34d399;font-weight:700;">Bônus Liberado</div>
         <div style="font-size:24px;font-weight:800;color:#ffffff;margin-top:4px;">${escapeHtml(bonusAmountLabel)}</div>
       </div>`
    : '';
  const html = wrapTemplate(
    'Bem-vindo ao XPlay Orbia',
    'Sua conta foi criada com sucesso.',
    `<h1 style="margin:0 0 12px;font-size:22px;color:#ffd363;">Bem-vindo, ${safeUser}!</h1>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#cbd5e1;">
       Sua conta no <strong>XPlay Orbia</strong> está pronta. Explore os 12 slots premium em alta definição, gire a Roleta Diária e convide amigos no Indique e Ganhe.
     </p>
     ${bonusBlock}
     <p style="margin:20px 0 0;text-align:center;">
       <a href="${escapeHtml(config.APP_URL)}" style="display:inline-block;padding:13px 26px;border-radius:12px;background:linear-gradient(135deg,#ffd363,#cf8a05);color:#0b0d12;font-weight:800;text-decoration:none;font-size:15px;">Entrar no XPlay →</a>
     </p>`
  );
  return sendEmail({ to, subject: 'Bem-vindo ao XPlay Orbia!', html });
}

function sendDepositConfirmedEmail({ to, username, paidLabel, bonusLabel, newBalanceLabel }) {
  const safeUser = escapeHtml(username);
  const bonusRow = bonusLabel
    ? `<tr><td style="padding:8px 0;color:#93a1b8;font-size:14px;">Bônus do pacote</td><td style="padding:8px 0;color:#34d399;font-weight:700;text-align:right;font-size:14px;">+${escapeHtml(bonusLabel)}</td></tr>`
    : '';
  const html = wrapTemplate(
    'Créditos confirmados',
    'Seu depósito foi creditado na carteira.',
    `<h1 style="margin:0 0 12px;font-size:22px;color:#34d399;">Créditos confirmados!</h1>
     <p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#cbd5e1;">
       Olá, <strong>${safeUser}</strong>. Seu pagamento foi confirmado e seus créditos já estão disponíveis para jogar.
     </p>
     <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#080c15;border:1px solid rgba(255,255,255,0.09);border-radius:12px;padding:14px 18px;">
       <tr><td style="padding:8px 0;color:#93a1b8;font-size:14px;">Valor depositado</td><td style="padding:8px 0;color:#f3f6fc;font-weight:700;text-align:right;font-size:14px;">${escapeHtml(paidLabel)}</td></tr>
       ${bonusRow}
       <tr><td style="padding:10px 0 4px;border-top:1px solid rgba(255,255,255,0.08);color:#f5b82e;font-weight:700;font-size:15px;">Novo saldo</td><td style="padding:10px 0 4px;border-top:1px solid rgba(255,255,255,0.08);color:#ffd363;font-weight:800;text-align:right;font-size:16px;">${escapeHtml(newBalanceLabel)}</td></tr>
     </table>
     <p style="margin:22px 0 0;text-align:center;">
       <a href="${escapeHtml(config.APP_URL)}/#/slots" style="display:inline-block;padding:13px 26px;border-radius:12px;background:linear-gradient(135deg,#34d399,#059669);color:#04130d;font-weight:800;text-decoration:none;font-size:15px;">Jogar Agora →</a>
     </p>`
  );
  return sendEmail({ to, subject: 'Seus créditos XPlay Orbia foram confirmados!', html });
}

function sendWithdrawStatusEmail({ to, username, status, amountLabel, destination, reason }) {
  const safeUser = escapeHtml(username);
  const safeAmt = escapeHtml(amountLabel);
  const safeDest = escapeHtml(destination || '');
  const safeReason = escapeHtml(reason || '');

  let subject = `Atualização de saque XPlay Orbia (${amountLabel})`;
  let heading = 'Solicitação de saque recebida';
  let color = '#ffd363';
  let message = `Recebemos sua solicitação de saque de <strong>${safeAmt}</strong> para <code>${safeDest}</code>. Ela está em validação manual pela nossa equipe.`;

  if (status === 'approved') {
    subject = `Saque aprovado! (${amountLabel})`;
    heading = 'Saque aprovado e pago!';
    color = '#34d399';
    message = `Sua solicitação de saque de <strong>${safeAmt}</strong> foi aprovada após validação KYC e encaminhada para <code>${safeDest}</code>.`;
  } else if (status === 'rejected') {
    subject = `Saque devolvido ao saldo (${amountLabel})`;
    heading = 'Saque não aprovado — valor estornado';
    color = '#f87171';
    message = `Sua solicitação de saque de <strong>${safeAmt}</strong> não foi aprovada${safeReason ? ` (${safeReason})` : ''}. O valor total já retornou ao seu saldo.`;
  }

  const html = wrapTemplate(
    heading,
    `Status do saque: ${amountLabel}`,
    `<h1 style="margin:0 0 12px;font-size:21px;color:${color};">${heading}</h1>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#cbd5e1;">Olá, <strong>${safeUser}</strong>.</p>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#cbd5e1;">${message}</p>`
  );
  return sendEmail({ to, subject, html });
}

function sendPasswordResetEmail({ to, username, code }) {
  const safeUser = escapeHtml(username);
  const safeCode = escapeHtml(code);
  const html = wrapTemplate(
    'Recuperação de senha',
    'Seu código de verificação de 6 dígitos.',
    `<h1 style="margin:0 0 12px;font-size:22px;color:#ffd363;">Redefinir sua senha</h1>
     <p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#cbd5e1;">
       Olá, <strong>${safeUser}</strong>. Use o código abaixo para criar uma nova senha. Ele expira em <strong>15 minutos</strong>.
     </p>
     <div style="margin:20px 0;padding:18px;border-radius:14px;background:#080c15;border:1px solid rgba(245,184,46,0.45);text-align:center;">
       <span style="font-family:monospace;font-size:32px;letter-spacing:8px;font-weight:800;color:#ffd363;">${safeCode}</span>
     </div>
     <p style="margin:0;font-size:13px;color:#93a1b8;">
       Se você não solicitou essa alteração, pode ignorar este e-mail com segurança.
     </p>`
  );
  return sendEmail({ to, subject: `Seu código XPlay Orbia: ${code}`, html });
}

module.exports = {
  sendEmail,
  sendWelcomeEmail,
  sendDepositConfirmedEmail,
  sendWithdrawStatusEmail,
  sendPasswordResetEmail,
};
