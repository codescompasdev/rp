import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { authMiddleware, JWT_SECRET } from '../middleware/auth.js';

const router = Router();
const prisma = new PrismaClient();
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || `${JWT_SECRET}-refresh`;

// fleet = voditelj voznog parka, driver = vozač; vide samo vozni park (vidi middleware/auth.js)
const USER_ROLES = ['admin', 'manager', 'operator', 'fleet', 'driver'];

function requireAdmin(req, res, next) {
  if (req.userRole !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  return next();
}

// PIN se čuva kao HMAC sa tajnim ključem servera: može se tražiti po PIN-u, a iz same baze se ne može pogoditi.
function pinDigest(pin) {
  return createHmac('sha256', JWT_SECRET).update(`pin:${pin}`).digest('hex');
}

function parsePin(value) {
  const pin = String(value ?? '').trim();
  if (!pin) return null;
  if (!/^\d{4,6}$/.test(pin)) {
    const error = new Error('PIN mora imati 4 do 6 cifara.');
    error.status = 400;
    throw error;
  }
  return pin;
}

// Zaštita od pogađanja PIN-a: 5 pogrešnih po uređaju / 5 min, i 50 ukupno / 10 min.
const pinFailures = new Map();
function pinBlocked(key) {
  const now = Date.now();
  for (const [k, v] of pinFailures) if (v.until < now) pinFailures.delete(k);
  return (pinFailures.get(key)?.count || 0) >= 5 || (pinFailures.get('*')?.count || 0) >= 50;
}
function notePinFailure(key) {
  const now = Date.now();
  const bump = (k, ms) => {
    const entry = pinFailures.get(k);
    pinFailures.set(k, entry && entry.until > now ? { ...entry, count: entry.count + 1 } : { count: 1, until: now + ms });
  };
  bump(key, 5 * 60 * 1000);
  bump('*', 10 * 60 * 1000);
}

function toAuthUser(user, activeCompanyId = null) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    hasPin: Boolean(user.pinHash),
    companyId: user.companyId || null,
    company: user.company || null,
    activeCompanyId: activeCompanyId || user.companyId || null,
  };
}

function signAccessToken(user) {
  return jwt.sign(
    { userId: user.id, role: user.role, companyId: user.companyId || null, kind: 'access' },
    JWT_SECRET,
    { expiresIn: '15m' }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { userId: user.id, role: user.role, companyId: user.companyId || null, kind: 'refresh' },
    JWT_REFRESH_SECRET,
    { expiresIn: '30d' }
  );
}

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }
  const user = await prisma.user.findUnique({
    where: { email },
    include: { company: { select: { id: true, code: true, name: true } } },
  });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  res.json({
    accessToken,
    refreshToken,
    user: toAuthUser(user),
  });
});

router.post('/pin-login', async (req, res) => {
  const pin = String(req.body?.pin || '').trim();
  const clientKey = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim() || 'unknown';
  if (pinBlocked(clientKey)) {
    return res.status(429).json({ error: 'Previše pogrešnih pokušaja. Sačekaj par minuta pa pokušaj ponovo.' });
  }
  if (!/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: 'Unesi PIN (4 do 6 cifara).' });
  }
  const user = await prisma.user.findUnique({
    where: { pinHash: pinDigest(pin) },
    include: { company: { select: { id: true, code: true, name: true } } },
  });
  if (!user) {
    notePinFailure(clientKey);
    return res.status(401).json({ error: 'Pogrešan PIN.' });
  }
  res.json({
    accessToken: signAccessToken(user),
    refreshToken: signRefreshToken(user),
    user: toAuthUser(user),
  });
});

// PIN je jedinstven jer se prijava radi samo PIN-om
export async function pinUpdate(pinValue, userId = null) {
  const pin = parsePin(pinValue);
  if (!pin) return { pinHash: null };
  const pinHash = pinDigest(pin);
  const owner = await prisma.user.findUnique({ where: { pinHash }, select: { id: true } });
  if (owner && owner.id !== userId) {
    const error = new Error('Taj PIN već koristi drugi korisnik. Odaberi drugi.');
    error.status = 400;
    throw error;
  }
  return { pinHash };
}

router.post('/register', async (req, res) => {
  const { name, email, password, role = 'operator', companyId } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email and password required' });
  }
  const normalizedRole = String(role || 'operator').toLowerCase();
  if (!['admin', 'manager', 'operator'].includes(normalizedRole)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  if (normalizedRole !== 'admin' && !companyId) {
    return res.status(400).json({ error: 'companyId is required for manager/operator users' });
  }
  if (companyId) {
    const company = await prisma.company.findUnique({ where: { id: String(companyId) } });
    if (!company) {
      return res.status(400).json({ error: 'Invalid companyId' });
    }
  }
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return res.status(400).json({ error: 'Email already registered' });
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { name, email, passwordHash, role: normalizedRole, companyId: companyId || null },
    include: { company: { select: { id: true, code: true, name: true } } },
  });
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  res.status(201).json({
    accessToken,
    refreshToken,
    user: toAuthUser(user),
  });
});

router.get('/users', authMiddleware, requireAdmin, async (_req, res) => {
  const data = await prisma.user.findMany({
    include: { company: { select: { id: true, code: true, name: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ data: data.map((user) => toAuthUser(user)) });
});

router.post('/users', authMiddleware, requireAdmin, async (req, res) => {
  const { name, email, password, role = 'operator', companyId } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email and password required' });
  }
  const normalizedRole = String(role || 'operator').toLowerCase();
  if (!USER_ROLES.includes(normalizedRole)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  if (['manager', 'operator'].includes(normalizedRole) && !companyId) {
    return res.status(400).json({ error: 'companyId is required for manager/operator users' });
  }
  if (companyId) {
    const company = await prisma.company.findUnique({ where: { id: String(companyId) } });
    if (!company) {
      return res.status(400).json({ error: 'Invalid companyId' });
    }
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return res.status(400).json({ error: 'Email already registered' });
  let pinData = {};
  try {
    pinData = req.body.pin ? await pinUpdate(req.body.pin) : {};
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { name, email, passwordHash, role: normalizedRole, companyId: companyId || null, ...pinData },
    include: { company: { select: { id: true, code: true, name: true } } },
  });
  return res.status(201).json({ data: toAuthUser(user) });
});

router.put('/users/:id', authMiddleware, requireAdmin, async (req, res) => {
  const { name, email, role, companyId, password } = req.body;
  const existing = await prisma.user.findUnique({
    where: { id: req.params.id },
    select: { id: true, email: true, role: true, companyId: true },
  });
  if (!existing) {
    return res.status(404).json({ error: 'User not found' });
  }

  const data = {};
  if (name !== undefined) data.name = String(name);
  if (email !== undefined) {
    const normalizedEmail = String(email).toLowerCase();
    const emailOwner = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
    if (emailOwner && emailOwner.id !== req.params.id) {
      return res.status(400).json({ error: 'Email already registered' });
    }
    data.email = normalizedEmail;
  }
  if (role !== undefined) {
    const normalizedRole = String(role).toLowerCase();
    if (!USER_ROLES.includes(normalizedRole)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    data.role = normalizedRole;
  }
  if (companyId !== undefined) {
    if (companyId) {
      const company = await prisma.company.findUnique({ where: { id: String(companyId) } });
      if (!company) {
        return res.status(400).json({ error: 'Invalid companyId' });
      }
      data.companyId = String(companyId);
    } else {
      data.companyId = null;
    }
  }
  const nextRole = data.role || existing.role;
  const nextCompanyId = data.companyId !== undefined ? data.companyId : existing.companyId;
  if ((nextRole === 'manager' || nextRole === 'operator') && !nextCompanyId) {
    return res.status(400).json({ error: 'companyId is required for manager/operator users' });
  }
  if (password !== undefined && String(password).trim()) {
    data.passwordHash = await bcrypt.hash(String(password), 10);
  }
  // pin: '' briše PIN, undefined ga ne dira
  if (req.body.pin !== undefined) {
    try {
      Object.assign(data, await pinUpdate(req.body.pin, req.params.id));
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
  }

  const user = await prisma.user.update({
    where: { id: req.params.id },
    data,
    include: { company: { select: { id: true, code: true, name: true } } },
  });
  return res.json({ data: toAuthUser(user) });
});

router.delete('/users/:id', authMiddleware, requireAdmin, async (req, res) => {
  const existing = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true, role: true } });
  if (!existing) return res.status(404).json({ error: 'User not found' });
  await prisma.user.delete({ where: { id: req.params.id } });
  return res.json({ message: 'User deleted' });
});

router.post('/refresh', async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ error: 'Refresh token required' });
  }

  try {
    const payload = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    if (payload?.kind !== 'refresh') {
      return res.status(401).json({ error: 'Invalid token kind' });
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      include: { company: { select: { id: true, code: true, name: true } } },
    });
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    return res.json({
      accessToken: signAccessToken(user),
      refreshToken: signRefreshToken(user),
      user: toAuthUser(user),
    });
  } catch {
    return res.status(401).json({ error: 'Invalid refresh token' });
  }
});

router.get('/me', authMiddleware, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { id: true, name: true, email: true, role: true, companyId: true, company: { select: { id: true, name: true, code: true } } },
  });
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ data: toAuthUser(user, req.activeCompanyId) });
});

router.post('/logout', (_req, res) => {
  res.json({ message: 'Logged out' });
});

export default router;
