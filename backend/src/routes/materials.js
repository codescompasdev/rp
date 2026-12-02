import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { authMiddleware } from '../middleware/auth.js';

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
  const data = await prisma.materialCategory.update({
    where: { id: req.params.id },
    data: { name },
  });
  await prisma.$executeRawUnsafe(
    'UPDATE "Material" m SET "category" = CONCAT(c."name", \' / \', COALESCE(sc."name", \'Opste\')) FROM "MaterialCategory" c LEFT JOIN "MaterialSubcategory" sc ON sc."id" = m."subcategoryId" WHERE m."categoryId" = c."id" AND c."id" = $1',
    req.params.id,
  );
  res.json({ data });
});

router.delete('/taxonomy/categories/:id', async (req, res) => {
  const inUse = await prisma.material.count({
    where: { archived: false, OR: [{ categoryId: req.params.id }, { subcategoryRef: { categoryId: req.params.id } }] },
  });
  if (inUse > 0) {
    return res.status(409).json({ error: `Tip ima ${inUse} materijala. Prvo ih premjesti u drugi tip ili obriši.` });
  }
  await prisma.materialCategory.delete({ where: { id: req.params.id } });
  res.json({ data: { ok: true } });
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

router.delete('/:code', async (req, res) => {
  const material = await prisma.material.findUnique({
    where: { code: req.params.code },
    select: { id: true, code: true },
  });
  if (!material) return res.status(404).json({ error: 'Materijal nije pronađen.' });

  const [stockByLocation, txnCount] = await Promise.all([
    prisma.inventoryStock.groupBy({
      by: ['companyId'],
      where: { materialId: material.id },
      _sum: { stockKg: true },
    }),
    prisma.inventoryTransaction.count({ where: { materialId: material.id } }),
  ]);
  const withStock = stockByLocation.filter((row) => Math.abs(Number(row._sum.stockKg || 0)) > 0.01);

  if (withStock.length) {
    const companies = await prisma.company.findMany({ select: { id: true, name: true } });
    const nameOf = (id) => companies.find((c) => c.id === id)?.name || 'bez lokacije';
    const kg = (v) => Number(v || 0).toLocaleString('de-DE', { maximumFractionDigits: 2 });
    const parts = withStock.map((row) => `${nameOf(row.companyId)}: ${kg(row._sum.stockKg)} kg`).join(', ');
    return res.status(409).json({
      error: `Materijal još ima stanje (${parts}). Prvo skini stanje na 0 na tim lokacijama, pa obriši.`,
    });
  }

  // Materijal sa historijom (tiketi, ugovori, promjene) se ne briše fizički nego arhivira.
  const archive = async () => {
    await prisma.material.update({
      where: { id: material.id },
      data: { archived: true, categoryId: null, subcategoryId: null },
    });
    return res.json({ data: { ok: true, archived: true } });
  };

  if (txnCount > 0) return archive();

  try {
    await prisma.inventoryStock.deleteMany({ where: { materialId: material.id } });
    await prisma.material.delete({
      where: { id: material.id },
    });
    return res.json({ data: { ok: true, archived: false } });
  } catch {
    return archive();
  }
});

export default router;
