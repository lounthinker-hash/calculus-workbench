// Turn raw engine failures into a reason the learner can act on.
const RULES = [
  {
    kind: 'protected',
    pattern: /^原始资料被改动/,
    title: '原始资料被改动，已停止',
    hint: '先核对列出的文件；确认没问题后再点一次继续。',
  },
  {
    kind: 'format',
    pattern: /^题目数据不合格/,
    title: '骨架里的题目数据不合格',
    hint: '这一节没有算完成，再点一次生成会重新出题。',
  },
  {
    kind: 'quota',
    pattern: /quota|rate.?limit|\b429\b|resource.?exhausted|usage limit|insufficient.?credit|额度|配额|限流/i,
    title: '模型额度用完或被限流',
    hint: '等几分钟再重试，或在「引擎设置」里换一个模型。',
  },
  {
    kind: 'auth',
    pattern: /unauthori[sz]ed|\b401\b|\b403\b|forbidden|api.?key|认证失败/i,
    title: 'API 密钥缺失或认证失败',
    hint: '在「引擎设置」里检查 API 地址和密钥，确认服务商允许使用该模型。',
  },
  {
    kind: 'timeout',
    pattern: /timed?.?out|timeout|deadline exceeded|ETIMEDOUT|超时|长时间无响应/i,
    title: '引擎响应超时',
    hint: '可以直接重试；连续超时请换一个更快的模型，或检查代理。',
  },
  {
    kind: 'network',
    pattern: /ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|network error|fetch failed|proxy|代理|网络/i,
    title: '网络或代理连接失败',
    hint: '检查服务地址和本机网络，然后重试。',
  },
  {
    kind: 'missing',
    pattern: /API 配置|API.*未配置|模型.*未配置|未填写|ENOENT|未检测到|找不到/i,
    title: 'API 配置不完整',
    hint: '在「引擎设置」里填写 API 地址、密钥和模型。',
  },
  {
    kind: 'crash',
    pattern: /API 请求.*中断|connection.*closed|unexpected.*end|terminated|EPIPE/i,
    title: 'API 请求意外中断',
    hint: '重新发送本次请求。',
  },
];

export function classifyEngineError(message) {
  const text = String(message || '');
  for (const rule of RULES) {
    if (rule.pattern.test(text)) return { errorKind: rule.kind, errorTitle: rule.title, hint: rule.hint };
  }
  return { errorKind: 'unknown', errorTitle: '引擎运行出错', hint: '可以重试，或在「引擎设置」里换一个模型。' };
}

export function engineErrorEvent(err, fallback) {
  const message = (err && err.message) || fallback;
  return { type: 'error', message, ...classifyEngineError(message) };
}
