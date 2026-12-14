// 引擎运行前后各拍一次「原始资料快照」（路径 + 大小 + 修改时间），只读比对，不会还原文件。
import fs from 'node:fs/promises';
import path from 'node:path';

// 这些目录由程序自己产生或随时在变，不属于原始资料。
const IGNORED_DIRS = new Set(['node_modules', '__pycache__', '.git', '.playwright-mcp']);
const WORKBENCH_SOURCES = new Set(['courseware', 'references']);

async function walk(directory, files, filter = null) {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw new Error(`读取受保护目录失败：${directory}（${err.code || err.message}）`);
  }
  const pending = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink() || (filter && !filter(entry))) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) await walk(full, files);
    } else if (entry.isFile()) {
      pending.push(
        fs.stat(full).then(
          (s) => files.set(full, `${s.size}:${s.mtimeMs}`),
          (err) => {
            if (err.code !== 'ENOENT') files.set(full, 'unreadable');
          }
        )
      );
    }
  }
  await Promise.all(pending);
}

export function createSourceGuard(courseRoot, atriDir = '') {
  return {
    async snapshot() {
      const files = new Map();
      // 课程目录：workbench 由工作台写入，单独只看其中的转写资料；tmp 是临时区。
      await walk(courseRoot, files, (e) => e.name !== 'workbench' && e.name !== 'tmp');
      await walk(path.join(courseRoot, 'workbench'), files, (e) => WORKBENCH_SOURCES.has(e.name));
      // Atri 自己运行时会写 data。
      if (atriDir) await walk(atriDir, files, (e) => e.name !== 'data');
      return files;
    },
    compare(before, after) {
      const changes = [];
      for (const [file, stamp] of before) {
        if (!after.has(file)) changes.push({ file, type: '被删除' });
        else if (stamp !== 'unreadable' && after.get(file) !== 'unreadable' && after.get(file) !== stamp) {
          changes.push({ file, type: '被修改' });
        }
      }
      for (const file of after.keys()) if (!before.has(file)) changes.push({ file, type: '新增' });
      return changes;
    },
  };
}

export function describeChanges(changes, limit = 5) {
  const shown = changes.slice(0, limit).map((c) => `${c.type} ${c.file}`).join('；');
  return changes.length > limit ? `${shown}；另有 ${changes.length - limit} 个文件` : shown;
}
