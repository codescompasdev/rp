import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { authMiddleware } from '../middleware/auth.js';
import { applyInbound, applyOutbound } from '../services/stockLedger.js';

const router = Router();
const prisma = new PrismaClient();
router.use(authMiddleware);

function parseCategoryPath(pathValue) {
  const [categoryNameRaw, subcategoryNameRaw] = String(pathValue || '').split('/');
  return {
    categoryName: String(categoryNameRaw || '').trim(),
    subcategoryName: String(subcategoryNameRaw || '').trim(),
  };
}

function materialInclude(companyId = null, includeStock = false) {
  return {
    categoryRef: true,
    subcategoryRef: { include: { category: true } },
    ...(includeStock
      ? {
        inventoryStocks: {
          where: companyId ? { companyId } : {},
          orderBy: [{ zone: 'asc' }],
        },
      }
      : {}),
  };
}

async function resolveTaxonomy(tx, payload) {
  const parsed = parseCategoryPath(payload.category);
  const categoryName = String(payload.categoryName || parsed.categoryName || 'Nedefinisano').trim();
  // podkategorije se više ne biraju: materijal pripada tipu (Željezo, Aluminijum...), podkategorija = isti naziv
  const subcategoryName = String(payload.subcategoryName || parsed.subcategoryName || '').trim();

  let category = null;
  if (payload.categoryId) {
    category = await tx.materialCategory.findUnique({ where: { id: payload.categoryId } });
  }
  if (!category) {
    category = await tx.materialCategory.upsert({
      where: { name: categoryName },
      update: {},
      create: { name: categoryName },
    });
  }

  let subcategory = null;
  if (payload.subcategoryId) {
    subcategory = await tx.materialSubcategory.findUnique({ where: { id: payload.subcategoryId } });
    if (subcategory && subcategory.categoryId !== category.id) subcategory = null;
  }
  if (!subcategory && !subcategoryName) {
    subcategory = await tx.materialSubcategory.findFirst({ where: { categoryId: category.id }, orderBy: { name: 'asc' } });
  }
  if (!subcategory) {
    subcategory = await tx.materialSubcategory.upsert({
      where: {
        categoryId_name: {
          categoryId: category.id,
          name: subcategoryName || category.name,
        },
      },
      update: {},
      create: {
        categoryId: category.id,
        name: subcategoryName || category.name,
      },
    });
  }

  return {
    categoryId: category.id,
    subcategoryId: subcategory.id,
    category: `${category.name} / ${subcategory.name}`,
  };
}

router.get('/', async (req, res) => {
  const availableOnly = String(req.query.availableOnly || '').toLowerCase() === 'true';
  const includeStock = String(req.query.includeStock || '').toLowerCase() === 'true';
  const companyId = req.activeCompanyId || req.userCompanyId || null;
  const allMaterials = await prisma.material.findMany({
    where: { archived: false },
    include: materialInclude(companyId, includeStock || availableOnly),
    orderBy: { code: 'asc' },
  });
  if (!availableOnly) {
    return res.json({ data: allMaterials });
  }
  if (!companyId) {
    return res.json({ data: allMaterials });
  }
  const data = allMaterials.filter((material) => {
    const stocks = material.inventoryStocks || [];
    return stocks.some((row) => Number(row.stockKg || 0) > 0);
  });
  return res.json({ data });
});

// ---------- Brisanje uz skidanje stanja ----------
const kgText = (v) => `${Number(v || 0).toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg`;
const isOwner = (req) => ['admin', 'manager', 'owner'].includes(String(req.userRole || '').toLowerCase());

// stanje po materijalu + lokaciji + zoni, sa svih lokacija (i "bez lokacije"); samo ono što nije 0
async function stockOf(db, materialIds) {
  const groups = await db.inventoryStock.groupBy({
    by: ['materialId', 'companyId', 'zone'],
    where: { materialId: { in: materialIds } },
    _sum: { stockKg: true },
  });
  const companies = await db.company.findMany({ select: { id: true, name: true } });
  return groups
    .map((g) => ({
      materialId: g.materialId,
      companyId: g.companyId,
      zone: g.zone,
      kg: Number(g._sum.stockKg || 0),
      location: companies.find((c) => c.id === g.companyId)?.name || 'bez lokacije',
    }))
    .filter((row) => Math.abs(row.kg) >= 0.01);
}

// po lokaciji (zone saberu), za poruku i dnevnik
export function stockLines(stock, nameOf = null) {
  const byKey = new Map();
  for (const row of stock) {
    const key = `${nameOf ? nameOf(row.materialId) : ''}|${row.location}`;
    byKey.set(key, (byKey.get(key) || 0) + row.kg);
  }
  return [...byKey].map(([key, kg]) => {
    const [material, location] = key.split('|');
    return `${material ? `${material} — ` : ''}${location}: ${kgText(kg)}`;
  });
}

// skine sve stanje materijala (knjiži se kao korekcija, vidi se u analizi), pa ga obriše ili arhivira
export async function wipeAndRemoveMaterial(tx, material, stock, req) {
  for (const row of stock.filter((r) => r.materialId === material.id)) {
    const move = row.kg > 0 ? applyOutbound : applyInbound;
    await move(tx, {
      materialId: material.id,
      quantityKg: Math.abs(row.kg),
      unitPrice: 0,
      note: `Brisanje materijala ${material.name}: skinuto ${kgText(row.kg)} (${row.location})`,
      createdBy: req.userId || null,
      companyId: row.companyId,
      zone: row.zone,
      movementType: 'adjustment',
      movementPrefix: 'INV-BRIS',
    });
  }
  const archive = () => tx.material.update({
    where: { id: material.id },
    data: { archived: true, categoryId: null, subcategoryId: null },
  }).then(() => true);
  // materijal sa historijom (tiketi, ugovori, promjene) se ne briše fizički nego arhivira
  const { _count: refs } = await tx.material.findUnique({
    where: { id: material.id },
    select: { _count: { select: { contracts: true, announcements: true, weighTickets: true, lots: true, workOrders: true, salesOrders: true, salesOrderItems: true, inventoryTransactions: true, xrfAnalyses: true, contractItems: true, contractTransactions: true } } },
  });
  if (Object.values(refs).some(Boolean)) return archive();
  await tx.inventoryStock.deleteMany({ where: { materialId: material.id } });
  await tx.material.delete({ where: { id: material.id } });
  return false;
}

function needsConfirm(res, message) {
  return res.status(409).json({ error: message, needsConfirm: true });
}

router.get('/taxonomy/tree', async (_req, res) => {
  const data = await prisma.materialCategory.findMany({
    include: {
      subcategories: {
        orderBy: { name: 'asc' },
      },
    },
    orderBy: { name: 'asc' },
  });
  res.json({ data });
});

router.post('/taxonomy/categories', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'name is required' });
  const data = await prisma.materialCategory.upsert({
    where: { name },
    update: {},
    create: { name },
  });
  res.status(201).json({ data });
});

router.put('/taxonomy/categories/:id', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'name is required' });
  const [data] = await prisma.$transaction([
    prisma.materialCategory.update({
      where: { id: req.params.id },
      data: { name },
    }),
    // podkategorija kroz podupit: Postgres ne dozvoljava JOIN u FROM koji gleda na "m" (greška 42P01)
    prisma.$executeRawUnsafe(
      'UPDATE "Material" m SET "category" = CONCAT($2::text, \' / \', COALESCE((SELECT sc."name" FROM "MaterialSubcategory" sc WHERE sc."id" = m."subcategoryId"), \'Opste\')) WHERE m."categoryId" = $1',
      req.params.id,
      name,
    ),
  ]);
  res.json({ data });
});

// Tip se briše zajedno sa svim svojim materijalima; ako ima materijala, prvo traži potvrdu (?force=1).
router.delete('/taxonomy/categories/:id', async (req, res) => {
  const category = await prisma.materialCategory.findUnique({ where: { id: req.params.id }, select: { id: true, name: true } });
  if (!category) return res.status(404).json({ error: 'Tip nije pronađen.' });
  const inCategory = { OR: [{ categoryId: category.id }, { subcategoryRef: { categoryId: category.id } }] };
  const materials = await prisma.material.findMany({ where: { archived: false, ...inCategory }, select: { id: true, code: true, name: true } });
  const stock = materials.length ? await stockOf(prisma, materials.map((m) => m.id)) : [];
  const nameOf = (id) => materials.find((m) => m.id === id)?.name || '';
  const lines = stockLines(stock, nameOf);
  const force = req.query.force === '1';

  if (materials.length && !force) {
    return needsConfirm(res, [
      `Tip "${category.name}" ima ${materials.length} materijala. Brisanjem tipa brišu se i svi ti materijali.`,
      lines.length ? `Na stanju je:\n${lines.join('\n')}\nAko potvrdiš, sve to se skida sa stanja.` : 'Nijedan nema stanje.',
    ].join('\n\n'));
  }
  if (stock.length && !isOwner(req)) {
    return res.status(403).json({ error: 'Materijale sa stanjem može obrisati samo vlasnik/admin/manager.' });
  }

  await prisma.$transaction(async (tx) => {
    for (const material of materials) await wipeAndRemoveMaterial(tx, material, stock, req);
    // arhivirani materijali ne smiju držati vezu na tip koji se briše
    await tx.material.updateMany({ where: inCategory, data: { categoryId: null, subcategoryId: null } });
    await tx.materialCategory.delete({ where: { id: category.id } });
  }, { timeout: 120000 });

  res.locals.audit = { tip: category.name, obrisaniMaterijali: materials.map((m) => m.name), skinutoSaStanja: lines };
  res.json({ data: { ok: true, name: category.name, materials: materials.length, wiped: lines } });
});

router.post('/taxonomy/subcategories', async (req, res) => {
  const categoryId = String(req.body?.categoryId || '').trim();
  const name = String(req.body?.name || '').trim();
  if (!categoryId || !name) return res.status(400).json({ error: 'categoryId and name are required' });
  const data = await prisma.materialSubcategory.upsert({
    where: {
      categoryId_name: {
        categoryId,
        name,
      },
    },
    update: {},
    create: {
      categoryId,
      name,
    },
  });
  res.status(201).json({ data });
});

router.put('/taxonomy/subcategories/:id', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'name is required' });
  const current = await prisma.materialSubcategory.findUnique({ where: { id: req.params.id } });
  if (!current) return res.status(404).json({ error: 'Subcategory not found' });
  const data = await prisma.materialSubcategory.update({
    where: { id: req.params.id },
    data: { name },
  });
  await prisma.$executeRawUnsafe(
    'UPDATE "Material" m SET "category" = CONCAT(c."name", \' / \', $1) FROM "MaterialCategory" c WHERE m."subcategoryId" = $2 AND m."categoryId" = c."id"',
    name,
    req.params.id,
  );
  res.json({ data });
});

router.delete('/taxonomy/subcategories/:id', async (req, res) => {
  const inUse = await prisma.material.count({ where: { subcategoryId: req.params.id } });
  if (inUse > 0) {
    return res.status(409).json({ error: 'Podkategorija ima materijale. Prvo premjesti ili obriši materijale.' });
  }
  await prisma.materialSubcategory.delete({ where: { id: req.params.id } });
  res.json({ data: { ok: true } });
});

const MAT_CODE = /^MAT-\d+$/i;

function toPrice(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// samo polja materijala koja forma šalje (ne cijeli body)
function materialFields(body) {
  const data = {};
  if (body.name !== undefined) data.name = String(body.name || '').trim();
  if (body.baseUnit !== undefined) data.baseUnit = String(body.baseUnit || 'KG').toUpperCase();
  if (body.buyPrice !== undefined) data.buyPrice = toPrice(body.buyPrice);
  if (body.basePrice !== undefined) data.basePrice = toPrice(body.basePrice);
  if (body.lmeLinked !== undefined) data.lmeLinked = Boolean(body.lmeLinked);
  return data;
}

// Šifru kuca korisnik; ako je prazna, dobije internu MAT-xxx koja se ne prikazuje.
async function resolveCode(tx, rawCode, ownId = null) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) {
    const rows = await tx.material.findMany({ where: { code: { startsWith: 'MAT-' } }, select: { code: true } });
    const last = rows.reduce((max, row) => Math.max(max, MAT_CODE.test(row.code) ? Number(row.code.slice(4)) : 0), 0);
    return `MAT-${String(last + 1).padStart(3, '0')}`;
  }
  const owner = await tx.material.findUnique({ where: { code }, select: { id: true, name: true, archived: true } });
  if (owner && owner.id !== ownId) {
    const error = new Error(`Šifra ${code} je već zauzeta (${owner.name}${owner.archived ? ', obrisan materijal' : ''}).`);
    error.status = 400;
    throw error;
  }
  return code;
}

router.post('/', async (req, res) => {
  const body = req.body || {};
  const fields = materialFields(body);
  if (!fields.name) return res.status(400).json({ error: 'Naziv materijala je obavezan.' });
  if (!body.categoryId && !body.categoryName && !body.category) {
    return res.status(400).json({ error: 'Odaberi tip materijala (npr. Željezo, Aluminijum).' });
  }
  try {
    const data = await prisma.$transaction(async (tx) => {
      const taxonomy = await resolveTaxonomy(tx, body);
      const code = await resolveCode(tx, body.code);
      const created = await tx.material.create({ data: { ...fields, ...taxonomy, code } });
      return tx.material.findUnique({
        where: { id: created.id },
        include: materialInclude(req.activeCompanyId || req.userCompanyId || null, true),
      });
    });
    return res.status(201).json({ data });
  } catch (error) {
    return res.status(error.status || 400).json({ error: String(error?.message || 'Dodavanje materijala nije uspjelo.') });
  }
});

router.get('/:code', async (req, res) => {
  const companyId = req.activeCompanyId || req.userCompanyId || null;
  const data = await prisma.material.findUnique({
    where: { code: req.params.code },
    include: materialInclude(companyId, true),
  });
  if (!data) return res.status(404).json({ error: 'Not found' });
  res.json({ data });
});

router.put('/:code', async (req, res) => {
  const body = req.body || {};
  const current = await prisma.material.findUnique({ where: { code: req.params.code }, select: { id: true } });
  if (!current) return res.status(404).json({ error: 'Materijal nije pronađen.' });
  const fields = materialFields(body);
  if (fields.name === '') return res.status(400).json({ error: 'Naziv materijala je obavezan.' });
  try {
    const data = await prisma.$transaction(async (tx) => {
      const taxonomy = body.categoryId || body.categoryName || body.category ? await resolveTaxonomy(tx, body) : {};
      const code = body.code !== undefined ? await resolveCode(tx, body.code, current.id) : undefined;
      await tx.material.update({
        where: { id: current.id },
        data: { ...fields, ...taxonomy, ...(code ? { code } : {}) },
      });
      return tx.material.findUnique({
        where: { id: current.id },
        include: materialInclude(req.activeCompanyId || req.userCompanyId || null, true),
      });
    });
    return res.json({ data });
  } catch (error) {
    return res.status(error.status || 400).json({ error: String(error?.message || 'Izmjena materijala nije uspjela.') });
  }
});

// Materijal sa stanjem prvo traži potvrdu; uz ?force=1 stanje se skida sa svih lokacija pa se materijal briše.
router.delete('/:code', async (req, res) => {
  const material = await prisma.material.findUnique({
    where: { code: req.params.code },
    select: { id: true, code: true, name: true },
  });
  if (!material) return res.status(404).json({ error: 'Materijal nije pronađen.' });

  const stock = await stockOf(prisma, [material.id]);
  const lines = stockLines(stock);
  if (stock.length && req.query.force !== '1') {
    return needsConfirm(res, `Materijal "${material.name}" ima stanje:\n${lines.join('\n')}\n\nAko potvrdiš, to stanje se skida i materijal se briše.`);
  }
  if (stock.length && !isOwner(req)) {
    return res.status(403).json({ error: 'Materijal sa stanjem može obrisati samo vlasnik/admin/manager.' });
  }

  const archived = await prisma.$transaction((tx) => wipeAndRemoveMaterial(tx, material, stock, req), { timeout: 60000 });
  res.locals.audit = { materijal: material.name, sifra: material.code, skinutoSaStanja: lines, arhiviran: archived };
  return res.json({ data: { ok: true, archived, code: material.code, name: material.name, wiped: lines } });
});

export default router;
