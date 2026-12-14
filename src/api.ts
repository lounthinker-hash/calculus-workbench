import type {
  AuthSessionResponse,
  BlueprintImportInput,
  BlueprintVisual,
  ChapterDetail,
  ChapterSummary,
  ConfigResponse,
  ExamPoolItem,
  ExamResult,
  FinishedJob,
  ActiveJob,
  JobsState,
  LearnerProfile,
  LearningPathResponse,
  LocalTranscriptSummary,
  ModelOption,
  NextSectionResult,
  ParsedTranscript,
  SectionProgressStatus,
  SseEvent,
  StudyOverview,
  StudyProgressChange,
  TreeNode,
  VisualProblem,
} from './types';
import type { BlueprintPreview } from './utils/blueprintDocument';
import { staticDemoApi } from './staticDemoApi';

export type JobStartResult =
  | { started: true; job: ActiveJob }
  | { started: false; job: null; last: FinishedJob };

let currentClientProfileId = '';
export function setClientProfileHeader(profileId: string | null | undefined): void {
  currentClientProfileId = profileId || '';
}

function profileHeaders(): Record<string, string> {
  return currentClientProfileId ? { 'X-Workbench-Profile': currentClientProfileId } : {};
}

async function jsonReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...profileHeaders(), ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

const httpApi = {
  getAuthSession: async (): Promise<AuthSessionResponse> => {
    const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
    if (res.status === 404) {
      return {
        authEnabled: false,
        authenticated: true,
        role: 'admin',
        profile: { id: 'owner', name: '管理员', isOwner: true },
        profiles: [{ id: 'owner', name: '管理员', isOwner: true }],
      };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
    return data as AuthSessionResponse;
  },
  unlockWorkbench: (passcode: string) =>
    jsonReq<AuthSessionResponse & { ok: boolean }>('/api/auth/unlock', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    }),
  createLearnerProfile: (name: string) =>
    jsonReq<{ ok: boolean; created: boolean; role: 'admin' | 'member'; profile: LearnerProfile; profiles: LearnerProfile[] }>(
      '/api/auth/profiles',
      { method: 'POST', body: JSON.stringify({ name }) }
    ),
  selectLearnerProfile: (profileId: string) =>
    jsonReq<{ ok: boolean; role: 'admin' | 'member'; profile: LearnerProfile; profiles: LearnerProfile[] }>(
      '/api/auth/select-profile',
      { method: 'POST', body: JSON.stringify({ profileId }) }
    ),
  logoutWorkbench: () => jsonReq<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getConfig: () => jsonReq<ConfigResponse>('/api/config'),
  updateConfig: (patch: Record<string, unknown>) =>
    jsonReq<{ ok: boolean }>('/api/config', { method: 'PUT', body: JSON.stringify(patch) }),
  refreshModels: () =>
    jsonReq<{ antigravity: ModelOption[]; codex: ModelOption[]; live: boolean }>('/api/models/refresh', {
      method: 'POST',
    }),

  getTree: (showTmp = false) =>
    jsonReq<{ courseRoot: string; tree: TreeNode[] }>(`/api/tree?showTmp=${showTmp}`),

  getFileText: (relPath: string) =>
    jsonReq<{ path: string; content: string }>(`/api/file-text?path=${encodeURIComponent(relPath)}`),

  fileRawUrl: (relPath: string) => `/api/file-raw?path=${encodeURIComponent(relPath)}`,
  chapterUploadUrl: (chapterId: string, filename: string) =>
    `/api/chapters/${encodeURIComponent(chapterId)}/uploads/${encodeURIComponent(filename)}`,
  clearTutorChat: (chapterId: string) =>
    jsonReq<{ chapter: ChapterDetail }>(`/api/chapters/${encodeURIComponent(chapterId)}/tutor/clear`, {
      method: 'POST',
    }),
  warmupTutor: (chapterId: string) =>
    jsonReq<{ ok: boolean; state: string }>('/api/tutor/warmup', {
      method: 'POST',
      body: JSON.stringify({ chapterId }),
    }),
  getAtriStickerPreview: (style: string) =>
    jsonReq<{ stickers: Array<{ id: string; label: string; kind: string; url: string }> }>(
      `/api/atri/stickers/preview?style=${encodeURIComponent(style)}`
    ),

  getStyleGuide: () => jsonReq<{ content: string }>('/api/style-guide'),
  saveStyleGuide: (content: string) =>
    jsonReq<{ ok: boolean; content: string }>('/api/style-guide', {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),

  listChapters: () => jsonReq<{ chapters: ChapterSummary[] }>('/api/chapters'),
  getChapter: (id: string) => jsonReq<{ chapter: ChapterDetail }>(`/api/chapters/${encodeURIComponent(id)}`),
  createChapter: (payload: Partial<ChapterDetail>) =>
    jsonReq<{ chapter: ChapterDetail }>('/api/chapters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateChapter: (id: string, patch: Partial<ChapterDetail> & { snapshot?: boolean; syncVisual?: boolean }) =>
    jsonReq<{ chapter: ChapterDetail }>(`/api/chapters/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteChapter: (id: string) =>
    jsonReq<{ ok: boolean }>(`/api/chapters/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  readHistory: (id: string, filename: string) =>
    jsonReq<{ filename: string; content: string }>(
      `/api/chapters/${encodeURIComponent(id)}/history/${encodeURIComponent(filename)}`
    ),
  extractVisual: (id: string, force = false) =>
    jsonReq<{ chapter: ChapterDetail; visual: BlueprintVisual; source: string }>(
      `/api/chapters/${encodeURIComponent(id)}/extract-visual`,
      { method: 'POST', body: JSON.stringify({ force }) }
    ),
  generateExtraDrill: (id: string, focusNote = '') =>
    jsonReq<{ chapter: ChapterDetail; added: VisualProblem[] }>(
      `/api/chapters/${encodeURIComponent(id)}/extra-drill`,
      { method: 'POST', body: JSON.stringify({ focusNote }) }
    ),

  listLocalTranscripts: () =>
    jsonReq<{ localTranscripts: LocalTranscriptSummary[] }>('/api/transcripts/local-files'),
  readLocalTranscript: (relPath: string) =>
    jsonReq<{ transcript: ParsedTranscript }>(
      `/api/transcripts/local?path=${encodeURIComponent(relPath)}`
    ),

  saveStudyProgress: (id: string, change: StudyProgressChange) =>
    jsonReq<{ chapter: ChapterDetail }>(`/api/chapters/${encodeURIComponent(id)}/study-progress`, {
      method: 'POST',
      body: JSON.stringify(change),
    }),
  saveSectionProgress: (id: string, sectionProgress: Record<string, SectionProgressStatus>) =>
    jsonReq<{ chapter: ChapterDetail }>(`/api/chapters/${encodeURIComponent(id)}/section-progress`, {
      method: 'POST',
      body: JSON.stringify({ sectionProgress }),
    }),
  getStudyOverview: () => jsonReq<StudyOverview>('/api/study/overview'),
  getUnits: () => jsonReq<LearningPathResponse>('/api/units'),
  saveUnits: (units: unknown[]) =>
    jsonReq<{ ok: boolean } & LearningPathResponse>('/api/units', {
      method: 'PUT',
      body: JSON.stringify({ units }),
    }),
  updateUnitNote: (unitId: string, overviewNote: string) =>
    jsonReq<{ ok: boolean } & LearningPathResponse>(`/api/units/${encodeURIComponent(unitId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ overviewNote }),
    }),
  createUnitSection: (unitId: string, key: string) =>
    jsonReq<{ chapter: ChapterDetail; created: boolean }>(
      `/api/units/${encodeURIComponent(unitId)}/sections`,
      { method: 'POST', body: JSON.stringify({ key }) }
    ),
  markChapterOpen: (id: string) =>
    jsonReq<{ ok: boolean; lastOpenedAt: string }>(
      `/api/chapters/${encodeURIComponent(id)}/open`,
      { method: 'POST' }
    ),
  setChapterComplete: (id: string, completed: boolean) =>
    jsonReq<{ chapter: ChapterDetail }>(
      `/api/chapters/${encodeURIComponent(id)}/complete`,
      { method: 'POST', body: JSON.stringify({ completed }) }
    ),
  getNextSection: (id: string) =>
    jsonReq<NextSectionResult>(`/api/chapters/${encodeURIComponent(id)}/next`),
  // 生成 / 校验 background jobs (one at a time on the server)
  getJobs: () => jsonReq<JobsState>('/api/jobs'),
  cancelJob: () => jsonReq<{ ok: boolean }>('/api/jobs/cancel', { method: 'POST' }),
  generateUnit: (unitId: string, opts: { force?: boolean } = {}) =>
    jsonReq<JobStartResult>(`/api/units/${encodeURIComponent(unitId)}/generate`, {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  verifyUnit: (unitId: string) =>
    jsonReq<JobStartResult>(`/api/units/${encodeURIComponent(unitId)}/verify`, { method: 'POST' }),
  generateChapter: (id: string, opts: { force?: boolean } = {}) =>
    jsonReq<JobStartResult>(`/api/chapters/${encodeURIComponent(id)}/generate`, {
      method: 'POST',
      body: JSON.stringify(opts),
    }),
  verifyChapter: (id: string) =>
    jsonReq<JobStartResult>(`/api/chapters/${encodeURIComponent(id)}/verify`, { method: 'POST' }),
  getExamPool: () => jsonReq<{ pool: ExamPoolItem[]; results: ExamResult[] }>('/api/exam/pool'),
  saveExamResult: (result: Omit<ExamResult, 'id' | 'finishedAt'>) =>
    jsonReq<{ result: ExamResult }>('/api/exam/results', { method: 'POST', body: JSON.stringify(result) }),
  listLocalBlueprints: () => jsonReq<{ files: LocalTranscriptSummary[] }>('/api/blueprints/local'),
  readLocalBlueprint: (path: string) =>
    jsonReq<{ markdown: string; preview: BlueprintPreview }>(
      `/api/blueprints/local?path=${encodeURIComponent(path)}`
    ),
  previewBlueprint: (markdown: string, title: string) =>
    jsonReq<{ preview: BlueprintPreview }>('/api/blueprints/preview', {
      method: 'POST',
      body: JSON.stringify({ markdown, title }),
    }),
  importBlueprint: (payload: BlueprintImportInput) =>
    jsonReq<{ chapter: ChapterDetail }>('/api/blueprints/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelRun: (runId: string) =>
    jsonReq<{ ok: boolean }>(`/api/run/${encodeURIComponent(runId)}/cancel`, { method: 'POST' }),
};

export const api = import.meta.env.MODE === 'pages' ? staticDemoApi : httpApi;

/** No engine output for this long is treated as a stall instead of spinning forever. */
export const STREAM_IDLE_MS = 5 * 60 * 1000;

export class StreamIdleError extends Error {
  constructor(idleMs: number) {
    super(`长时间无响应：已超过 ${Math.round(idleMs / 60000)} 分钟没有任何新输出，本次调用已停止`);
    this.name = 'StreamIdleError';
  }
}

export async function streamSsePost(
  url: string,
  body: Record<string, unknown>,
  onEvent: (ev: SseEvent) => void,
  signal?: AbortSignal,
  idleMs = STREAM_IDLE_MS
): Promise<void> {
  if (import.meta.env.MODE === 'pages') {
    throw new Error('在线静态试用版不包含在线 AI 辅导，请下载源码在本地运行 npm run demo。');
  }
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...profileHeaders() },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  if (!res.body) {
    throw new Error('响应不支持流式读取');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  // Keep-alive comments arrive every 15 s, so only real `data:` events count as progress.
  let lastEventAt = Date.now();

  while (true) {
    const remaining = idleMs - (Date.now() - lastEventAt);
    if (remaining <= 0) {
      await reader.cancel().catch(() => {});
      throw new StreamIdleError(idleMs);
    }
    let idleTimer = 0;
    const chunk = await Promise.race([
      reader.read(),
      new Promise<null>((resolve) => {
        idleTimer = window.setTimeout(() => resolve(null), remaining);
      }),
    ]).finally(() => window.clearTimeout(idleTimer));
    if (chunk === null) continue;
    const { done, value } = chunk;
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) {
      const lines = part.split(/\r?\n/);
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as SseEvent;
          lastEventAt = Date.now();
          onEvent(parsed);
        } catch {
          // ignore partial chunks
        }
      }
    }
  }
}
