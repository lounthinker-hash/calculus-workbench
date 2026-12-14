import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { importBlueprint, maxBlueprintBytes, previewBlueprint } from './blueprintImport.js';
import { isBlueprintVisual } from '../src/utils/blueprintDocument.ts';
import { problemKey } from './studyProgress.js';
import { getWorkbenchDir } from './workbenchPaths.js';
import { backupStudyProgress } from './progressBackup.js';
import { engineErrorEvent } from './engineErrors.js';
import { appendExamResult, getExamPool, getStudyOverview, readExamResults } from './studyOverview.js';
import { VISUAL_SCHEMA_GUIDE, executeCodexRun } from './codexRunner.js';
import {
  ensureSectionChapter,
  findNextSection,
  getLearningPath,
  matchUnitForSectionKey,
  migrateChapters,
  parseSectionKey,
  readUnits,
  writeUnits,
} from './units.js';
import {
  cancelActiveJob,
  getJobsStateWithStatus,
  recoverInterruptedJobs,
  startJob,
} from './unitJobs.js';
import { buildAntigravityPrompt } from './generation.js';
import { textbookSourceRules } from './textbook.js';
import { buildTutorHistory } from './tutorContext.js';
import {
  APP_ROOT,
  DEFAULT_CONFIG,
  publicConfig,
  getApiConnection,
  loadConfig,
  saveConfig,
} from './config.js';
import {
  checkUnlockRateLimit,
  clearSessionCookie,
  clearUnlockFailures,
  createOrSelectFriendProfile,
  findProfile,
  hasPublicSharingPasscodes,
  hasSitePasscode,
  isPublicGateEnabled,
  listProfiles,
  matchAdminPasscode,
  matchSitePasscode,
  recordUnlockFailure,
  resolveRequestSession,
  signSessionToken,
  writeSessionCookie,
} from './auth.js';
import {
  appendExtraProblems,
  appendTutorMessage,
  assertInsideRoot,
  buildCourseTree,
  clearTutorChat,
  createChapter,
  deleteChapter,
  ensureWorkbenchInitialized,
  extractBlueprintVisualBlock,
  getChapter,
  getBaseVisual,
  updateLearnerChapterMeta,
  updateStudyProgress,
  getChapterUploadPath,
  listChapters,
  readHistorySnapshot,
  readStyleGuide,
  saveChapterUpload,
  stripBlueprintVisualBlock,
  updateChapter,
  writeStyleGuide,
} from './storage.js';
import {
  listLocalTranscriptFiles,
  parseLocalTranscriptMarkdown,
} from './localTranscripts.js';
import {
  cancelRun,
  evictAllWarmTutorWorkers,
  evictWarmTutorWorker,
  runAntigravityTask,
  runWarmTutorTurn,
  warmupTutorWorker,
} from './engines.js';
import {
  buildAtriPromptSection,
  getPreviewStickers,
  loadStickerIndex,
  readAtriPersonaGuide,
  resolveStickerFileById,
} from './atri.js';

const app = express();
app.set('trust proxy', 'loopback');
app.use((req, res, next) => {
  // Keep proxy traffic locked even if the passcodes are removed while the tunnel runs.
  const forwarded = req.get('x-forwarded-for') || req.get('x-forwarded-proto') || req.get('cf-ray');
  if (forwarded && !hasPublicSharingPasscodes(loadConfig())) {
    return res.status(503).set('Cache-Control', 'no-store').json({ error: '公网分享需要同时设置朋友访问口令和管理口令' });
  }
  next();
});
app.use(express.json({ limit: '35mb' }));

// ---------- Auth & Learner Profiles ----------
app.get('/api/auth/session', (req, res) => {
  const cfg = loadConfig();
  res.set('Cache-Control', 'no-store');
  if (cfg.courseRoot && fs.existsSync(cfg.courseRoot)) {
    ensureWorkbenchInitialized(cfg.courseRoot);
  }
  const session = resolveRequestSession(req, cfg);
  if (!session.authenticated) {
    return res.json({
      authEnabled: true,
      publicShareReady: hasPublicSharingPasscodes(cfg),
      authenticated: false,
      role: null,
      profile: null,
      profiles: [],
    });
  }
  res.json({
    authEnabled: session.authEnabled,
    publicShareReady: hasPublicSharingPasscodes(cfg),
    authenticated: true,
    role: session.role,
    profile: session.profile,
    profiles: listProfiles(cfg.courseRoot, cfg),
  });
});

app.post('/api/auth/unlock', (req, res) => {
  if (!checkUnlockRateLimit(req)) {
    return res.status(429).json({ error: '口令尝试次数过多，请等待 5 分钟后再试' });
  }
  const cfg = loadConfig();
  if (cfg.courseRoot && fs.existsSync(cfg.courseRoot)) {
    ensureWorkbenchInitialized(cfg.courseRoot);
  }
  const passcode = String(req.body?.passcode || '').trim();
  if (!passcode) {
    return res.status(400).json({ error: '请输入访问口令' });
  }

  const adminMatch = matchAdminPasscode(passcode, cfg);
  const siteMatch = hasSitePasscode(cfg) && matchSitePasscode(passcode, cfg);
  if (adminMatch && siteMatch) {
    recordUnlockFailure(req);
    return res.status(503).json({ error: '朋友访问口令和管理口令必须不同，请在本机修正配置' });
  }
  if (adminMatch) {
    clearUnlockFailures(req);
    const ownerProfile = findProfile(cfg.courseRoot, cfg, 'owner');
    const token = signSessionToken({ role: 'admin', profileId: 'owner' }, cfg);
    writeSessionCookie(req, res, token);
    return res.json({
      ok: true,
      token,
      authEnabled: isPublicGateEnabled(cfg),
      authenticated: true,
      role: 'admin',
      profile: ownerProfile,
      profiles: listProfiles(cfg.courseRoot, cfg),
    });
  }

  if (siteMatch) {
    clearUnlockFailures(req);
    const current = resolveRequestSession(req, cfg);
    const keepProfile =
      current.profile && !current.profile.isOwner ? current.profile : null;
    const token = signSessionToken({ role: 'member', profileId: keepProfile?.id || null }, cfg);
    writeSessionCookie(req, res, token);
    return res.json({
      ok: true,
      token,
      authEnabled: true,
      authenticated: true,
      role: 'member',
      profile: keepProfile,
      profiles: listProfiles(cfg.courseRoot, cfg),
    });
  }

  recordUnlockFailure(req);
  res.status(401).json({ error: '口令不正确，请重新输入' });
});

app.post('/api/auth/profiles', (req, res) => {
  const cfg = loadConfig();
  const session = resolveRequestSession(req, cfg);
  if (!session.authenticated) {
    return res.status(401).json({ error: '请先输入访问口令', authRequired: true });
  }
  try {
    ensureWorkbenchInitialized(cfg.courseRoot);
    const { profile, created } = createOrSelectFriendProfile(cfg.courseRoot, cfg, req.body?.name);
    const token = session.authEnabled
      ? signSessionToken({ role: session.role, profileId: profile.id }, cfg)
      : '';
    if (token) writeSessionCookie(req, res, token);
    res.json({
      ok: true,
      created,
      token: token || undefined,
      role: session.role,
      profile,
      profiles: listProfiles(cfg.courseRoot, cfg),
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/auth/select-profile', (req, res) => {
  const cfg = loadConfig();
  const session = resolveRequestSession(req, cfg);
  if (!session.authenticated) {
    return res.status(401).json({ error: '请先输入访问口令', authRequired: true });
  }
  const targetId = String(req.body?.profileId || '').trim();
  if (!targetId) return res.status(400).json({ error: '请选择学习档案' });
  if (targetId === 'owner' && session.authEnabled && session.role !== 'admin') {
    return res.status(403).json({ error: '管理员档案受保护，请输入管理口令后再进入' });
  }
  const profile = findProfile(cfg.courseRoot, cfg, targetId);
  if (!profile) return res.status(404).json({ error: '未找到该学习档案' });
  const token = session.authEnabled
    ? signSessionToken({ role: session.role, profileId: profile.id }, cfg)
    : '';
  if (token) writeSessionCookie(req, res, token);
  res.json({
    ok: true,
    token: token || undefined,
    role: session.role,
    profile,
    profiles: listProfiles(cfg.courseRoot, cfg),
  });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/')) return next();
  const cfg = loadConfig();
  const session = resolveRequestSession(req, cfg);
  if (!session.authenticated) {
    return res.status(401).json({ error: '请先输入访问口令进入工作台', authRequired: true });
  }
  if (!session.profileId) {
    return res.status(403).json({ error: '请先选择或创建你的个人学习档案', profileRequired: true });
  }
  req.workbenchSession = session;
  next();
});

function requireAdmin(req, res) {
  if (req.workbenchSession?.role === 'admin') return true;
  res.status(403).json({ error: '当前为朋友共学权限，仅管理员可执行此管理操作' });
  return false;
}

function reqProfileId(req) {
  return req.workbenchSession?.profileId || 'owner';
}

// ---------- Config & Health ----------
app.get('/api/config', (req, res) => {
  const cfg = loadConfig();
  const isAdmin = req.workbenchSession?.role === 'admin';
  const codex = getApiConnection(cfg, 'codex');
  const agy = getApiConnection(cfg, 'antigravity');
  const courseExists = Boolean(cfg.courseRoot && fs.existsSync(cfg.courseRoot));
  if (courseExists) {
    ensureWorkbenchInitialized(cfg.courseRoot);
  }
  const atriStickers = loadStickerIndex(cfg);
  const atriPersonaReady = Boolean(readAtriPersonaGuide(cfg));
  res.json({
    config: publicConfig(cfg, { redactHostPaths: !isAdmin }),
    status: {
      courseExists,
      codexReady: Boolean(codex.apiKey && codex.baseUrl && cfg.codexModel),
      codexBaseUrl: isAdmin ? codex.baseUrl : '',
      agyReady: Boolean(agy.apiKey && agy.baseUrl && cfg.agyModel && (cfg.agyTutorModel || cfg.agyModel)),
      agyBaseUrl: isAdmin ? agy.baseUrl : '',
      atriPersonaReady,
      atriStickersReady: atriStickers.ready,
      atriStickerCount: atriStickers.list.length,
    },
    models: {
      codex: configuredModels(cfg.codexModel),
      antigravity: configuredModels(cfg.agyModel, cfg.agyTutorModel),
    },
  });
});

function configuredModels(...models) {
  return [...new Set(models.filter(Boolean))].map(id => ({ id, label: id }));
}

app.post('/api/models/refresh', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  res.json({
    antigravity: configuredModels(cfg.agyModel, cfg.agyTutorModel),
    codex: configuredModels(cfg.codexModel),
    live: false,
  });
});

app.put('/api/config', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const currentCfg = loadConfig();
  const allowed = [
    'courseRoot',
    'codexApiProtocol',
    'codexApiBaseUrl',
    'codexApiKey',
    'codexApiKeyClear',
    'agyApiProtocol',
    'agyApiBaseUrl',
    'agyApiKey',
    'agyApiKeyClear',
    'codexModel',
    'codexEffort',
    'agyModel',
    'agyTutorModel',
    'agyEffort',
    'proxyUrl',
    'atriEnabled',
    'atriDir',
    'atriUserAddress',
    'atriStickerStyle',
    'chapterCapstone',
    'ownerProfileName',
    'sitePasscode',
    'sitePasscodeClear',
    'adminPasscode',
    'adminPasscodeClear',
  ];
  const patch = {};
  for (const key of allowed) {
    if (key in (req.body || {})) patch[key] = req.body[key];
  }
  const lockLocalPaths = isPublicGateEnabled(currentCfg) || process.env.WORKBENCH_LOCK_PATHS === '1';
  if (lockLocalPaths) {
    if ('courseRoot' in patch && String(patch.courseRoot || '').trim() !== currentCfg.courseRoot) {
      return res.status(403).json({
        error: '已开启公网共享保护，禁止通过网页修改本地课程磁盘目录；如需调整请直接编辑服务器 workbench.config.json',
      });
    }
    if ('atriDir' in patch && String(patch.atriDir || '').trim() !== currentCfg.atriDir) {
      return res.status(403).json({
        error: '已开启公网共享保护，禁止通过网页修改本地 Atri 目录；如需调整请直接编辑服务器 workbench.config.json',
      });
    }
  }
  if ('courseRoot' in patch) {
    const candidate = typeof patch.courseRoot === 'string' ? patch.courseRoot.trim() : '';
    if (!candidate) {
      return res.status(400).json({ error: '课程根目录不能为空' });
    }
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) {
      return res.status(400).json({ error: '课程根目录不存在或不是文件夹' });
    }
    try {
      getWorkbenchDir(candidate);
    } catch (err) {
      return res.status(403).json({ error: err.message });
    }
    patch.courseRoot = candidate;
  }
  try {
    if (patch.courseRoot) {
      ensureWorkbenchInitialized(patch.courseRoot);
    }
    const next = saveConfig(patch);
    if (
      ['agyModel', 'agyTutorModel', 'agyEffort', 'proxyUrl', 'courseRoot', 'atriEnabled', 'atriDir', 'atriUserAddress', 'atriStickerStyle'].some(
        (k) => k in patch
      )
    ) {
      evictAllWarmTutorWorkers();
    }
    if (!patch.courseRoot && next.courseRoot && fs.existsSync(next.courseRoot)) {
      ensureWorkbenchInitialized(next.courseRoot);
    }
    // Keep the owner's active session valid when updating or enabling passcodes
    if (isPublicGateEnabled(next)) {
      const token = signSessionToken({ role: 'admin', profileId: reqProfileId(req) }, next);
      writeSessionCookie(req, res, token);
    } else if (isPublicGateEnabled(currentCfg) && !isPublicGateEnabled(next)) {
      clearSessionCookie(res);
    }
    res.json({ ok: true, config: publicConfig(next) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// ---------- Course File Tree & Preview ----------
app.get('/api/tree', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const showTmp = req.query.showTmp === 'true';
  const tree = buildCourseTree(cfg.courseRoot, { showTmp });
  res.json({ courseRoot: cfg.courseRoot, tree });
});

app.get('/api/file-raw', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const rel = String(req.query.path || '');
  if (!rel) return res.status(400).json({ error: 'missing path' });
  try {
    const abs = assertInsideRoot(cfg.courseRoot, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      return res.status(404).json({ error: 'file not found' });
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (/\.(?:html?|xhtml|svg|xml|mhtml?)$/i.test(abs)) {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    res.sendFile(abs);
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

app.get('/api/file-text', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const rel = String(req.query.path || '');
  if (!rel) return res.status(400).json({ error: 'missing path' });
  try {
    const abs = assertInsideRoot(cfg.courseRoot, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      return res.status(404).json({ error: 'file not found' });
    }
    const stat = fs.statSync(abs);
    if (stat.size > 2 * 1024 * 1024) {
      return res.status(413).json({ error: '文件超过 2MB，请使用原生预览或下载打开' });
    }
    res.json({ path: rel, content: fs.readFileSync(abs, 'utf8') });
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

// ---------- Atri Local Sticker Serving (Read-Only) ----------
app.get('/api/atri/sticker-id/:id', (req, res) => {
  const cfg = loadConfig();
  const resolved = resolveStickerFileById(cfg, req.params.id);
  if (!resolved) return res.status(404).json({ error: 'sticker not found' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved.absPath);
});

app.get('/api/atri/stickers/preview', (req, res) => {
  const cfg = loadConfig();
  const style = String(req.query.style || cfg.atriStickerStyle || 'mixed');
  res.json({ stickers: getPreviewStickers(cfg, style) });
});

// ---------- Style Guide ----------
app.get('/api/style-guide', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  res.json({ content: readStyleGuide(cfg.courseRoot) });
});

app.put('/api/style-guide', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const content = String(req.body?.content || '');
    writeStyleGuide(cfg.courseRoot, content);
    res.json({ ok: true, content });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

// ---------- Units & Learning Path ----------
app.get('/api/units', (req, res) => {
  const cfg = loadConfig();
  try {
    res.json(getLearningPath(cfg.courseRoot, { profileId: reqProfileId(req) }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.put('/api/units', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const incoming = Array.isArray(req.body) ? req.body : req.body?.units;
    writeUnits(cfg.courseRoot, incoming);
    res.json({ ok: true, ...getLearningPath(cfg.courseRoot, { profileId: reqProfileId(req) }) });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.patch('/api/units/:unitId', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const units = readUnits(cfg.courseRoot);
    const idx = units.findIndex((u) => u.id === req.params.unitId);
    if (idx === -1) return res.status(404).json({ error: '未找到对应的章' });
    const next = units.map((u, i) =>
      i === idx && typeof req.body?.overviewNote === 'string'
        ? { ...u, overviewNote: req.body.overviewNote }
        : u
    );
    writeUnits(cfg.courseRoot, next);
    res.json({ ok: true, ...getLearningPath(cfg.courseRoot, { profileId: reqProfileId(req) }) });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/units/:unitId/sections', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const result = ensureSectionChapter(cfg.courseRoot, req.params.unitId, req.body?.key);
    res.json(result);
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

// ---------- Chapters ----------
app.get('/api/chapters', (req, res) => {
  const cfg = loadConfig();
  res.json({ chapters: listChapters(cfg.courseRoot, { profileId: reqProfileId(req) }) });
});

app.post('/api/chapters', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const payload = { ...(req.body || {}) };
    if (!payload.sectionKey && typeof payload.title === 'string') {
      const parsed = parseSectionKey(payload.title);
      if (parsed) payload.sectionKey = parsed;
    }
    if (!payload.unitId && payload.sectionKey) {
      const matched = matchUnitForSectionKey(readUnits(cfg.courseRoot), payload.sectionKey);
      if (matched) payload.unitId = matched;
    }
    const chapter = createChapter(cfg.courseRoot, payload);
    res.json({ chapter });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.get('/api/chapters/:id', (req, res) => {
  const cfg = loadConfig();
  const chapter = getChapter(cfg.courseRoot, req.params.id, { profileId: reqProfileId(req) });
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });
  res.json({ chapter });
});

app.put('/api/chapters/:id', (req, res) => {
  const profileId = reqProfileId(req);
  const bodyKeys = Object.keys(req.body || {});
  const onlySectionProgress = bodyKeys.length === 1 && bodyKeys[0] === 'sectionProgress';
  if (onlySectionProgress) {
    const cfg = loadConfig();
    runDailyBackup(cfg.courseRoot);
    try {
      const chapter = updateLearnerChapterMeta(
        cfg.courseRoot,
        req.params.id,
        { sectionProgress: req.body?.sectionProgress },
        { profileId }
      );
      if (!chapter) return res.status(404).json({ error: 'chapter not found' });
      return res.json({ chapter });
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
  }
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const existing = getChapter(cfg.courseRoot, req.params.id, { profileId });
    if (!existing) return res.status(404).json({ error: 'chapter not found' });
    const patch = { ...(req.body || {}) };
    if (typeof patch.title === 'string' && !('sectionKey' in patch) && !existing.sectionKey) {
      const parsed = parseSectionKey(patch.title);
      if (parsed) {
        patch.sectionKey = parsed;
        if (!('unitId' in patch) && !existing.unitId) {
          const matched = matchUnitForSectionKey(readUnits(cfg.courseRoot), parsed);
          if (matched) patch.unitId = matched;
        }
      }
    }
    let sectionPatch = null;
    if (profileId !== 'owner' && 'sectionProgress' in patch) {
      sectionPatch = patch.sectionProgress;
      delete patch.sectionProgress;
    }
    const updatedBase = updateChapter(cfg.courseRoot, req.params.id, patch);
    if (!updatedBase) return res.status(404).json({ error: 'chapter not found' });
    const chapter = sectionPatch
      ? updateLearnerChapterMeta(cfg.courseRoot, req.params.id, { sectionProgress: sectionPatch }, { profileId })
      : getChapter(cfg.courseRoot, req.params.id, { profileId });
    res.json({ chapter });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/chapters/:id/section-progress', (req, res) => {
  const cfg = loadConfig();
  runDailyBackup(cfg.courseRoot);
  try {
    const chapter = updateLearnerChapterMeta(
      cfg.courseRoot,
      req.params.id,
      { sectionProgress: req.body?.sectionProgress },
      { profileId: reqProfileId(req) }
    );
    if (!chapter) return res.status(404).json({ error: 'chapter not found' });
    res.json({ chapter });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/chapters/:id/open', (req, res) => {
  const cfg = loadConfig();
  try {
    const chapter = updateLearnerChapterMeta(
      cfg.courseRoot,
      req.params.id,
      { lastOpenedAt: new Date().toISOString(), touchUpdatedAt: false },
      { profileId: reqProfileId(req) }
    );
    if (!chapter) return res.status(404).json({ error: 'chapter not found' });
    res.json({ ok: true, lastOpenedAt: chapter.lastOpenedAt });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.post('/api/chapters/:id/complete', (req, res) => {
  const cfg = loadConfig();
  runDailyBackup(cfg.courseRoot);
  try {
    const completed = Boolean(req.body?.completed);
    const chapter = updateLearnerChapterMeta(
      cfg.courseRoot,
      req.params.id,
      { completedAt: completed ? new Date().toISOString() : null },
      { profileId: reqProfileId(req) }
    );
    if (!chapter) return res.status(404).json({ error: 'chapter not found' });
    res.json({ chapter });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.get('/api/chapters/:id/next', (req, res) => {
  const cfg = loadConfig();
  const profileId = reqProfileId(req);
  try {
    const exists = getChapter(cfg.courseRoot, req.params.id, { profileId });
    if (!exists) return res.status(404).json({ error: 'chapter not found' });
    res.json(findNextSection(cfg.courseRoot, req.params.id, { profileId }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ---------- Material jobs: 生成 (whole chapter or one section) & 校验 ----------
app.get('/api/jobs', (_req, res) => {
  res.json(getJobsStateWithStatus());
});

app.post('/api/jobs/cancel', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ ok: cancelActiveJob() });
});

function startJobRoute(req, res, options) {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const result = startJob(cfg.courseRoot, options, { config: cfg });
    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
}

app.post('/api/units/:unitId/generate', (req, res) => {
  startJobRoute(req, res, {
    kind: 'generate',
    unitId: req.params.unitId,
    force: Boolean(req.body?.force),
    includeCapstone: req.body?.includeCapstone,
  });
});

app.post('/api/units/:unitId/verify', (req, res) => {
  startJobRoute(req, res, { kind: 'verify', unitId: req.params.unitId });
});

app.post('/api/chapters/:id/generate', (req, res) => {
  startJobRoute(req, res, { kind: 'generate', chapterIds: [req.params.id], force: req.body?.force !== false });
});

app.post('/api/chapters/:id/verify', (req, res) => {
  startJobRoute(req, res, { kind: 'verify', chapterIds: [req.params.id] });
});

const BACKUP_ROOT = process.env.STUDY_BACKUP_DIR || path.join(APP_ROOT, 'progress-backups');

function runDailyBackup(courseRoot) {
  try {
    const result = backupStudyProgress(courseRoot, BACKUP_ROOT);
    if (result && !result.skipped) console.log(`[study-workbench] 学习进度已备份到 ${result.dir}（${result.copied} 个文件）`);
  } catch (err) {
    console.error('[study-workbench] 学习进度备份失败:', err.message);
  }
}

app.post('/api/chapters/:id/study-progress', (req, res) => {
  const cfg = loadConfig();
  runDailyBackup(cfg.courseRoot);
  try {
    const chapter = updateStudyProgress(cfg.courseRoot, req.params.id, req.body, {
      profileId: reqProfileId(req),
    });
    if (!chapter) return res.status(404).json({ error: '当前章节不存在' });
    res.json({ chapter });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ---------- Today, spaced review & mock exam ----------
app.get('/api/study/overview', (req, res) => {
  const cfg = loadConfig();
  try {
    res.json(getStudyOverview(cfg.courseRoot, new Date(), { profileId: reqProfileId(req) }));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.get('/api/exam/pool', (req, res) => {
  const cfg = loadConfig();
  const profileId = reqProfileId(req);
  try {
    res.json({
      pool: getExamPool(cfg.courseRoot, { profileId }),
      results: readExamResults(cfg.courseRoot, { profileId }).slice(0, 10),
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.post('/api/exam/results', (req, res) => {
  const cfg = loadConfig();
  runDailyBackup(cfg.courseRoot);
  try {
    res.json({ result: appendExamResult(cfg.courseRoot, req.body, { profileId: reqProfileId(req) }) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.delete('/api/chapters/:id', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    evictWarmTutorWorker(req.params.id);
    const ok = deleteChapter(cfg.courseRoot, req.params.id);
    res.json({ ok });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.get('/api/chapters/:id/history/:filename', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const content = readHistorySnapshot(cfg.courseRoot, req.params.id, req.params.filename);
  if (content === null) return res.status(404).json({ error: 'snapshot not found' });
  res.json({ filename: req.params.filename, content });
});

app.get('/api/chapters/:id/uploads/:filename', (req, res) => {
  const cfg = loadConfig();
  const abs = getChapterUploadPath(cfg.courseRoot, req.params.id, req.params.filename, {
    profileId: reqProfileId(req),
  });
  if (!abs) return res.status(404).json({ error: 'upload not found' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(abs);
});

app.post('/api/chapters/:id/tutor/clear', (req, res) => {
  const cfg = loadConfig();
  const profileId = reqProfileId(req);
  evictWarmTutorWorker(req.params.id, profileId);
  const updated = clearTutorChat(cfg.courseRoot, req.params.id, { profileId });
  if (!updated) return res.status(404).json({ error: 'chapter not found' });
  res.json({ chapter: updated });
});

app.post('/api/tutor/warmup', (req, res) => {
  const cfg = loadConfig();
  const chapterId = String(req.body?.chapterId || '').trim();
  if (!chapterId) return res.status(400).json({ error: 'chapterId required' });
  const chapter = getChapter(cfg.courseRoot, chapterId);
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });
  const tutorModel = cfg.agyTutorModel || cfg.agyModel;
  const state = warmupTutorWorker({
    chapterId,
    cwd: cfg.courseRoot,
    model: tutorModel,
    effort: cfg.agyEffort,
    config: cfg,
  });
  res.json({ ok: true, state, model: tutorModel });
});

function mergePreservedExtraProblems(existingBase, incomingVisual) {
  const extraProblems = (existingBase?.problems || []).filter((p) => p.tier === 'extra');
  if (extraProblems.length === 0) return incomingVisual;
  const knownKeys = new Set((incomingVisual.problems || []).map((p) => problemKey(p)));
  const knownIds = new Set((incomingVisual.problems || []).map((p) => p.id));
  const preserved = [];
  for (const extra of extraProblems) {
    const key = problemKey(extra);
    if (knownKeys.has(key)) continue;
    let id = extra.id;
    while (knownIds.has(id)) {
      id = `extra_${crypto.randomUUID().slice(0, 8)}`;
    }
    knownKeys.add(key);
    knownIds.add(id);
    preserved.push(id === extra.id ? extra : { ...extra, id });
  }
  if (preserved.length === 0) return incomingVisual;
  return {
    ...incomingVisual,
    problems: [...(incomingVisual.problems || []), ...preserved],
  };
}

// ---------- AI Structuring: Turn Raw Codex Blueprint into CCF-A Visual JSON ----------
app.post('/api/chapters/:id/extract-visual', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const profileId = reqProfileId(req);
  const chapter = getChapter(cfg.courseRoot, req.params.id, { profileId });
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });
  if (!chapter.blueprint?.trim()) {
    return res.status(400).json({ error: '当前章节没有可结构化的 Codex 原文骨架' });
  }

  // First check if blueprint already embeds a valid workbench-blueprint JSON block
  const embedded = extractBlueprintVisualBlock(chapter.blueprint);
  if (embedded && !req.body?.force) {
    const merged = mergePreservedExtraProblems(getBaseVisual(cfg.courseRoot, chapter.id), embedded);
    const updated = updateChapter(cfg.courseRoot, chapter.id, { visual: merged });
    return res.json({ chapter: updated, visual: updated.visual, source: 'embedded' });
  }

  const prompt = [
    '你是一个严谨的数学教研结构化抽取器。请把下面 Codex 产出的高数学习骨架与选题文本，严格抽取成用于学术可视化图谱渲染的 JSON。',
    '不要调用任何文件工具，不要解释，直接输出唯一一个 ```workbench-blueprint ... ``` 代码块（合法 JSON，所有 LaTeX 反斜杠必须双写转义，例如 \\\\int、\\\\frac）。',
    '',
    '【目标 JSON 结构】',
    VISUAL_SCHEMA_GUIDE,
    '',
    '【抽取要求】',
    '1. graph.layers 控制在 2–3 层（如 STAGE I 概念根基 → STAGE II 题眼方法分流 → STAGE III 校验/应用），每层 2 个核心节点，edges 用 3–6 条关键转化关系连起来；',
    '2. problems 保留原文全部例题、变式题与真题坐标，独立练习题的 hint/keySteps 单独放字段里（不要混进 statement）；',
    '3. pitfalls 提炼 2–4 条最易错点及当场可执行的自查动作；',
    '4. 严禁编造原文未提到的考题年份或页码。',
    '',
    '【待抽取的 Codex 原文骨架】',
    stripBlueprintVisualBlock(chapter.blueprint).slice(0, 14000),
  ].join('\n');

  try {
    const { runId, promise } = runAntigravityTask({
      cwd: cfg.courseRoot,
      prompt,
      config: cfg,
      model: cfg.agyTutorModel || cfg.agyModel,
      onEvent: () => {},
    });
    res.on('close', () => {
      if (!res.writableEnded) cancelRun(runId);
    });
    const result = await promise;
    if (result.cancelled) return res.status(409).json({ error: '本次 API 请求已取消。' });
    let parsed = extractBlueprintVisualBlock(result.text);
    if (!parsed) {
      const jsonMatch = result.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      }
    }
    if (!isBlueprintVisual(parsed)) {
      throw new Error('未能解析出合法的结构化图谱 JSON，请重试');
    }
    const current = getChapter(cfg.courseRoot, chapter.id);
    if (!current || current.blueprint !== chapter.blueprint) {
      return res.status(409).json({ error: '骨架已变更，请基于最新版本抽取图谱。' });
    }
    const merged = mergePreservedExtraProblems(getBaseVisual(cfg.courseRoot, chapter.id), parsed);
    const updated = updateChapter(cfg.courseRoot, chapter.id, { visual: merged });
    res.json({ chapter: updated, visual: updated.visual, source: 'extracted' });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || '图谱抽取失败' });
  }
});

// ---------- Targeted Extra Drill for Unfamiliar / Stuck Weak Points ----------
app.post('/api/chapters/:id/extra-drill', async (req, res) => {
  const cfg = loadConfig();
  const profileId = reqProfileId(req);
  const chapter = getChapter(cfg.courseRoot, req.params.id, { profileId });
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });

  const focusNote = String(req.body?.focusNote || '').trim();
  const visual = chapter.visual || {
    sectionTitle: chapter.title,
    sources: [],
    graph: { layers: [], edges: [] },
    problems: [],
    pitfalls: [],
  };

  const stuckProbs = (visual.problems || []).filter((p) => p.status === 'stuck');
  const uncheckedPits = (visual.pitfalls || []).filter((p) => !p.checked);
  const weakNodes = (visual.graph?.layers || [])
    .flatMap((l) => l.nodes || [])
    .filter((n) => n.mastery === 'watch' || n.mastery === 'new');

  if (!focusNote && stuckProbs.length === 0 && uncheckedPits.length === 0 && weakNodes.length === 0) {
    return res.status(400).json({
      error: '还没有标出不熟的题或薄弱点；做题时点「不稳·进复盘」或输入你想加练的考点即可定向出题',
    });
  }

  const existingStatements = (visual.problems || [])
    .map((p) => `- ${p.label}: ${p.statement.replace(/\s+/g, ' ').slice(0, 120)}`)
    .join('\n');

  const weakSummary = [
    focusNote ? `【学生明确点名想加练的方向】\n${focusNote}` : '',
    stuckProbs.length > 0
      ? `【学生做题标为“不稳/卡壳”的题目】\n${stuckProbs
          .map((p) => `- ${p.label}（${p.source || ''}）：${p.statement.replace(/\s+/g, ' ').slice(0, 160)}`)
          .join('\n')}`
      : '',
    uncheckedPits.length > 0
      ? `【右侧尚未核验的薄弱点】\n${uncheckedPits
          .map((p) => `- ${p.title}${p.symptom ? `（${p.symptom}）` : ''}`)
          .join('\n')}`
      : '',
    weakNodes.length > 0
      ? `【知识图谱里标为盯防/新学的节点】\n${weakNodes
          .slice(0, 4)
          .map((n) => `- ${n.title}${n.cue ? `：${n.cue}` : ''}`)
          .join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const prompt = [
    '你是一位熟悉高等数学课程和考试的出题教研专家。',
    `当前学习章节/板块：${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
    textbookSourceRules(cfg.courseRoot, null, chapter, 'section'),
    '',
    '请严格针对下面【学生当前暴露出的不熟/卡壳部分】，精准命制 **2～3 道** 全新的、防剧透的定向加练变式题（不要与已有题单重题，难度贴近进阶/期末真题，其中若薄弱点涉及概念或边界条件，可含 1 道选填辨析题）。',
    '不要调用任何文件工具，不要解释寒暄，直接输出唯一一个 ```json ... ``` 代码块，内容为 JSON 数组（LaTeX 反斜杠必须双写转义如 \\\\int、\\\\frac）：',
    '```json',
    '[',
    '  {',
    '    "label": "定向加练 #1",',
    '    "sectionHint": "对应的核心分点关键词",',
    '    "source": "自拟 · 定向加练，或改编自某来源及具体坐标",',
    '    "statement": "完整题面（Markdown + LaTeX，绝不剧透解法提示）",',
    '    "hint": "最小 1 步落笔提示",',
    '    "keySteps": "关键步骤与最终结果"',
    '  }',
    ']',
    '```',
    '',
    weakSummary,
    existingStatements ? `\n【本章已有题目（严禁重复）】\n${existingStatements}` : '',
  ].join('\n');

  try {
    const { runId, promise } = runAntigravityTask({
      cwd: cfg.courseRoot,
      prompt,
      config: cfg,
      model: cfg.agyTutorModel || cfg.agyModel,
      onEvent: () => {},
    });
    res.on('close', () => {
      if (!res.writableEnded) cancelRun(runId);
    });
    const result = await promise;
    if (result.cancelled) return res.status(409).json({ error: '本次 API 请求已取消。' });
    const blockMatch = result.text.match(/```(?:json)?\s*\r?\n([\s\S]*?)```/i);
    const rawJson = blockMatch?.[1]?.trim() || result.text.match(/\[[\s\S]*\]/)?.[0] || '';
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error('未能解析出有效的定向加练题目，请重试');
    }
    const current = getChapter(cfg.courseRoot, chapter.id, { profileId });
    if (!current || current.blueprint !== chapter.blueprint) {
      return res.status(409).json({ error: '骨架已变更，请基于最新题单生成加练。' });
    }
    const currentProblems = current.visual?.problems || [];
    const existingExtraCount = currentProblems.filter((p) => p.tier === 'extra').length;
    const existingKeys = new Set(currentProblems.map((p) => problemKey(p)));
    const added = [];
    for (const item of parsed.slice(0, 3)) {
      const statement = String(item?.statement || '').trim();
      if (!statement) continue;
      const candidate = {
        id: `extra_${crypto.randomUUID().slice(0, 8)}`,
        label: String(item.label || `定向加练 #${existingExtraCount + added.length + 1}`).trim(),
        tier: 'extra',
        sectionHint: String(item.sectionHint || '').trim() || undefined,
        source: String(item.source || '定向加练 · 针对薄弱项').trim(),
        statement,
        hint: String(item.hint || '').trim() || undefined,
        keySteps: String(item.keySteps || '').trim() || undefined,
        status: 'todo',
      };
      const key = problemKey(candidate);
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      added.push(candidate);
    }

    if (added.length === 0) {
      throw new Error('生成的加练题为空或与现有题单重复，请重试');
    }
    const updated = appendExtraProblems(cfg.courseRoot, chapter.id, added, { profileId });
    res.json({ chapter: updated, added });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message || '生成定向加练失败' });
  }
});

// ---------- Explicit Local Markdown Imports ----------
app.get('/api/transcripts/local-files', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  res.json({ localTranscripts: listLocalTranscriptFiles(cfg.courseRoot) });
});

function localMarkdownPath(courseRoot, input, directory) {
  const rel = String(input || '').split(String.fromCharCode(92)).join('/');
  const prefix = 'output/' + directory + '/';
  const filename = rel.startsWith(prefix) ? rel.slice(prefix.length) : '';
  if (!filename || filename.includes('/') || filename.includes(':') || path.extname(filename).toLowerCase() !== '.md') {
    throw Object.assign(new Error('请选择工作台目录中的 Markdown 文件'), { status: 400 });
  }
  const root = assertInsideRoot(courseRoot, prefix);
  const file = assertInsideRoot(root, filename);
  const info = fs.statSync(file, { throwIfNoEntry: false });
  if (!info?.isFile()) throw Object.assign(new Error('文件不存在'), { status: 404 });
  if (info.size > maxBlueprintBytes) throw Object.assign(new Error('Markdown 文件超过 2 MB'), { status: 413 });
  return { file, rel };
}

app.get('/api/transcripts/local', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    const { file, rel } = localMarkdownPath(cfg.courseRoot, req.query.path, '对话记录');
    const parsed = parseLocalTranscriptMarkdown(file);
    if (!parsed) return res.status(404).json({ error: '文件不存在' });
    res.json({ transcript: { ...parsed, relPath: rel } });
  } catch (error) {
    res.status(error.status || 403).json({ error: error.message });
  }
});

app.get('/api/blueprints/local', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  if (!req.query.path) {
    return res.json({ files: listLocalTranscriptFiles(cfg.courseRoot).filter((file) => file.tag === '教研骨架') });
  }
  try {
    const { file } = localMarkdownPath(cfg.courseRoot, req.query.path, '教研骨架');
    const markdown = fs.readFileSync(file, 'utf8');
    res.json({ markdown, preview: previewBlueprint(markdown, path.basename(file, '.md')) });
  } catch (error) {
    res.status(error.status || 403).json({ error: error.message });
  }
});

app.post('/api/blueprints/preview', (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    res.json({ preview: previewBlueprint(req.body?.markdown, req.body?.title) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

app.post('/api/blueprints/import', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  try {
    res.json({ chapter: importBlueprint(cfg.courseRoot, req.body || {}) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ---------- Dual Engine SSE Runners ----------
function setupSse(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // ignore broken pipe
      }
    }
  }, 15000);
  res.on('close', () => clearInterval(heartbeat));
  return (payload) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };
}

function buildTutorPrompt({
  chapter,
  message,
  quote,
  sectionLabel = '',
  problemContext,
  imageAbsPaths = [],
  isFirstTurn,
  courseRoot,
  config,
  suppressStickers = false,
  userAddressOverride,
}) {
  const parts = [];

  if (isFirstTurn) {
    const pitfallsSummary = (chapter.visual?.pitfalls || [])
      .map((p) => `- ${p.title}${p.checked ? '（已核验）' : ''}：${p.checkAction || p.symptom || ''}`)
      .join('\n');
    const problemsSummary = (chapter.visual?.problems || [])
      .map((p) => `- [${p.tier}] ${p.label}（${p.source || '自编'}）：${p.statement.replace(/\s+/g, ' ').slice(0, 140)}`)
      .join('\n');

    const atriBlock = buildAtriPromptSection(config, { suppressStickers, userAddressOverride });

    parts.push(
      config?.atriEnabled !== false
        ? '你现在是 Atri，在学生的本地高等数学学习工作台中担任一对一陪学伙伴，目标：掌握高等数学（上）的概念与方法。'
        : '你现在是学生的专属高等数学一对一陪学老师，目标：掌握高等数学（上）的概念与方法。',

      `当前章节：${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
      textbookSourceRules(courseRoot, null, chapter, 'section'),
      chapter.resumeNote ? `上次断点：${chapter.resumeNote}` : '',
      ''
    );

    if (atriBlock) {
      parts.push(atriBlock, '');
    }

    parts.push(
      '【务必遵守的学习习惯与陪学纪律】',
      '1. 小步推进：一次只讲清一个小考点或推进一小步，切忌一次倾倒长篇大论。简单代入与常数化简直接写完，把选方法、关键变形留给学生。',
      '2. 算式落地：系数、负号、微分（如 $\\mathrm{d}x$）必须落在用到的那一行，不跳步；行内公式用 `$...$`，关键步骤用 `$$...$$`。',
      '3. 批改手写作答：学生会通过界面「拍草稿」或粘贴图片上传手写作答。图片由本轮请求直接提供。请逐张看清手写步骤，先明确说“对到哪一行”，再逐处把「原式」和「订正后」分行写清；若学生说“一次说完”，一次性列出所有错误并给 1 条当场自查动作。看不清的地方明确指出。',
      '4. 响应学生高频短口令：',
      '   - 「继续」：自然衔接上一轮推进下一小步或出下一道防剧透变式；',
      '   - 「没思路」：只给 1 条最小落笔起点，绝不剧透完整过程；',
      '   - 「给答案」：只给最终结果，不展开过程；',
      '   - 「标准写法」：给出规范完整步骤与当场自查动作；',
      '   - 「跳过」：直接跳过同类题，推进下一个新考点；',
      '   - 「记作薄弱点」：把卡点提炼成一句清晰的错因与当场自查动作，提醒隔天混练复查；',
      '   - 「今天到这」：简洁总结今天已稳与待练，并在末尾单起一行写清「下次从哪里接：……」。',
      '5. 严禁剧透独立练习题与隔天混练题的解法标签，除非学生主动求助。不要修改磁盘上任何文件，直接输出回复正文。',
      ''
    );

    if (chapter.polished?.trim()) {
      parts.push('【当前左侧讲义摘要（供随时呼应，无需重复复述）】', chapter.polished.slice(0, 3500), '');
    }
    if (problemsSummary) {
      parts.push('【本章题单】', problemsSummary, '');
    }
    if (pitfallsSummary) {
      parts.push('【学生已有薄弱点与自查】', pitfallsSummary, '');
    }
    parts.push('---', '下面是学生本轮发来的内容：', '');
  } else if (suppressStickers) {
    parts.push('【本轮正在综合限时模拟中，请保持专注简洁，不要发送表情图片】');
  } else if (config?.atriEnabled !== false && config?.atriStickerStyle === 'off') {
    parts.push('【学生当前已关闭表情图片，本轮请只用文字与公式回复】');
  }

  if (sectionLabel?.trim()) {
    parts.push(`【学生左侧当前正在看的窗口】${sectionLabel.trim()}`, '');
  }
  if (problemContext) {
    parts.push(
      `【当前讨论题目】${problemContext.label}${problemContext.source ? `（${problemContext.source}）` : ''}`,
      problemContext.statement,
      ''
    );
  }
  if (quote?.trim()) {
    parts.push('【所选原文】', `> ${quote.trim().replace(/\n/g, '\n> ')}`, '');
  }
  if (imageAbsPaths.length > 0) {
    parts.push(
      '【本轮直接附带学生上传的手写作答图片，请逐行批改，先说对到哪一行，再写原式与订正】',
      `本轮图片数：${imageAbsPaths.length}`,
      ''
    );
  }
  parts.push(message?.trim() || (imageAbsPaths.length > 0 ? '请帮我逐行批改这张手写作答。' : '继续'));

  return parts.filter((line) => line !== null && line !== undefined).join('\n');
}

app.post('/api/run/tutor', async (req, res) => {
  const cfg = loadConfig();
  const profileId = reqProfileId(req);
  const isAdmin = req.workbenchSession?.role === 'admin';
  const {
    chapterId,
    message = '',
    quote = '',
    sectionLabel = '',
    problemId = '',
    problemLabel = '',
    images = [],
    resetSession = false,
    suppressStickers = false,
    model,
    effort,
  } = req.body || {};

  let chapter = getChapter(cfg.courseRoot, chapterId, { profileId });
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });
  const incomingImages = Array.isArray(images) ? images : [];
  if (!String(message).trim() && incomingImages.length === 0 && !String(quote).trim()) {
    return res.status(400).json({ error: '请输入消息、划选原文或粘贴手写照片' });
  }

  const savedFilenames = [];
  const savedAbsPaths = [];
  try {
    for (const img of incomingImages.slice(0, 4)) {
      const saved = saveChapterUpload(cfg.courseRoot, chapterId, img, { profileId });
      savedFilenames.push(saved.filename);
      savedAbsPaths.push(saved.absPath);
    }
  } catch (err) {
    return res.status(400).json({ error: err.message || '图片保存失败' });
  }

  const matchedProblem = problemId
    ? (chapter.visual?.problems || []).find((p) => p.id === problemId) || null
    : null;

  if (resetSession) {
    evictWarmTutorWorker(chapterId, profileId);
    chapter = clearTutorChat(cfg.courseRoot, chapterId, { profileId });
  }

  const userDisplayText =
    String(message).trim() || (savedFilenames.length > 0 ? '请帮我批改这张手写作答' : '请讲解这段内容');

  // Persist user message immediately under this learner's profile
  const chapterAfterUser = appendTutorMessage(
    cfg.courseRoot,
    chapterId,
    {
      role: 'user',
      text: userDisplayText,
      quote: String(quote || '').trim() || undefined,
      problemId: matchedProblem?.id || problemId || undefined,
      problemLabel: matchedProblem?.label || problemLabel || undefined,
      images: savedFilenames.length > 0 ? savedFilenames : undefined,
    },
    { profileId }
  );

  const send = setupSse(res);
  send({
    type: 'status',
    status: cfg.atriEnabled !== false ? '已收到，正在发给 Atri…' : '已收到，正在发给陪学老师…',
    chapter: chapterAfterUser,
  });
  let runId = null;

  try {
    const userAddressOverride =
      profileId === 'owner' ? undefined : req.workbenchSession?.profile?.name || '';
    const prompt = buildTutorPrompt({
      chapter: chapterAfterUser,
      message: userDisplayText,
      quote: String(quote || ''),
      sectionLabel: String(sectionLabel || ''),
      problemContext: matchedProblem,
      imageAbsPaths: savedAbsPaths,
      isFirstTurn: true,
      courseRoot: cfg.courseRoot,
      config: cfg,
      suppressStickers: Boolean(suppressStickers),
      userAddressOverride,
    });

    const tutorModel = (isAdmin && model) || cfg.agyTutorModel || cfg.agyModel;
    const started = runWarmTutorTurn({
      chapterId,
      profileId,
      cwd: cfg.courseRoot,
      prompt,
      model: tutorModel,
      effort: isAdmin ? effort ?? cfg.agyEffort : cfg.agyEffort,
      config: cfg,
      messages: buildTutorHistory(cfg.courseRoot, chapter, { profileId }),
      imagePaths: savedAbsPaths,
      hasImages: savedAbsPaths.length > 0,
      onEvent: (ev) => send(ev),
    });
    runId = started.runId;

    res.on('close', () => {
      if (!res.writableEnded && runId) cancelRun(runId);
    });

    const result = await started.promise;
    if (!result.cancelled && result.text) {
      let updated = appendTutorMessage(
        cfg.courseRoot,
        chapterId,
        {
          role: 'assistant',
          text: result.text,
          problemId: matchedProblem?.id || problemId || undefined,
          problemLabel: matchedProblem?.label || problemLabel || undefined,
        },
        { profileId }
      );
      // Auto-extract "下次从哪里接" breakpoint if tutor wrote one
      const resumeMatch = result.text.match(/下次从(?:哪里|这儿|这里)接[：:]\s*([^\n]{4,120})/);
      if (resumeMatch?.[1]) {
        updated = updateLearnerChapterMeta(
          cfg.courseRoot,
          chapterId,
          { resumeNote: resumeMatch[1].replace(/\*\*/g, '').trim() },
          { profileId }
        );
      }
      send({ type: 'done', cancelled: false, text: result.text, chapter: updated });
    } else {
      send({ type: 'done', cancelled: true, text: result.text || '', chapter: chapterAfterUser });
    }
  } catch (err) {
    send({ ...engineErrorEvent(err, 'Antigravity 陪学运行出错'), engine: 'antigravity' });
  } finally {
    res.end();
  }
});

app.post('/api/run/codex', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const {
    chapterId,
    instruction,
    taskType = 'blueprint',
    model,
    effort,
  } = req.body || {};
  const chapter = getChapter(cfg.courseRoot, chapterId);
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });
  if (!instruction?.trim()) return res.status(400).json({ error: 'instruction is required' });

  const send = setupSse(res);
  let runId = null;

  try {
    const result = await executeCodexRun({
      courseRoot: cfg.courseRoot,
      chapterId,
      instruction: instruction.trim(),
      taskType,
      model: model ?? cfg.codexModel,
      effort: effort ?? cfg.codexEffort,
      onEvent: (ev) => send(ev),
      onStarted: (id) => {
        runId = id;
        res.on('close', () => {
          if (!res.writableEnded && runId) cancelRun(runId);
        });
      },
    });
    if (!result.cancelled && result.text) {
      send({ type: 'done', cancelled: false, text: result.text, chapter: result.chapter });
    } else {
      send({ type: 'done', cancelled: true, text: result.text || '' });
    }
  } catch (err) {
    send({ ...engineErrorEvent(err, 'Codex 运行出错'), engine: 'codex' });
  } finally {
    res.end();
  }
});

app.post('/api/run/antigravity', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const {
    chapterId,
    instruction,
    mode = 'polish',
    model,
    effort,
  } = req.body || {};
  const chapter = getChapter(cfg.courseRoot, chapterId);
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });

  const finalInstruction =
    instruction?.trim() ||
    '请严格保留右侧 Codex 教研框架的全部知识点、公式和题源，按表达风格规范重写为通俗透彻、排版清晰的名师精讲讲义。';

  const send = setupSse(res);
  let runId = null;

  try {
    const styleGuide = readStyleGuide(cfg.courseRoot);
    const prompt = buildAntigravityPrompt({
      chapter,
      instruction: finalInstruction,
      styleGuide,
      mode,
      courseRoot: cfg.courseRoot,
    });
    const started = runAntigravityTask({
      cwd: cfg.courseRoot,
      prompt,
      config: cfg,
      model: model ?? cfg.agyModel,
      effort: effort ?? cfg.agyEffort,
      onEvent: (ev) => send(ev),
    });
    runId = started.runId;

    res.on('close', () => {
      if (!res.writableEnded && runId) cancelRun(runId);
    });

    const result = await started.promise;
    if (!result.cancelled && result.text) {
      const updated = updateChapter(cfg.courseRoot, chapterId, {
        polished: result.text,
        snapshot: true,
      });
      send({ type: 'done', cancelled: false, text: result.text, chapter: updated });
    } else {
      send({ type: 'done', cancelled: true, text: result.text || '' });
    }
  } catch (err) {
    send({ ...engineErrorEvent(err, 'Antigravity 运行出错'), engine: 'antigravity' });
  } finally {
    res.end();
  }
});

function buildAuditPrompt({ chapter, instruction, courseRoot }) {
  const attachList =
    chapter.attachments?.length > 0
      ? chapter.attachments.map((p) => `- ${p}`).join('\n')
      : '（无额外指定附件）';

  return [
    '你现在扮演【独立数学审稿人（Antigravity 红队审计引擎）】。',
    '你的任务不是重抄或夸奖已有资料，而是对照请求内提供的课程资料摘录，专门找出当前学习资料里**会导致学习者失分的遗漏点、盲区与薄弱覆盖**。',

    `当前章节：${chapter.title}${chapter.subtitle ? `（${chapter.subtitle}）` : ''}`,
    '',
    '【本轮提供的课程资料及来源坐标】',
    textbookSourceRules(courseRoot, null, chapter, 'verify'),
    attachList,
    '',
    '【当前 Codex 教研骨架原文】',
    stripBlueprintVisualBlock(chapter.blueprint || '').slice(0, 10000) || '（暂无原文骨架）',
    '',
    '【当前左侧讲义正文】',
    (chapter.polished || '').slice(0, 10000) || '（暂无左侧讲义）',
    '',
    '【独立审计必须逐项核查的 6 条 95 分红线】',
    '1. 五源题号覆盖：有没有漏掉配套练习题号、课件 补充例题、或参考试题涉及本节的考法（含跨章融合）？',
    '2. 选填概念与反例：有没有只写计算题套路，却漏掉选择/填空常考的概念辨析、奇偶性/连续性/可导性/存在性陷阱？',
    '3. 边界与符号条件：有没有漏写定义域断开常数独立、开根号绝对值与负半轴区间、参数讨论、间断点避开、末行回代？',
    '4. 横向识别对比表：凡是 2 种及以上易混方法，是否缺少“一眼看什么特征 → 选哪种方法 → 为什么不选另一种”的对比表？',
    '5. 防惯性诱饵题：每个小点配套练习里是否缺少“长得像但其实应该用更简单方法”的反例诱饵题？',
    '6. 诚实审阅回执：最后必须如实说明本次实际核对了哪些资料摘录，有无缺少题面、条件或答案的待核项。',
    '',
    '【输出格式要求】',
    '- 直接输出结构清晰的 Markdown + LaTeX《学习缺漏审计报告》：按「一、高危必补漏点（直接影响掌握程度）」「二、建议增补的 2～3 道补漏题（防剧透题面）」「三、边界/勘误/选填陷阱补丁」「四、审阅回执」四段输出；',
    '- 不要寒暄，不要修改磁盘文件。',
    instruction?.trim() ? `\n【本次补充关注点】\n${instruction.trim()}` : '',
  ].join('\n');
}

app.post('/api/run/audit', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  const cfg = loadConfig();
  const { chapterId, instruction = '', model, effort } = req.body || {};
  const chapter = getChapter(cfg.courseRoot, chapterId);
  if (!chapter) return res.status(404).json({ error: 'chapter not found' });

  const send = setupSse(res);
  let runId = null;

  try {
    const prompt = buildAuditPrompt({ chapter, instruction, courseRoot: cfg.courseRoot });
    const started = runAntigravityTask({
      cwd: cfg.courseRoot,
      prompt,
      config: cfg,
      model: model ?? cfg.agyModel,
      effort: effort ?? cfg.agyEffort,
      onEvent: (ev) => send(ev),
    });
    runId = started.runId;

    res.on('close', () => {
      if (!res.writableEnded && runId) cancelRun(runId);
    });

    const result = await started.promise;
    if (!result.cancelled && result.text) {
      const updated = appendTutorMessage(cfg.courseRoot, chapterId, {
        role: 'assistant',
        text: `### 独立查漏审计报告（Antigravity 红队审稿）\n\n${result.text}`,
      });
      send({ type: 'done', cancelled: false, text: result.text, chapter: updated });
    } else {
      send({ type: 'done', cancelled: true, text: result.text || '' });
    }
  } catch (err) {
    send({ ...engineErrorEvent(err, '独立查漏审计出错'), engine: 'codex' });
  } finally {
    res.end();
  }
});

app.post('/api/run/:runId/cancel', (req, res) => {
  const ok = cancelRun(req.params.runId, {
    profileId: reqProfileId(req),
    isAdmin: req.workbenchSession?.role === 'admin',
  });
  res.json({ ok });
});

// ---------- Serve Built Frontend ----------
const distDir = path.join(APP_ROOT, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[study-workbench] unhandledRejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[study-workbench] uncaughtException:', err);
});

const cfg = loadConfig();
const port = Number(process.env.PORT || cfg.port || 4178);
const host = '127.0.0.1';
if (cfg.courseRoot === DEFAULT_CONFIG.courseRoot) {
  fs.mkdirSync(cfg.courseRoot, { recursive: true, mode: 0o700 });
}
const server = app.listen(port, host, () => {
  console.log(`[study-workbench] listening on http://${host}:${port}`);
  console.log(`[study-workbench] courseRoot = ${cfg.courseRoot}`);
  if (cfg.courseRoot && fs.existsSync(cfg.courseRoot)) {
    try {
      const mig = migrateChapters(cfg.courseRoot);
      const recovered = recoverInterruptedJobs(cfg.courseRoot);
      if (mig.migrated > 0) console.log(`[study-workbench] 已归类 ${mig.migrated} 个已有小节到章路径`);
      if (recovered > 0) console.log(`[study-workbench] 已清理 ${recovered} 个中断的生成/校验状态`);
    } catch (err) {
      console.error('[study-workbench] 初始化章路径失败:', err.message);
    }
    runDailyBackup(cfg.courseRoot);
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[study-workbench] port ${port} is already in use (another instance may already be running).`);
    process.exit(1);
  }
  console.error('[study-workbench] server error:', err);
});
