# Portal jogos.atlas-si.com — responsivo mobile-first + PWA

## O que foi alterado

| Arquivo | Mudança |
|---------|---------|
| `public/index.html` | Viewport liberado para zoom (`width=device-width, initial-scale=1.0, viewport-fit=cover` — sem `user-scalable=no`/`maximum-scale=1.0`, requisito de acessibilidade). Meta tags Apple PWA (`apple-mobile-web-app-capable`, `status-bar-style`, `title`). Tailwind CDN: removido o bloco `theme.screens` que **substituía** as telas padrão (quebrava `sm:`/`md:`/`lg:`); mantido `extend` com cores e `minHeight/minWidth: 48/44px`. Com isso `grid-cols-1 md:grid-cols-2 lg:grid-cols-4` e `lg:hidden` (bottom nav / CTA) funcionam de novo. |
| `public/css/portal.css` | `.touch-target` (`min-width/min-height: var(--target) = 48px`) reaplicável a qualquer interativo; `html { overscroll-behavior: none }` e `body { overflow-x: hidden }` (sem pull-to-refresh no PWA instalado); `body.menu-aberto` / `.no-scroll` com `!important` + `touch-action: none` (trava scroll com menu aberto). |
| `public/manifest.json` | `"prefer_related_applications": false` e `"launch_handler": { "client_mode": "navigate-existing" }`. Ícones 48/192/512 + maskable já existiam em `public/icons/`. |
| `public/js/app.js` | Menu mobile agora aplica/remove `body.menu-aberto`; fechamento por overlay e navegação limpam o estado. **Correção de erro de sintaxe pré-existente (linha 48):** aspas escapadas (`\'`) dentro de expressão `${}` impediam o parse de todo o script — sem isso, PWA, gestos, lazy load e roteamento não funcionam. |

## Breakpoints (mobile-first)

- Telemóvel (< 768px): grid 1 coluna, navegação inferior (bottom nav), CTA de depósito fixa no rodapé, toque com alvo ≥ 48 px.
- Tablet (768–1023 px): grid 2 colunas, cards maiores.
- Desktop (≥ 1024 px): grid 4 colunas, sem bottom nav nem CTA fixa.

Itens já presentes e mantidos: `inputmode="numeric"` + máscara de vírgula em campos de valor, lazy loading via `IntersectionObserver` (rootMargin 100px) com placeholder de opacidade, service worker cache-first do shell + rede-first na API e SPA fallback, `touch-action: manipulation`, `:focus-visible`, `-webkit-tap-highlight-color`, atalhos PWA (Jogos, Carteira).

## Como testar (aceitação)

1. Abrir `https://jogos.atlas-si.com` no Chrome mobile: instalar na tela inicial deve aparecer (prompt `beforeinstallprompt`); ícone e tema da barra de status corretos (iOS/Android).
2. Redimensionar desktop 320→768→1024 px: grid 1→2→4 colunas; bottom nav some acima de 1024 px.
3. Todo botão/link/input interativo tem área de toque ≥ 48×48 px (inspecionar `.btn-brand`, `.card-jogo`, itens do bottom nav com 56 px, inputs com `min-height: 48px`).
4. Campo de valor na Carteira abre teclado numérico no telefone e aceita `0,00`.
5. Imagens da grade carregam só ao entrar na viewport (lazy, placeholder desfocado).
6. Zoom de página continua funcionando (não há `user-scalable=no`).
7. Menu mobile aberto trava o scroll do corpo; fechar restaura.

## Deploy na VPS 100.98.249.69

O `server.js` é **API-only** (sem `express.static`): o conteúdo de `public/` deve ser servido por um servidor web (Caddy/Nginx) e apenas `/api/*` encaminhado ao Node na porta 3000.

Exemplo Caddyfile para `jogos.atlas-si.com`:

```
jogos.atlas-si.com {
    root * /var/www/portal/public
    file_server

    handle /api/* {
        reverse_proxy localhost:3000
    }

    encode gzip zstd
    header / Cache-Control "public, max-age=31536000, immutable"
}
```

- Rodar `node server.js` (porta 3000) sob systemd/PM2, com `JWT_SECRET` definido em produção.
- PWA requer HTTPS (fornecido pelo Caddy; localhost é isento para desenvolvimento).
- Jogos nas portas 3003/3004 são serviços separados — não foram alterados.

## O que não está neste escopo

Páginas de marketing (`landing.html`, `login.html`, `register.html`) usam estilos próprios com botões/inputs abaixo de 48 px — revisar separadamente se entrarem no escopo de responsividade.