'use strict';

const config = require('../config');

/**
 * Official XPlay Orbia Credit Bonus Packages.
 * 1 Crédito = R$ 1,00 (BRL) / € 1,00 (EUR).
 * Rollover calibrado para manter EV positivo da casa (~4.5% edge nos slots).
 */
const CREDIT_PACKAGES = [
  {
    id: 'pkg_10',
    title: 'Iniciante',
    paidCents: 1000,      // 10
    bonusCents: 1000,     // +10 bonus
    totalCents: 2000,     // = 20 total (2×)
    multiplier: '2×',
    badge: 'Dobro na 1ª Recarga',
    popular: false,
    vip: false,
    rolloverMultiplier: 25,
  },
  {
    id: 'pkg_50',
    title: 'Clássico',
    paidCents: 5000,      // 50
    bonusCents: 10000,    // +100 bonus
    totalCents: 15000,    // = 150 total (3×)
    multiplier: '3×',
    badge: 'Triplo Bônus',
    popular: false,
    vip: false,
    rolloverMultiplier: 30,
  },
  {
    id: 'pkg_100',
    title: 'Ouro',
    paidCents: 10000,     // 100
    bonusCents: 20000,    // +200 bonus
    totalCents: 30000,    // = 300 total (3×)
    multiplier: '3×',
    badge: 'Mais Popular',
    popular: true,
    vip: false,
    rolloverMultiplier: 30,
  },
  {
    id: 'pkg_500',
    title: 'VIP Fim de Ano',
    paidCents: 50000,     // 500
    bonusCents: 150000,   // +1.500 bonus
    totalCents: 200000,   // = 2.000 total (4×)
    multiplier: '4×',
    badge: 'VIP Fim de Ano',
    popular: false,
    vip: true,
    rolloverMultiplier: 35,
  },
];

const PACKAGE_MAP = new Map(CREDIT_PACKAGES.map((p) => [p.id, p]));

function getPackageById(id) {
  if (!id) return null;
  return PACKAGE_MAP.get(String(id).trim()) || null;
}

function listPackages(currency = 'BRL') {
  const curr = config.normalizeCurrency(currency, 'BRL');
  const meta = config.CURRENCY_CONFIG[curr];
  return CREDIT_PACKAGES.map((p) => ({
    id: p.id,
    title: p.title,
    currency: curr,
    symbol: meta.symbol,
    paid: config.centsToUnits(p.paidCents),
    bonus: config.centsToUnits(p.bonusCents),
    total: config.centsToUnits(p.totalCents),
    paidCents: p.paidCents,
    bonusCents: p.bonusCents,
    totalCents: p.totalCents,
    multiplier: p.multiplier,
    badge: p.badge,
    popular: p.popular,
    vip: p.vip,
    rolloverMultiplier: p.rolloverMultiplier,
    rolloverTarget: config.centsToUnits(p.bonusCents * p.rolloverMultiplier),
  }));
}

module.exports = {
  CREDIT_PACKAGES,
  getPackageById,
  listPackages,
};
