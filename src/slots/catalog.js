'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../config');

const SLOT_CATALOG = [
  {
    slug: 'house-of-ra',
    name: 'House of Ra',
    theme: 'egito',
    layout: '5×3',
    lines: 10,
    rtp: '95.18%',
    maxWin: '1000×',
    volatility: 4,
    badge: 'DESTAQUE',
    tagline: 'Disco solar Wild/Scatter com 10 rodadas grátis e símbolos expansivos em todas as linhas.',
    featured: true,
  },
  {
    slug: 'golden-papyrus',
    name: 'Golden Papyrus',
    theme: 'egito',
    layout: '5×3',
    lines: 10,
    rtp: '95.11%',
    maxWin: '5000×',
    volatility: 5,
    badge: 'HOT',
    tagline: 'Clássico book egípcio com 10 jogos grátis e símbolo expansivo sorteado.',
    featured: true,
  },
  {
    slug: 'samurai',
    name: 'Samurai',
    theme: 'aventura',
    layout: '5×3',
    lines: 20,
    rtp: '95.39%',
    maxWin: '2000×',
    volatility: 4,
    badge: 'POPULAR',
    tagline: 'Três gongos abrem 10 rodadas grátis onde cada samurai transforma o rolo inteiro em Wild.',
    featured: true,
  },
  {
    slug: 'tropic-escape',
    name: 'Tropic Escape',
    theme: 'aventura',
    layout: '5×3',
    lines: 9,
    rtp: '95.36%',
    maxWin: '3000×',
    volatility: 4,
    badge: '45 GIROS',
    tagline: 'Wild dobra os ganhos e três malas disparam incríveis 45 rodadas grátis reativáveis.',
    featured: true,
  },
  {
    slug: 'bumper-crop',
    name: 'Bumper Crop',
    theme: 'fantasia',
    layout: '5×3',
    lines: 25,
    rtp: '95.55%',
    maxWin: '1500×',
    volatility: 3,
    badge: 'AVALANCHE',
    tagline: 'Cascata contínua de prêmios e bônus de 5 níveis na escada do celeiro.',
    featured: false,
  },
  {
    slug: 'the-dynasty',
    name: 'The Dynasty',
    theme: 'fantasia',
    layout: '5×3',
    lines: 20,
    rtp: '94.14%',
    maxWin: '4000×',
    volatility: 5,
    badge: 'ROYAL',
    tagline: 'Monarca Wild 2× e até 45 rodadas grátis onde o segundo herdeiro vira Wild.',
    featured: false,
  },
  {
    slug: 'fairytale',
    name: 'Fairytale',
    theme: 'fantasia',
    layout: '5×3',
    lines: 10,
    rtp: '95.57%',
    maxWin: '2000×',
    volatility: 4,
    badge: 'NOVO',
    tagline: 'Lanternas ativam 10 rodadas grátis com símbolo garantindo cobertura dos primeiros rolos.',
    featured: false,
  },
  {
    slug: 'pearl-reef',
    name: 'Pearl Reef',
    theme: 'aventura',
    layout: '5×3',
    lines: 10,
    rtp: '95.13%',
    maxWin: '3000×',
    volatility: 4,
    badge: '3× BÔNUS',
    tagline: 'Tartaruga Wild dobra as linhas e 3 conchas abrem 15 jogos grátis com pagamento triplo.',
    featured: false,
  },
  {
    slug: 'discovery-voyage',
    name: 'Discovery Voyage',
    theme: 'aventura',
    layout: '5×3',
    lines: 10,
    rtp: '95.02%',
    maxWin: '2500×',
    volatility: 3,
    badge: 'AVENTURA',
    tagline: 'Capitão Wild e galeões que também viram Wild durante as 10 rodadas grátis.',
    featured: false,
  },
  {
    slug: 'nitro-hot',
    name: 'Nitro Hot',
    theme: 'classicos',
    layout: '3×3',
    lines: 5,
    rtp: '95.66%',
    maxWin: '750×',
    volatility: 3,
    badge: 'CLÁSSICO',
    tagline: 'Frutas em 3 rolos onde tela cheia de ameixas, laranjas, limões ou cerejas dobra tudo.',
    featured: false,
  },
  {
    slug: 'scorching-hot',
    name: 'Scorching Hot',
    theme: 'classicos',
    layout: '5×3',
    lines: 5,
    rtp: '95.66%',
    maxWin: '1000×',
    volatility: 3,
    badge: 'CLÁSSICO',
    tagline: 'Setes ardentes em 5 linhas, cerejas pagam a partir de 2 e estrelas pagam em qualquer posição.',
    featured: false,
  },
  {
    slug: 'stellar-sevens',
    name: 'Stellar Sevens',
    theme: 'classicos',
    layout: '3×3',
    lines: 5,
    rtp: '95.50%',
    maxWin: '1250×',
    volatility: 3,
    badge: 'RELAXO',
    tagline: 'Elegância retrô em 3×3: setes no topo e tela cheia pagando nas 5 linhas.',
    featured: false,
  },
];

const SLOT_MAP = new Map(SLOT_CATALOG.map((s) => [s.slug, s]));
const engineCache = new Map();

function getSlotMeta(slug) {
  return SLOT_MAP.get(String(slug || '')) || null;
}

function listSlots(enginesDir = path.join(config.SLOTS_DIST_DIR, 'engines')) {
  return SLOT_CATALOG.map((s) => ({
    ...s,
    tile: `/tiles/${s.slug}.webp`,
    demoUrl: `/slots/${s.slug}/`,
    playUrl: `/play/${s.slug}/`,
    engineReady: engineCache.has(s.slug) || fs.existsSync(path.join(enginesDir, `${s.slug}.cjs`)),
  }));
}

function loadSlotEngine(slug, enginesDir = path.join(config.SLOTS_DIST_DIR, 'engines')) {
  if (!SLOT_MAP.has(slug)) return null;
  if (engineCache.has(slug)) return engineCache.get(slug);
  const fullPath = path.join(enginesDir, `${slug}.cjs`);
  if (!fs.existsSync(fullPath)) return null;
  const mod = require(fullPath);
  if (!mod || typeof mod.playRound !== 'function') {
    throw new Error(`Engine invalida para ${slug}`);
  }
  engineCache.set(slug, mod);
  return mod;
}

function registerMockEngine(slug, engineObj) {
  if (!engineObj) engineCache.delete(slug);
  else engineCache.set(slug, engineObj);
}

module.exports = {
  SLOT_CATALOG,
  getSlotMeta,
  listSlots,
  loadSlotEngine,
  registerMockEngine,
};
