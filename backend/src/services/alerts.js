import { createNotification } from './notificationService.js';

/** Upozorenja vlasniku (zvono + push na telefon). Pragove mijenja vlasnik na stranici Upozorenja. */
export const ALERT_RULES_KEY = 'alert-rules';
export const DEFAULT_ALERT_RULES = {
  payoutKm: 2000, // isplata otkupa veća od ovoga
  priceDeviationPct: 20, // cijena odstupa od cjenovnika više od ovoga (%)
  tareDeviationKg: 300, // tara kamiona odstupa od uobičajene više od ovoga
  storno: true, // svako storno dokumenta
  noStock: true, // pokušan izlaz/storno bez dovoljno stanja
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const kg = (v) => `${Math.round(num(v)).toLocaleString('de-DE')} kg`;
const km = (v) => `${num(v).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KM`;
const price = (v) => num(v).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** Samo poznata pravila, brojevi ≥ 0 (0 = isključeno). */
export function cleanAlertRules(input) {
  const out = { ...DEFAULT_ALERT_RULES };
  for (const key of ['payoutKm', 'priceDeviationPct', 'tareDeviationKg']) {
    if (input?.[key] !== undefined) out[key] = Math.max(0, num(input[key]));
  }
  for (const key of ['storno', 'noStock']) {
    if (input?.[key] !== undefined) out[key] = Boolean(input[key]);
  }
  return out;
}

function priceAlert(line, rules, where) {
  const list = num(line.listPrice);
  const actual = num(line.price);
  if (!rules.priceDeviationPct || list <= 0 || actual <= 0) return null;
  const pct = ((actual - list) / list) * 100;
  if (Math.abs(pct) <= rules.priceDeviationPct) return null;
  return {
    type: 'price',
    title: 'Cijena odstupa od cjenovnika',
    message: `${line.material}: ${price(actual)} KM/kg umjesto ${price(list)} (${pct > 0 ? '+' : ''}${Math.round(pct)}%) · ${where}`,
  };
}

/** Koja upozorenja proizvodi događaj (bez slanja; testira se). */
export function evaluateAlerts(event, rules = DEFAULT_ALERT_RULES) {
  const alerts = [];
  if (event.kind === 'payout') {
    const where = `otkup ${event.code}, ${event.seller || 'nepoznat prodavac'}`;
    if (rules.payoutKm > 0 && num(event.totalKm) > rules.payoutKm) {
      alerts.push({ type: 'payout', title: 'Velika isplata otkupa', message: `${km(event.totalKm)} isplaćeno: ${where}${event.user ? ` (unio ${event.user})` : ''}` });
    }
    for (const line of event.lines || []) {
      const a = priceAlert(line, rules, where);
      if (a) alerts.push(a);
    }
  }
  if (event.kind === 'close') {
    const usual = num(event.usualTare);
    if (rules.tareDeviationKg > 0 && usual > 0 && num(event.tare) > 0 && Math.abs(num(event.tare) - usual) > rules.tareDeviationKg) {
      alerts.push({ type: 'tare', title: 'Neuobičajena tara kamiona', message: `${event.plate}: tara ${kg(event.tare)}, inače oko ${kg(usual)} · vaganje ${event.code}` });
    }
    const a = priceAlert(event, rules, `vaganje ${event.code}`);
    if (a) alerts.push(a);
  }
  if (event.kind === 'storno' && rules.storno) {
    alerts.push({ type: 'storno', title: 'Storno dokumenta', message: `${event.code}${event.partner ? ` · ${event.partner}` : ''}${num(event.totalKm) ? ` · ${km(event.totalKm)}` : ''}${event.user ? ` · stornirao ${event.user}` : ''}` });
  }
  if (event.kind === 'no_stock' && rules.noStock) {
    alerts.push({ type: 'no_stock', title: 'Izlaz bez dovoljno stanja', message: `${event.what}: traženo ${kg(event.requestedKg)}, na stanju ${kg(event.availableKg)}${event.user ? ` · ${event.user}` : ''}` });
  }
  return alerts;
}

export async function loadAlertRules(prisma) {
  // bez tabele (prije prisma db push) važe zadana pravila
  const row = await prisma.appSetting.findUnique({ where: { key: ALERT_RULES_KEY } }).catch(() => null);
  return cleanAlertRules(row?.value || {});
}

/** Pošalji upozorenja vlasniku; greška u slanju nikad ne ruši radnju koja ga je pokrenula. */
export async function sendOwnerAlerts(prisma, event, companyId = null) {
  try {
    const rules = await loadAlertRules(prisma);
    for (const alert of evaluateAlerts(event, rules)) {
      await createNotification({
        type: `alert_${alert.type}`,
        title: alert.title,
        message: alert.message,
        companyId,
        targetRole: 'admin',
        payload: { alert: alert.type, code: event.code || null },
      });
    }
  } catch (error) {
    console.error('Owner alert failed', error);
  }
}
