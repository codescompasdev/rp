// Pretraga adresa (Photon) i ruta (OSRM), oboje nad OpenStreetMap podacima. Ide preko servera: vani se šalju samo
// koordinate i upisani tekst, nikad ko je vozač. Adrese su u env, jer javni servisi ne garantuju dostupnost.
// shortcut: javni serveri, najviše 1 upit u sekundi; za velik broj vozača dići svoj OSRM na VPS-u.
import { fail } from './db.js';

const SEARCH = process.env.NAV_SEARCH_URL || 'https://photon.komoot.io/api/';
const ROUTE = process.env.NAV_ROUTE_URL || 'https://routing.openstreetmap.de/routed-car/route/v1/driving';
const GAP_MS = 1100;
const MAX_WAITING = 10;

let queue = Promise.resolve();
let waiting = 0;
async function ask(url) {
  if (waiting >= MAX_WAITING) throw fail('Previše upita odjednom. Pokušaj ponovo za par sekundi.', 429);
  waiting += 1;
  const turn = queue;
  queue = turn.then(() => new Promise((r) => { setTimeout(r, GAP_MS); }));
  try {
    await turn;
    const res = await fetch(url, { headers: { 'User-Agent': 'fleet-app/1.0' }, signal: AbortSignal.timeout(9000) });
    if (!res.ok && res.status !== 400) throw new Error(`HTTP ${res.status}`); // OSRM na 400 u tijelu kaže zašto
    return await res.json();
  } catch (e) {
    console.error('Navigacija:', e.message);
    throw fail('Pretraga i rute trenutno ne rade. Pokušaj ponovo malo kasnije.', 503);
  } finally { waiting -= 1; }
}

export function placeLabel(p) {
  const street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const name = p.name || street || p.city;
  const rest = [street, p.city || p.county, p.countrycode === 'BA' ? null : p.countrycode].filter((x) => x && x !== name);
  return { name, detail: rest.join(', ') };
}

export async function searchPlaces(text) {
  const q = String(text || '').trim().slice(0, 120);
  if (q.length < 3) throw fail('Upiši bar 3 slova.');
  // okvir: BiH i susjedi; prednost bližem centru BiH
  const r = await ask(`${SEARCH}?${new URLSearchParams({ q, limit: 6, lat: 44.2, lon: 17.9, bbox: '13,41,23,47' })}`);
  return (r.features || []).map((f) => ({ ...placeLabel(f.properties), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] })).filter((x) => x.name);
}

const coords = (p) => {
  const ok = p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  if (!ok) throw fail('Neispravna lokacija.');
  return `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;
};
export async function findRoute(from, to) {
  const r = await ask(`${ROUTE}/${coords(from)};${coords(to)}?overview=full&geometries=geojson`);
  const best = r.routes?.[0];
  if (!best) throw fail('Do tog mjesta nije nađen put. Izaberi mjesto bliže cesti.', 404);
  return { km: Math.round(best.distance / 100) / 10, minutes: Math.round(best.duration / 60), line: best.geometry.coordinates };
}
