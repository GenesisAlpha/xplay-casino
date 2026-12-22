# Orbia Casino v2 (`https://jogos.orbia.live`)

Plataforma completa de cassino multi-moeda (**BRL / EUR**) em **Node.js 24 + Express 5 + SQLite (`node:sqlite` WAL)** com frontend SPA Dark Luxury, **6 jogos Provably Fair** verificáveis, gateway de pagamentos plugável (**PIXGO + Stripe + Fallback automático USDT/SEPA/PIX Reserva**) e integração com LLMs locais.

## Jogos Incluídos (Provably Fair HMAC-SHA256)

1. **Orbia Crash** — Curva exponencial em Canvas 60fps com Auto Cashout e liquidação server-side.
2. **Orbia Tiger 3×3** — Slot 5 linhas com Wild e bônus 10× de tela cheia.
3. **Orbia Mines 5×5** — Grade interativa com recuperação de sessão ativa.
4. **Orbia Dice** — Controle de alvo/condição (acima/abaixo) e multiplicador instantâneo (RTP 98%).
5. **Orbia Plinko** — 8/12/16 linhas e risco Baixo/Médio/Alto (até 1000×).
6. **Roleta Europeia** — Zero único, apostas internas e externas (até 36×).

## Arquitetura de Pagamentos & Fallback

| Moeda | Primário | Fallbacks Automáticos |
|---|---|---|
| **BRL** | `pixgo` (QR Code + Copia-e-Cola) | `crypto_usdt` → `pix_manual` → `demo_instant` (se habilitado) |
| **EUR** | `stripe` (Checkout / Cartão / Apple Pay) | `crypto_usdt` → `sepa_manual` → `demo_instant` (se habilitado) |

### Ativando chaves reais em produção (`.env`)

- **Stripe (EUR)**: preencha `STRIPE_PUBLIC_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` e aponte o webhook para `https://jogos.orbia.live/api/webhooks/stripe` (`checkout.session.completed`).
- **PIXGO (BRL)**: preencha `PIXGO_API_KEY`, `PIXGO_WEBHOOK_SECRET` (e `PIXGO_API_URL` se diferente de `https://api.pixgo.org/v1`) e aponte o webhook para `https://jogos.orbia.live/api/webhooks/pixgo`.
- **Desligar modo Sandbox**: após validar as chaves reais, defina `ALLOW_DEMO_PAYMENTS=false` e reinicie com `docker compose up -d`.

## Comandos

```bash
npm start   # Inicia o servidor
npm test    # Executa testes automatizados (node:test)
npm run backup  # Executa backup SQLite atomico via VACUUM INTO
```
