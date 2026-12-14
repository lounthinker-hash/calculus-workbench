import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  CornerDownLeft,
  Eye,
  EyeOff,
  HelpCircle,
  ImagePlus,
  LayoutList,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  BlueprintVisual,
  PitfallCategory,
  ProblemStatus,
  StudyProgressChange,
  ProblemTier,
  TutorMessage,
  VisualPitfall,
  VisualProblem,
} from '../types';
import { MathMarkdown } from './MathMarkdown';
import type { PendingImageItem } from './TutorChatPanel';

export type BlueprintSectionTab = 'problems' | 'pitfalls';
export type DrillStageFilter = 'warmup' | 'challenge' | 'review';

interface BlueprintVisualPanelProps {
  chapterId: string | null;
  visual: BlueprintVisual | null;
  sectionTab: BlueprintSectionTab;
  tutorMessages: TutorMessage[];
  tutorRunning: boolean;
  streamingProblemId: string | null;
  tutorStatus: string;
  tutorStreaming: string;
  focusedProblemId: string | null;
  onFocusProblemIdChange: (id: string | null) => void;
  atriEnabled?: boolean;
  generatingExtra?: boolean;
  onGenerateExtraDrill?: (focusNote?: string) => void;
  externalStageRequest?: {
    seq: number;
    filter: DrillStageFilter;
    openTimer?: boolean;
  } | null;
  externalCapturedImage?: { seq: number; item: PendingImageItem } | null;
  onOpenCamera: (problem: VisualProblem, timedActive?: boolean) => void;
  onGradeProblem: (problem: VisualProblem) => void;
  onAskTutorProblem: (problem: VisualProblem, kind: 'hint' | 'answer' | 'solution') => void;
  onSendInlineTutor: (payload: {
    message: string;
    problem: VisualProblem;
    images?: PendingImageItem[];
    suppressStickers?: boolean;
  }) => void;
  onStopTutor: () => void;
  onJumpToKnowledge: (problem: VisualProblem) => void;
  onStudyChange: (change: StudyProgressChange) => Promise<boolean>;
  onOpenCommand: () => void;
}

const TIER_META: Record<ProblemTier, { label: string; cls: string }> = {
  demo: { label: '示范例题', cls: 'tier-demo' },
  warmup: { label: '上手试手', cls: 'tier-indep' },
  independent: { label: '上手试手', cls: 'tier-indep' },
  challenge: { label: '进阶拔高', cls: 'tier-spaced' },
  spaced: { label: '进阶拔高', cls: 'tier-spaced' },
  exam_hold: { label: '板块综合', cls: 'tier-hold' },
  extra: { label: '定向加练', cls: 'tier-extra' },
};

const STATUS_META: Record<ProblemStatus, { label: string; next: ProblemStatus; cls: string }> = {
  todo: { label: '待练', next: 'stuck', cls: 'st-todo' },
  stuck: { label: '不稳·待复盘', next: 'mastered', cls: 'st-stuck' },
  mastered: { label: '已稳', next: 'skipped', cls: 'st-mastered' },
  skipped: { label: '跳过', next: 'todo', cls: 'st-skipped' },
};

function isWarmupProblem(p: VisualProblem): boolean {
  return p.tier === 'warmup' || p.tier === 'independent';
}

function isChallengeProblem(p: VisualProblem): boolean {
  return p.tier === 'challenge' || p.tier === 'spaced' || p.tier === 'exam_hold';
}

function isReviewProblem(p: VisualProblem): boolean {
  return p.status === 'stuck' || p.tier === 'extra';
}

const PIT_CATEGORY_META: Record<PitfallCategory, string> = {
  mistake: '易错',
  memorize: '硬背',
  derived: '现场推',
};

function sanitizeSpoilerLabel(label: string, tier: ProblemTier, hideSpoilers: boolean): string {
  if (!hideSpoilers || tier === 'demo') return label;
  return (
    label
      .replace(
        /[（(][^）)]*(?:换元|符号|必考|复查|防|降幂|系数|接点|半角|凑微分|部分分式|奇次|偶次|方法|策略|配)[^）)]*[）)]/g,
        ''
      )
      .trim() || label
  );
}

function sanitizeSpoilerSource(source: string, tier: ProblemTier, hideSpoilers: boolean): string {
  if (!hideSpoilers || tier === 'demo') return source;
  return source
    .replace(
      /[（(][^）)]*(?:复查|检验|防|换元|降幂|系数|接点|凑微分|必考|方法|策略)[^）)]*[）)]/g,
      ''
    )
    .trim();
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function readImageFile(file: File): Promise<PendingImageItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        id: `inl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        dataUrl: String(reader.result || ''),
        filename: file.name || 'handwriting.png',
      });
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export const BlueprintVisualPanel: React.FC<BlueprintVisualPanelProps> = ({
  chapterId,
  visual,
  sectionTab,
  tutorMessages,
  tutorRunning,
  streamingProblemId,
  tutorStatus,
  tutorStreaming,
  focusedProblemId,
  onFocusProblemIdChange,
  atriEnabled = true,
  generatingExtra = false,
  onGenerateExtraDrill,
  externalStageRequest,
  externalCapturedImage,
  onOpenCamera,
  onGradeProblem,
  onAskTutorProblem,
  onSendInlineTutor,
  onStopTutor,
  onJumpToKnowledge,
  onStudyChange,
  onOpenCommand,
}) => {
  const [drillView, setDrillView] = useState<'focus' | 'list'>('focus');
  const [stageFilter, setStageFilter] = useState<DrillStageFilter>('warmup');
  const [extraFocusInput, setExtraFocusInput] = useState('');
  const [showMethodLabels, setShowMethodLabels] = useState(false);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [revealedSteps, setRevealedSteps] = useState<Record<string, boolean>>({});

  // Stage 3 Comprehensive Timed Practice Timer
  const [timerOpen, setTimerOpen] = useState(false);
  const [timerMode, setTimerMode] = useState<'countdown' | 'stopwatch'>('countdown');
  const [timerSeconds, setTimerSeconds] = useState<number>(45 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [lockHintsInTimed, setLockHintsInTimed] = useState(false);

  // Inline grading composer for focused single problem
  const [inlineInput, setInlineInput] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [savingPitfall, setSavingPitfall] = useState(false);
  const [inlineImages, setInlineImages] = useState<PendingImageItem[]>([]);
  const [inlineDrag, setInlineDrag] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const inlineFileRef = useRef<HTMLInputElement | null>(null);
  const inlineThreadEndRef = useRef<HTMLDivElement | null>(null);
  const lastCamSeqRef = useRef<number>(0);
  const lastStageReqSeqRef = useRef<number>(0);
  const chapterIdRef = useRef<string | null>(chapterId);
  chapterIdRef.current = chapterId;

  useEffect(() => {
    if (
      externalStageRequest &&
      externalStageRequest.seq !== lastStageReqSeqRef.current
    ) {
      lastStageReqSeqRef.current = externalStageRequest.seq;
      setStageFilter(externalStageRequest.filter);
      setDrillView('focus');
      if (externalStageRequest.openTimer) {
        setTimerOpen(true);
      }
    }
  }, [externalStageRequest]);

  // Quick-add weak-spot state
  const [newPitTitle, setNewPitTitle] = useState('');
  const [newPitAction, setNewPitAction] = useState('');
  const [newPitCat, setNewPitCat] = useState<PitfallCategory>('mistake');

  useEffect(() => {
    if (
      externalCapturedImage &&
      externalCapturedImage.seq !== lastCamSeqRef.current
    ) {
      lastCamSeqRef.current = externalCapturedImage.seq;
      setInlineImages((prev) => [...prev.slice(0, 3), externalCapturedImage.item]);
    }
  }, [externalCapturedImage]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => {
        if (timerMode === 'countdown') {
          if (prev <= 1) {
            setTimerRunning(false);
            return 0;
          }
          return prev - 1;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerMode]);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxSrc(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxSrc]);

  // Exclude demo examples (they belong in left lecture notes, never cluttering the right drill deck)
  const problems = useMemo(
    () => (visual?.problems || []).filter((p) => p.tier !== 'demo'),
    [visual?.problems]
  );
  const pitfalls: VisualPitfall[] = visual?.pitfalls || [];

  const warmupCount = useMemo(() => problems.filter(isWarmupProblem).length, [problems]);
  const challengeCount = useMemo(() => problems.filter(isChallengeProblem).length, [problems]);
  const reviewCount = useMemo(() => problems.filter(isReviewProblem).length, [problems]);
  const isBlockCheckMode = useMemo(
    () =>
      warmupCount === 0 &&
      challengeCount > 0 &&
      problems.filter(isChallengeProblem).every((p) => p.tier === 'exam_hold'),
    [problems, warmupCount, challengeCount]
  );

  // Auto-select sensible stage when switching chapters or focusing a specific problem
  useEffect(() => {
    if (warmupCount === 0 && challengeCount > 0 && stageFilter === 'warmup') {
      setStageFilter('challenge');
    }
  }, [chapterId, warmupCount, challengeCount, stageFilter]);

  useEffect(() => {
    if (!focusedProblemId) return;
    const found = problems.find((p) => p.id === focusedProblemId);
    if (!found) return;
    if (isReviewProblem(found) && found.tier === 'extra') {
      setStageFilter('review');
    } else if (isWarmupProblem(found) && stageFilter !== 'warmup' && stageFilter !== 'review') {
      setStageFilter('warmup');
    } else if (isChallengeProblem(found) && stageFilter !== 'challenge' && stageFilter !== 'review') {
      setStageFilter('challenge');
    }
  }, [focusedProblemId, problems, stageFilter]);

  const filteredProblems = useMemo(() => {
    if (stageFilter === 'warmup') {
      const list = problems.filter(isWarmupProblem);
      return list.length > 0 ? list : problems.filter(isChallengeProblem);
    }
    if (stageFilter === 'challenge') {
      return problems.filter(isChallengeProblem);
    }
    return problems.filter(isReviewProblem);
  }, [problems, stageFilter]);

  const activeIdx = useMemo(() => {
    if (filteredProblems.length === 0) return -1;
    if (focusedProblemId) {
      const idx = filteredProblems.findIndex((p) => p.id === focusedProblemId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [filteredProblems, focusedProblemId]);

  const currentProb = activeIdx >= 0 ? filteredProblems[activeIdx] : null;
  const currentProbId = currentProb?.id || null;

  useEffect(() => {
    setInlineInput('');
    setInlineImages([]);
  }, [currentProbId]);

  const currentProbMessages = useMemo(() => {
    if (!currentProb) return [];
    return tutorMessages.filter((m) => m.problemId === currentProb.id);
  }, [tutorMessages, currentProb]);

  const allFilteredDone =
    filteredProblems.length > 0 &&
    filteredProblems.every((p) => p.status === 'mastered' || p.status === 'skipped');

  const findNextUnfinishedProblem = (currentId: string): VisualProblem | null => {
    const idx = filteredProblems.findIndex((p) => p.id === currentId);
    for (let i = idx + 1; i < filteredProblems.length; i += 1) {
      const st = filteredProblems[i].status || 'todo';
      if (st === 'todo' || st === 'stuck') return filteredProblems[i];
    }
    for (let i = 0; i < idx; i += 1) {
      const st = filteredProblems[i].status || 'todo';
      if (st === 'todo' || st === 'stuck') return filteredProblems[i];
    }
    return idx >= 0 && idx < filteredProblems.length - 1 ? filteredProblems[idx + 1] : null;
  };

  useEffect(() => {
    if (drillView === 'focus' && sectionTab === 'problems') {
      inlineThreadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [currentProbMessages.length, tutorStreaming, tutorRunning, drillView, sectionTab]);

  const appendInlineImages = async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!arr.length) return;
    const remain = Math.max(0, 4 - inlineImages.length);
    const loaded: PendingImageItem[] = [];
    for (const file of arr.slice(0, remain)) {
      try {
        loaded.push(await readImageFile(file));
      } catch {
        // ignore
      }
    }
    if (loaded.length) setInlineImages((prev) => [...prev, ...loaded]);
  };

  const handleInlineSend = (overrideText?: string) => {
    if (!currentProb || tutorRunning) return;
    const msg = (overrideText !== undefined ? overrideText : inlineInput).trim();
    if (!msg && inlineImages.length === 0) return;
    onSendInlineTutor({
      message: msg || '请逐行批改我这道题的手写作答，先说对到哪一行再分行订正。',
      problem: currentProb,
      images: inlineImages.length > 0 ? inlineImages : undefined,
      suppressStickers: timerOpen && timerRunning,
    });
    if (overrideText === undefined) setInlineInput('');
    setInlineImages([]);
  };

  const handleQuickAddPitfall = async () => {
    const title = newPitTitle.trim();
    if (!title || savingPitfall) return;
    const checkAction = newPitAction.trim();
    setSavingPitfall(true);
    try {
      if (await onStudyChange({ type: 'add-pitfall', title, checkAction, category: newPitCat })) {
        setNewPitTitle((draft) => draft.trim() === title ? '' : draft);
        setNewPitAction((draft) => draft.trim() === checkAction ? '' : draft);
      }
    } finally {
      setSavingPitfall(false);
    }
  };

  if (!visual && sectionTab !== 'pitfalls') {
    return (
      <div className="visual-empty">
        <h4>本章还没有导入教研题单与脉络</h4>
        <p>可以先在「逐点学练」里直接互动，或按 Ctrl+K 走「双引擎 4 步出资料」生成本节完整题单。</p>
        <button type="button" className="btn btn-sm" onClick={onOpenCommand}>
          打开 4 步出资料
        </button>
      </div>
    );
  }

  const handleSetProblemStatus = (problem: VisualProblem, status: ProblemStatus) =>
    onStudyChange({ type: 'problem-status', problemId: problem.id, statement: problem.statement, status });

  const handleTogglePitfall = (pitfall: VisualPitfall) =>
    onStudyChange({ type: 'check-pitfall', pitfallId: pitfall.id, checked: !pitfall.checked });

  const handleReviewProblem = async (problem: VisualProblem) => {
    if (savingReview) return;
    setSavingReview(true);
    try {
      await onStudyChange({ type: 'review-problem', problemId: problem.id, statement: problem.statement });
    } finally {
      setSavingReview(false);
    }
  };

  const totalProb = problems.length;
  const checkedPit = pitfalls.filter((p) => p.checked).length;
  const totalPit = pitfalls.length;
  const spoilersLocked = timerOpen && lockHintsInTimed;

  return (
    <div className="visual-dashboard">
      {/* 1. Stage 2 & 3: Streamlined Single-Problem Coverage Drill + Camera Grading + Timer */}
      {sectionTab === 'problems' && (
        <section className="study-section">
          {/* Clean 3-Stage Drill Control Row */}
          <div className="drill-toolbar">
            <div className="tier-filter-bar" role="tablist" aria-label="刷题三阶段筛选">
              {warmupCount > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={stageFilter === 'warmup'}
                  className={`tier-tab ${stageFilter === 'warmup' ? 'active' : ''}`}
                  title="学完分点立刻试手，确认会起手与步骤"
                  onClick={() => {
                    setStageFilter('warmup');
                    onFocusProblemIdChange(null);
                  }}
                >
                  上手
                  <span className="tier-count">{warmupCount}</span>
                </button>
              )}
              <button
                type="button"
                role="tab"
                aria-selected={stageFilter === 'challenge'}
                className={`tier-tab ${stageFilter === 'challenge' ? 'active' : ''}`}
                title={
                  isBlockCheckMode
                    ? '本板块打乱方法的防剧透综合检测'
                    : '稍难/带坑母题（含选填概念、防惯性诱饵与真题变式）'
                }
                onClick={() => {
                  setStageFilter('challenge');
                  onFocusProblemIdChange(null);
                }}
              >
                {isBlockCheckMode ? '综合检测' : '进阶'}
                <span className="tier-count">{challengeCount}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={stageFilter === 'review'}
                className={`tier-tab ${stageFilter === 'review' ? 'active' : ''}`}
                title="自动收录做题标为「不稳」的题，并支持针对不熟项定向加练"
                onClick={() => {
                  setStageFilter('review');
                  onFocusProblemIdChange(null);
                }}
              >
                复盘 / 加练
                <span className="tier-count">{reviewCount}</span>
              </button>
            </div>

            <div className="drill-right-tools">
              <button
                type="button"
                className={`tutor-mini-btn ${timerOpen ? 'active' : ''}`}
                title="综合限时计时器（支持 45 分钟倒计时与锁提示）"
                onClick={() => setTimerOpen((v) => !v)}
              >
                <Clock size={12} aria-hidden="true" />
                <span>{timerOpen ? formatClock(timerSeconds) : '计时'}</span>
              </button>
              <button
                type="button"
                className={`tutor-mini-btn ${drillView === 'list' ? 'active' : ''}`}
                title={drillView === 'focus' ? '切到题单总览列表' : '回到单题专注模式'}
                onClick={() => setDrillView((v) => (v === 'focus' ? 'list' : 'focus'))}
              >
                <LayoutList size={12} aria-hidden="true" />
                <span>{drillView === 'focus' ? '列表' : '单题'}</span>
              </button>
              <button
                type="button"
                className="spoiler-label-toggle"
                title="切换是否显示题目标题里的方法标签"
                onClick={() => setShowMethodLabels((v) => !v)}
              >
                {showMethodLabels ? '隐标' : '显标'}
              </button>
            </div>
          </div>

          {timerOpen && (
            <div className="timer-strip">
              <div
                className={`timer-readout ${
                  timerMode === 'countdown' && timerSeconds <= 300 ? 'is-urgent' : ''
                }`}
              >
                <Clock size={14} aria-hidden="true" />
                <span>{formatClock(timerSeconds)}</span>
              </div>
              <div className="timer-controls">
                <button
                  type="button"
                  className="tutor-mini-btn"
                  onClick={() => setTimerRunning((r) => !r)}
                >
                  {timerRunning ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
                  <span>{timerRunning ? '暂停' : '开始'}</span>
                </button>
                <button
                  type="button"
                  className="tutor-mini-btn"
                  onClick={() => {
                    setTimerRunning(false);
                    setTimerSeconds(timerMode === 'countdown' ? 45 * 60 : 0);
                  }}
                >
                  <RotateCcw size={11} aria-hidden="true" />
                  <span>重置</span>
                </button>
                <button
                  type="button"
                  className="tutor-mini-btn"
                  onClick={() => {
                    const nextMode = timerMode === 'countdown' ? 'stopwatch' : 'countdown';
                    setTimerMode(nextMode);
                    setTimerRunning(false);
                    setTimerSeconds(nextMode === 'countdown' ? 45 * 60 : 0);
                  }}
                >
                  {timerMode === 'countdown' ? '正计时' : '45分倒计'}
                </button>
                <button
                  type="button"
                  className="tutor-mini-btn"
                  title="限时期间锁住提示与答案，防手滑剧透"
                  onClick={() => setLockHintsInTimed((v) => !v)}
                >
                  {lockHintsInTimed ? <Lock size={11} aria-hidden="true" /> : <Unlock size={11} aria-hidden="true" />}
                  <span>{lockHintsInTimed ? '已锁提示' : '锁提示'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Targeted Extra-Drill Bar (shown inside Review / Extra-Drill stage) */}
          {stageFilter === 'review' && onGenerateExtraDrill && (
            <div className="extra-drill-bar">
              <input
                type="text"
                className="extra-drill-input"
                aria-label="指定想定向加练的不熟考点（可选）"
                value={extraFocusInput}
                onChange={(e) => setExtraFocusInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && !generatingExtra) {
                    e.preventDefault();
                    onGenerateExtraDrill(extraFocusInput.trim());
                    setExtraFocusInput('');
                  }
                }}
                placeholder="可选：填想加练的考点，留空则自动针对不稳题与未核验薄弱点…"
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={generatingExtra || !chapterId}
                onClick={() => {
                  onGenerateExtraDrill(extraFocusInput.trim());
                  setExtraFocusInput('');
                }}
              >
                {generatingExtra ? (
                  <Loader2 size={12} className="spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={12} aria-hidden="true" />
                )}
                <span>{generatingExtra ? '正在命制加练题…' : '定向加练 2～3 题'}</span>
              </button>
            </div>
          )}

          {totalProb === 0 ? (
            <div className="visual-empty">
              <h4>本章暂无练习题</h4>
              <p>按 Ctrl+K 出本小节少而精题单（上手 2～3 题 + 进阶 3～4 题），或直接走「板块收官」。</p>
            </div>
          ) : filteredProblems.length === 0 ? (
            <div className="visual-empty">
              <h4>{stageFilter === 'review' ? '当前没有积压的不熟题' : '当前阶段暂无题目'}</h4>
              <p>
                {stageFilter === 'review'
                  ? '做「上手 / 进阶」时把卡壳的题点「不稳 · 进复盘」会自动收进这里；也可以直接在上方点「定向加练 2～3 题」针对薄弱点补练。'
                  : '可以切到其他阶段，或按 Ctrl+K 生成题单。'}
              </p>
            </div>
          ) : drillView === 'focus' && currentProb ? (
            <>
              {/* Compact Step Navigation Strip */}
              <div className="focus-nav-bar">
                <button
                  type="button"
                  className="focus-nav-btn"
                  disabled={activeIdx <= 0}
                  onClick={() => onFocusProblemIdChange(filteredProblems[activeIdx - 1].id)}
                >
                  <ChevronLeft size={13} aria-hidden="true" />
                </button>

                <div className="focus-dots" aria-label="题目跳转">
                  {filteredProblems.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`focus-dot st-${p.status || 'todo'} ${idx === activeIdx ? 'is-current' : ''}`}
                      title={`第 ${idx + 1} 题 · ${STATUS_META[p.status || 'todo']?.label || '待练'}`}
                      onClick={() => onFocusProblemIdChange(p.id)}
                    >
                      {idx + 1}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="focus-nav-btn"
                  disabled={activeIdx >= filteredProblems.length - 1}
                  onClick={() => onFocusProblemIdChange(filteredProblems[activeIdx + 1].id)}
                >
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              </div>

              {allFilteredDone && (
                <div className="drill-done-banner">
                  <span>
                    {stageFilter === 'warmup'
                      ? '上手试手已全部过关'
                      : stageFilter === 'challenge'
                        ? isBlockCheckMode
                          ? '本板块综合检测已完成'
                          : '进阶拔高已全部过关'
                        : '当前复盘与加练已全部清零'}
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {stageFilter === 'warmup' && challengeCount > 0 && (
                      <button
                        type="button"
                        className="tutor-mini-btn"
                        onClick={() => {
                          setStageFilter('challenge');
                          onFocusProblemIdChange(null);
                        }}
                      >
                        进入进阶拔高 ({challengeCount})
                      </button>
                    )}
                    {reviewCount > 0 && stageFilter !== 'review' && (
                      <button
                        type="button"
                        className="tutor-mini-btn"
                        onClick={() => {
                          setStageFilter('review');
                          onFocusProblemIdChange(null);
                        }}
                      >
                        复盘不熟项 ({reviewCount})
                      </button>
                    )}
                    {stageFilter !== 'warmup' && onGenerateExtraDrill && (
                      <button
                        type="button"
                        className="tutor-mini-btn"
                        disabled={generatingExtra}
                        onClick={() => onGenerateExtraDrill('')}
                      >
                        {generatingExtra ? '出题中…' : '针对不熟项定向加练'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {(() => {
                const prob = currentProb;
                const tierInfo = TIER_META[prob.tier] || TIER_META.independent;
                const stInfo = STATUS_META[prob.status || 'todo'] || STATUS_META.todo;
                const showHint = !spoilersLocked && Boolean(revealedHints[prob.id]);
                const showSteps = !spoilersLocked && Boolean(revealedSteps[prob.id]);
                const isThisProbStreaming = tutorRunning && streamingProblemId === prob.id;
                const hideSpoilers =
                  !showMethodLabels && prob.status !== 'mastered' && !showHint && !showSteps;
                const displayLabel = sanitizeSpoilerLabel(prob.label, prob.tier, hideSpoilers);
                const displaySource = sanitizeSpoilerSource(prob.source || '', prob.tier, hideSpoilers);
                const nextTarget = findNextUnfinishedProblem(prob.id);

                return (
                  <article
                    className={`prob-card ${prob.status === 'mastered' ? 'is-mastered' : ''} ${
                      prob.status === 'skipped' ? 'is-skipped' : ''
                    }`}
                  >
                    <div className="prob-card-top">
                      <div className="prob-badges">
                        <span className="prob-label">
                          {activeIdx + 1}/{filteredProblems.length} · {displayLabel}
                        </span>
                        <span className={`tier-dot ${tierInfo.cls}`}>{tierInfo.label}</span>
                      </div>
                      <div className="prob-controls">
                        <button
                          type="button"
                          className={`status-pill ${stInfo.cls}`}
                          title="点击切换状态"
                          onClick={() => handleSetProblemStatus(prob, stInfo.next)}
                        >
                          {prob.status === 'mastered' && <Check size={11} aria-hidden="true" />}
                          {stInfo.label}
                        </button>
                      </div>
                    </div>

                    {displaySource && <div className="prob-source">{displaySource}</div>}

                    <div className="prob-statement">
                      <MathMarkdown content={prob.statement} />
                    </div>

                    <div className="prob-spoilers">
                      <div className="spoiler-btns">
                        <button
                          type="button"
                          disabled={spoilersLocked}
                          title={spoilersLocked ? '限时模式已锁提示' : '只给 1 步最小落笔提示'}
                          className={`spoiler-toggle ${showHint ? 'open' : ''}`}
                          onClick={() => {
                            if (prob.hint) {
                              setRevealedHints((prev) => ({ ...prev, [prob.id]: !prev[prob.id] }));
                            } else {
                              handleInlineSend('没思路，只给我 1 步最小落笔提示，不要剧透后面做法。');
                            }
                          }}
                        >
                          <HelpCircle size={12} aria-hidden="true" />
                          {showHint ? '收起提示' : '没思路 (1步)'}
                        </button>

                        <button
                          type="button"
                          disabled={spoilersLocked}
                          title={spoilersLocked ? '限时模式已锁答案' : '查看关键步或最终结果'}
                          className={`spoiler-toggle ${showSteps ? 'open' : ''}`}
                          onClick={() => {
                            if (prob.keySteps) {
                              setRevealedSteps((prev) => ({ ...prev, [prob.id]: !prev[prob.id] }));
                            } else {
                              handleInlineSend('先只给这道题的最终答案，不要写完整过程。');
                            }
                          }}
                        >
                          {showSteps ? (
                            <EyeOff size={12} aria-hidden="true" />
                          ) : (
                            <Eye size={12} aria-hidden="true" />
                          )}
                          {prob.keySteps ? (showSteps ? '隐藏关键步' : '关键步 / 答案') : '给答案'}
                        </button>

                        <button
                          type="button"
                          disabled={spoilersLocked || tutorRunning}
                          className="spoiler-toggle"
                          onClick={() =>
                            handleInlineSend(
                              '给我这道题的完整标准写法，系数、负号和微分落在用到的那一行，并附一条当场自查动作。'
                            )
                          }
                        >
                          <ScrollText size={12} aria-hidden="true" />
                          标准写法
                        </button>
                      </div>

                      {showHint && prob.hint && (
                        <div className="spoiler-box spoiler-hint">
                          <div className="spoiler-tag">1 步提示</div>
                          <MathMarkdown content={prob.hint} />
                        </div>
                      )}

                      {showSteps && prob.keySteps && (
                        <div className="spoiler-box spoiler-steps">
                          <div className="spoiler-tag">关键步与结果</div>
                          <MathMarkdown content={prob.keySteps} />
                        </div>
                      )}

                      {prob.checkAction && (prob.tier === 'demo' || showSteps || prob.status === 'mastered') && (
                        <div className="prob-check-strip">
                          <span className="check-prefix">自查</span>
                          <MathMarkdown content={prob.checkAction} />
                        </div>
                      )}
                    </div>

                    {/* Inline Camera & Photo Grading Panel right under the problem */}
                    <div className="inline-grade-panel">
                      <div className="inline-grade-head">
                        <span>本题批改与追问{atriEnabled ? '（Atri）' : ''}</span>
                        <span className="inline-grade-sub">拍草稿（空格快门）或 Ctrl+V 贴图</span>
                      </div>

                      {(currentProbMessages.length > 0 || isThisProbStreaming) && (
                        <div className="inline-grade-thread">
                          {currentProbMessages.map((msg) => {
                            const isUser = msg.role === 'user';
                            return (
                              <div
                                key={msg.id}
                                className={`tutor-msg ${isUser ? 'tutor-msg-user' : 'tutor-msg-assistant'}`}
                              >
                                <div className="tutor-msg-bubble">
                                  {chapterId && msg.images && msg.images.length > 0 && (
                                    <div className="tutor-images-grid">
                                      {msg.images.map((fname) => {
                                        const src = api.chapterUploadUrl(chapterId, fname);
                                        return (
                                          <img
                                            key={fname}
                                            src={src}
                                            alt="手写作答"
                                            className="tutor-img-thumb"
                                            onClick={() => setLightboxSrc(src)}
                                          />
                                        );
                                      })}
                                    </div>
                                  )}
                                  <MathMarkdown content={msg.text} />
                                </div>
                              </div>
                            );
                          })}

                          {isThisProbStreaming && (
                            <div className="tutor-msg tutor-msg-assistant">
                              <div className="tutor-streaming-bar">
                                <Loader2 size={12} className="spin" aria-hidden="true" />
                                <span>{tutorStatus || `${atriEnabled ? 'Atri' : 'Antigravity'} 正在逐行批改…`}</span>
                              </div>
                              {tutorStreaming && (
                                <div className="tutor-msg-bubble">
                                  <MathMarkdown content={tutorStreaming} />
                                </div>
                              )}
                            </div>
                          )}
                          <div ref={inlineThreadEndRef} />
                        </div>
                      )}

                      <div className="inline-chips-row">
                        <button
                          type="button"
                          className="tutor-cmd-chip"
                          disabled={tutorRunning}
                          onClick={() =>
                            handleInlineSend('请先帮我看看我这一步起手选的方法对不对，先别剧透后面全部过程。')
                          }
                        >
                          第一步思路对吗
                        </button>
                        <button
                          type="button"
                          className="tutor-cmd-chip"
                          disabled={tutorRunning}
                          onClick={() =>
                            handleInlineSend('一次说完我这题所有错处，先说对到哪一行，再把原式和订正分行写清。')
                          }
                        >
                          一次说完错处
                        </button>
                        <button
                          type="button"
                          className="tutor-cmd-chip"
                          disabled={tutorRunning}
                          onClick={() =>
                            handleInlineSend('请帮我专门核对这题的符号、内层系数和最终回代有没有漏项。')
                          }
                        >
                          查符号/系数/回代
                        </button>
                      </div>

                      {inlineImages.length > 0 && (
                        <div className="tutor-pending-imgs">
                          {inlineImages.map((img) => (
                            <div key={img.id} className="tutor-pending-img">
                              <img src={img.dataUrl} alt={img.filename} />
                              <button
                                type="button"
                                aria-label="移除图片"
                                onClick={() =>
                                  setInlineImages((prev) => prev.filter((x) => x.id !== img.id))
                                }
                              >
                                <X size={11} aria-hidden="true" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div
                        className={`tutor-input-box ${inlineDrag ? 'is-drag-over' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setInlineDrag(true);
                        }}
                        onDragLeave={() => setInlineDrag(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setInlineDrag(false);
                          if (e.dataTransfer?.files?.length) appendInlineImages(e.dataTransfer.files);
                        }}
                      >
                        <textarea
                          rows={2}
                          className="tutor-textarea"
                          aria-label="输入本题第一步思路或粘贴手写作答照片"
                          value={inlineInput}
                          onChange={(e) => setInlineInput(e.target.value)}
                          onPaste={(e) => {
                            const items = e.clipboardData?.items;
                            if (!items) return;
                            const files: File[] = [];
                            for (let i = 0; i < items.length; i += 1) {
                              if (items[i].kind === 'file' && items[i].type.startsWith('image/')) {
                                const f = items[i].getAsFile();
                                if (f) files.push(f);
                              }
                            }
                            if (files.length) {
                              e.preventDefault();
                              appendInlineImages(files);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              handleInlineSend();
                            }
                          }}
                          placeholder="写完草稿点「拍草稿」用摄像头拍摄，或输入你的第一步换元/思路（Enter 批改）…"
                        />
                        <div className="tutor-input-foot">
                          <div className="tutor-input-tools">
                            <button
                              type="button"
                              className="tutor-cam-btn"
                              disabled={!chapterId || tutorRunning}
                              title="调用笔记本摄像头拍摄草稿纸并批改（支持空格键快门与 Enter 直发）"
                              onClick={() => onOpenCamera(prob, timerOpen && timerRunning)}
                            >
                              <Camera size={12} aria-hidden="true" />
                              <span>拍草稿</span>
                            </button>

                            <input
                              ref={inlineFileRef}
                              type="file"
                              accept="image/*"
                              multiple
                              style={{ display: 'none' }}
                              onChange={(e) => {
                                if (e.target.files?.length) {
                                  appendInlineImages(e.target.files);
                                  e.target.value = '';
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="tutor-upload-btn"
                              onClick={() => inlineFileRef.current?.click()}
                            >
                              <ImagePlus size={12} aria-hidden="true" />
                              <span>选图</span>
                            </button>
                          </div>

                          {isThisProbStreaming ? (
                            <button type="button" className="tutor-stop-btn" onClick={onStopTutor}>
                              <Square size={10} aria-hidden="true" />
                              <span>停止</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="tutor-send-btn"
                              disabled={tutorRunning || (!inlineInput.trim() && inlineImages.length === 0)}
                              onClick={() => handleInlineSend()}
                            >
                              <span>{atriEnabled ? '发给 Atri 批' : '发给老师批'}</span>
                              <CornerDownLeft size={12} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Post-Grading 4-Button Decision Bar */}
                    <div className="focus-decision-bar">
                      <button
                        type="button"
                        className="focus-dec-btn"
                        title="左栏自动切回本题对应的知识点小节"
                        onClick={() => onJumpToKnowledge(prob)}
                      >
                        <BookOpen size={13} aria-hidden="true" />
                        <span>回看对应知识点</span>
                      </button>

                      <button
                        type="button"
                        className="focus-dec-btn"
                        disabled={tutorRunning}
                        onClick={() =>
                          handleInlineSend(
                            '这题我还没完全稳，请把卡点和识别信号再讲透一点，然后顺手给我 1 道同考点无提示变式巩固。'
                          )
                        }
                      >
                        <RefreshCw size={13} aria-hidden="true" />
                        <span>再讲透 / 同类巩固</span>
                      </button>

                      <button
                        type="button"
                        className="focus-dec-btn"
                        disabled={savingReview}
                        onClick={() => {
                          void handleReviewProblem(prob);
                        }}
                      >
                        <BookmarkPlus size={13} aria-hidden="true" />
                        <span>不稳 · 进复盘</span>
                      </button>

                      <button
                        type="button"
                        className="focus-dec-btn primary"
                        disabled={savingStatus || savingReview}
                        onClick={async () => {
                          if (savingStatus) return;
                          const startChapterId = chapterIdRef.current;
                          setSavingStatus(true);
                          try {
                            if (!await handleSetProblemStatus(prob, 'mastered')) return;
                            if (nextTarget && chapterIdRef.current === startChapterId) {
                              onFocusProblemIdChange(nextTarget.id);
                            }
                          } finally {
                            setSavingStatus(false);
                          }
                        }}
                      >
                        <span>{nextTarget ? '稳了，下一题' : '稳了，本组过关'}</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                );
              })()}
            </>
          ) : (
            <div className="problem-deck">
              {filteredProblems.map((prob) => {
                const tierInfo = TIER_META[prob.tier] || TIER_META.independent;
                const stInfo = STATUS_META[prob.status || 'todo'] || STATUS_META.todo;
                const showHint = !spoilersLocked && Boolean(revealedHints[prob.id]);
                const showSteps = !spoilersLocked && Boolean(revealedSteps[prob.id]);
                const hideSpoilers =
                  !showMethodLabels && prob.status !== 'mastered' && !showHint && !showSteps;
                const displayLabel = sanitizeSpoilerLabel(prob.label, prob.tier, hideSpoilers);
                const displaySource = sanitizeSpoilerSource(prob.source || '', prob.tier, hideSpoilers);

                return (
                  <article
                    key={prob.id}
                    className={`prob-card ${prob.status === 'mastered' ? 'is-mastered' : ''} ${
                      prob.status === 'skipped' ? 'is-skipped' : ''
                    }`}
                  >
                    <div className="prob-card-top">
                      <div className="prob-badges">
                        <span className="prob-label">{displayLabel}</span>
                        <span className={`tier-dot ${tierInfo.cls}`}>{tierInfo.label}</span>
                      </div>
                      <div className="prob-controls">
                        <button
                          type="button"
                          className={`status-pill ${stInfo.cls}`}
                          title="点击切换状态"
                          onClick={() => handleSetProblemStatus(prob, stInfo.next)}
                        >
                          {prob.status === 'mastered' && <Check size={11} aria-hidden="true" />}
                          {stInfo.label}
                        </button>
                        <button
                          type="button"
                          className="prob-grade-btn"
                          onClick={() => {
                            onFocusProblemIdChange(prob.id);
                            setDrillView('focus');
                          }}
                        >
                          <Camera size={12} aria-hidden="true" />
                          <span>专注做这题</span>
                        </button>
                      </div>
                    </div>

                    {displaySource && <div className="prob-source">{displaySource}</div>}

                    <div className="prob-statement">
                      <MathMarkdown content={prob.statement} />
                    </div>

                    <div className="prob-spoilers">
                      <div className="spoiler-btns">
                        <button
                          type="button"
                          disabled={spoilersLocked}
                          className={`spoiler-toggle ${showHint ? 'open' : ''}`}
                          onClick={() => {
                            if (prob.hint) {
                              setRevealedHints((prev) => ({ ...prev, [prob.id]: !prev[prob.id] }));
                            } else {
                              onAskTutorProblem(prob, 'hint');
                            }
                          }}
                        >
                          <HelpCircle size={12} aria-hidden="true" />
                          {showHint ? '收起提示' : '没思路 (1步)'}
                        </button>
                        <button
                          type="button"
                          className="spoiler-toggle"
                          onClick={() => onGradeProblem(prob)}
                        >
                          去陪学详聊
                        </button>
                        <button
                          type="button"
                          className="spoiler-toggle"
                          onClick={() => onJumpToKnowledge(prob)}
                        >
                          回看知识点
                        </button>
                      </div>

                      {showHint && prob.hint && (
                        <div className="spoiler-box spoiler-hint">
                          <div className="spoiler-tag">1 步提示</div>
                          <MathMarkdown content={prob.hint} />
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2. Personal Weak-Spots, Formula Recall & Self-Check Checklist */}
      {sectionTab === 'pitfalls' && (
        <section className="study-section">
          <header className="study-section-head">
            <h4>薄弱点与当场自查</h4>
            <span className="section-meta">
              已核验 {checkedPit} / {totalPit}
            </span>
          </header>

          <div className="pitfall-add-card">
            <div className="pitfall-add-row">
              <input
                type="text"
                className="pitfall-add-input"
                aria-label="记入新的薄弱点或公式"
                value={newPitTitle}
                onChange={(e) => setNewPitTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleQuickAddPitfall();
                  }
                }}
                placeholder="一句话记入薄弱点或易忘公式（如：复合角凑微分漏除内层系数）…"
              />
            </div>
            <div className="pitfall-add-row">
              <input
                type="text"
                className="pitfall-add-input"
                aria-label="当场自查动作或记忆法"
                value={newPitAction}
                onChange={(e) => setNewPitAction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleQuickAddPitfall();
                  }
                }}
                placeholder="当场自查动作 / 推导提示（可选）…"
              />
            </div>
            <div className="pitfall-add-foot">
              <div className="pit-cat-pills" role="group" aria-label="记录分类">
                {(['mistake', 'memorize', 'derived'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`pit-cat-pill ${newPitCat === cat ? 'active' : ''}`}
                    onClick={() => setNewPitCat(cat)}
                  >
                    {cat === 'mistake' ? '易错自查' : cat === 'memorize' ? '公式硬背' : '已会现场推'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!newPitTitle.trim() || savingPitfall}
                onClick={handleQuickAddPitfall}
              >
                <Plus size={12} aria-hidden="true" />
                <span>记入清单</span>
              </button>
            </div>
          </div>

          {totalPit === 0 ? (
            <div className="visual-empty">
              <h4>还没有记入薄弱点</h4>
              <p>划选左侧公式点击「记作不熟」，或在上方直接记一句错因，隔天混练前一眼复查。</p>
            </div>
          ) : (
            <div className="pitfall-list">
              {pitfalls.map((pit) => {
                const cat: PitfallCategory = pit.category || 'mistake';
                return (
                  <div
                    key={pit.id}
                    role="checkbox"
                    aria-checked={Boolean(pit.checked)}
                    tabIndex={0}
                    className={`pitfall-card ${pit.checked ? 'is-checked' : ''}`}
                    onClick={() => handleTogglePitfall(pit)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleTogglePitfall(pit);
                      }
                    }}
                  >
                    <div className="pitfall-check-col" aria-hidden="true">
                      {pit.checked ? (
                        <span className="check-circle checked">
                          <Check size={11} strokeWidth={2.8} />
                        </span>
                      ) : (
                        <Circle size={17} strokeWidth={1.6} className="pit-unchecked-icon" />
                      )}
                    </div>
                    <div className="pitfall-body">
                      <div className="pitfall-title-row">
                        <div className="pitfall-title"><MathMarkdown content={pit.title} /></div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span className={`pit-cat-tag cat-${cat}`}>{PIT_CATEGORY_META[cat]}</span>
                          <button
                            type="button"
                            className="pit-del-btn"
                            title="删除该条记录"
                            aria-label={`删除 ${pit.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onStudyChange({ type: 'delete-pitfall', pitfallId: pit.id });
                            }}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {pit.symptom && (
                        <div className="pitfall-symptom">
                          <MathMarkdown content={pit.symptom} />
                        </div>
                      )}
                      {pit.checkAction && (
                        <div className="pitfall-action">
                          <span className="action-tag">自查</span>
                          <MathMarkdown content={pit.checkAction} />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {lightboxSrc && (
        <div className="tutor-lightbox" onClick={() => setLightboxSrc(null)}>
          <img src={lightboxSrc} alt="手写作答放大预览" />
        </div>
      )}
    </div>
  );
};
