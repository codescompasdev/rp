import pg from 'pg';

// numeric, bigint i float dolaze kao tekst; date ostaje 'YYYY-MM-DD' (bez pomaka zone)
const types = {
  getTypeParser(oid, format) {
    if (oid === 1700 || oid === 20) return (v) => (v === null ? null : Number(v));
    if (oid === 1082) return (v) => v;
    return pg.types.getTypeParser(oid, format);
  },
};

let pool;
export function getPool() {
  if (!pool) {
    // fleet živi u istoj bazi kao ERP, u svojoj šemi; FLEET_DATABASE_URL samo ako je ikad odvojiš
    const url = new URL(process.env.FLEET_DATABASE_URL || process.env.DATABASE_URL);
    ['schema', 'connection_limit', 'pool_timeout', 'pgbouncer'].forEach((k) => url.searchParams.delete(k)); // Prisma parametri
    pool = new pg.Pool({ connectionString: url.toString(), max: 10, types, connectionTimeoutMillis: 5000 });
    pool.on('error', (e) => console.error('Fleet baza:', e.message));
  }
  return pool;
}

export const many = async (text, params, c = getPool()) => (await c.query(text, params)).rows;
export const one = async (text, params, c = getPool()) => (await c.query(text, params)).rows[0] || null;

export async function tx(fn) {
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Nazivi kolona su uvijek konstante iz koda (pick), nikad iz zahtjeva. */
export async function insert(c, table, data) {
  const keys = Object.keys(data);
  return one(`INSERT INTO fleet.${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, Object.values(data), c);
}
export async function update(c, table, id, data) {
  const keys = Object.keys(data);
  if (!keys.length) return one(`SELECT * FROM fleet.${table} WHERE id = $1`, [id], c);
  return one(`UPDATE fleet.${table} SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...Object.values(data)], c);
}
export function pick(body, fields) {
  return Object.fromEntries(fields.filter((f) => body?.[f] !== undefined).map((f) => {
    const v = body[f];
    return [f, typeof v === 'string' ? (v.trim() || null) : v];
  }));
}

export function fail(message, status = 400, extra) {
  return Object.assign(new Error(message), { status, expose: true, extra });
}

const CONSTRAINT = {
  vehicles_plate_active: 'Vozilo sa tim tablicama već postoji.',
  vehicles_vin_check: 'Broj šasije mora imati tačno 17 znakova.',
  vehicles_plate_check: 'Upiši registarske tablice.',
  service_plans_name: 'Taj servis već postoji u planu ovog vozila.',
  service_plans_check: 'Upiši interval u kilometrima ili mjesecima.',
  tyres_position: 'Na tom mjestu već stoji guma. Prvo je skini.',
  shifts_check2: 'Krajnja kilometraža ne može biti manja od početne.',
  purchases_check: 'Izaberi od koga se naručuje.',
};
export function errorResponse(e) {
  if (e.expose) return [e.status, { error: e.message, ...e.extra }];
  const code = String(e.code || '');
  if (CONSTRAINT[e.constraint]) return [code === '23505' ? 409 : 400, { error: CONSTRAINT[e.constraint] }];
  if (code === '23505') return [409, { error: 'Takav unos već postoji.' }];
  if (code === '23502') return [400, { error: 'Popuni obavezna polja.' }];
  if (code === '23503') return [400, { error: 'Izabrani zapis ne postoji.' }];
  if (/^2[23]/.test(code)) return [400, { error: 'Neispravan unos. Provjeri brojeve i datume.' }];
  if (code === '42P01' || code === '3F000') return [503, { error: 'Vozni park još nije instaliran na serveru (npm run fleet:migrate).' }];
  return [500, { error: 'Greška na serveru. Pokušaj ponovo.' }];
}
