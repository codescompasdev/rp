import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// automatski/česti pozivi koji nisu radnja korisnika
const SKIP = [/^\/gate\/scale\/ingest$/, /^\/auth\/refresh$/, /^\/notifications\//, /^\/tracking\/location$/, /^\/public\//, /^\/flota\/(ingest|devices|uploads)/];
const SECRET_KEY = /pass|token|secret|^pin/i;
const MAX_PAYLOAD_CHARS = 20000;

// [metod, putanja ispod /api/v1, čitljiv opis]
const ACTIONS = [
  ['POST', '/auth/login', 'Prijava (email)'],
  ['POST', '/auth/pin-login', 'Prijava (PIN)'],
  ['POST', '/auth/logout', 'Odjava'],
  ['POST', '/auth/register', 'Registracija'],
  ['POST', '/auth/users', 'Novi korisnik'],
  ['PUT', '/auth/users/:id', 'Izmjena korisnika'],
  ['DELETE', '/auth/users/:id', 'Brisanje korisnika'],
  ['PUT', '/gate/scale/config', 'Podešavanje vage'],
  ['POST', '/gate/announcements', 'Nova najava prijema'],
  ['PUT', '/gate/announcements/:id', 'Izmjena najave prijema'],
  ['POST', '/gate/tickets', 'Novo vaganje'],
  ['PUT', '/gate/tickets/:id', 'Izmjena vaganja'],
  ['POST', '/gate/tickets/:id/cancel', 'Otkazivanje vaganja'],
  ['POST', '/gate/tickets/:id/void', 'Storno vaganja'],
  ['POST', '/gate/tickets/:id/first-weigh', 'Prvo mjerenje'],
  ['POST', '/gate/tickets/:id/inspection', 'Kontrola robe'],
  ['POST', '/gate/tickets/:id/second-weigh', 'Drugo mjerenje'],
  ['POST', '/gate/tickets/:id/close', 'Zatvaranje vaganja'],
  ['POST', '/gate/walk-in/batch', 'Direktni otkup'],
  ['POST', '/gate/walk-in', 'Direktni otkup (stavka)'],
  ['POST', '/gate/walk-in/void-group', 'Storno direktnog otkupa'],
  ['POST', '/gate/retail-sale/batch', 'Prodaja na malo'],
  ['POST', '/gate/retail-sale/void-group', 'Storno prodaje na malo'],
  ['POST', '/sourcing/suppliers', 'Novi dobavljač'],
  ['PUT', '/sourcing/suppliers/:id', 'Izmjena dobavljača'],
  ['DELETE', '/sourcing/suppliers/:id', 'Brisanje dobavljača'],
  ['POST', '/sourcing/customers', 'Novi kupac'],
  ['PUT', '/sourcing/customers/:id', 'Izmjena kupca'],
  ['POST', '/sourcing/contracts', 'Nova narudžba'],
  ['PUT', '/sourcing/contracts/:id', 'Izmjena narudžbe'],
  ['DELETE', '/sourcing/contracts/:id', 'Brisanje narudžbe'],
  ['POST', '/sourcing/contracts/:id/transactions', 'Knjiženje po narudžbi'],
  ['POST', '/sourcing/contracts/:id/transactions/:txId/storno', 'Storno knjiženja po narudžbi'],
  ['PUT', '/sourcing/pricing/:code', 'Izmjena cijene'],
  ['POST', '/materials', 'Novi materijal'],
  ['PUT', '/materials/:code', 'Izmjena materijala'],
  ['DELETE', '/materials/:code', 'Brisanje materijala'],
  ['POST', '/materials/taxonomy/categories', 'Novi tip materijala'],
  ['PUT', '/materials/taxonomy/categories/:id', 'Preimenovanje tipa materijala'],
  ['DELETE', '/materials/taxonomy/categories/:id', 'Brisanje tipa materijala'],
  ['POST', '/materials/taxonomy/subcategories', 'Nova podkategorija'],
  ['PUT', '/materials/taxonomy/subcategories/:id', 'Izmjena podkategorije'],
  ['DELETE', '/materials/taxonomy/subcategories/:id', 'Brisanje podkategorije'],
  ['POST', '/inventory/transactions/purchase', 'Knjiženje nabavke'],
  ['POST', '/inventory/transactions/sale', 'Knjiženje prodaje'],
  ['POST', '/inventory/conversions', 'Prevođenje materijala'],
  ['POST', '/inventory/sorting', 'Sortiranje'],
  ['POST', '/warehouse/movements', 'Kretanje robe'],
  ['POST', '/warehouse/inventory-check', 'Inventura'],
  ['POST', '/sales/orders', 'Novi prodajni nalog'],
  ['PUT', '/sales/orders/:id', 'Izmjena prodajnog naloga'],
  ['POST', '/yard/xrf', 'XRF analiza'],
  ['POST', '/documents', 'Novi dokument'],
  ['DELETE', '/documents/:id', 'Brisanje dokumenta'],
  ['POST', '/flota/shifts/start', 'Vozni park: početak smjene'],
  ['POST', '/flota/shifts/:id/end', 'Vozni park: kraj smjene'],
  ['POST', '/flota/fuel', 'Vozni park: sipanje goriva'],
  ['POST', '/flota/defects', 'Vozni park: prijava kvara'],
  ['POST', '/flota/orders', 'Vozni park: novi nalog'],
  ['POST', '/flota/orders/:id/close', 'Vozni park: završen nalog'],
  ['POST', '/flota/purchases', 'Vozni park: nova nabavka'],
  ['POST', '/flota/purchases/:id/arrive', 'Vozni park: primljen dio'],
  ['POST', '/flota/documents', 'Vozni park: dokument'],
  ['POST', '/flota/vehicles', 'Vozni park: novo vozilo'],
  ['PATCH', '/flota/vehicles/:id', 'Vozni park: izmjena vozila'],
  ['POST', '/flota/drivers', 'Vozni park: novi vozač'],
  ['PATCH', '/flota/drivers/:id', 'Vozni park: izmjena vozača'],
  ['PATCH', '/flota/settings', 'Vozni park: podešavanja'],
  ['POST', '/tracking/shift/start', 'Početak smjene'],
  ['POST', '/tracking/shift/end', 'Kraj smjene'],
].map(([method, path, label]) => ({ method, label, re: new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`) }));

// izmjena: učitaj zapis prije promjene da se u dnevniku vidi "staro → novo"
const BEFORE = [
  [/^\/gate\/tickets\/([^/]+)$/, (id) => prisma.weighTicket.findUnique({ where: { id } })],
  [/^\/gate\/announcements\/([^/]+)$/, (id) => prisma.announcement.findUnique({ where: { id } })],
  [/^\/sourcing\/suppliers\/([^/]+)$/, (id) => prisma.supplier.findUnique({ where: { id } })],
  [/^\/sourcing\/customers\/([^/]+)$/, (id) => prisma.customer.findUnique({ where: { id } })],
  [/^\/sourcing\/contracts\/([^/]+)$/, (id) => prisma.contract.findUnique({ where: { id } })],
  [/^\/materials\/([^/]+)$/, (code) => prisma.material.findUnique({ where: { code: decodeURIComponent(code) } })],
  [/^\/auth\/users\/([^/]+)$/, (id) => prisma.user.findUnique({ where: { id }, select: { name: true, email: true, role: true, companyId: true } })],
];

async function loadBefore(method, path) {
  if (method !== 'PUT' && method !== 'PATCH') return null;
  const hit = BEFORE.find(([re]) => re.test(path));
  return hit ? hit[1](path.match(hit[0])[1]).catch(() => null) : null;
}

const VERB = { POST: 'Unos', PUT: 'Izmjena', PATCH: 'Izmjena', DELETE: 'Brisanje' };

export function actionLabel(method, path) {
  return ACTIONS.find((a) => a.method === method && a.re.test(path))?.label || `${VERB[method] || method} ${path}`;
}

export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? '***' : redact(v)]));
}

function pickKeys(record, keys) {
  return Object.fromEntries(keys.filter((key) => key in record).map((key) => [key, record[key]]));
}

export function payloadOf(body) {
  if (!body || typeof body !== 'object' || !Object.keys(body).length) return undefined;
  // Decimal/Date iz baze → obične vrijednosti prije maskiranja (inače bi se raspali u polja objekta)
  const clean = redact(JSON.parse(JSON.stringify(body)));
  const text = JSON.stringify(clean);
  return text.length > MAX_PAYLOAD_CHARS ? { skraceno: text.slice(0, MAX_PAYLOAD_CHARS) } : clean;
}

function entityOf(body, path) {
  const data = body?.data ?? body?.user;
  const one = Array.isArray(data) ? data[0] : data;
  const ref = one?.displaySlipNo || one?.code || one?.voidedTickets?.[0]?.code || one?.name || one?.id;
  return ref ? String(ref) : path.split('/').find((part) => /^c[a-z0-9]{20,}$/.test(part)) || null;
}

export async function auditLog(req, res, next) {
  const path = req.originalUrl.split('?')[0].replace(/^\/api\/v1/, '').replace(/\/$/, '');
  if (!MUTATING.has(req.method) || SKIP.some((re) => re.test(path))) return next();
  const before = await loadBefore(req.method, path);

  const sendJson = res.json.bind(res);
  res.json = (body) => {
    res.locals.auditBody = body;
    return sendJson(body);
  };

  res.on('finish', () => {
    const body = res.locals.auditBody;
    if (body?.needsConfirm) return; // samo pitanje "jesi siguran", ništa nije urađeno
    const loginUser = body?.user; // prijava: korisnik je u odgovoru, ne u req
    prisma.auditLog.create({
      data: {
        userId: req.userId || loginUser?.id || null,
        userName: req.userName || loginUser?.name || null,
        companyId: req.activeCompanyId || req.userCompanyId || loginUser?.companyId || null,
        method: req.method,
        path,
        action: actionLabel(req.method, path),
        entity: res.statusCode < 400 ? entityOf(body, path) : entityOf(null, path),
        status: res.statusCode,
        error: res.statusCode >= 400 ? String(body?.error || '').slice(0, 500) || null : null,
        // res.locals.audit: ruta dopiše šta je stvarno urađeno (npr. koliko je skinuto sa stanja)
        payload: payloadOf({
          ...req.body,
          ...res.locals.audit,
          ...(before ? { _prije: pickKeys(before, Object.keys(req.body || {})) } : {}),
          _uredjaj: String(req.headers['user-agent'] || '').slice(0, 300) || undefined,
        }),
        ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim() || null,
      },
    }).catch((error) => console.error('Audit log write failed:', error.message));
  });
  next();
}
