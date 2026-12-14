import fs from 'node:fs';
import path from 'node:path';
import { localDateKey } from './studyProgress.js';
import { getChaptersDir, getWorkbenchDir } from './workbenchPaths.js';

// Study records that the engines cannot regenerate.
const CHAPTER_FILES = ['study_progress.json', 'meta.json', 'tutor_chat.json'];
const WORKBENCH_FILES = ['exam_results.json', 'units.json'];

/**
 * Copy every chapter's study records into `<backupRoot>/<YYYY-MM-DD>/` once per day and keep
 * the newest `keep` daily folders. Cheap to call often: once today's copy exists it does nothing.
 */
export function backupStudyProgress(courseRoot, backupRoot, { now = new Date(), keep = 30, force = false } = {}) {
  if (!courseRoot || !backupRoot || !fs.existsSync(courseRoot)) return null;
  const day = localDateKey(now);
  const target = path.join(backupRoot, day);
  if (fs.existsSync(target) && !force) return { skipped: true, dir: target, copied: 0 };

  const workbench = getWorkbenchDir(courseRoot);
  const chaptersDir = getChaptersDir(courseRoot);
  if (!fs.existsSync(chaptersDir)) return null;

  fs.mkdirSync(backupRoot, { recursive: true });
  const staging = `${target}.partial.${process.pid}.${Date.now()}`;
  fs.mkdirSync(staging, { recursive: true });
  let copied = 0;
  try {
    for (const id of fs.readdirSync(chaptersDir)) {
      const dir = path.join(chaptersDir, id);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const name of CHAPTER_FILES) {
        const src = path.join(dir, name);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.join(staging, id), { recursive: true });
        fs.copyFileSync(src, path.join(staging, id, name));
        copied += 1;
      }
    }
    for (const name of WORKBENCH_FILES) {
      const src = path.join(workbench, name);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(staging, name));
        copied += 1;
      }
    }
    const usersDir = path.join(workbench, 'users');
    if (fs.existsSync(usersDir) && fs.statSync(usersDir).isDirectory()) {
      fs.cpSync(usersDir, path.join(staging, 'users'), {
        recursive: true,
        filter: (src) => path.basename(src) !== 'uploads',
      });
      copied += 1;
    }
    if (force) fs.rmSync(target, { recursive: true, force: true });
    if (fs.existsSync(target) && !force) {
      fs.rmSync(staging, { recursive: true, force: true });
      return { skipped: true, dir: target, copied: 0 };
    }
    fs.renameSync(staging, target);
  } catch (err) {
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    if (!force && fs.existsSync(target)) {
      return { skipped: true, dir: target, copied: 0 };
    }
    throw err;
  }

  // Best-effort cleanup of stale .partial* directories left by interrupted runs.
  for (const name of fs.readdirSync(backupRoot)) {
    if (name.includes('.partial')) {
      try {
        fs.rmSync(path.join(backupRoot, name), { recursive: true, force: true });
      } catch {
        // ignore locked folder
      }
    }
  }

  const days = fs.readdirSync(backupRoot).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  for (const old of days.slice(0, Math.max(0, days.length - keep))) {
    fs.rmSync(path.join(backupRoot, old), { recursive: true, force: true });
  }
  return { skipped: false, dir: target, copied };
}
