import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultCourseRoot } from './workbenchPaths.js';
import {
  hasAdminPasscode,
  hashPasscode,
  hasSitePasscode,
  isPublicGateEnabled,
  verifyPasscodeHash,
} from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(__dirname, '..');
export const CONFIG_FILE = process.env.WORKBENCH_CONFIG?.trim()
  ? path.resolve(process.env.WORKBENCH_CONFIG.trim())
  : path.join(APP_ROOT, 'workbench.config.json');

export const API_PROTOCOLS = ['responses', 'chat-completions', 'gemini', 'anthropic'];
export const DEFAULT_AGY_MODEL = '';
export const DEFAULT_AGY_TUTOR_MODEL = '';

// Model IDs come from the selected API service.
export function normalizeAgyModel(model, fallback = '') {
  return typeof model === 'string' && model.trim() ? model.trim() : fallback;
}

export const DEFAULT_CONFIG = {
  aiTransport: 'api',
  courseRoot: defaultCourseRoot,
  port: 4178,
  codexModel: '',
  codexEffort: '',
  codexApiProtocol: 'responses',
  codexApiBaseUrl: 'https://api.openai.com/v1',
  codexApiKey: '',
  agyModel: '',
  agyTutorModel: '',
  agyEffort: '',
  agyApiProtocol: 'gemini',
  agyApiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  agyApiKey: '',
  atriEnabled: false,
  atriDir: path.join(APP_ROOT, '.local', 'companion'),
  atriUserAddress: '',
  atriStickerStyle: 'mixed',
  chapterCapstone: true,
  ownerProfileName: '管理员',
  sitePasscodeHash: '',
  adminPasscodeHash: '',
  sessionSecret: '',
};

const storedKeys = new Set(Object.keys(DEFAULT_CONFIG));
const stringKeys = [...storedKeys].filter(key =>
  typeof DEFAULT_CONFIG[key] === 'string' && key !== 'aiTransport'
);
const booleanKeys = ['atriEnabled', 'chapterCapstone'];
const PRIVATE_CONFIG_KEYS = new Set([
  'codexApiKey',
  'agyApiKey',
  'sitePasscodeHash',
  'adminPasscodeHash',
  'sessionSecret',
]);

function storedConfig() {
  try {
    const stored = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
}

export function loadConfig() {
  const stored = storedConfig();
  const cfg = { ...DEFAULT_CONFIG };
  for (const key of stringKeys) {
    if (typeof stored[key] === 'string') cfg[key] = stored[key].trim();
  }
  for (const key of booleanKeys) {
    if (typeof stored[key] === 'boolean') cfg[key] = stored[key];
  }
  if (Number.isInteger(stored.port) && stored.port > 0 && stored.port <= 65535) cfg.port = stored.port;
  // A former client-only configuration must be configured explicitly for an API.
  if (stored.aiTransport !== 'api' && !stored.codexApiProtocol && !stored.agyApiProtocol) {
    cfg.codexModel = '';
    cfg.agyModel = '';
    cfg.agyTutorModel = '';
    cfg.codexEffort = '';
    cfg.agyEffort = '';
  }
  if (!cfg.ownerProfileName) cfg.ownerProfileName = '管理员';
  cfg.aiTransport = 'api';
  return cfg;
}

export function getApiConnection(config = loadConfig(), engine = 'codex') {
  const prefix = engine === 'codex' ? 'codex' : 'agy';
  const environmentKey = prefix === 'codex'
    ? process.env.WORKBENCH_CODEX_API_KEY
    : process.env.WORKBENCH_AGY_API_KEY;
  return {
    protocol: config[prefix + 'ApiProtocol'] || DEFAULT_CONFIG[prefix + 'ApiProtocol'],
    baseUrl: String(config[prefix + 'ApiBaseUrl'] || '').trim().replace(/\/+$/, ''),
    apiKey: String(config[prefix + 'ApiKey'] || environmentKey || '').trim(),
  };
}

export function publicConfig(config = loadConfig(), options = {}) {
  const redactHostPaths = Boolean(options?.redactHostPaths);
  const result = {};
  for (const key of storedKeys) {
    if (PRIVATE_CONFIG_KEYS.has(key) || key.endsWith('ApiKey')) continue;
    if (redactHostPaths && (key === 'courseRoot' || key === 'atriDir' || key === 'codexApiBaseUrl' || key === 'agyApiBaseUrl')) {
      result[key] = '';
      continue;
    }
    result[key] = config[key];
  }
  result.codexApiKeyConfigured = Boolean(getApiConnection(config, 'codex').apiKey);
  result.agyApiKeyConfigured = Boolean(getApiConnection(config, 'antigravity').apiKey);
  result.sitePasscodeConfigured = hasSitePasscode(config);
  result.adminPasscodeConfigured = hasAdminPasscode(config);
  result.publicGateEnabled = isPublicGateEnabled(config);
  return result;
}

function isPrivateOrLocalHostname(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || host.endsWith('.local')) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  const m172 = host.match(/^172\.(\d{1,3})\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  if (/^(?:fc|fd|fe80):/i.test(host)) return true;
  return false;
}

function validateBaseUrl(value, { disallowLocal = false } = {}) {
  if (!value) return '';
  let url;
  try { url = new URL(value); } catch { throw new Error('API 服务地址格式无效'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash) {
    throw new Error('API 服务地址须为 HTTP 或 HTTPS 地址，认证信息请填写到密钥栏');
  }
  if (disallowLocal && process.env.WORKBENCH_ALLOW_LOCAL_API !== '1' && isPrivateOrLocalHostname(url.hostname)) {
    throw new Error('开启公网口令保护后，不允许将 API 服务地址指向本机或局域网地址');
  }
  return value.replace(/\/+$/, '');
}

export function saveConfig(patch = {}) {
  const prev = loadConfig();
  const next = { ...prev };
  for (const key of stringKeys) {
    if (PRIVATE_CONFIG_KEYS.has(key) || key.endsWith('ApiKey')) continue;
    if (!(key in patch)) continue;
    if (typeof patch[key] !== 'string') throw new Error('配置字段格式无效');
    next[key] = patch[key].trim();
  }
  if (!next.ownerProfileName) next.ownerProfileName = '管理员';
  for (const key of booleanKeys) {
    if (!(key in patch)) continue;
    if (typeof patch[key] !== 'boolean') throw new Error('配置字段格式无效');
    next[key] = patch[key];
  }

  // Handle site & admin passcodes
  for (const kind of ['sitePasscode', 'adminPasscode']) {
    const clearKey = `${kind}Clear`;
    const hashKey = `${kind}Hash`;
    if (clearKey in patch && typeof patch[clearKey] !== 'boolean') {
      throw new Error('口令清除选项格式无效');
    }
    if (kind in patch && typeof patch[kind] !== 'string') {
      throw new Error('口令格式无效');
    }
    if (patch[clearKey] === true) {
      next[hashKey] = '';
    } else if (typeof patch[kind] === 'string' && patch[kind].trim()) {
      const trimmed = patch[kind].trim();
      if (trimmed.length < 4 || trimmed.length > 128) {
        throw new Error('口令长度请设置在 4～128 个字符之间');
      }
      next[hashKey] = hashPasscode(trimmed);
    }
  }

  const nextHasSite = Boolean(process.env.WORKBENCH_SITE_PASSCODE?.trim() || next.sitePasscodeHash);
  const nextHasAdmin = Boolean(process.env.WORKBENCH_ADMIN_PASSCODE?.trim() || next.adminPasscodeHash);
  if (nextHasSite && !nextHasAdmin) {
    throw new Error('开启朋友访问口令时，请同时设置一个独立的「管理口令」');
  }
  if (typeof patch.sitePasscode === 'string' && patch.sitePasscode.trim() && next.adminPasscodeHash) {
    if (verifyPasscodeHash(patch.sitePasscode.trim(), next.adminPasscodeHash)) {
      throw new Error('朋友访问口令不能与管理口令相同');
    }
  }
  if (typeof patch.adminPasscode === 'string' && patch.adminPasscode.trim() && next.sitePasscodeHash) {
    if (verifyPasscodeHash(patch.adminPasscode.trim(), next.sitePasscodeHash)) {
      throw new Error('管理口令不能与朋友访问口令相同');
    }
  }
  if ((nextHasSite || nextHasAdmin) && (!next.sessionSecret || next.sessionSecret.length < 32)) {
    next.sessionSecret = crypto.randomBytes(32).toString('hex');
  }

  const publicGateNow = nextHasSite || nextHasAdmin;
  for (const prefix of ['codex', 'agy']) {
    const protocolKey = prefix + 'ApiProtocol';
    if (!API_PROTOCOLS.includes(next[protocolKey])) throw new Error('请选择支持的 API 协议');
    const baseKey = prefix + 'ApiBaseUrl';
    const prevNormalizedBase = validateBaseUrl(prev[baseKey]);
    const baseChanged = next[baseKey].replace(/\/+$/, '') !== prevNormalizedBase;
    next[baseKey] = validateBaseUrl(next[baseKey], { disallowLocal: publicGateNow && baseChanged });
    const secretKey = prefix + 'ApiKey';
    const clearKey = prefix + 'ApiKeyClear';
    if (clearKey in patch && typeof patch[clearKey] !== 'boolean') throw new Error('密钥清除选项格式无效');
    if (secretKey in patch && typeof patch[secretKey] !== 'string') throw new Error('API 密钥格式无效');
    const newSecret = typeof patch[secretKey] === 'string' ? patch[secretKey].trim() : '';
    if (patch[clearKey] === true) {
      next[secretKey] = '';
    } else if (newSecret) {
      next[secretKey] = newSecret;
    } else if (baseChanged && prev[secretKey]) {
      // Prevent two-step key exfiltration: changing Base URL without re-supplying a key clears the saved key.
      next[secretKey] = '';
    }
  }
  next.aiTransport = 'api';
  const directory = path.dirname(CONFIG_FILE);
  fs.mkdirSync(directory, { recursive: true });
  const tmp = CONFIG_FILE + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, CONFIG_FILE);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  return next;
}

export const RECOMMENDED_CODEX_MODELS = [];
export const RECOMMENDED_AGY_MODELS = [];

export function getCachedAgyModels(config = loadConfig()) {
  return [...new Set([config.agyModel, config.agyTutorModel].filter(Boolean))]
    .map(id => ({ id, label: id }));
}
