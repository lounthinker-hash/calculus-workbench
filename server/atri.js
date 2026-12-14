import fs from 'node:fs';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

export const DEFAULT_ATRI_DIR = fileURLToPath(new URL('../.local/companion/', import.meta.url));

const CURATED_MIXED_IDS = [
  'C01-caption', // 这题我会
  'B03-caption', // 让我看看
  'A06-caption', // 让我记一下
  'C06-caption', // 哪里出错了
  'B05-caption', // 是我弄错了
  'D07-caption', // 厉害吧？
  'E02-caption', // 击个掌
  'E04-caption', // 加油
  'E08-caption', // 慢慢来
  'A05-caption', // 喝口茶吧
  'C07-silent', // 无字陪坐
  'E05-caption', // 今天辛苦啦
  'B06-caption', // 被你夸啦
  'B08-caption', // 当然啦
  'C05-caption', // 我在听
  'B01-caption', // 咦？
  'G05-gif', // 高性能的嘛（动图）
  'G09-gif', // 好耶！（动图）
  'G12-gif', // 等一下（动图）
  'G13-png', // 学习完毕
  'G14-png', // 是我弄错了
  'G07-png', // 哼哼
  'G08-png', // 交给我吧
  'G23-png', // 做好啦
  'G24-gif', // 回头见（动图）
];

const CURATED_CHIBI_IDS = [
  'C01-caption',
  'B03-caption',
  'A06-caption',
  'C06-caption',
  'B05-caption',
  'D07-caption',
  'E02-caption',
  'E04-caption',
  'E08-caption',
  'A05-caption',
  'C07-caption',
  'E05-caption',
  'B06-caption',
  'B08-caption',
  'C05-caption',
  'B01-caption',
  'A08-caption',
  'C02-caption',
  'C03-caption',
  'D01-caption',
  'D08-caption',
  'A01-caption',
];

const CURATED_ORIGINAL_IDS = [
  'G05-gif',
  'G06-png',
  'G07-png',
  'G08-png',
  'G09-gif',
  'G10-png',
  'G11-png',
  'G12-gif',
  'G13-png',
  'G14-png',
  'G15-gif',
  'G16-png',
  'G19-png',
  'G21-png',
  'G23-png',
  'G24-gif',
  'G01-gif',
  'G02-png',
  'G03-png',
  'G04-png',
];

const CURATED_SILENT_IDS = [
  'C01-silent',
  'B03-silent',
  'A06-silent',
  'C06-silent',
  'B05-silent',
  'D07-silent',
  'E02-silent',
  'E04-silent',
  'E08-silent',
  'A05-silent',
  'C07-silent',
  'E05-silent',
  'B06-silent',
  'B08-silent',
  'C05-silent',
  'B01-silent',
  'A08-silent',
  'D08-silent',
];

let cachedIndex = null;
let cachedIndexPath = '';
let cachedMtime = 0;

export function getAtriPaths(config = {}) {
  const baseDir = (config.atriDir || DEFAULT_ATRI_DIR).trim() || DEFAULT_ATRI_DIR;
  return {
    baseDir,
    personaFile: path.join(baseDir, '亚托莉的说话习惯.md'),
    stickerDir: path.join(baseDir, '聊天表情包'),
    stickerIndexFile: path.join(baseDir, '聊天表情包', '表情索引.json'),
  };
}

export function loadStickerIndex(config = {}) {
  const { stickerDir, stickerIndexFile } = getAtriPaths(config);
  if (!fs.existsSync(stickerIndexFile)) {
    return { ready: false, stickerDir, byId: new Map(), list: [] };
  }
  try {
    const stat = fs.statSync(stickerIndexFile);
    if (cachedIndex && cachedIndexPath === stickerIndexFile && cachedMtime === stat.mtimeMs) {
      return cachedIndex;
    }
    const raw = JSON.parse(fs.readFileSync(stickerIndexFile, 'utf8'));
    const list = Array.isArray(raw.pictures) ? raw.pictures : [];
    const byId = new Map();
    for (const pic of list) {
      if (pic?.id && pic?.file) byId.set(pic.id, pic);
    }
    cachedIndex = { ready: true, stickerDir, byId, list };
    cachedIndexPath = stickerIndexFile;
    cachedMtime = stat.mtimeMs;
    return cachedIndex;
  } catch {
    return { ready: false, stickerDir, byId: new Map(), list: [] };
  }
}

export function resolveStickerFileById(config, id) {
  const cleanId = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{2,32}$/.test(cleanId)) return null;
  const idx = loadStickerIndex(config);
  const entry = idx.byId.get(cleanId);
  if (!entry) return null;
  const root = path.resolve(idx.stickerDir);
  const full = path.resolve(root, entry.file);
  const rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!fs.existsSync(full)) return null;
  return { absPath: full, entry };
}

export function getPreviewStickers(config, style = 'mixed') {
  const idx = loadStickerIndex(config);
  if (!idx.ready || style === 'off') return [];
  const sampleIds =
    style === 'chibi'
      ? ['C01-caption', 'B03-caption', 'D07-caption', 'E05-caption']
      : style === 'original'
        ? ['G05-gif', 'G09-gif', 'G13-png', 'G21-png']
        : style === 'silent'
          ? ['C01-silent', 'C07-silent', 'D07-silent', 'E05-silent']
          : ['C01-caption', 'G05-gif', 'D07-caption', 'C07-silent'];
  return sampleIds
    .map((id) => idx.byId.get(id))
    .filter(Boolean)
    .map((p) => ({
      id: p.id,
      label: p.label,
      kind: p.kind,
      url: `/api/atri/sticker-id/${p.id}`,
    }));
}

export function readAtriPersonaGuide(config = {}) {
  const { personaFile } = getAtriPaths(config);
  if (!fs.existsSync(personaFile)) return '';
  try {
    const raw = fs.readFileSync(personaFile, 'utf8');
    // Keep the core speech habits and tone examples; drop the Codex local-path sticker section
    // and PC script reference table so we inject our web sticker-ID instructions cleanly.
    const cutoff = raw.indexOf('## 聊天时发给我的表情');
    const core = cutoff > 0 ? raw.slice(0, cutoff).trim() : raw.trim();
    return core
      .replace(/^#\s+.*$/m, '')
      .replace(/^##\s+给其他 Codex 聊天的指令\s*$/m, '')
      .replace(/亚托莉/g, 'Atri')
      .replace(/亚托利/g, 'Atri')
      .trim();
  } catch {
    return '';
  }
}

export function buildAtriPromptSection(config = {}, { suppressStickers = false, userAddressOverride } = {}) {
  if (config.atriEnabled === false) return '';

  const guide = readAtriPersonaGuide(config);
  const address = String(userAddressOverride !== undefined ? userAddressOverride : (config.atriUserAddress || '')).trim();
  const style = suppressStickers ? 'off' : String(config.atriStickerStyle || 'mixed');

  const lines = [
    '【角色与说话方式（Atri · 原作校准版）】',
    '请以《ATRI -My Dear Moments-》中 Atri 的口吻陪学生学习高等数学。',
    '- 涉及角色名时统一使用英文「Atri」，平时自称直接用「我」，不要使用中文译名。',
    address
      ? `- 称呼约定：平时可以用「${address}」称呼学生，也可以自然省去称呼。`
      : '- 称呼约定：平时自然省去称呼即可，不必强行起外号。',
    '- 与严谨高数批改的平衡：数学推导、符号、系数、区间条件和纠错必须 100% 严谨清楚，绝不为了卖萌省略步骤或糊弄错误；但解释直觉、夸奖过关、安慰卡壳、记薄弱点和收工时，自然流露 Atri 的礼貌直率、理科自信与分寸感。',
  ];

  if (guide) {
    lines.push('', guide);
  }

  const idx = loadStickerIndex(config);
  if (style === 'off' || !idx.ready) {
    lines.push('', '【表情包规则】本轮请不要发送表情图片，只用自然文字和公式回复。');
  } else {
    const idList =
      style === 'chibi'
        ? CURATED_CHIBI_IDS
        : style === 'original'
          ? CURATED_ORIGINAL_IDS
          : style === 'silent'
            ? CURATED_SILENT_IDS
            : CURATED_MIXED_IDS;

    const catalogLines = idList
      .map((id) => idx.byId.get(id))
      .filter(Boolean)
      .map((p) => `- \`${p.id}\`（${p.label}${p.kind === '动图' ? '·动图' : p.kind === '无字' ? '·无字' : ''}）：${p.scene}`);

    if (catalogLines.length > 0) {
      lines.push(
        '',
        '【Atri 聊天表情包规则（克制使用，切勿刷屏）】',
        '- 当情绪或节点自然到位时（例如：学生整题做对庆祝、讲透难题讨夸、接过草稿仔细看、记进薄弱点、听错认错、或学生说累了/今天到这），可以在回复末尾另起一行附 **1 张** 合适表情；普通连续追问推导细节时不必发。',
        '- 严格使用下面这种纯英文 ID 的 Markdown 图片语法发送（不要写本地磁盘路径）：',
        '  `![简短标签](/api/atri/sticker-id/C01-caption)`',
        '- 可选高频表情清单（仅从以下 ID 中挑选）：',
        ...catalogLines
      );
    }
  }

  return lines.join('\n');
}
