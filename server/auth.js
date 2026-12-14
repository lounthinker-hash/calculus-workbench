import crypto from 'node:crypto';
import fs from 'node:fs';
import { childPath, getUsersDir, isValidProfileId, writeAtomic } from './workbenchPaths.js';

export const SESSION_COOKIE_NAME = 'sw_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;
const FAILED_WINDOW_MS = 5 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 12;

const failedAttempts = new Map();

export function hashPasscode(passcode) {
  const clean = String(passcode || '');
  if (!clean) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode, storedHash) {
  const clean = String(passcode || '');
  const raw = String(storedHash || '');
  if (!clean || !raw.includes(':')) return false;
  const [salt, hex] = raw.split(':');
  if (!salt || !hex || hex.length !== 64) return false;
  try {
    const actual = crypto.scryptSync(clean, salt, 32);
    const expected = Buffer.from(hex, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function safeEqualPlain(a, b) {
  const bufA = crypto.createHash('sha256').update(String(a || '')).digest();
  const bufB = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hasSitePasscode(config = {}) {
  return Boolean(process.env.WORKBENCH_SITE_PASSCODE?.trim() || config.sitePasscodeHash);
}

export function hasAdminPasscode(config = {}) {
  return Boolean(process.env.WORKBENCH_ADMIN_PASSCODE?.trim() || config.adminPasscodeHash);
}

export function isPublicGateEnabled(config = {}) {
  return hasSitePasscode(config) || hasAdminPasscode(config);
}

export function hasPublicSharingPasscodes(config = {}) {
  const site = process.env.WORKBENCH_SITE_PASSCODE?.trim();
  const admin = process.env.WORKBENCH_ADMIN_PASSCODE?.trim();
  const valid = (plain, hash) => plain ? plain.length >= 4 && plain.length <= 128 : /^[a-f0-9]{32}:[a-f0-9]{64}$/i.test(hash || '');
  return valid(site, config.sitePasscodeHash) && valid(admin, config.adminPasscodeHash)
    && (site || config.sitePasscodeHash) !== (admin || config.adminPasscodeHash);
}

export function matchAdminPasscode(passcode, config = {}) {
  const input = String(passcode || '');
  if (!input) return false;
  const envAdmin = process.env.WORKBENCH_ADMIN_PASSCODE?.trim();
  if (envAdmin) return safeEqualPlain(input, envAdmin);
  return verifyPasscodeHash(input, config.adminPasscodeHash);
}

export function matchSitePasscode(passcode, config = {}) {
  const input = String(passcode || '');
  if (!input) return false;
  const envSite = process.env.WORKBENCH_SITE_PASSCODE?.trim();
  if (envSite) return safeEqualPlain(input, envSite);
  return verifyPasscodeHash(input, config.sitePasscodeHash);
}

function passcodeVersionTag(config = {}, role = 'member') {
  const siteTag = process.env.WORKBENCH_SITE_PASSCODE?.trim()
    ? `env:${process.env.WORKBENCH_SITE_PASSCODE.trim()}`
    : String(config.sitePasscodeHash || '');
  const adminTag = process.env.WORKBENCH_ADMIN_PASSCODE?.trim()
    ? `env:${process.env.WORKBENCH_ADMIN_PASSCODE.trim()}`
    : String(config.adminPasscodeHash || '');
  const raw = role === 'admin' ? `admin|${adminTag}|${siteTag}` : `member|${siteTag}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

let volatileSecret = '';
function getSigningSecret(config = {}) {
  if (process.env.WORKBENCH_SESSION_SECRET?.trim()) {
    return process.env.WORKBENCH_SESSION_SECRET.trim();
  }
  if (typeof config.sessionSecret === 'string' && config.sessionSecret.length >= 32) {
    return config.sessionSecret;
  }
  if (!volatileSecret) {
    volatileSecret = crypto.randomBytes(32).toString('hex');
  }
  return volatileSecret;
}

export function signSessionToken({ role, profileId = null }, config = {}) {
  const payload = {
    role: role === 'admin' ? 'admin' : 'member',
    profileId: profileId && isValidProfileId(profileId) ? profileId : null,
    ver: passcodeVersionTag(config, role === 'admin' ? 'admin' : 'member'),
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret(config)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token, config = {}) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret(config)).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object') return null;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    const role = payload.role === 'admin' ? 'admin' : payload.role === 'member' ? 'member' : null;
    if (!role) return null;
    if (payload.ver !== passcodeVersionTag(config, role)) return null;
    const profileId = payload.profileId && isValidProfileId(payload.profileId) ? payload.profileId : null;
    return { role, profileId };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function writeSessionCookie(req, res, token) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (req.secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function clientRateKey(req) {
  return req.ip || req.socket?.remoteAddress || 'local';
}

export function checkUnlockRateLimit(req) {
  const key = clientRateKey(req);
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry) return true;
  if (now - entry.firstAt > FAILED_WINDOW_MS) {
    failedAttempts.delete(key);
    return true;
  }
  return entry.count < MAX_FAILED_ATTEMPTS;
}

export function recordUnlockFailure(req) {
  const key = clientRateKey(req);
  const now = Date.now();
  const entry = failedAttempts.get(key);
  if (!entry || now - entry.firstAt > FAILED_WINDOW_MS) {
    failedAttempts.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

export function clearUnlockFailures(req) {
  failedAttempts.delete(clientRateKey(req));
}

// ---------- Learner Profiles Registry ----------

function profilesFilePath(courseRoot) {
  const usersDir = getUsersDir(courseRoot);
  fs.mkdirSync(usersDir, { recursive: true });
  return childPath(usersDir, 'profiles.json');
}

function readStoredProfiles(courseRoot) {
  if (!courseRoot || !fs.existsSync(courseRoot)) return [];
  const file = profilesFilePath(courseRoot);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        /^u_[a-z0-9]{6,32}$/.test(item.id) &&
        typeof item.name === 'string' &&
        item.name.trim()
    );
  } catch {
    return [];
  }
}

export function listProfiles(courseRoot, config = {}) {
  const ownerName = String(config.ownerProfileName || '').trim() || '管理员';
  const owner = { id: 'owner', name: ownerName, isOwner: true };
  const friends = readStoredProfiles(courseRoot).map((item) => ({
    id: item.id,
    name: item.name.trim(),
    isOwner: false,
    createdAt: item.createdAt || null,
  }));
  return [owner, ...friends];
}

export function findProfile(courseRoot, config, profileId) {
  if (!profileId) return null;
  return listProfiles(courseRoot, config).find((p) => p.id === profileId) || null;
}

export function createOrSelectFriendProfile(courseRoot, config, rawName) {
  const name = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 24) {
    throw Object.assign(new Error('请输入 1～24 个字的名字或昵称'), { status: 400 });
  }
  const ownerName = (String(config.ownerProfileName || '').trim() || '管理员').toLowerCase();
  if (name.toLowerCase() === ownerName || name === 'owner') {
    throw Object.assign(new Error('该名称为管理员保留档案，请换一个昵称或直接输入管理口令登录'), { status: 400 });
  }
  const stored = readStoredProfiles(courseRoot);
  const existing = stored.find((item) => item.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) {
    return { profile: { id: existing.id, name: existing.name.trim(), isOwner: false, createdAt: existing.createdAt || null }, created: false };
  }
  if (stored.length >= 50) {
    throw Object.assign(new Error('学习档案数量已达上限（50 个），请联系管理员清理'), { status: 400 });
  }
  const created = {
    id: `u_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`.toLowerCase(),
    name,
    createdAt: new Date().toISOString(),
  };
  const next = [...stored, created];
  writeAtomic(profilesFilePath(courseRoot), JSON.stringify(next, null, 2));
  fs.mkdirSync(childPath(getUsersDir(courseRoot), created.id), { recursive: true });
  return { profile: { ...created, isOwner: false }, created: true };
}

export function resolveRequestSession(req, config = {}) {
  const authEnabled = isPublicGateEnabled(config);
  const headerProfileRaw = String(req.headers['x-workbench-profile'] || '').trim();
  const headerProfileId = headerProfileRaw && isValidProfileId(headerProfileRaw) ? headerProfileRaw : null;

  if (!authEnabled) {
    const chosenId = headerProfileId || 'owner';
    const profile = findProfile(config.courseRoot, config, chosenId) || {
      id: 'owner',
      name: String(config.ownerProfileName || '').trim() || '管理员',
      isOwner: true,
    };
    return {
      authEnabled: false,
      authenticated: true,
      role: 'admin',
      profileId: profile.id,
      profile,
    };
  }

  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = bearer || cookies[SESSION_COOKIE_NAME] || '';
  const verified = verifySessionToken(rawToken, config);
  if (!verified) {
    return {
      authEnabled: true,
      authenticated: false,
      role: null,
      profileId: null,
      profile: null,
    };
  }

  // Allow tab-explicit header profile override only when permitted for this session role.
  let candidateId = headerProfileId || verified.profileId || (verified.role === 'admin' ? 'owner' : null);
  if (candidateId === 'owner' && verified.role !== 'admin') {
    candidateId = verified.profileId && verified.profileId !== 'owner' ? verified.profileId : null;
  }
  const profile = candidateId ? findProfile(config.courseRoot, config, candidateId) : null;

  return {
    authEnabled: true,
    authenticated: true,
    role: verified.role,
    profileId: profile ? profile.id : null,
    profile: profile || null,
  };
}
