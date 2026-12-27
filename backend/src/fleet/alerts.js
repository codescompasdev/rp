import { createNotification } from '../services/notificationService.js';
import { many, one } from './db.js';

export const RULES = ['dokument', 'servis', 'gume', 'nabavka', 'dio_min', 'kvar', 'signal', 'gorivo', 'brzina'];
/** Rok čiji uzrok nestane sam zatvara upozorenje; ova su događaji i zatvara ih čovjek. */
export const EVENT_KINDS = ['brzina', 'lazna_lokacija', 'brojcanik', 'bez_smjene', 'dio_stigao'];

function notify(a) {
  // odvojeno od transakcije: greška u slanju ne smije poništiti unos
  for (const targetRole of ['admin', 'manager', 'fleet']) {
    createNotification({ type: `fleet_${a.kind}`, title: a.title, message: a.message, targetRole, payload: { fleetAlertId: a.id } })
      .catch((e) => console.error('Fleet obavještenje:', e.message));
  }
}

/** Jedno otvoreno upozorenje po ključu. once: ne diži ponovo ni kad ga je čovjek zatvorio. */
export async function raise(c, { kind, title, message, key, severity = 'upozorenje', vehicle_id = null, driver_id = null, shift_id = null, once = false }) {
  if (await one('SELECT 1 FROM fleet.settings WHERE $1 = ANY(rules_off)', [kind], c)) return null;
  if (once && await one('SELECT 1 FROM fleet.alerts WHERE dedupe_key = $1', [key], c)) return null;
  const row = await one(
    `INSERT INTO fleet.alerts (kind, severity, vehicle_id, driver_id, shift_id, message, dedupe_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (dedupe_key) WHERE resolved_at IS NULL DO NOTHING RETURNING id`,
    [kind, severity, vehicle_id, driver_id, shift_id, `${title}: ${message}`, key], c);
  if (row && severity !== 'info') notify({ id: row.id, kind, title, message });
  return row;
}
export const resolve = (c, key, by = 'sistem') =>
  one('UPDATE fleet.alerts SET resolved_at = now(), resolved_by = $2 WHERE dedupe_key = $1 AND resolved_at IS NULL RETURNING id', [key, by], c);

const num = (n) => Number(n).toLocaleString('de-DE');
const dan = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;
/** 30, 14, 7 i 1 dan prije isteka: svaki prag je novo obavještenje. */
export function docStage(daysLeft, warnDays = 30) {
  if (daysLeft < 0) return 'isteklo';
  return [1, 7, 14, warnDays].filter((d, i, a) => d <= warnDays && a.indexOf(d) === i).find((d) => daysLeft <= d) ?? null;
}

/** Uporedi šta TREBA biti otvoreno sa onim što jeste: novo otvori, nestalo zatvori. */
export async function refreshDeadlines(c) {
  const want = [];
  const docs = await many(`SELECT d.*, v.make, v.name AS vname, v.plate, dr.full_name FROM fleet.v_document_status d
    LEFT JOIN fleet.vehicles v ON v.id = d.vehicle_id LEFT JOIN fleet.drivers dr ON dr.id = d.driver_id
    WHERE d.days_left <= d.warn_days AND v.archived_at IS NULL AND dr.archived_at IS NULL`, [], c);
  for (const d of docs) {
    const stage = docStage(d.days_left, d.warn_days);
    if (stage === null) continue;
    want.push({ kind: 'dokument', key: `dokument:${d.id}:${stage}`, vehicle_id: d.vehicle_id, driver_id: d.driver_id,
      severity: d.days_left <= 7 ? 'hitno' : 'upozorenje',
      title: d.days_left < 0 ? `${d.kind}, rok je prošao` : d.days_left === 0 ? `${d.kind} ističe danas` : `${d.kind} ističe za ${dan(d.days_left)}`,
      message: d.full_name || `${d.vname} ${d.plate}` });
  }
  const plans = await many(`SELECT s.*, v.name AS vname, v.plate FROM fleet.v_service_status s JOIN fleet.vehicles v ON v.id = s.vehicle_id
    WHERE s.status <> 'u_redu' AND v.archived_at IS NULL`, [], c);
  for (const s of plans) {
    const late = s.status === 'kasni';
    const byKm = s.km_left !== null && (late ? s.km_left <= 0 : s.km_left <= s.warn_km);
    const left = byKm ? `${num(Math.abs(Math.round(s.km_left)))} km` : dan(Math.abs(s.days_left));
    want.push({ kind: 'servis', key: `servis:${s.plan_id}:${s.status}`, vehicle_id: s.vehicle_id, severity: late ? 'hitno' : 'upozorenje',
      title: late ? `${s.name} kasni ${left}` : `${s.name} za ${left}`, message: `${s.vname} ${s.plate}` });
  }
  const tyres = await many(`SELECT t.vehicle_id, min(t.tread_mm) AS mm, v.name AS vname, v.plate FROM fleet.tyres t JOIN fleet.vehicles v ON v.id = t.vehicle_id
    WHERE t.status = 'na_vozilu' AND t.tread_mm < (SELECT tyre_warn_mm FROM fleet.settings) AND v.archived_at IS NULL GROUP BY 1,3,4`, [], c);
  for (const t of tyres) want.push({ kind: 'gume', key: `gume:${t.vehicle_id}`, vehicle_id: t.vehicle_id, title: 'Gume pred zamjenu', message: `${t.vname} ${t.plate}, najtanja ${num(t.mm)} mm` });
  const late = await many(`SELECT p.id, p.code, p.name, fleet.today() - p.expected_on AS days, pa.name AS partner FROM fleet.purchases p
    LEFT JOIN fleet.partners pa ON pa.id = p.partner_id WHERE p.status = 'naruceno' AND p.expected_on < fleet.today()`, [], c);
  for (const p of late) want.push({ kind: 'nabavka', key: `nabavka:${p.id}`, title: `${p.name} kasni ${dan(p.days)}`, message: `${p.partner}, nabavka ${p.code}` });
  const low = await many('SELECT id, name, available, min_qty, unit FROM fleet.v_part_stock WHERE min_qty > 0 AND available < min_qty', [], c);
  for (const p of low) want.push({ kind: 'dio_min', key: `dio:${p.id}`, title: `${p.name} pri kraju`, message: `Ostalo ${num(p.available)} ${p.unit}, minimum je ${num(p.min_qty)} ${p.unit}` });

  const keys = want.map((w) => w.key);
  await c.query(`UPDATE fleet.alerts SET resolved_at = now(), resolved_by = 'sistem'
    WHERE resolved_at IS NULL AND kind IN ('dokument','servis','gume','nabavka','dio_min') AND NOT (dedupe_key = ANY($1))`, [keys]);
  for (const w of want) await raise(c, w);
}
