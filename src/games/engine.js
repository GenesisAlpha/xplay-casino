'use strict';

const { hmacFloat } = require('../fairness');

const CRASH_GROWTH_RATE = 0.065;

const GAME_CATALOG = [
  {
    id: 'crash',
    name: 'Orbia Crash',
    category: 'originais',
    badge: 'AO VIVO',
    rtp: '97.0%',
    maxMultiplier: '1000×',
    tagline: 'Multiplique até o infinito e saque antes da explosão.',
    accent: '#f59e0b',
    featured: true,
    provablyFair: true,
  },
  {
    id: 'slots',
    name: 'Orbia Tiger',
    category: 'slots',
    badge: 'POPULAR',
    rtp: '96.2%',
    maxMultiplier: '2500×',
    tagline: 'Slot 3×3 dourado com Wilds, 5 linhas e bônus 10× de tela cheia.',
    accent: '#ef4444',
    featured: true,
    provablyFair: true,
  },
  {
    id: 'mines',
    name: 'Orbia Mines',
    category: 'originais',
    badge: 'HOT',
    rtp: '97.0%',
    maxMultiplier: '5000×',
    tagline: 'Revele esmeraldas no grid 5×5 e escolha a hora exata do saque.',
    accent: '#10b981',
    featured: true,
    provablyFair: true,
  },
  {
    id: 'dice',
    name: 'Orbia Dice',
    category: 'originais',
    badge: 'RÁPIDO',
    rtp: '98.0%',
    maxMultiplier: '98×',
    tagline: 'Controle total da chance de vitória e multiplicador instantâneo.',
    accent: '#38bdf8',
    featured: false,
    provablyFair: true,
  },
  {
    id: 'plinko',
    name: 'Orbia Plinko',
    category: 'arcade',
    badge: 'NOVO',
    rtp: '97.0%',
    maxMultiplier: '1000×',
    tagline: 'Solte a esfera luminosa pelos pinos e busque as bordas douradas.',
    accent: '#a78bfa',
    featured: false,
    provablyFair: true,
  },
  {
    id: 'roulette',
    name: 'Roleta Europeia',
    category: 'mesa',
    badge: 'CLÁSSICO',
    rtp: '97.3%',
    maxMultiplier: '36×',
    tagline: 'Roda europeia de zero único com apostas internas e externas.',
    accent: '#ec4899',
    featured: false,
    provablyFair: true,
  },
];

// ---------------------------------------------------------------------------
// 1. CRASH
// ---------------------------------------------------------------------------
function computeCrashPoint(serverSeed, clientSeed, nonce) {
  const r = hmacFloat(serverSeed, clientSeed, nonce, 0);
  if (r >= 0.999) return 1000;
  // ~3% house edge: instant bust at 1.00x happens when raw < 1.00
  const raw = 0.97 / (1 - r);
  const clamped = Math.min(1000, Math.max(1.0, Math.floor(raw * 100) / 100));
  return clamped;
}

function crashMultiplierAt(elapsedSeconds) {
  if (elapsedSeconds <= 0) return 1.0;
  return Math.floor(Math.exp(CRASH_GROWTH_RATE * elapsedSeconds) * 100) / 100;
}

// ---------------------------------------------------------------------------
// 2. SLOTS — ORBIA TIGER 3x3
// ---------------------------------------------------------------------------
const SLOT_SYMBOLS = [
  { id: 'firecracker', label: 'Fogos', weight: 28, mult: 0.6 },
  { id: 'orange',      label: 'Tangerina', weight: 24, mult: 1.0 },
  { id: 'envelope',    label: 'Envelope', weight: 18, mult: 1.8 },
  { id: 'bag',         label: 'Saco Ouro', weight: 13, mult: 3.0 },
  { id: 'coin',        label: 'Moeda Jade', weight: 9, mult: 5.0 },
  { id: 'ingot',       label: 'Lingote', weight: 5, mult: 12.0 },
  { id: 'wild',        label: 'Tigre Wild', weight: 3, mult: 25.0 },
];
const SLOT_TOTAL_WEIGHT = SLOT_SYMBOLS.reduce((s, x) => s + x.weight, 0);
const SLOT_PAYLINES = [
  [0, 1, 2], // top row
  [3, 4, 5], // middle row
  [6, 7, 8], // bottom row
  [0, 4, 8], // diagonal \
  [2, 4, 6], // diagonal /
];

function pickSlotSymbol(f) {
  let cursor = f * SLOT_TOTAL_WEIGHT;
  for (const sym of SLOT_SYMBOLS) {
    if (cursor < sym.weight) return sym.id;
    cursor -= sym.weight;
  }
  return SLOT_SYMBOLS[0].id;
}

function evaluateSlotLine(cells) {
  const nonWild = cells.filter((c) => c !== 'wild');
  const target = nonWild.length === 0 ? 'wild' : nonWild[0];
  if (nonWild.some((c) => c !== target)) return null;
  const sym = SLOT_SYMBOLS.find((s) => s.id === target);
  return { symbol: target, multiplier: sym ? sym.mult : 0 };
}

function computeSlotSpin(serverSeed, clientSeed, nonce) {
  const grid = [];
  for (let i = 0; i < 9; i++) {
    grid.push(pickSlotSymbol(hmacFloat(serverSeed, clientSeed, nonce, i)));
  }

  const winningLines = [];
  let totalMultiplier = 0;

  for (let lineIdx = 0; lineIdx < SLOT_PAYLINES.length; lineIdx++) {
    const indices = SLOT_PAYLINES[lineIdx];
    const lineSymbols = indices.map((idx) => grid[idx]);
    const hit = evaluateSlotLine(lineSymbols);
    if (hit) {
      winningLines.push({ lineIndex: lineIdx, indices, symbol: hit.symbol, multiplier: hit.multiplier });
      totalMultiplier += hit.multiplier;
    }
  }

  // Full board bonus (all 9 match same symbol or wild)
  const fullCheck = evaluateSlotLine(grid);
  const fullBoardBonus = Boolean(fullCheck && winningLines.length === SLOT_PAYLINES.length);
  if (fullBoardBonus) {
    totalMultiplier *= 10;
  }

  totalMultiplier = Number(Math.min(2500, totalMultiplier).toFixed(2));
  return { grid, winningLines, fullBoardBonus, multiplier: totalMultiplier };
}

// ---------------------------------------------------------------------------
// 3. MINES 5x5
// ---------------------------------------------------------------------------
function computeMinePositions(serverSeed, clientSeed, nonce, minesCount) {
  const count = Math.max(1, Math.min(24, Number(minesCount) || 3));
  const board = Array.from({ length: 25 }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(hmacFloat(serverSeed, clientSeed, nonce, i) * (25 - i));
    const tmp = board[i];
    board[i] = board[j];
    board[j] = tmp;
  }
  return board.slice(0, count).sort((a, b) => a - b);
}

function minesMultiplier(minesCount, safeRevealed) {
  if (safeRevealed <= 0) return 1.0;
  const total = 25;
  const safeTotal = total - minesCount;
  if (safeRevealed > safeTotal) return 1.0;
  let prob = 1;
  for (let i = 0; i < safeRevealed; i++) {
    prob *= (safeTotal - i) / (total - i);
  }
  const raw = 0.97 / prob;
  return Math.max(1.01, Math.floor(raw * 100) / 100);
}

// ---------------------------------------------------------------------------
// 4. DICE
// ---------------------------------------------------------------------------
function computeDiceRoll(serverSeed, clientSeed, nonce, target, condition) {
  const cond = condition === 'over' ? 'over' : 'under';
  const tgt = Math.max(2, Math.min(98, Number(target) || 50));
  const roll = Math.floor(hmacFloat(serverSeed, clientSeed, nonce, 0) * 10000) / 100;
  const winChance = cond === 'under' ? tgt : Number((100 - tgt).toFixed(2));
  const won = cond === 'under' ? roll < tgt : roll > tgt;
  const multiplier = Math.floor((98 / winChance) * 100) / 100;
  return {
    roll,
    target: tgt,
    condition: cond,
    winChance,
    won,
    multiplier: won ? multiplier : 0,
    potentialMultiplier: multiplier,
  };
}

// ---------------------------------------------------------------------------
// 5. PLINKO
// ---------------------------------------------------------------------------
const PLINKO_MULTIPLIERS = {
  8: {
    low:    [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
    medium: [13, 3.0, 1.3, 0.7, 0.4, 0.7, 1.3, 3.0, 13],
    high:   [29, 4.0, 1.5, 0.3, 0.2, 0.3, 1.5, 4.0, 29],
  },
  12: {
    low:    [10, 3.0, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3.0, 10],
    medium: [33, 11, 4.0, 2.0, 1.1, 0.6, 0.3, 0.6, 1.1, 2.0, 4.0, 11, 33],
    high:   [170, 24, 8.1, 2.0, 0.7, 0.2, 0.2, 0.2, 0.7, 2.0, 8.1, 24, 170],
  },
  16: {
    low:    [16, 9, 2, 1.4, 1.4, 1.2, 1.1, 1.0, 0.5, 1.0, 1.1, 1.2, 1.4, 1.4, 2, 9, 16],
    medium: [110, 41, 10, 5, 3, 1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3, 5, 10, 41, 110],
    high:   [1000, 130, 26, 9, 4, 2, 0.2, 0.2, 0.2, 0.2, 0.2, 2, 4, 9, 26, 130, 1000],
  },
};

function computePlinkoDrop(serverSeed, clientSeed, nonce, rows, risk) {
  const validRows = [8, 12, 16].includes(Number(rows)) ? Number(rows) : 12;
  const validRisk = ['low', 'medium', 'high'].includes(risk) ? risk : 'medium';
  const path = [];
  let bucketIndex = 0;
  for (let i = 0; i < validRows; i++) {
    const dir = hmacFloat(serverSeed, clientSeed, nonce, i) < 0.5 ? 0 : 1;
    path.push(dir);
    bucketIndex += dir;
  }
  const table = PLINKO_MULTIPLIERS[validRows][validRisk];
  const multiplier = table[bucketIndex];
  return { rows: validRows, risk: validRisk, path, bucketIndex, multiplier, table };
}

// ---------------------------------------------------------------------------
// 6. ROULETTE (European 0..36)
// ---------------------------------------------------------------------------
const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function getRouletteColor(n) {
  if (n === 0) return 'green';
  return ROULETTE_RED.has(n) ? 'red' : 'black';
}

function computeRouletteSpin(serverSeed, clientSeed, nonce, betType, betValue) {
  const number = Math.floor(hmacFloat(serverSeed, clientSeed, nonce, 0) * 37);
  const color = getRouletteColor(number);
  let won = false;
  let multiplier = 0;

  switch (betType) {
    case 'red':
      won = color === 'red';
      multiplier = 2;
      break;
    case 'black':
      won = color === 'black';
      multiplier = 2;
      break;
    case 'even':
      won = number !== 0 && number % 2 === 0;
      multiplier = 2;
      break;
    case 'odd':
      won = number !== 0 && number % 2 === 1;
      multiplier = 2;
      break;
    case 'low':
      won = number >= 1 && number <= 18;
      multiplier = 2;
      break;
    case 'high':
      won = number >= 19 && number <= 36;
      multiplier = 2;
      break;
    case 'dozen1':
      won = number >= 1 && number <= 12;
      multiplier = 3;
      break;
    case 'dozen2':
      won = number >= 13 && number <= 24;
      multiplier = 3;
      break;
    case 'dozen3':
      won = number >= 25 && number <= 36;
      multiplier = 3;
      break;
    case 'straight': {
      const target = Number.parseInt(betValue, 10);
      if (!Number.isInteger(target) || target < 0 || target > 36) {
        throw new Error('numero_roleta_invalido');
      }
      won = number === target;
      multiplier = 36;
      break;
    }
    default:
      throw new Error('tipo_aposta_roleta_invalido');
  }

  return { number, color, betType, betValue: betType === 'straight' ? Number.parseInt(betValue, 10) : null, won, multiplier: won ? multiplier : 0 };
}

function verifyOutcome({ gameType, serverSeed, clientSeed, nonce, params = {} }) {
  const n = Number(nonce);
  switch (gameType) {
    case 'crash':
      return { gameType, crashPoint: computeCrashPoint(serverSeed, clientSeed, n) };
    case 'slots':
      return { gameType, ...computeSlotSpin(serverSeed, clientSeed, n) };
    case 'mines':
      return { gameType, mines: computeMinePositions(serverSeed, clientSeed, n, params.minesCount || 3) };
    case 'dice':
      return { gameType, ...computeDiceRoll(serverSeed, clientSeed, n, params.target || 50, params.condition || 'under') };
    case 'plinko':
      return { gameType, ...computePlinkoDrop(serverSeed, clientSeed, n, params.rows || 12, params.risk || 'medium') };
    case 'roulette':
      return {
        gameType,
        number: Math.floor(hmacFloat(serverSeed, clientSeed, n, 0) * 37),
        color: getRouletteColor(Math.floor(hmacFloat(serverSeed, clientSeed, n, 0) * 37)),
      };
    default:
      throw new Error('jogo_invalido');
  }
}

module.exports = {
  GAME_CATALOG,
  CRASH_GROWTH_RATE,
  SLOT_SYMBOLS,
  SLOT_PAYLINES,
  PLINKO_MULTIPLIERS,
  computeCrashPoint,
  crashMultiplierAt,
  computeSlotSpin,
  computeMinePositions,
  minesMultiplier,
  computeDiceRoll,
  computePlinkoDrop,
  computeRouletteSpin,
  getRouletteColor,
  verifyOutcome,
};
