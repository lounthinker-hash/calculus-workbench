import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const localData = path.join(appRoot, '.local');
export const defaultCourseRoot = path.join(localData, 'course');
const companion = path.join(localData, 'companion');

function inside(root, target) {
  const relative = path.relative(root, target);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

export function assertInsideRoot(root, target) {
  const actualRoot = fs.realpathSync.native(root);
  const candidate = path.resolve(root, target);
  if (!inside(path.resolve(root), candidate)) throw new Error('文件超出课程资料目录');
  // If the API receives an absent file, allow the caller to return 404.
  if (!fs.existsSync(candidate)) return candidate;
  const actualPath = fs.realpathSync.native(candidate);
  if (!inside(actualRoot, actualPath)) throw new Error('文件链接超出课程资料目录');
  return actualPath;
}

export function childPath(directory, filename) {
  if (typeof filename !== 'string' || !filename || filename.length > 180 ||
    /[\\/:\x00-\x1f<>?"|*]/.test(filename) || /[. ]$/.test(filename)) {
    throw new Error('无效的工作台文件名');
  }
  const target = path.join(directory, filename);
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error('工作台文件和目录需位于工作台实际目录内');
  return target;
}

export function getWorkbenchDir(courseRoot) {
  const actualCourseRoot = fs.realpathSync.native(courseRoot);
  const workbench = childPath(actualCourseRoot, 'workbench');
  // Runtime data must never land in the tracked source tree or companion resources.
  if ((inside(appRoot, workbench) && !inside(localData, workbench)) ||
      inside(companion, workbench) || inside(actualCourseRoot, appRoot) ||
      path.relative(localData, actualCourseRoot) === '') {
    throw new Error('请使用独立的课程资料目录，项目源码和陪学素材目录为只读');
  }
  return workbench;
}

export function getChaptersDir(courseRoot) {
  return childPath(getWorkbenchDir(courseRoot), 'chapters');
}

export function getStyleGuidePath(courseRoot) {
  return childPath(getWorkbenchDir(courseRoot), 'style_guide.md');
}

export function getChapterDir(courseRoot, id) {
  if (typeof id !== 'string' || !/^ch_[a-z0-9]+(?:_[a-z0-9]+)*$/i.test(id) || id.length > 80) return null;
  return childPath(getChaptersDir(courseRoot), id);
}

export function isValidProfileId(profileId) {
  return profileId === 'owner' || (typeof profileId === 'string' && /^u_[a-z0-9]{6,32}$/.test(profileId));
}

export function normalizeProfileId(profileId) {
  if (!profileId || profileId === 'owner') return 'owner';
  if (isValidProfileId(profileId)) return profileId;
  throw Object.assign(new Error('学习档案标识无效'), { status: 400 });
}

export function getUsersDir(courseRoot) {
  return childPath(getWorkbenchDir(courseRoot), 'users');
}

export function getUserDir(courseRoot, profileId) {
  const id = normalizeProfileId(profileId);
  if (id === 'owner') return null;
  return childPath(getUsersDir(courseRoot), id);
}

export function getUserChapterDir(courseRoot, profileId, chapterId) {
  const userDir = getUserDir(courseRoot, profileId);
  if (!userDir) return getChapterDir(courseRoot, chapterId);
  if (typeof chapterId !== 'string' || !/^ch_[a-z0-9]+(?:_[a-z0-9]+)*$/i.test(chapterId) || chapterId.length > 80) {
    return null;
  }
  const chaptersRoot = childPath(userDir, 'chapters');
  return childPath(chaptersRoot, chapterId);
}

export function assertChapterDeletePath(courseRoot, directory) {
  const actualRoot = fs.realpathSync.native(getChaptersDir(courseRoot));
  const actualDirectory = fs.realpathSync.native(directory);
  if (path.relative(path.dirname(actualDirectory), actualRoot) !== '' || !inside(actualRoot, actualDirectory)) {
    throw new Error('章节目录超出工作台范围');
  }
}

export function writeAtomic(filename, data) {
  const temp = childPath(path.dirname(filename), '.' + path.basename(filename) + '.' + crypto.randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, data, { flag: 'wx' });
    fs.renameSync(temp, filename);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}
