import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { authMiddleware, requireLocation } from '../middleware/auth.js';
import { applyConversion, applyInbound, applyOutbound, applySortingSplit } from '../services/stockLedger.js';

const router = Router();
const prisma = new PrismaClient();
router.use(authMiddleware);

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseCategoryPath(pathValue) {
  const [categoryNameRaw, subcategoryNameRaw] = String(pathValue || '').split('/');
  return {
    categoryName: String(categoryNameRaw || '').trim() || 'Nedefinisano',
    subcategoryName: String(subcategoryNameRaw || '').trim() || 'Opste',
  };
}

router.get('/materials', async (req, res) => {
  const data = await prisma.material.findMany({
    where: { archived: false },
    include: {
      categoryRef: true,
      subcategoryRef: { include: { category: true } },
    },
    orderBy: { code: 'asc' },
  });
  res.json({ data });
});

router.post('/materials', async (req, res) => {
  const data = await prisma.material.create({
    data: req.body,
  });
  res.status(201).json({ data });
});

router.get('/suppliers', async (req, res) => {
  const data = await prisma.supplier.findMany({
    where: { active: true },
    orderBy: { code: 'asc' },
  });
  res.json({ data });
});

router.post('/suppliers', async (req, res) => {
  const code = `S-${String(await prisma.supplier.count() + 1001)}`;
  const data = await prisma.supplier.create({
    data: { ...req.body, code },
  });
  res.status(201).json({ data });
});

router.post('/transactions/purchase', requireLocation, async (req, res) => {
  const {
    materialId,
    quantity,
    unitPrice,
    note,
    zone = 'DEFAULT',
  } = req.body || {};
  if (!materialId) {
    return res.status(400).json({ error: 'materialId is required' });
  }

  const qty = toNumber(quantity, 0);
  const price = toNumber(unitPrice, 0);
  const companyId = req.activeCompanyId || req.userCompanyId || null;

  const data = await prisma.$transaction(async (tx) => {
    await applyInbound(tx, {
      materialId,
      quantityKg: qty,
      unitPrice: price,
      note: note || null,
      createdBy: req.userId || null,
      companyId,
      zone,
      movementType: 'purchase',
      movementPrefix: 'INV-IN',
    });
    return tx.inventoryTransaction.findFirst({
      where: {
        materialId,
        companyId,
        type: 'purchase',
        createdBy: req.userId || null,
      },
      include: { material: true },
      orderBy: { createdAt: 'desc' },
    });
  });

  return res.status(201).json({ data });
});

router.post('/transactions/sale', requireLocation, async (req, res) => {
  const {
    materialId,
    quantity,
    unitPrice,
    note,
    zone = 'DEFAULT',
  } = req.body || {};
  if (!materialId) {
    return res.status(400).json({ error: 'materialId is required' });
  }

  const qty = toNumber(quantity, 0);
  const price = toNumber(unitPrice, 0);
  const companyId = req.activeCompanyId || req.userCompanyId || null;

  try {
    const data = await prisma.$transaction(async (tx) => {
      await applyOutbound(tx, {
        materialId,
          quantityKg: qty,
        unitPrice: price,
        note: note || null,
        createdBy: req.userId || null,
        companyId,
        zone,
        movementType: 'sale',
        movementPrefix: 'INV-OUT',
      });
      return tx.inventoryTransaction.findFirst({
        where: {
          materialId,
            companyId,
          type: 'sale',
          createdBy: req.userId || null,
        },
        include: { material: true },
        orderBy: { createdAt: 'desc' },
      });
    });
    return res.status(201).json({ data });
  } catch (error) {
    if (String(error?.message || '').startsWith('Insufficient stock')) {
      return res.status(400).json({ error: 'Insufficient stock' });
    }
    throw error;
  }
});

router.post('/conversions', requireLocation, async (req, res) => {
  const {
    inputMaterialId,
    outputMaterialId,
    inputQtyKg,
    outputQtyKg,
    note,
    zone = 'DEFAULT',
  } = req.body || {};
  if (!inputMaterialId || !outputMaterialId) {
    return res.status(400).json({ error: 'inputMaterialId and outputMaterialId are required' });
  }
  const inputQty = toNumber(inputQtyKg, 0);
  const outputQty = toNumber(outputQtyKg, 0);
  if (inputQty <= 0 || outputQty <= 0) {
    return res.status(400).json({ error: 'inputQtyKg and outputQtyKg must be greater than zero' });
  }
  const companyId = req.activeCompanyId || req.userCompanyId || null;
  try {
    await prisma.$transaction(async (tx) => {
      await applyConversion(tx, {
        inputMaterialId,
        outputMaterialId,
        inputQtyKg: inputQty,
        outputQtyKg: outputQty,
        companyId,
        createdBy: req.userId || null,
        note: note || null,
        zone,
      });
    });
    return res.status(201).json({ data: { ok: true } });
  } catch (error) {
    if (String(error?.message || '').startsWith('Insufficient stock')) {
      return res.status(400).json({ error: 'Insufficient stock for conversion input material' });
    }
    throw error;
  }
});

router.post('/sorting', requireLocation, async (req, res) => {
  const {
    inputMaterialId,
    inputQtyKg,
    outputs = [],
    note,
    zone = 'DEFAULT',
    operationId,
  } = req.body || {};

  if (!inputMaterialId) {
    return res.status(400).json({ error: 'inputMaterialId is required' });
  }
  const inputQty = toNumber(inputQtyKg, 0);
  if (inputQty <= 0) {
    return res.status(400).json({ error: 'inputQtyKg must be greater than zero' });
  }
  if (!Array.isArray(outputs) || outputs.length === 0) {
    return res.status(400).json({ error: 'outputs must include at least one item' });
  }

  const normalizedOutputs = outputs.map((line) => ({
    materialId: String(line?.materialId || '').trim(),
    quantityKg: toNumber(line?.qtyKg ?? line?.quantityKg, 0),
  })).filter((line) => line.materialId && line.quantityKg > 0);

  if (normalizedOutputs.length !== outputs.length) {
    return res.status(400).json({ error: 'Each output must include materialId and qtyKg > 0' });
  }
  const totalOutput = normalizedOutputs.reduce((sum, line) => sum + line.quantityKg, 0);
  if (Math.abs(totalOutput - inputQty) > 0.01) {
    return res.status(400).json({ error: 'Sum of outputs must match inputQtyKg' });
  }

  const companyId = req.activeCompanyId || req.userCompanyId || null;
  const resolvedOperationId = String(operationId || '').trim() || `SORT-${randomUUID()}`;

  try {
    await prisma.$transaction(async (tx) => {
      await applySortingSplit(tx, {
        inputMaterialId,
        inputQtyKg: inputQty,
        outputs: normalizedOutputs,
        companyId,
        createdBy: req.userId || null,
        note: note || null,
        operationId: resolvedOperationId,
        zone,
      });
    });

    return res.status(201).json({
      data: {
        ok: true,
        operationId: resolvedOperationId,
        inputQtyKg: inputQty,
        outputQtyKg: totalOutput,
      },
    });
  } catch (error) {
    if (String(error?.message || '').startsWith('Insufficient stock')) {
      return res.status(400).json({ error: 'Insufficient stock for sorting input material' });
    }
    return res.status(400).json({ error: error?.message || 'Sorting failed' });
  }
});

router.get('/transactions', async (req, res) => {
  const { type, materialId } = req.query;
  const where = {};
  if (type) {
    where.type = String(type);
  }
  if (materialId) {
    where.materialId = String(materialId);
  }
  if (req.activeCompanyId) {
    where.companyId = req.activeCompanyId;
  }
  const data = await prisma.inventoryTransaction.findMany({
    where,
    include: { material: true, stock: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  res.json({ data });
});

// Jedan red po materijalu: zbir svih redova stanja (stari podmaterijali se sabiraju dok ih migracija ne spoji).
export function stockByCompany(stocks) {
  const map = new Map();
  for (const row of stocks || []) {
    const key = row.companyId || null;
    map.set(key, (map.get(key) || 0) + toNumber(row.stockKg, 0));
  }
  return [...map].map(([companyId, stockKg]) => ({ companyId, stockKg }));
}

router.get('/grid', async (req, res) => {
  const companyId = req.activeCompanyId || req.userCompanyId || null;
  // admin dobija i raspodjelu po svim lokacijama (kolone Pale / Banja Luka / ...); ostali samo svoju
  const withLocations = req.userRole === 'admin';
  const materials = await prisma.material.findMany({
    // i obrisani (arhivirani) materijali kojima je ostalo stanje, da se vide i mogu obrisati do kraja
    where: { OR: [{ archived: false }, { inventoryStocks: { some: { NOT: { stockKg: 0 } } } }] },
    include: {
      categoryRef: true,
      subcategoryRef: { include: { category: true } },
      inventoryStocks: { where: companyId && !withLocations ? { companyId } : {} },
    },
    orderBy: { code: 'asc' },
  });
  const rows = materials.map((material) => {
    const category = material.categoryRef?.name || material.subcategoryRef?.category?.name || parseCategoryPath(material.category).categoryName;
    const allStocks = material.inventoryStocks || [];
    const stocks = companyId ? allStocks.filter((row) => row.companyId === companyId) : allStocks;
    const stockKg = stocks.reduce((sum, row) => sum + toNumber(row.stockKg, 0), 0);
    const positive = stocks.filter((row) => toNumber(row.stockKg, 0) > 0);
    const positiveKg = positive.reduce((sum, row) => sum + toNumber(row.stockKg, 0), 0);
    const avgBuyPrice = positiveKg > 0
      ? positive.reduce((sum, row) => sum + toNumber(row.stockKg, 0) * toNumber(row.avgBuyPrice, 0), 0) / positiveKg
      : toNumber(material.buyPrice, 0);
    const mktPrice = toNumber(material.basePrice, 0);
    const zones = new Map();
    for (const row of stocks) zones.set(row.zone, (zones.get(row.zone) || 0) + toNumber(row.stockKg, 0));
    return {
      materialId: material.id,
      variantId: null,
      code: material.code,
      materialName: material.name,
      category,
      categoryId: material.categoryId || material.subcategoryRef?.categoryId || null,
      archived: material.archived,
      unit: material.baseUnit || 'KG',
      buyPrice: toNumber(material.buyPrice, 0),
      stockKg,
      avgBuyPrice,
      mktPrice,
      margin: (mktPrice - avgBuyPrice) * stockKg,
      zones: [...zones].map(([zone, kg]) => ({ zone, stockKg: kg })),
      ...(withLocations ? { byCompany: stockByCompany(allStocks) } : {}),
    };
  });
  res.json({ data: rows });
});

export default router;
