import fs from 'node:fs/promises';
import path from 'node:path';

const imageMimeTypes = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.gif', 'image/gif'],
]);

async function fileImage(filename) {
  const mime = imageMimeTypes.get(path.extname(filename).toLowerCase());
  if (!mime) throw new Error('API 图片输入支持 PNG、JPEG、WebP 和 GIF。');
  const bytes = await fs.readFile(filename);
  if (bytes.length > 20 * 1024 * 1024) throw new Error('单张图片超过 API 的 20 MB 输入限制。');
  return { type: 'image_url', image_url: { url: `data:${mime};base64,${bytes.toString('base64')}` } };
}

function contentParts(content) {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return [];
  return content.flatMap(part => {
    if (part?.type === 'text' && typeof part.text === 'string') return [{ type: 'text', text: part.text }];
    const url = part?.type === 'image_url' ? part.image_url?.url : part?.type === 'input_image' ? part.image_url : null;
    if (url && /^(data:image\/(?:png|jpeg|webp|gif);base64,|https:\/\/)/i.test(url)) {
      return [{ type: 'image_url', image_url: { url } }];
    }
    return [];
  });
}

async function normalizeMessages(history = [], prompt = '', imagePaths = []) {
  const result = [];
  for (const message of Array.isArray(history) ? history : []) {
    if (!['system', 'developer', 'user', 'assistant'].includes(message?.role)) continue;
    const parts = contentParts(message.content);
    for (const filename of message.imagePaths || []) parts.push(await fileImage(filename));
    if (parts.length) result.push({ role: message.role, content: parts });
  }
  const current = contentParts(String(prompt || ''));
  for (const filename of imagePaths || []) current.push(await fileImage(filename));
  result.push({ role: 'user', content: current });
  return result;
}

function requestTarget(baseUrl, suffix) {
  let base;
  try { base = new URL(baseUrl); } catch { throw new Error('API 服务地址无效。'); }
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('API 服务地址须为不含用户名、密码或查询参数的 HTTP(S) 地址。');
  }
  base.pathname = base.pathname.replace(/\/+$/, '') + suffix;
  return base;
}

function openAiEffort(model, effort) {
  if (!/^(gpt-[5-9]|o[1-9])(?:[.-]|$)/i.test(model) || !['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(effort)) return undefined;
  return effort;
}

function makeRequest({ protocol, baseUrl, apiKey, model, effort, maxTokens = 16384 }, messages) {
  if (protocol === 'anthropic') {
    if (!Number.isInteger(maxTokens) || maxTokens < 1) throw new Error('API 输出上限须为正整数。');
    const instructions = messages.filter(message => ['system', 'developer'].includes(message.role));
    const turns = messages.filter(message => !instructions.includes(message)).map(message => ({
      role: message.role,
      content: message.content.map(part => {
        if (part.type === 'text') return { type: 'text', text: part.text };
        const url = part.image_url.url;
        const inline = url.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s);
        const source = inline
          ? { type: 'base64', media_type: inline[1], data: inline[2] }
          : { type: 'url', url };
        return { type: 'image', source };
      }),
    }));
    const system = instructions.flatMap(message => message.content
      .filter(part => part.type === 'text').map(part => ({ type: 'text', text: part.text })));
    return {
      url: requestTarget(baseUrl, '/messages'),
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: { model, max_tokens: maxTokens, messages: turns, stream: true, ...(system.length ? { system } : {}) },
    };
  }
  if (protocol === 'gemini') {
    const instructions = messages.filter(m => ['system', 'developer'].includes(m.role));
    const contents = messages.filter(m => !instructions.includes(m)).map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: m.content.map(part => {
        if (part.type === 'text') return { text: part.text };
        const match = part.image_url.url.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/s);
        if (!match) throw new Error('Gemini 图片输入需要上传本地图片。');
        return { inlineData: { mimeType: match[1], data: match[2] } };
      }),
    }));
    const body = { contents };
    if (instructions.length) body.systemInstruction = { parts: instructions.flatMap(m => m.content.filter(p => p.type === 'text').map(p => ({ text: p.text }))) };
    const url = requestTarget(baseUrl, `/models/${encodeURIComponent(model.replace(/^models\//, ''))}:streamGenerateContent`);
    url.searchParams.set('alt', 'sse');
    return { url, headers: { 'x-goog-api-key': apiKey }, body };
  }
  const reason = openAiEffort(model, effort);
  if (protocol === 'responses') {
    const input = messages.map(m => ({ role: m.role, content: m.content.map(part => {
      if (part.type === 'text') return { type: m.role === 'assistant' ? 'output_text' : 'input_text', text: part.text };
      return { type: 'input_image', image_url: part.image_url.url };
    }) }));
    return { url: requestTarget(baseUrl, '/responses'), headers: { Authorization: `Bearer ${apiKey}` },
      body: { model, input, stream: true, store: false, ...(reason ? { reasoning: { effort: reason } } : {}) } };
  }
  if (protocol === 'chat-completions') {
    return { url: requestTarget(baseUrl, '/chat/completions'), headers: { Authorization: `Bearer ${apiKey}` },
      body: { model, messages, stream: true, ...(reason ? { reasoning_effort: reason } : {}) } };
  }
  throw new Error('未识别的 API 协议，请重新选择连接方式。');
}

function textFromParts(parts) {
  return (Array.isArray(parts) ? parts : []).filter(p => !p.thought).map(p => typeof p.text === 'string' ? p.text : '').join('');
}
function responseText(response) {
  if (typeof response?.output_text === 'string') return response.output_text;
  return (response?.output || []).filter(item => item.type === 'message').map(item => textFromParts(item.content)).join('');
}
function httpError(status) {
  if (status === 401 || status === 403) return new Error(`API 认证失败（HTTP ${status}），请检查密钥和模型访问权限。`);
  if (status === 429) return new Error('API 请求受限（HTTP 429），请检查额度或稍后重试。');
  if (status === 404) return new Error('API 地址或模型不存在（HTTP 404），请检查服务地址和模型。');
  return new Error(`API 请求失败（HTTP ${status}），请检查服务地址、协议及模型参数。`);
}

/** Decode SSE across UTF-8, line and event boundaries, including a final event without a blank line. */
async function readSse(body, onEvent) {
  const decoder = new TextDecoder();
  let pending = '', data = [], event = '';
  function dispatch() {
    if (data.length) onEvent({ event, data: data.join('\n') });
    data = []; event = '';
  }
  function line(raw) {
    if (!raw) { dispatch(); return; }
    if (raw.startsWith(':')) return;
    const split = raw.indexOf(':');
    const key = split < 0 ? raw : raw.slice(0, split);
    let value = split < 0 ? '' : raw.slice(split + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (key === 'data') data.push(value);
    else if (key === 'event') event = value;
  }
  function drain(final = false) {
    for (;;) {
      const m = pending.match(/[\r\n]/);
      if (!m) break;
      const index = m.index;
      if (pending[index] === '\r' && index === pending.length - 1 && !final) break;
      const size = pending.slice(index, index + 2) === '\r\n' ? 2 : 1;
      line(pending.slice(0, index));
      pending = pending.slice(index + size);
    }
    if (final) { if (pending) line(pending); pending = ''; dispatch(); }
  }
  for await (const chunk of body) { pending += decoder.decode(chunk, { stream: true }); drain(); }
  pending += decoder.decode();
  drain(true);
}

export async function streamApiText(options) {
  const messages = await normalizeMessages(options.messages, options.prompt, options.imagePaths);
  const request = makeRequest(options, messages);
  let response;
  try {
    response = await fetch(request.url, { method: 'POST',
      headers: { ...request.headers, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(request.body), signal: options.signal, redirect: 'error' });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('API 网络连接失败，请检查服务地址和网络。');
  }
  if (!response.ok) { await response.body?.cancel(); throw httpError(response.status); }
  let output = '', complete = false, anthropicStopReason = null;
  function append(text) { if (text) { output += text; options.onDelta?.(text); } }
  function consume(value) {
    if (value.error || value.type === 'error' || value.type === 'response.failed') {
      throw new Error('API 返回生成错误，请检查服务状态、模型及参数。');
    }
    if (options.protocol === 'anthropic') {
      const finishedReasons = ['end_turn', 'stop_sequence'];
      if (value.type === 'message') {
        append(textFromParts(value.content));
        if (!finishedReasons.includes(value.stop_reason)) throw new Error('API 输出未完成或需要工具处理，请检查输出上限和模型设置。');
        complete = true;
      } else if (value.type === 'message_start') {
        append(textFromParts(value.message?.content));
      } else if (value.type === 'content_block_start' && value.content_block?.type === 'text') {
        append(value.content_block.text);
      } else if (value.type === 'content_block_delta' && value.delta?.type === 'text_delta') {
        append(value.delta.text);
      } else if (value.type === 'message_delta' && value.delta?.stop_reason) {
        anthropicStopReason = value.delta.stop_reason;
        if (!finishedReasons.includes(anthropicStopReason)) throw new Error('API 输出未完成或需要工具处理，请检查输出上限和模型设置。');
      } else if (value.type === 'message_stop') {
        if (!finishedReasons.includes(anthropicStopReason)) throw new Error('API 输出未完成，请检查输出上限和模型设置。');
        complete = true;
      }
    } else if (options.protocol === 'responses') {
      if (value.type === 'response.output_text.delta') append(value.delta);
      if (value.type === 'response.incomplete' || value.response?.status === 'incomplete') throw new Error('API 输出未完成，请调整输出限制后重试。');
      if (value.type === 'response.completed' || value.status === 'completed') {
        const text = responseText(value.response || value);
        if (text && !output) append(text);
        else if (text) output = text;
        complete = true;
      }
    } else if (options.protocol === 'chat-completions') {
      const choice = value.choices?.[0];
      if (!choice) return;
      const content = choice.delta?.content ?? choice.message?.content;
      append(typeof content === 'string' ? content : textFromParts(content));
      if (choice.finish_reason === 'stop') complete = true;
      else if (choice.finish_reason) throw new Error('API 输出未完成或被服务限制，请检查输出长度与模型设置。');
    } else {
      if (value.promptFeedback?.blockReason) throw new Error('API 拒绝了本次输入，请检查输入内容或服务限制。');
      const candidate = value.candidates?.[0];
      if (!candidate) return;
      append(textFromParts(candidate.content?.parts));
      if (candidate.finishReason === 'STOP') complete = true;
      else if (candidate.finishReason && candidate.finishReason !== 'FINISH_REASON_UNSPECIFIED') throw new Error('API 输出未完成或被服务限制，请检查输出长度与模型设置。');
    }
  }
  const type = response.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    let json;
    try { json = await response.json(); } catch { throw new Error('API 返回了无法解析的响应。'); }
    consume(json);
  } else if (type.includes('text/event-stream') && response.body) {
    await readSse(response.body, ({ event, data }) => {
      if (data.trim() === '[DONE]') { if (options.protocol === 'chat-completions') complete = true; return; }
      let value;
      try { value = JSON.parse(data); } catch {
        if (event === 'ping') return;
        throw new Error('API 流式响应格式无效，请检查所选协议。');
      }
      consume(value);
    });
  } else {
    await response.body?.cancel();
    throw new Error('API 响应协议不匹配，预期 JSON 或 SSE。');
  }
  if (!complete) throw new Error('API 流式连接中断，回复尚未完成，请重试。');
  if (!output.trim()) throw new Error('API 未返回可显示的文本，请检查模型及服务限制。');
  return output;
}
