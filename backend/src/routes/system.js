import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { authMiddleware, requireRoles } from '../middleware/auth.js';
import { getPushPublicKey, isPushConfigured } from '../services/notificationService.js';
import { ALERT_RULES_KEY, cleanAlertRules, loadAlertRules } from '../services/alerts.js';

const router = Router();
const prisma = new PrismaClient();

function normalizeRole(role) {
  return String(role || '').toLowerCase().trim();
}

function parseLimit(value, fallback = 30) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(100, Math.max(1, Math.round(parsed)));
}

function scopedCompanyId(req) {
  if (normalizeRole(req.userRole) === 'admin') {
    return req.activeCompanyId || null;
  }
  return req.userCompanyId || null;
}

function notificationsWhere(req) {
  const role = normalizeRole(req.userRole);
  const companyId = scopedCompanyId(req);
  if (normalizeRole(req.userRole) === 'admin' && !companyId) {
    return {
      OR: [
        { userId: req.userId },
        { targetRole: role },
      ],
    };
  }
  return {
    OR: [
      { userId: req.userId },
      { targetRole: role, companyId },
      { targetRole: role, companyId: null },
      { companyId, targetRole: null, userId: null },
    ],
  };
}

function isOwnerLike(req) {
  const role = normalizeRole(req.userRole);
  return role === 'admin' || role === 'manager' || role === 'owner';
}

router.get('/companies', authMiddleware, async (req, res) => {
  const where = req.userRole === 'admin' || !req.userCompanyId ? {} : { id: req.userCompanyId };
  const data = await prisma.company.findMany({ where, orderBy: { name: 'asc' } });
  res.json({ data });
});

router.get('/alerts', authMiddleware, (req, res) => {
  const where = notificationsWhere(req);
  prisma.notification.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: {
      id: true,
      message: true,
      createdAt: true,
      type: true,
      isRead: true,
    },
  }).then((rows) => {
    res.json({
      data: rows.map((row) => ({
        id: row.id,
        time: new Date(row.createdAt).toLocaleTimeString('sr-RS', { hour12: false }),
        level: row.type?.slice(0, 3)?.toUpperCase() || 'SYS',
        message: row.message,
        color: row.isRead ? '#94a3b8' : '#ef4444',
      })),
    });
  }).catch(() => {
    res.json({ data: [] });
  });
});

router.get('/notifications', authMiddleware, async (req, res) => {
  const onlyUnread = String(req.query?.onlyUnread || '').toLowerCase();
  const where = notificationsWhere(req);
  if (onlyUnread === '1' || onlyUnread === 'true') {
    where.isRead = false;
  }

  const data = await prisma.notification.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: parseLimit(req.query?.limit, 30),
  });
  res.json({ data });
});

router.patch('/notifications/:id/read', authMiddleware, async (req, res) => {
  const where = notificationsWhere(req);
  const existing = await prisma.notification.findFirst({
    where: {
      id: req.params.id,
      ...where,
    },
    select: { id: true },
  });
  if (!existing) {
    return res.status(404).json({ error: 'Notification not found' });
  }

  const data = await prisma.notification.update({
    where: { id: req.params.id },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
  return res.json({ data });
});

router.patch('/notifications/read-all', authMiddleware, async (req, res) => {
  const where = notificationsWhere(req);
  const data = await prisma.notification.updateMany({
    where: {
      ...where,
      isRead: false,
    },
    data: {
      isRead: true,
      readAt: new Date(),
    },
  });
  return res.json({ data });
});

router.get('/notifications/push/public-key', authMiddleware, async (_req, res) => {
  return res.json({
    data: {
      configured: isPushConfigured(),
      publicKey: getPushPublicKey(),
    },
  });
});

router.post('/notifications/subscriptions', authMiddleware, async (req, res) => {
  const endpoint = String(req.body?.endpoint || '').trim();
  const p256dh = String(req.body?.keys?.p256dh || '').trim();
  const auth = String(req.body?.keys?.auth || '').trim();
  if (!endpoint || !p256dh || !auth) {
    return res.status(400).json({ error: 'endpoint, keys.p256dh and keys.auth are required' });
  }

  const companyId = scopedCompanyId(req);
  const data = await prisma.notificationSubscription.upsert({
    where: { endpoint },
    create: {
      endpoint,
      p256dh,
      auth,
      userId: req.userId,
      companyId,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 400) || null,
    },
    update: {
      p256dh,
      auth,
      userId: req.userId,
      companyId,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 400) || null,
    },
  });
  return res.status(201).json({ data });
});

router.delete('/notifications/subscriptions/:id', authMiddleware, async (req, res) => {
  const key = decodeURIComponent(String(req.params.id || ''));
  const data = await prisma.notificationSubscription.deleteMany({
    where: {
      userId: req.userId,
      OR: [{ id: key }, { endpoint: key }],
    },
  });
  return res.json({ data });
});

router.get('/inbound-messages', authMiddleware, async (req, res) => {
  if (!isOwnerLike(req)) {
    return res.status(403).json({ error: 'Owner role required' });
  }
  const status = String(req.query?.status || '').trim().toLowerCase();
  const search = String(req.query?.search || '').trim().toLowerCase();
  const limit = parseLimit(req.query?.limit, 100);
  const where = {};
  if (status && status !== 'all') {
    where.status = status;
  }
  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
      { message: { contains: search, mode: 'insensitive' } },
    ];
  }
  const data = await prisma.inboundMessage.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  return res.json({ data });
});

router.patch('/inbound-messages/:id/status', authMiddleware, async (req, res) => {
  if (!isOwnerLike(req)) {
    return res.status(403).json({ error: 'Owner role required' });
  }
  const status = String(req.body?.status || '').trim().toLowerCase();
  if (!['new', 'in_progress', 'resolved', 'archived'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  const data = await prisma.inboundMessage.update({
    where: { id: req.params.id },
    data: { status },
  });
  return res.json({ data });
});

// Dnevnik radnji: samo admin vidi ko je šta unio/mijenjao/brisao.
router.get('/audit-logs', authMiddleware, async (req, res) => {
  if (normalizeRole(req.userRole) !== 'admin') {
    return res.status(403).json({ error: 'Samo admin vidi dnevnik radnji.' });
  }
  const where = {};
  const from = req.query?.dateFrom ? new Date(`${String(req.query.dateFrom).slice(0, 10)}T00:00:00`) : null;
  const to = req.query?.dateTo ? new Date(`${String(req.query.dateTo).slice(0, 10)}T23:59:59.999`) : null;
  if ((from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()))) {
    where.createdAt = {};
    if (from && !Number.isNaN(from.getTime())) where.createdAt.gte = from;
    if (to && !Number.isNaN(to.getTime())) where.createdAt.lte = to;
  }
  if (req.query?.userId) where.userId = String(req.query.userId);
  if (req.query?.companyId) where.companyId = String(req.query.companyId);
  if (req.query?.failed === '1') where.status = { gte: 400 };
  const search = String(req.query?.search || '').trim();
  if (search) {
    where.OR = ['action', 'entity', 'path', 'userName', 'error'].map((field) => ({ [field]: { contains: search, mode: 'insensitive' } }));
  }
  const limit = Math.min(2000, Math.max(1, Math.round(Number(req.query?.limit) || 500)));
  const data = await prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit });
  return res.json({ data, names: await auditNames(data) });
});

// ID-jevi iz dnevnika → nazivi (materijal, komitent, lokacija...) da se u pregledu ne vide šifre baze
const AUDIT_NAME_SOURCES = {
  materialId: (ids) => prisma.material.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  supplierId: (ids) => prisma.supplier.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  customerId: (ids) => prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  contractId: (ids) => prisma.contract.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } }),
  companyId: (ids) => prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
  categoryId: (ids) => prisma.materialCategory.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
};

function collectAuditIds(value, out) {
  if (Array.isArray(value)) return value.forEach((item) => collectAuditIds(item, out));
  if (!value || typeof value !== 'object') return undefined;
  for (const [key, item] of Object.entries(value)) {
    if (out[key] && typeof item === 'string' && item) out[key].add(item);
    else collectAuditIds(item, out);
  }
  return undefined;
}

async function auditNames(rows) {
  const ids = Object.fromEntries(Object.keys(AUDIT_NAME_SOURCES).map((key) => [key, new Set()]));
  rows.forEach((row) => collectAuditIds([row.payload, { companyId: row.companyId }], ids));
  const lists = await Promise.all(Object.entries(ids).map(([key, set]) => (set.size ? AUDIT_NAME_SOURCES[key]([...set]) : [])));
  return Object.fromEntries(lists.flat().map((row) => [row.id, row.name || row.code]));
}

router.get('/locations', authMiddleware, async (req, res) => {
  const where = req.userRole === 'admin' || !req.userCompanyId ? {} : { id: req.userCompanyId };
  const companies = await prisma.company.findMany({ where, orderBy: { name: 'asc' } });
  res.json({
    data: companies.map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      type: c.type,
      address: c.address,
    })),
  });
});

const NAV_KEY = 'nav-modules';
const shortText = (value, max) => String(value ?? '').trim().slice(0, max);

/** Moduli menija od vlasnika: samo poznata polja i razumne dužine; null ako nije lista modula. */
export function cleanNavModules(input) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 40) return null;
  const seenPaths = new Set();
  const modules = [];
  for (const raw of input) {
    const title = shortText(raw?.title, 40);
    if (!title) return null;
    const items = (Array.isArray(raw?.items) ? raw.items : [])
      .map((path) => shortText(path, 80))
      // jedna stranica pripada samo jednom modulu
      .filter((path) => path.startsWith('/') && !seenPaths.has(path) && seenPaths.add(path))
      .slice(0, 40);
    modules.push({
      id: shortText(raw?.id, 40) || `m${modules.length + 1}`,
      title,
      icon: shortText(raw?.icon, 30),
      color: shortText(raw?.color, 20),
      items,
    });
  }
  return modules;
}

router.get('/settings/nav-modules', authMiddleware, async (_req, res) => {
  // bez tabele (prije prisma db push) aplikacija koristi zadane module
  const row = await prisma.appSetting.findUnique({ where: { key: NAV_KEY } }).catch(() => null);
  res.json({ data: row?.value || null });
});

router.put('/settings/nav-modules', authMiddleware, requireRoles('admin', 'manager'), async (req, res) => {
  if (req.body?.reset) {
    await prisma.appSetting.deleteMany({ where: { key: NAV_KEY } });
    return res.json({ data: null });
  }
  const modules = cleanNavModules(req.body?.modules);
  if (!modules) return res.status(400).json({ error: 'Svaki modul mora imati naziv.' });
  try {
    const row = await prisma.appSetting.upsert({
      where: { key: NAV_KEY },
      create: { key: NAV_KEY, value: modules },
      update: { value: modules },
    });
    return res.json({ data: row.value });
  } catch {
    return res.status(500).json({ error: 'Moduli nisu sačuvani. Na serveru treba pokrenuti "npx prisma db push" u backend folderu.' });
  }
});

router.get('/settings/alert-rules', authMiddleware, requireRoles('admin', 'manager'), async (_req, res) => {
  res.json({ data: await loadAlertRules(prisma) });
});

router.put('/settings/alert-rules', authMiddleware, requireRoles('admin', 'manager'), async (req, res) => {
  const rules = cleanAlertRules(req.body || {});
  try {
    await prisma.appSetting.upsert({
      where: { key: ALERT_RULES_KEY },
      create: { key: ALERT_RULES_KEY, value: rules },
      update: { value: rules },
    });
    return res.json({ data: rules });
  } catch {
    return res.status(500).json({ error: 'Pravila nisu sačuvana. Na serveru treba pokrenuti "npx prisma db push" u backend folderu.' });
  }
});

export default router;
