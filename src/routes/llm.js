'use strict';

const express = require('express');
const config = require('../config');
const { getDb, getAllBalances } = require('../db');
const { authenticate, requireRole, createRateLimiter } = require('../auth');

const router = express.Router();
const llmLimiter = createRateLimiter({ windowMs: 60_000, max: 15, keyPrefix: 'llm' });

const SYSTEM_PROMPTS = {
  'sugestao-de-jogo':
    'Voce e o concierge do XPlay Orbia. Sugira UM dos 12 slots premium disponiveis (Bumper Crop, Discovery Voyage, Fairytale, Golden Papyrus, House of Ra, Nitro Hot, Pearl Reef, Samurai, Scorching Hot, Stellar Sevens, The Dynasty ou Tropic Escape) com base no saldo e historico. Responda em portugues, curto e direto (max 2 frases). Nunca garanta ganhos.',
  'detecao-de-fraude':
    'Voce e o analista de risco do XPlay Orbia. Avalie o evento informado e classifique o risco como BAIXO, MEDIO ou ALTO com justificativa curta em portugues.',
  'chat-de-suporte':
    'Voce e o suporte ao cliente do XPlay Orbia (xplay.orbia.live). Responda em portugues, cordial e objetivo (max 3 frases). Oriente o usuario a usar a aba Carteira para depositos e saques e Provably Fair para auditar rodadas. Nunca cite gateways internos e nunca invente saldos.',
};

const FALLBACK_TEXTS = {
  'sugestao-de-jogo':
    'Recomendamos experimentar House of Ra (5×3 com símbolos expansivos) ou Golden Papyrus (alta volatilidade e rodadas grátis). Jogue com responsabilidade!',
  'detecao-de-fraude':
    'Risco: BAIXO (analise automatica indisponivel no momento — revise manualmente historico e origem do pagamento no painel).',
  'chat-de-suporte':
    'Olá! Sou o suporte XPlay Orbia. Você pode gerenciar depósitos e saques na aba Carteira, explorar nossos 12 slots premium no Lobby e auditar rodadas em Provably Fair.',
};

async function callLocalLLM(modelId, task, prompt) {
  const cfg = config.LOCAL_LLMS[modelId];
  if (!cfg) {
    return { ok: false, source: 'fallback', text: FALLBACK_TEXTS[task] || 'Assistente indisponivel.' };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.LLM_TIMEOUT_MS);
  try {
    const resp = await fetch(`${cfg.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.label,
        messages: [
          { role: 'system', content: SYSTEM_PROMPTS[task] || 'Responda em portugues.' },
          { role: 'user', content: String(prompt).slice(0, 1200) },
        ],
        temperature: 0.4,
        max_tokens: 240,
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: true, source: 'fallback', model: modelId, text: FALLBACK_TEXTS[task] };
    }
    const data = await resp.json();
    const text = (data.choices?.[0]?.message?.content || '').trim();
    if (!text) {
      return { ok: true, source: 'fallback', model: modelId, text: FALLBACK_TEXTS[task] };
    }
    return { ok: true, source: 'local-llm', model: modelId, text };
  } catch (_) {
    return { ok: true, source: 'fallback', model: modelId, text: FALLBACK_TEXTS[task] };
  } finally {
    clearTimeout(timeout);
  }
}

router.get('/llm/models', authenticate, (_req, res) => {
  res.json({
    models: Object.entries(config.LOCAL_LLMS).map(([id, cfg]) => ({
      id,
      label: cfg.label,
      role: cfg.role,
    })),
  });
});

router.post('/llm/suggest-game', authenticate, llmLimiter, async (req, res) => {
  const db = getDb();
  const balances = getAllBalances(req.user.id, db);
  const recent = db
    .prepare('SELECT game_type, result, multiplier FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 5')
    .all(req.user.id);
  const prompt = `Jogador: ${req.user.username} | Moeda preferida: ${req.user.preferred_currency} | Saldos: BRL ${config.centsToUnits(balances.BRL)}, EUR ${config.centsToUnits(balances.EUR)} | Ultimas apostas: ${JSON.stringify(recent)}`;
  const result = await callLocalLLM('phi-3.5-mini', 'sugestao-de-jogo', prompt);
  res.json({ ...result, task: 'sugestao-de-jogo' });
});

router.post('/llm/support-chat', authenticate, llmLimiter, async (req, res) => {
  const message = String(req.body?.message || '').trim();
  if (!message) {
    return res.status(400).json({ error: 'campo_obrigatorio', message: 'Digite sua pergunta.' });
  }
  const result = await callLocalLLM('qwen4-35b', 'chat-de-suporte', message);
  res.json({ ...result, task: 'chat-de-suporte' });
});

router.post('/llm/fraud-check', authenticate, requireRole('admin'), llmLimiter, async (req, res) => {
  const event = req.body?.event;
  if (!event) {
    return res.status(400).json({ error: 'campo_obrigatorio', message: 'Informe o evento para analise.' });
  }
  const prompt = `Evento: ${JSON.stringify(event).slice(0, 900)}`;
  const result = await callLocalLLM('qwen2.5-7b', 'detecao-de-fraude', prompt);
  res.json({ ...result, task: 'detecao-de-fraude' });
});

async function evaluateFraudRisk(eventObj) {
  const prompt = `Evento de saque KYC: ${JSON.stringify(eventObj).slice(0, 900)}`;
  const res = await callLocalLLM('qwen2.5-7b', 'detecao-de-fraude', prompt);
  const text = String(res.text || '');
  let level = 'BAIXO';
  if (/\bALTO\b/i.test(text)) level = 'ALTO';
  else if (/\bM[EÉ]DIO\b/i.test(text)) level = 'MEDIO';
  return {
    level,
    summary: text.slice(0, 320),
    source: res.source || 'fallback',
    checkedAt: config.nowISO(),
  };
}

module.exports = router;
module.exports.evaluateFraudRisk = evaluateFraudRisk;
