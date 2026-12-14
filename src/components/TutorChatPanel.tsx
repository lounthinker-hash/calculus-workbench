import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownLeft,
  FilePlus2,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sliders,
  Smile,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import type { ApiProtocol, AtriStickerStyle, ModelOption, TutorMessage, VisualProblem } from '../types';
import { MathMarkdown } from './MathMarkdown';

export interface PendingImageItem {
  id: string;
  dataUrl: string;
  filename: string;
}

interface TutorChatPanelProps {
  chapterId: string | null;
  messages: TutorMessage[];
  hasSession: boolean;
  resumeNote: string;
  running: boolean;
  statusText: string;
  streamingText: string;
  pendingQuote: string;
  onClearQuote: () => void;
  activeProblem: VisualProblem | null;
  onSelectProblem: (problem: VisualProblem | null) => void;
  sectionRole?: 'overview' | 'point' | 'summary';
  sectionLabel?: string;
  sectionShortLabel?: string;
  hasLecture?: boolean;
  sectionProblems?: VisualProblem[];
  allProblems?: VisualProblem[];
  onOpenProblemInDrill?: (problem: VisualProblem) => void;
  externalCapturedImage?: { seq: number; item: PendingImageItem } | null;
  onOpenCamera: (problem: VisualProblem | null) => void;
  onSend: (payload: {
    message: string;
    quote?: string;
    problem?: VisualProblem | null;
    images?: PendingImageItem[];
  }) => void;
  onStop: () => void;
  onClearChat: () => void;
  onSaveToPitfall: (title: string, checkAction: string, category?: 'mistake' | 'memorize' | 'derived') => void;
  onIntegrateToManuscript?: (assistantText: string) => void;
  onFocusTrigger?: number;
  atriEnabled?: boolean;
  atriStickerStyle?: AtriStickerStyle;
  tutorModel?: string;
  agyModel?: string;
  codexModel?: string;
  codexEffort?: string;
  codexApiProtocol?: ApiProtocol;
  agyModels?: ModelOption[];
  codexModels?: ModelOption[];
  onSelectModel?: (
    target: 'tutor' | 'agy' | 'codex' | 'codexEffort',
    value: string,
    label?: string
  ) => Promise<void>;
  onRefreshModels?: () => Promise<void>;
  onCycleStickerStyle?: () => void;
  onOpenAtriSettings?: () => void;
}

function shortModelLabel(model?: string): string {
  const id = model?.trim() || '待设置 API 模型';
  return id.length > 22 ? `${id.slice(0, 21)}…` : id;
}

const CODEX_EFFORT_OPTIONS = [
  { id: '', label: '默认' },
  { id: 'low', label: 'low' },
  { id: 'medium', label: 'medium' },
  { id: 'high', label: 'high' },
  { id: 'xhigh', label: 'xhigh' },
  { id: 'max', label: 'max' },
] as const;

const STICKER_STYLE_SHORT: Record<AtriStickerStyle, string> = {
  mixed: '混用',
  original: '原作',
  chibi: '小图',
  silent: '无字',
  off: '关',
};

const QUICK_COMMANDS: Array<{ label: string; sendNow: boolean; text: string }> = [
  { label: '继续', sendNow: true, text: '继续' },
  {
    label: '没思路（1步）',
    sendNow: true,
    text: '没思路，只给我 1 步最小落笔提示，不要剧透后面做法。',
  },
  {
    label: '给答案',
    sendNow: true,
    text: '先只给最终答案，不要写完整过程。',
  },
  {
    label: '标准写法',
    sendNow: true,
    text: '给我这题的完整标准写法，系数、负号和微分落在用到的那一行，并附一条当场自查动作。',
  },
  {
    label: '跳过',
    sendNow: true,
    text: '这题和之前类似，跳过，直接推进下一个小考点或新题型。',
  },
  {
    label: '记薄弱点',
    sendNow: false,
    text: '这里我还不熟，记作薄弱点，后面隔天冷启动再复查：',
  },
  {
    label: '今天到这',
    sendNow: true,
    text: '今天先学到这里，请简洁总结今天进展，并单起一行写清「下次从哪里接：……」。',
  },
];

const STARTER_PROMPTS = [
  {
    label: '带我过一遍当前小点，讲清怎么一眼识别',
    prompt: '请结合左侧当前这一小点，用最直观的语言讲清“看到什么特征触发这一步”，再带我过核心细节。',
  },
  {
    label: '遮住公式，抽查我容易忘的几条',
    prompt: '针对本节最容易忘的公式，一次遮住一条让我填空回忆。',
  },
  {
    label: '给我一道本小点的防剧透配套题练手',
    prompt: '给我一道针对当前小点的无提示配套变式题（只给题源和题面，不剧透方法），我做完拍草稿给你批。',
  },
];

function readFileAsDataUrl(file: File): Promise<PendingImageItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        dataUrl: String(reader.result || ''),
        filename: file.name || 'handwriting.png',
      });
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function extractShortSummary(markdown: string): { title: string; checkAction: string } {
  const cleanLines = markdown
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*]\s*/, '').replace(/\*\*/g, '').trim())
    .filter((l) => l.length > 4 && !l.startsWith('$$'));
  const title = cleanLines[0] || '陪学记录薄弱点';
  const checkLine =
    cleanLines.find((l) => /(自查|求导|验算|代入|检查|回代|注意|除以|符号)/.test(l)) ||
    cleanLines[1] ||
    '';
  return { title, checkAction: checkLine };
}

function cleanProblemLabel(prob: VisualProblem): string {
  if (prob.tier === 'demo') return prob.label;
  return (
    prob.label
      .replace(
        /[（(][^）)]*(?:换元|符号|必考|复查|防|降幂|系数|接点|半角|凑微分|部分分式|奇次|偶次|方法|策略|配)[^）)]*[）)]/g,
        ''
      )
      .trim() || prob.label
  );
}

function findMentionedProblem(text: string, problems: VisualProblem[]): VisualProblem | null {
  if (!text || problems.length === 0) return null;
  const compact = text.replace(/\s+/g, '');
  for (const p of problems) {
    const clean = cleanProblemLabel(p);
    const shortKey = clean.split(/[｜|]/)[0].trim();
    const candidates = [clean, shortKey, p.label].filter((s) => s.length >= 3);
    for (const c of candidates) {
      const normalized = c.replace(/\s+/g, '');
      if (compact.includes(normalized)) return p;
      // Also match without '#' (e.g. "当堂独立1" vs "当堂独立 #1")
      if (normalized.includes('#') && compact.includes(normalized.replace('#', ''))) {
        return p;
      }
    }
  }
  return null;
}

export const TutorChatPanel: React.FC<TutorChatPanelProps> = ({
  chapterId,
  messages,
  hasSession,
  resumeNote,
  running,
  statusText,
  streamingText,
  pendingQuote,
  onClearQuote,
  activeProblem,
  onSelectProblem,
  sectionRole,
  sectionLabel,
  sectionShortLabel,
  hasLecture = true,
  sectionProblems = [],
  allProblems = [],
  onOpenProblemInDrill,
  externalCapturedImage,
  onOpenCamera,
  onSend,
  onStop,
  onClearChat,
  onSaveToPitfall,
  onIntegrateToManuscript,
  onFocusTrigger,
  atriEnabled = true,
  atriStickerStyle = 'mixed',
  tutorModel,
  agyModel,
  codexModel = '',
  codexEffort = '',
  codexApiProtocol,
  agyModels = [],
  codexModels = [],
  onSelectModel,
  onRefreshModels,
  onCycleStickerStyle,
  onOpenAtriSettings,
}) => {
  const tutorName = atriEnabled ? 'Atri' : '陪学助手';
  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImageItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [pairedOpen, setPairedOpen] = useState(false);
  const [pairedIdx, setPairedIdx] = useState(0);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelMenuTab, setModelMenuTab] = useState<'tutor' | 'agy' | 'codex'>('tutor');
  const [refreshingModels, setRefreshingModels] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const lastCamSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (modelMenuWrapRef.current && !modelMenuWrapRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModelMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [modelMenuOpen]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamingText, running]);

  useEffect(() => {
    if (onFocusTrigger && onFocusTrigger > 0) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [onFocusTrigger]);

  useEffect(() => {
    if (
      externalCapturedImage &&
      externalCapturedImage.seq !== lastCamSeqRef.current
    ) {
      lastCamSeqRef.current = externalCapturedImage.seq;
      setPendingImages((prev) => [...prev.slice(0, 3), externalCapturedImage.item]);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [externalCapturedImage]);

  useEffect(() => {
    setPairedIdx(0);
  }, [sectionLabel]);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxSrc(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxSrc]);

  const appendImageFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) return;
    const remain = Math.max(0, 4 - pendingImages.length);
    const chosen = arr.slice(0, remain);
    const loaded: PendingImageItem[] = [];
    for (const file of chosen) {
      try {
        loaded.push(await readFileAsDataUrl(file));
      } catch {
        // ignore
      }
    }
    if (loaded.length > 0) {
      setPendingImages((prev) => [...prev, ...loaded]);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      appendImageFiles(imageFiles);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer?.files?.length) {
      appendImageFiles(e.dataTransfer.files);
    }
  };

  const triggerSend = (overrideText?: string) => {
    if (!chapterId || running) return;
    const text = (overrideText !== undefined ? overrideText : input).trim();
    if (!text && pendingImages.length === 0 && !pendingQuote.trim()) return;

    onSend({
      message: text,
      quote: pendingQuote.trim() || undefined,
      problem: activeProblem,
      images: pendingImages.length > 0 ? pendingImages : undefined,
    });

    if (overrideText === undefined) {
      setInput('');
    }
    setPendingImages([]);
    if (pendingQuote) onClearQuote();
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1400);
    } catch {
      // ignore
    }
  };

  // Stage 1 try-it problems paired with the currently active left point (lean: warmup/independent first)
  const pairedPracticeList = (() => {
    const warmup = sectionProblems.filter((p) => p.tier === 'warmup' || p.tier === 'independent');
    if (warmup.length > 0) return warmup;
    return sectionProblems.filter((p) => p.tier !== 'demo').slice(0, 2);
  })();
  const activePairedProb =
    pairedPracticeList[Math.min(pairedIdx, Math.max(0, pairedPracticeList.length - 1))] || null;

  const canSend =
    Boolean(chapterId) &&
    !running &&
    Boolean(input.trim() || pendingImages.length > 0 || pendingQuote.trim());

  return (
    <div className="tutor-shell">
      {/* Compact Session Status Bar */}
      <div className="tutor-topbar" ref={modelMenuWrapRef}>
        <div
          className="tutor-session-meta"
          title="独立陪学与批改对话，不会覆盖左侧精讲讲义"
        >
          <span className={`tutor-session-dot ${hasSession ? 'live' : ''}`} />
          <span>{hasSession ? `${tutorName} · 对话中` : tutorName}</span>
        </div>
        <div className="tutor-topbar-actions">
          {onSelectModel && (
            <button
              type="button"
              className={`tutor-mini-btn tutor-model-trigger ${modelMenuOpen ? 'active' : ''}`}
              disabled={running}
              aria-expanded={modelMenuOpen}
              title={`当前陪学模型：${tutorModel || agyModel || '待设置'}（点击选择陪学 / 精讲 / 教研模型）`}
              onClick={() => setModelMenuOpen((v) => !v)}
            >
              <Zap size={11} aria-hidden="true" />
              <span>{shortModelLabel(tutorModel)}</span>
              <ChevronDown size={11} aria-hidden="true" />
            </button>
          )}
          {atriEnabled && onCycleStickerStyle && (
            <button
              type="button"
              className="tutor-mini-btn"
              disabled={running}
              title={`当前表情风格：${STICKER_STYLE_SHORT[atriStickerStyle] || '混用'}（点击切换：混用 / 原作 / 小图 / 无字 / 关）`}
              onClick={onCycleStickerStyle}
            >
              <Smile size={12} aria-hidden="true" />
              <span>{STICKER_STYLE_SHORT[atriStickerStyle] || '混用'}</span>
            </button>
          )}
          {onOpenAtriSettings && (
            <button
              type="button"
              className="tutor-mini-btn"
              title="配置 Atri 称呼、表情风格与开关"
              onClick={onOpenAtriSettings}
            >
              <Sliders size={12} aria-hidden="true" />
              <span>设定</span>
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              className="tutor-mini-btn"
              disabled={running}
              title="清空本章陪学对话并新开上下文"
              onClick={() => {
                if (window.confirm('确定清空本章陪学对话并重新开启会话吗？（左侧讲义和薄弱清单不会被删除）')) {
                  onClearChat();
                }
              }}
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>新会话</span>
            </button>
          )}
        </div>

        {onSelectModel && modelMenuOpen && (
          <div className="floating-menu tutor-model-menu" role="dialog" aria-label="切换模型">
            <div className="model-menu-head">
              <span className="model-menu-title">模型切换</span>
              {onRefreshModels && (
                <button
                  type="button"
                  className="model-refresh-btn"
                  disabled={refreshingModels}
                  title="刷新已配置的 API 模型"
                  onClick={async () => {
                    setRefreshingModels(true);
                    try {
                      await onRefreshModels();
                    } finally {
                      setRefreshingModels(false);
                    }
                  }}
                >
                  <RefreshCw size={11} className={refreshingModels ? 'spin' : ''} aria-hidden="true" />
                  <span>{refreshingModels ? '同步中…' : '同步列表'}</span>
                </button>
              )}
            </div>

            <div className="model-menu-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={modelMenuTab === 'tutor'}
                className={modelMenuTab === 'tutor' ? 'active' : ''}
                onClick={() => setModelMenuTab('tutor')}
              >
                陪学模型
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modelMenuTab === 'agy'}
                className={modelMenuTab === 'agy' ? 'active' : ''}
                onClick={() => setModelMenuTab('agy')}
              >
                精讲模型
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modelMenuTab === 'codex'}
                className={modelMenuTab === 'codex' ? 'active' : ''}
                onClick={() => setModelMenuTab('codex')}
              >
                Codex
              </button>
            </div>

            {modelMenuTab !== 'codex' ? (
              <div className="model-menu-list">
                {agyModels.length === 0 && <div className="center-muted">请在「API 与模型」中填写模型 ID</div>}
                {agyModels.map((m) => {
                  const activeValue =
                    modelMenuTab === 'tutor'
                      ? tutorModel || agyModel || '待设置'
                      : agyModel || '';
                  const isActive = activeValue === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`model-menu-item ${isActive ? 'active' : ''}`}
                      onClick={async () => {
                        setModelMenuOpen(false);
                        await onSelectModel(modelMenuTab, m.id, m.label);
                      }}
                    >
                      <span className="model-item-main">
                        <span className="model-item-label">{m.label}</span>
                        <span className="model-item-id">{m.id}</span>
                      </span>
                      <span className="model-item-right">
                        {isActive && <Check size={13} className="model-check" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="model-codex-wrap">
                <div className="model-menu-list">
                  {codexModels.length === 0 && <div className="center-muted">请在「API 与模型」中填写模型 ID</div>}
                  {codexModels.map((m) => {
                    const isActive = (codexModel || '') === m.id;
                    return (
                      <button
                        key={m.id || 'default'}
                        type="button"
                        className={`model-menu-item ${isActive ? 'active' : ''}`}
                        onClick={async () => {
                          await onSelectModel('codex', m.id, m.label);
                        }}
                      >
                        <span className="model-item-main">
                          <span className="model-item-label">{m.label}</span>
                          {m.id && <span className="model-item-id">{m.id}</span>}
                        </span>
                        <span className="model-item-right">
                          {isActive && <Check size={13} className="model-check" aria-hidden="true" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="model-effort-section">
                  {codexApiProtocol === 'gemini' || codexApiProtocol === 'anthropic' ? <span className="model-effort-caption">此接口使用服务商默认推理设置</span> : <>
                  <span className="model-effort-caption">推理强度</span>
                  <div className="model-effort-row">
                    {CODEX_EFFORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={codexEffort === opt.id ? 'active' : ''}
                        onClick={async () => {
                          await onSelectModel('codexEffort', opt.id, opt.label);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  </>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Stage 1 Paired Practice Drawer (Practice current section's problem right here without switching tabs!) */}
      {pairedPracticeList.length > 0 && (
        <div className="paired-drill-strip">
          <div
            className="paired-drill-head"
            role="button"
            tabIndex={0}
            onClick={() => setPairedOpen((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setPairedOpen((v) => !v);
              }
            }}
          >
            <div className="paired-drill-title">
              <span className="paired-dot" />
              <span>
                {sectionLabel ? `本小点配套练题` : '本节配套练题'}（{pairedPracticeList.length} 题）
              </span>
            </div>
            <span className="paired-toggle-hint">
              {pairedOpen ? '收起' : '展开做题'}
              {pairedOpen ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
            </span>
          </div>

          {pairedOpen && activePairedProb && (
            <div className="paired-drill-body">
              <div className="paired-drill-meta">
                <span className="paired-prob-name">{cleanProblemLabel(activePairedProb)}</span>
                <div className="paired-drill-actions">
                  {pairedPracticeList.length > 1 && (
                    <button
                      type="button"
                      className="tutor-mini-btn"
                      onClick={() => setPairedIdx((i) => (i + 1) % pairedPracticeList.length)}
                    >
                      换一道 ({pairedIdx + 1}/{pairedPracticeList.length})
                    </button>
                  )}
                  {onOpenProblemInDrill && (
                    <button
                      type="button"
                      className="tutor-mini-btn"
                      title="切到「逐题刷题」完整刷题页（含提示、关键步与打卡）"
                      onClick={() => onOpenProblemInDrill(activePairedProb)}
                    >
                      <span>去刷题页</span>
                      <ArrowUpRight size={11} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="prob-grade-btn"
                    onClick={() => {
                      onSelectProblem(activePairedProb);
                      onOpenCamera(activePairedProb);
                    }}
                  >
                    <Camera size={12} aria-hidden="true" />
                    <span>拍草稿批这题</span>
                  </button>
                </div>
              </div>
              <div className="paired-prob-stmt">
                <MathMarkdown content={activePairedProb.statement} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Optional Breakpoint Banner ("下次从哪里接") */}
      {resumeNote && (
        <div className="tutor-breakpoint-bar">
          <span className="tutor-breakpoint-label">上次断点</span>
          <span className="tutor-breakpoint-text" title={resumeNote}>
            {resumeNote}
          </span>
          <button
            type="button"
            className="tutor-mini-btn"
            disabled={running}
            onClick={() => triggerSend(`接上次断点继续：${resumeNote}`)}
          >
            从这里接
          </button>
        </div>
      )}

      {/* Scrollable Conversation Thread */}
      <div className="tutor-messages">
        {messages.length === 0 && !running && (
          <div className="tutor-empty">
            <div>
              <h4>{hasLecture ? '边看左边小点，边在这里问不懂 / 拍草稿批改' : '本节讲义还没生成，也可以直接在这里提问'}</h4>
              <p>
                {hasLecture ? (
                  <>
                    划选左侧任意公式即可「引用追问」；写完草稿点下方<strong>「拍草稿」</strong>调用笔记本摄像头按空格键直接拍摄批改，或 Ctrl+V 贴图。
                  </>
                ) : (
                  <>
                    左侧点击「生成本章资料」后会同步出讲义与题单；等待时也可以先向 {tutorName} 预习这一节的核心直觉，或贴草稿问具体题目。
                  </>
                )}
              </p>
            </div>
            <div className="tutor-starter-list">
              {(hasLecture
                ? STARTER_PROMPTS
                : [
                    {
                      label: '先用大白话讲讲这一节的核心直觉和脉络',
                      prompt: '按同济《高等数学》第八版上册，用最直观的语言先给我讲清这一节主要解决什么问题、核心分哪几步。',
                    },
                    {
                      label: '同济教材这一节期末最容易丢分的是哪里？',
                      prompt: '对照同济《高等数学》第八版上册，列出这一节在选填和计算里最容易丢分的 3 个坑。',
                    },
                    {
                      label: '先给我出一道这一节的基础热身题练手',
                      prompt: '按同济教材这一节的要求，给我出一道干净的基础热身题（不剧透解法），我写完发你批改。',
                    },
                  ]
              ).map((item, idx) => {
                let label = item.label;
                let prompt = item.prompt;
                if (hasLecture && idx === 0) {
                  if (sectionRole === 'overview') {
                    label = '1 分钟带我串一遍本节总览和题眼分流';
                    prompt = '我现在在看左侧的「本节总览」，请用最直观的大白话 1 分钟带我串一遍本节几个分点的区别，再告诉我先攻哪一点。';
                  } else if (sectionRole === 'summary') {
                    label = '抽查我本节总结里的易混对比与红线';
                    prompt = '我现在看到左侧「本节总结」，请用小步提问的方式抽查我几个最容易混的题眼分流和红线自查动作。';
                  } else if (sectionShortLabel) {
                    label = `带我过一遍「${sectionShortLabel}」，讲清怎么一眼识别`;
                    prompt = `请结合左侧我当前正在看的「${sectionLabel || sectionShortLabel}」，用最直观的语言讲清“看到什么特征触发这一步”，再带我过核心细节。`;
                  }
                }
                return (
                  <button
                    key={item.label}
                    type="button"
                    className="tutor-starter-btn"
                    disabled={!chapterId}
                    onClick={() => triggerSend(prompt)}
                  >
                    <span>{label}</span>
                    <CornerDownLeft size={13} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`tutor-msg ${isUser ? 'tutor-msg-user' : 'tutor-msg-assistant'}`}>
              <div className="tutor-msg-head">
                <span className="tutor-msg-role">{isUser ? '我' : tutorName}</span>
                <span>{formatTime(msg.createdAt)}</span>
              </div>

              <div className="tutor-msg-bubble">
                {msg.problemLabel && <div className="tutor-prob-tag">题目：{msg.problemLabel}</div>}
                {msg.quote && <div className="tutor-quote-card">{msg.quote}</div>}

                {chapterId && msg.images && msg.images.length > 0 && (
                  <div className="tutor-images-grid">
                    {msg.images.map((fname) => {
                      const src = api.chapterUploadUrl(chapterId, fname);
                      return (
                        <img
                          key={fname}
                          src={src}
                          alt="手写作答图片"
                          className="tutor-img-thumb"
                          onClick={() => setLightboxSrc(src)}
                        />
                      );
                    })}
                  </div>
                )}

                <MathMarkdown content={msg.text} />
              </div>

              {!isUser && (() => {
                const linkedProb =
                  (msg.problemId ? allProblems.find((p) => p.id === msg.problemId) : null) ||
                  findMentionedProblem(msg.text, allProblems);
                return (
                  <div className="tutor-msg-actions">
                    {linkedProb && onOpenProblemInDrill && (
                      <button
                        type="button"
                        className="tutor-act-btn is-jump"
                        title="直接切到「逐题刷题」打开这道题并拍草稿批改"
                        onClick={() => onOpenProblemInDrill(linkedProb)}
                      >
                        <span>去逐题刷题做 {cleanProblemLabel(linkedProb)}</span>
                        <ArrowUpRight size={12} aria-hidden="true" />
                      </button>
                    )}

                    <button
                      type="button"
                      className="tutor-act-btn"
                      title="把这条要点/纠错记入右侧薄弱自查"
                      onClick={() => {
                        const { title, checkAction } = extractShortSummary(msg.text);
                        onSaveToPitfall(title, checkAction, 'mistake');
                      }}
                    >
                      <BookmarkPlus size={12} aria-hidden="true" />
                      <span>记入薄弱自查</span>
                    </button>

                    {onIntegrateToManuscript && (
                      <button
                        type="button"
                        className="tutor-act-btn"
                        title="把这段讲解/对比表整理沉淀到左侧系统讲义"
                        onClick={() => onIntegrateToManuscript(msg.text)}
                      >
                        <FilePlus2 size={12} aria-hidden="true" />
                        <span>沉淀到左侧讲义</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="tutor-act-btn"
                      onClick={() => handleCopy(msg.id, msg.text)}
                    >
                      {copiedId === msg.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                      <span>{copiedId === msg.id ? '已复制' : '复制'}</span>
                    </button>
                  </div>
                );
              })()}
            </div>
          );
        })}

        {running && (
          <div className="tutor-msg tutor-msg-assistant">
            <div className="tutor-streaming-bar">
              <Loader2 size={13} className="spin" aria-hidden="true" />
              <span>{statusText || `${tutorName} 正在思考…`}</span>
            </div>
            {streamingText && (
              <div className="tutor-msg-bubble">
                <MathMarkdown content={streamingText} />
              </div>
            )}
          </div>
        )}

        <div ref={listEndRef} />
      </div>

      {/* Pinned Bottom Composer with Camera Shutter & Real Study Command Shortcuts */}
      <div className="tutor-composer-dock">
        <div className="tutor-cmd-strip" aria-label="高频学习口令">
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd.label}
              type="button"
              className="tutor-cmd-chip"
              disabled={!chapterId || running}
              onClick={() => {
                if (cmd.sendNow) {
                  triggerSend(cmd.text);
                } else {
                  setInput((prev) => (prev ? `${prev} ${cmd.text}` : cmd.text));
                  inputRef.current?.focus();
                }
              }}
            >
              {cmd.label}
            </button>
          ))}
        </div>

        {(activeProblem || pendingQuote) && (
          <div className="tutor-context-strip">
            {activeProblem && (
              <div className="tutor-ctx-pill">
                <div className="tutor-ctx-pill-text">
                  <span className="tutor-ctx-pill-label">当前练题</span>
                  <span>{cleanProblemLabel(activeProblem)}</span>
                </div>
                <button
                  type="button"
                  className="tutor-ctx-remove"
                  aria-label="取消关联当前题目"
                  onClick={() => onSelectProblem(null)}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            )}
            {pendingQuote && (
              <div className="tutor-ctx-pill">
                <div className="tutor-ctx-pill-text">
                  <span className="tutor-ctx-pill-label">所选原文</span>
                  <span>{pendingQuote}</span>
                </div>
                <button
                  type="button"
                  className="tutor-ctx-remove"
                  aria-label="清除所选原文"
                  onClick={onClearQuote}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {pendingImages.length > 0 && (
          <div className="tutor-pending-imgs">
            {pendingImages.map((img) => (
              <div key={img.id} className="tutor-pending-img">
                <img src={img.dataUrl} alt={img.filename} />
                <button
                  type="button"
                  aria-label="移除该图片"
                  onClick={() => setPendingImages((prev) => prev.filter((x) => x.id !== img.id))}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div
          className={`tutor-input-box ${isDragOver ? 'is-drag-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
        >
          <textarea
            ref={inputRef}
            rows={2}
            className="tutor-textarea"
            aria-label="输入陪学消息或粘贴手写照片"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                triggerSend();
              }
            }}
            placeholder={
              activeProblem
                ? '点下方「拍草稿」用摄像头拍摄，Ctrl+V 贴图，或打字说你第一步思路…'
                : '不懂的直接问、点「拍草稿」用笔记本摄像头拍草稿纸，或 Ctrl+V 贴图（Enter 发送）…'
            }
          />

          <div className="tutor-input-foot">
            <div className="tutor-input-tools">
              <button
                type="button"
                className="tutor-cam-btn"
                disabled={!chapterId || running}
                title="调用笔记本摄像头拍摄纸面草稿（支持空格键快门与字迹增强）"
                onClick={() => onOpenCamera(activeProblem)}
              >
                <Camera size={13} aria-hidden="true" />
                <span>拍草稿</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files?.length) {
                    appendImageFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                className="tutor-upload-btn"
                title="从电脑选择图片或直接 Ctrl+V 粘贴"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus size={13} aria-hidden="true" />
                <span>选图</span>
              </button>
            </div>

            {running ? (
              <button type="button" className="tutor-stop-btn" onClick={onStop}>
                <Square size={11} aria-hidden="true" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                className="tutor-send-btn"
                disabled={!canSend}
                onClick={() => triggerSend()}
              >
                <span>发送</span>
                <CornerDownLeft size={12} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {lightboxSrc && (
        <div className="tutor-lightbox" onClick={() => setLightboxSrc(null)}>
          <img src={lightboxSrc} alt="手写作答放大预览" />
        </div>
      )}
    </div>
  );
};
