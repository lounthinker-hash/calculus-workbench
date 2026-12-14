import { getChapterUploadPath } from './storage.js';

const MAX_HISTORY_CHARS = 48000;
const MAX_HISTORY_TURNS = 24;

/** API calls carry conversation context explicitly, using only this chapter's stored uploads. */
export function buildTutorHistory(courseRoot, chapter, options = {}) {
  const profileId = options?.profileId || 'owner';
  const messages = [];
  let length = 0;
  for (const entry of [...(chapter.tutorMessages || [])].slice(-MAX_HISTORY_TURNS).reverse()) {
    if (entry?.role !== 'user' && entry?.role !== 'assistant') continue;
    const quote = typeof entry.quote === 'string' ? entry.quote.trim() : '';
    const label = typeof entry.problemLabel === 'string' ? entry.problemLabel.trim() : '';
    const content = [
      label ? `【讨论题目】${label}` : '',
      quote ? `【当时选中的原文】\n${quote}` : '',
      String(entry.text || ''),
    ].filter(Boolean).join('\n\n');
    if (!content.trim() || length + content.length > MAX_HISTORY_CHARS) break;
    const imagePaths = entry.role === 'user'
      ? (entry.images || []).slice(0, 4)
        .filter(filename => typeof filename === 'string')
        .map(filename => getChapterUploadPath(courseRoot, chapter.id, filename, { profileId }))
        .filter(Boolean)
      : [];
    messages.push({ role: entry.role, content, ...(imagePaths.length ? { imagePaths } : {}) });
    length += content.length;
  }
  return messages.reverse();
}
