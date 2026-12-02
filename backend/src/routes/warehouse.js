import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { authMiddleware } from '../middleware/auth.js';

const router = Router();
const prisma = new PrismaClient();
router.use(authMiddleware);

router.get('/inventory', async (req, res) => {
  const companyId = req.activeCompanyId || req.userCompanyId || null;
  const where = companyId ? { companyId } : {};
  const [stocks, materials] = await Promise.all([
    prisma.inventoryStock.findMany({
      where: { ...where, material: { archived: false } },
      include: { material: true },
      orderBy: [{ zone: 'asc' }],
    }),
    prisma.material.findMany({
      where: { archived: false },
      orderBy: { code: 'asc' },
    }),
  ]);

  // stari redovi po podmaterijalima se sabiraju u jedan red po materijalu + zoni
  const merged = new Map();
  for (const row of stocks) {
    const key = `${row.materialId}:${row.zone}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, { ...row, materialVariantId: null, stockKg: Number(row.stockKg || 0) });
    } else {
      prev.stockKg += Number(row.stockKg || 0);
    }
  }
  const zeroRows = materials
    .filter((material) => !merged.has(`${material.id}:DEFAULT`))
    .map((material) => ({
      id: `virtual-${companyId || 'global'}-${material.id}`,
      materialId: material.id,
      materialVariantId: null,
      zone: 'DEFAULT',
      stockKg: 0,
      avgBuyPrice: Number(material.buyPrice || 0),
      mktPrice: Number(material.basePrice || 0),
      margin: 0,
      companyId: companyId || null,
      material,
    }));

  const data = [...merged.values(), ...zeroRows].sort((a, b) => {
    const nameA = String(a?.material?.name || '');
    const nameB = String(b?.material?.name || '');
    if (nameA === nameB) return String(a.zone || '').localeCompare(String(b.zone || ''));
    return nameA.localeCompare(nameB, 'bs');
  });
  res.json({ data });
});

router.get('/zones', async (req, res) => {
  const data = await prisma.warehouseZone.findMany({ orderBy: { zone: 'asc' } });
  res.json({ data });
});

router.get('/movements', async (req, res) => {
  res.json({ data: [] });
});

router.post('/movements', async (req, res) => {
  res.status(201).json({ data: req.body });
});

router.get('/inventory-check', async (req, res) => {
  res.json({ data: [] });
});

router.post('/inventory-check', async (req, res) => {
  res.status(201).json({ data: req.body });
});

export default router;
