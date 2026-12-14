import crypto from 'node:crypto';
import { getApiConnection, loadConfig } from './config.js';
import { streamApiText } from './apiTransport.js';

const activeRuns = new Map();

export function cancelRun(runId, options = {}) {
  const run = activeRuns.get(runId);
  if (!run) return false;
  if (options.profileId && !options.isAdmin && run.profileId !== options.profileId) {
    return false;
  }
  run.cancelled = true;
  run.controller.abort();
  return true;
}

function startApiTask(engine, options) {
  const config = options.config || loadConfig();
  const connection = getApiConnection(config, engine);
  const model = String(options.model ?? (engine === 'codex' ? config.codexModel : config.agyModel) ?? '').trim();
  if (!connection.apiKey || !connection.baseUrl || !model) {
    throw new Error('API 尚未配置完整，请在设置中填写服务地址、模型和 API 密钥。');
  }
  const prefix = engine === 'codex' ? 'codex' : 'agy';
  const runId = `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
  const run = {
    controller: new AbortController(),
    cancelled: false,
    text: '',
    chapterId: options.chapterId,
    profileId: options.profileId || 'owner',
    tutor: options.mode === 'tutor',
  };
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
  activeRuns.set(runId, run);
  const timeout = setTimeout(() => run.controller.abort(new Error('timeout')), 30 * 60 * 1000);
  timeout.unref?.();
  const promise = (async () => {
    try {
      onEvent({ type: 'start', runId, engine,
        status: options.mode === 'tutor' ? '正在通过 API 连接陪学老师…' : '正在通过 API 生成内容…' });
      const text = await streamApiText({
        ...connection, model,
        effort: options.effort ?? (engine === 'codex' ? config.codexEffort : config.agyEffort),
        prompt: options.prompt, messages: options.messages, imagePaths: options.imagePaths,
        signal: run.controller.signal,
        onDelta(delta) { run.text += delta; onEvent({ type: 'delta', delta, text: run.text }); },
      });
      if (run.cancelled) return { cancelled: true, text: run.text, threadId: null, conversationId: null };
      onEvent({ type: 'snapshot', text });
      return { cancelled: false, text, threadId: null, conversationId: null };
    } catch (error) {
      if (run.cancelled) return { cancelled: true, text: run.text, threadId: null, conversationId: null };
      if (run.controller.signal.aborted) throw new Error('API 请求超时，请检查服务状态后重试。');
      throw error;
    } finally {
      clearTimeout(timeout);
      activeRuns.delete(runId);
    }
  })();
  return { runId, promise };
}

export function runCodexTask(options) { return startApiTask('codex', options); }
export function runAntigravityTask(options) { return startApiTask('antigravity', options); }
export function runWarmTutorTurn(options) { return startApiTask('antigravity', { ...options, mode: 'tutor' }); }

// API readiness checks do not create remote conversations or consume tokens.
export function warmupTutorWorker(options = {}) {
  const config = options.config || loadConfig();
  const connection = getApiConnection(config, 'antigravity');
  return connection.apiKey && connection.baseUrl && (options.model || config.agyTutorModel || config.agyModel)
    ? 'ready' : 'cold';
}
export function getWarmTutorState(chapterId, profileId = null) {
  return [...activeRuns.values()].some(
    (run) => run.chapterId === chapterId && (!profileId || run.profileId === profileId)
  )
    ? 'busy'
    : 'cold';
}
export function evictWarmTutorWorker(chapterId, profileId = null) {
  for (const [runId, run] of activeRuns) {
    if (run.chapterId === chapterId && (!profileId || run.profileId === profileId)) {
      cancelRun(runId);
    }
  }
}
export function evictAllWarmTutorWorkers() {
  for (const [runId, run] of activeRuns) if (run.tutor) cancelRun(runId);
}
