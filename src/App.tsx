import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  CalendarCheck,
  Check,
  CheckCircle2,
  Command,
  Compass,
  ClipboardList,
  Copy,
  Edit3,
  Expand,
  Eye,
  FolderOpen,
  Import,
  Layers,
  List,
  ListChecks,
  Loader2,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Shrink,
  Sliders,
  Sparkles,
  Square,
  Type,
  Users,
} from 'lucide-react';
import { StreamIdleError, api, setClientProfileHeader, streamSsePost, type JobStartResult } from './api';
import { AuthGateModal } from './components/AuthGateModal';
import {
  BlueprintVisualPanel,
  type BlueprintSectionTab,
  type DrillStageFilter,
} from './components/BlueprintVisualPanel';
import { CameraCaptureModal } from './components/CameraCaptureModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { ConceptGraphFigure } from './components/ConceptGraphFigure';
import { EngineErrorBanner, type EngineErrorInfo } from './components/EngineErrorBanner';
import { ExamMockModal } from './components/ExamMockModal';
import { FilePreviewModal } from './components/FilePreviewModal';
import { ImportModal } from './components/ImportModal';
import { LeftSidebar } from './components/LeftSidebar';
import { MathMarkdown } from './components/MathMarkdown';
import { preparePitfallNote } from './utils/pitfallSummary';
import { StyleGuideModal, type StyleModalTab } from './components/StyleGuideModal';
import { TodayPanel } from './components/TodayPanel';
import { TutorChatPanel, type PendingImageItem } from './components/TutorChatPanel';
import { UnitOverview } from './components/UnitOverview';
import type {
  AtriStickerStyle,
  AuthSessionResponse,
  BlueprintVisual,
  BlueprintImportInput,
  ChapterDetail,
  ChapterSummary,
  ConfigResponse,
  JobsState,
  LearningPathResponse,
  MasteryKind,
  NextSectionResult,
  PitfallCategory,
  SectionProgressStatus,
  StudyProgressChange,
  TreeNode,
  VisualNode,
  VisualProblem,
} from './types';
import { buildFallbackVisual } from './utils/blueprintFallback';


interface AgyPresetItem {
  label: string;
  mode: 'polish' | 'refine';
  prompt: string;
}

const AGY_PRESETS: AgyPresetItem[] = [
  {
    label: '按「总—分—总」整节精讲',
    mode: 'polish',
    prompt:
      '请严格保留右侧 Codex 教研框架与图谱里的所有考点、题号和题源，严格按「## 总览｜本节全貌与题眼地图 → ## 一..N、3～5 个核心分点（把对应示范例题直接揉进分点内，不单独拆示范例题大节）→ ## 总结｜考场一张纸收束（横向对比总表 + 硬背/现场推分层 + 红线自查）」重写成直觉清晰、排版清爽的名师精讲版（绝不剧透独立练习题解法）。',
  },
  {
    label: '重排为标准「总—分—总」结构',
    mode: 'refine',
    prompt:
      '保留左侧当前讲义里的全部知识点、例题、勘误与公式，把篇章重排为标准「总—分—总」：开头补齐「## 总览｜本节全貌与题眼地图」，中间整合为 3～5 个核心分点并把示范例题揉回对应分点内，末尾补齐「## 总结｜考场一张纸收束（横向方法对比表 + 硬背/3秒推导分层 + 红线自查清单）」。',
  },
  {
    label: '加强几何与逻辑直觉过渡',
    mode: 'refine',
    prompt:
      '保留全部考点、总分总结构与严谨条件，重点加强“看到什么特征想到这一步”和“背后的几何/代数直觉”，让段落之间的逻辑过渡更丝滑自然。',
  },
  {
    label: '浓缩为考前 5 分钟速记卡片',
    mode: 'polish',
    prompt:
      '把右侧框架按「总览 → 核心分点速查 → 总结」浓缩成考前 5 分钟速览卡片：核心换元/公式对比表 + 一眼识别口诀 + 必查易错红线清单，公式独立成行。',
  },
];


const DESIGN_OPTIONS = [
  {
    id: 'classic',
    label: '古韵宣纸',
    sub: '宣纸书卷 · 经典版式',
    rail: '#EFE7D8',
    page: '#FBF7EE',
    accent: '#9E352B',
  },
  {
    id: 'study-os',
    label: '清简工作台',
    sub: '现代无衬线 · 钴蓝卡片',
    rail: '#FFFFFF',
    page: '#F1F2F5',
    accent: '#3451D1',
  },
] as const;

const VALID_DESIGN_IDS = new Set<string>(DESIGN_OPTIONS.map((d) => d.id));
const DARK_THEME_IDS = new Set<string>(['ink-scroll', 'mono-dark', 'warm-night']);

const THEME_OPTIONS = [
  { id: 'xuan-paper', label: '澄心宣纸', swatch: '#F9F3E6', accent: '#9E352B' },
  { id: 'indigo-window', label: '靛青晴窗', swatch: '#FBFAF6', accent: '#2F4A7A' },
  { id: 'ink-scroll', label: '夜读松烟', swatch: '#201B16', accent: '#DC7662' },
  { id: 'warm-atelier', label: '暖砂书房', swatch: '#FDFBF7', accent: '#7C4B2E' },
  { id: 'claude-warm', label: '暖白炭黑', swatch: '#FAF9F5', accent: '#B85A3A' },
  { id: 'mono-light', label: '极简黑白', swatch: '#FFFFFF', accent: '#18181B' },
  { id: 'apple-cool', label: '清爽白蓝', swatch: '#FFFFFF', accent: '#1D4ED8' },
  { id: 'mono-dark', label: '深夜黑灰', swatch: '#18181B', accent: '#E4E4E7' },
  { id: 'warm-night', label: '琥珀书灯', swatch: '#1E1916', accent: '#D49A6A' },
] as const;

const VALID_THEME_IDS = new Set<string>(THEME_OPTIONS.map((t) => t.id));

const PAPER_TEXTURE_OPTIONS = [
  { id: 'xuan', label: '宣纸肌理' },
  { id: 'grid', label: '手稿细格' },
  { id: 'plain', label: '素净纸面' },
] as const;

const VALID_PAPER_IDS = new Set<string>(PAPER_TEXTURE_OPTIONS.map((p) => p.id));

const SECTION_NEXT_STATUS: Record<SectionProgressStatus, SectionProgressStatus> = {
  todo: 'learning',
  learning: 'solid',
  solid: 'todo',
};

type MonographSectionRole = 'overview' | 'point' | 'summary';

interface MonographSection {
  id: string;
  label: string;
  shortLabel: string;
  role: MonographSectionRole;
  pointIndex?: number;
  markdown: string;
  synthetic?: boolean;
}

function classifyHeadingRole(label: string, idx: number, total: number): MonographSectionRole {
  const clean = label.trim();
  if (
    idx === 0 &&
    /^(?:总览|本节总览|全貌|导读|学习导读|知识总览|知识地图|总[｜|:：\s-]|0[、.\s])/.test(clean)
  ) {
    return 'overview';
  }
  if (
    idx === total - 1 &&
    total >= 2 &&
    /^(?:总结|本节总结|收束|小结|复盘|考场收束|考前速览|总[结览][｜|:：\s-]|收官)/.test(clean)
  ) {
    return 'summary';
  }
  return 'point';
}

function shortSectionTitle(raw: string, role?: MonographSectionRole): string {
  if (role === 'overview') return '总览';
  if (role === 'summary') return '总结';
  return raw
    .replace(/^(?:分点\s*)?[一二三四五六七八九十\d]+[、.\s：:]+/, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[！!？?：:].*$/, '')
    .trim()
    .slice(0, 14);
}

function matchProblemToHeadingId(
  prob: VisualProblem,
  headings: Array<{ label: string; id: string }>
): string | null {
  if (!headings.length) return null;
  const hay = `${prob.sectionHint || ''} ${prob.label} ${prob.hint || ''} ${prob.statement}`.toLowerCase();
  let bestId: string | null = null;
  let bestScore = 0;

  for (const h of headings) {
    let score = 0;
    const hLow = h.label.toLowerCase();
    if (prob.sectionHint && hLow.includes(prob.sectionHint.toLowerCase())) {
      score += 20;
    }
    // Extract 2+ char Chinese / math tokens from heading
    const tokens = h.label.match(/[\u4e00-\u9fa5]{2,}|[a-z]{2,}/gi) || [];
    for (const tk of tokens) {
      if (['精讲', '示范', '例题', '方法', '本节'].includes(tk)) continue;
      if (hay.includes(tk.toLowerCase())) score += 3;
    }
    // Specific math pattern boosts (avoid false overlap on generic "换元")
    if (/半角|sin\s*x.*cos\s*x|2\s*\+\s*\\?sin|3\s*\+\s*\\?cos/.test(hay) && /半角|分式/.test(h.label)) {
      score += 12;
    }
    if (/防过度换元|先别急着|先看分子|凑微分|分子与根号/.test(hay) && /分子|三岔|先别急/.test(h.label)) {
      score += 12;
    }
    if (/负半轴|x\s*<\s*-/.test(hay) && /负半轴|三种根式/.test(h.label)) {
      score += 12;
    }
    if (/\\sqrt|根式|9-x|16\+x|x\^2-4|1\+x\^2/.test(hay) && /三种根式|根式换元/.test(h.label)) {
      score += 7;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = h.id;
    }
  }
  return bestId || headings[0].id;
}

type RightStageTab = 'tutor' | BlueprintSectionTab;

function extractCleanSelectionText(selection: Selection): string {
  if (!selection.rangeCount) return '';
  const frag = selection.getRangeAt(0).cloneContents();
  const wrapper = document.createElement('div');
  wrapper.appendChild(frag);
  // Replace rendered KaTeX nodes with clean LaTeX source from <annotation>
  wrapper.querySelectorAll('.katex-display').forEach((node) => {
    const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) {
      node.replaceWith(document.createTextNode(`\n$$${tex}$$\n`));
    }
  });
  wrapper.querySelectorAll('.katex').forEach((node) => {
    const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) {
      node.replaceWith(document.createTextNode(`$${tex}$`));
    }
  });
  return (wrapper.textContent || selection.toString() || '').replace(/\n{3,}/g, '\n\n').trim();
}

const FONT_OPTIONS = [
  { id: 'hand-kai', label: '行楷手札', sub: '行楷标题 · 温润手写文楷正文', previewClass: 'font-preview-hand-kai' },
  { id: 'hand-brush', label: '墨韵手书', sub: '毛笔行楷标题 · 潇洒手写笔记', previewClass: 'font-preview-hand-brush' },
  { id: 'guji-fangsong', label: '古籍仿宋', sub: '碑楷标题 · 仿宋线装书卷', previewClass: 'font-preview-guji' },
  { id: 'wenkai', label: '霞鹜文楷', sub: '全篇温润屏幕手写楷体', previewClass: 'font-preview-wenkai' },
  { id: 'editorial', label: '黑标宋文', sub: '思源黑体标题 · 思源宋体正文', previewClass: 'font-preview-editorial' },
  { id: 'serif', label: '精装书刊', sub: '全思源宋体书卷排版', previewClass: 'font-preview-serif' },
  { id: 'sans', label: '现代无衬线', sub: '全思源黑体清爽阅读', previewClass: 'font-preview-sans' },
] as const;

const VALID_FONT_IDS = new Set<string>(FONT_OPTIONS.map((f) => f.id));

/** One-click combinations; the detailed theme / paper / font pickers stay below for fine-tuning. */
const APPEARANCE_PRESETS = [
  { id: 'day', label: '白天', sub: '澄心宣纸 · 行楷标题', theme: 'xuan-paper', paper: 'xuan', font: 'hand-kai' },
  { id: 'night', label: '夜读', sub: '夜读松烟 · 文楷', theme: 'ink-scroll', paper: 'plain', font: 'wenkai' },
  { id: 'focus', label: '专注', sub: '靛青晴窗 · 宋体', theme: 'indigo-window', paper: 'plain', font: 'serif' },
] as const;

function readInitialAppearance(): { theme: string; font: string; paper: string } {
  const defaults = { theme: 'xuan-paper', font: 'hand-kai', paper: 'xuan' };
  const migrated = localStorage.getItem('cs_guwen_v1') === '1';
  if (!migrated) {
    localStorage.setItem('cs_guwen_v1', '1');
    return defaults;
  }
  const savedTheme = localStorage.getItem('cs_theme') || '';
  const savedFont = localStorage.getItem('cs_font') || '';
  const savedPaper = localStorage.getItem('cs_paper') || '';
  return {
    theme: VALID_THEME_IDS.has(savedTheme) ? savedTheme : defaults.theme,
    font: VALID_FONT_IDS.has(savedFont) ? savedFont : defaults.font,
    paper: VALID_PAPER_IDS.has(savedPaper) ? savedPaper : defaults.paper,
  };
}

const LINE_HEIGHT_OPTIONS = [
  { value: 1.72, label: '紧凑' },
  { value: 1.88, label: '舒适' },
  { value: 2.04, label: '宽松' },
] as const;

export default function App() {
  const [authSession, setAuthSession] = useState<AuthSessionResponse | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [configData, setConfigData] = useState<ConfigResponse | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [learningPath, setLearningPath] = useState<LearningPathResponse | null>(null);
  /** True until the first chapter has been fetched, so the empty-section onboarding never flashes on start. */
  const [booting, setBooting] = useState(true);
  const [nextSection, setNextSection] = useState<NextSectionResult | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chapter, setChapter] = useState<ChapterDetail | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [showTmp, setShowTmp] = useState(false);
  // 生成 / 校验 background jobs (polled from the server) and the chapter overview page
  const [jobs, setJobs] = useState<JobsState>({ active: null, last: null });
  const [unitViewId, setUnitViewId] = useState<string | null>(null);
  const jobsSeenRef = useRef<string>('');

  // Navigation drawer (collapsed by default for wide dual-stage breathing room)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'chapters' | 'files'>('chapters');

  // Modals & Command Palette
  const [cmdOpen, setCmdOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const closeImport = useCallback(() => setImportOpen(false), []);
  const [styleOpen, setStyleOpen] = useState(false);
  const [styleModalTab, setStyleModalTab] = useState<StyleModalTab>('atri');
  const [previewNode, setPreviewNode] = useState<TreeNode | null>(null);
  const isAdmin = authSession ? authSession.role === 'admin' : true;
  const authGateBlocking = Boolean(
    authSession && authSession.authEnabled && (!authSession.authenticated || !authSession.profile)
  );

  // Studio ergonomics: wide dual-stage split, focus reading, appearance (theme + font + size + line-height), TOC
  const [splitRatio, setSplitRatio] = useState<number>(0.54);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  // 专注模式：只留讲义或只留练习，铺满并进入网页全屏。null = 平时的双栏。
  const [focusPane, setFocusPane] = useState<null | 'lecture' | 'practice'>(null);
  const focusReading = focusPane !== null;
  // Call sites pass false to reveal the right-hand pane; in focus mode that means switching to 练习.
  const setFocusReading = useCallback((show: boolean) => {
    setFocusPane((pane) => (show ? pane ?? 'lecture' : pane ? 'practice' : null));
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const initialAppearance = useMemo(() => readInitialAppearance(), []);
  const [designId, setDesignId] = useState<string>(() => {
    const saved = localStorage.getItem('cs_design');
    return saved && VALID_DESIGN_IDS.has(saved) ? saved : 'classic';
  });
  const [themeId, setThemeId] = useState<string>(initialAppearance.theme);
  const [fontPreset, setFontPreset] = useState<string>(initialAppearance.font);
  const [paperTexture, setPaperTexture] = useState<string>(initialAppearance.paper);
  const [readingFontSize, setReadingFontSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem('cs_font_size'));
    return saved >= 14 && saved <= 18 ? saved : 16;
  });
  const [readingLineHeight, setReadingLineHeight] = useState<number>(() => {
    const saved = Number(localStorage.getItem('cs_line_height'));
    return saved >= 1.6 && saved <= 2.2 ? saved : 1.88;
  });
  const [tocOpen, setTocOpen] = useState(false);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'primary' | 'blueprint'>('primary');
  const workspacePanesRef = useRef<HTMLDivElement | null>(null);
  const monographScrollRef = useRef<HTMLDivElement | null>(null);
  const manuscriptSheetRef = useRef<HTMLElement | null>(null);
  const tocWrapRef = useRef<HTMLDivElement | null>(null);
  const fontWrapRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const activeSectionRef = useRef<MonographSection | null>(null);

  // Left (Manuscript) & Right (Companion Study & Tutor) states
  const [polMode, setPolMode] = useState<'preview' | 'edit'>('preview');
  const [sectionFocusMode, setSectionFocusMode] = useState<'focus' | 'full'>('focus');
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [bpView, setBpView] = useState<'visual' | 'raw' | 'edit'>('visual');
  const [rightTab, setRightTab] = useState<RightStageTab>('problems');
  const [bpDraft, setBpDraft] = useState('');
  const [polDraft, setPolDraft] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [subtitleDraft, setSubtitleDraft] = useState('');
  const [copiedPane, setCopiedPane] = useState<'bp' | 'pol' | null>(null);
  const [extractingVisual, setExtractingVisual] = useState(false);
  const [generatingExtra, setGeneratingExtra] = useState(false);

  // Laptop webcam capture state (shared across Tutor & Focus Drill)
  const [cameraTarget, setCameraTarget] = useState<{
    mode: 'tutor' | 'inline';
    problem: VisualProblem | null;
    timedActive?: boolean;
  } | null>(null);
  const [tutorCapturedImg, setTutorCapturedImg] = useState<{
    seq: number;
    item: PendingImageItem;
  } | null>(null);
  const [inlineCapturedImg, setInlineCapturedImg] = useState<{
    seq: number;
    item: PendingImageItem;
  } | null>(null);
  const camSeqRef = useRef(0);

  // Left manuscript selection floating toolbar state
  const [selectionBar, setSelectionBar] = useState<{ text: string; x: number; y: number } | null>(null);

  // Interactive Antigravity Tutor & Focus Drill states (never overwrites left manuscript)
  const [pendingQuote, setPendingQuote] = useState('');
  const [activeProblem, setActiveProblem] = useState<VisualProblem | null>(null);
  const [focusedProblemId, setFocusedProblemId] = useState<string | null>(null);
  const [drillStageReq, setDrillStageReq] = useState<{
    seq: number;
    filter: DrillStageFilter;
    openTimer?: boolean;
  } | null>(null);
  const stageReqSeqRef = useRef(0);
  const [streamingProblemId, setStreamingProblemId] = useState<string | null>(null);
  const [tutorRunning, setTutorRunning] = useState(false);
  const [tutorStatus, setTutorStatus] = useState('');
  const [tutorStreaming, setTutorStreaming] = useState('');
  const [tutorRunId, setTutorRunId] = useState<string | null>(null);
  const [tutorFocusTick, setTutorFocusTick] = useState(0);
  const tutorAbortRef = useRef<AbortController | null>(null);

  // Engine prompts & streaming states (free-form lecture edits; generation runs as server jobs)
  const [agyPrompt, setAgyPrompt] = useState('');
  const [agyRunMode, setAgyRunMode] = useState<'polish' | 'refine'>('polish');
  const [agyRunning, setAgyRunning] = useState(false);
  const [agyStatus, setAgyStatus] = useState('');
  const [agyRunId, setAgyRunId] = useState<string | null>(null);
  const agyAbortRef = useRef<AbortController | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [todayOpen, setTodayOpen] = useState(false);
  const [examOpen, setExamOpen] = useState(false);
  const [engineError, setEngineError] = useState<EngineErrorInfo | null>(null);
  const engineRetryRef = useRef<(() => void) | null>(null);
  const pendingDraftsRef = useRef(new Map<string, {
    patch: Pick<Partial<ChapterDetail>, 'blueprint' | 'polished'>;
    timer: number;
  }>());
  const savingDraftsRef = useRef(new Map<string, Promise<void>>());
  const progressQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const activeIdRef = useRef<string | null>(null);
  const chapterLoadSeqRef = useRef(0);
  activeIdRef.current = activeId;

  // Sync structural design, theme, font preset, paper texture, and typography prefs to <html> and localStorage
  useEffect(() => {
    document.documentElement.dataset.design = designId;
    localStorage.setItem('cs_design', designId);
  }, [designId]);

  useEffect(() => {
    document.documentElement.dataset.theme = themeId;
    localStorage.setItem('cs_theme', themeId);
  }, [themeId]);

  useEffect(() => {
    document.documentElement.dataset.font = fontPreset;
    localStorage.setItem('cs_font', fontPreset);
  }, [fontPreset]);

  useEffect(() => {
    document.documentElement.dataset.paper = paperTexture;
    localStorage.setItem('cs_paper', paperTexture);
  }, [paperTexture]);

  useEffect(() => {
    localStorage.setItem('cs_font_size', String(readingFontSize));
  }, [readingFontSize]);

  useEffect(() => {
    localStorage.setItem('cs_line_height', String(readingLineHeight));
  }, [readingLineHeight]);

  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const enterFullscreen = useCallback(() => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  const exitFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, []);

  const enterFocus = useCallback(
    (pane: 'lecture' | 'practice') => {
      setFocusPane(pane);
      setMobilePane(pane === 'lecture' ? 'primary' : 'blueprint');
      enterFullscreen();
    },
    [enterFullscreen]
  );

  const exitFocus = useCallback(() => {
    setFocusPane(null);
    setMobilePane('primary');
    exitFullscreen();
  }, [exitFullscreen]);

  // Esc leaves focus mode (when the browser is not fullscreen; there Esc first leaves fullscreen).
  useEffect(() => {
    if (!focusPane) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.fullscreenElement) return;
      if (document.querySelector('.modal-backdrop, .floating-menu, .drawer-panel')) return;
      exitFocus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusPane, exitFocus]);

  // Global keyboard shortcuts: Ctrl+K (Command Palette), Ctrl+B (Sidebar Drawer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!isAdmin) return;
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setDrawerOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (tocOpen) setTocOpen(false);
        if (fontMenuOpen) setFontMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tocOpen, fontMenuOpen, isAdmin]);

  // Click-outside dismissal for TOC & Typography popovers
  useEffect(() => {
    if (!tocOpen && !fontMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (tocOpen && tocWrapRef.current && !tocWrapRef.current.contains(target)) {
        setTocOpen(false);
      }
      if (fontMenuOpen && fontWrapRef.current && !fontWrapRef.current.contains(target)) {
        setFontMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [tocOpen, fontMenuOpen]);

  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (e: MouseEvent) => {
      const container = workspacePanesRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const next = (e.clientX - rect.left) / rect.width;
      setSplitRatio(Math.min(0.72, Math.max(0.4, next)));
    };
    const handleUp = () => setIsDraggingSplit(false);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isDraggingSplit]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  /** Show why an engine call failed, with retry / switch-model actions instead of an endless spinner. */
  const reportEngineError = useCallback((label: string, detail: unknown, retry: () => void) => {
    const raw = (detail && typeof detail === 'object' ? detail : {}) as {
      message?: string;
      errorTitle?: string;
      hint?: string;
    };
    const message = raw.message || (typeof detail === 'string' ? detail : '未知错误');
    const idle = detail instanceof StreamIdleError || /长时间无响应/.test(message);
    engineRetryRef.current = retry;
    setEngineError({
      label,
      title: raw.errorTitle || (idle ? '引擎长时间无响应' : '调用失败'),
      message,
      hint:
        raw.hint ||
        (idle
          ? '可能是模型排队或热进程卡住了。可以直接重试，或换一个模型。'
          : '可以重试；如果连续失败，请在「API 与模型」中检查服务地址、密钥和模型。'),
    });
  }, []);

  const loadConfig = useCallback(async () => {
    const data = await api.getConfig();
    setConfigData(data);
  }, []);

  const loadTree = useCallback(async (tmpFlag: boolean) => {
    const res = await api.getTree(tmpFlag);
    setTree(res.tree);
  }, []);

  const loadLearningPath = useCallback(async () => {
    try {
      const pathRes = await api.getUnits();
      setLearningPath(pathRes);
    } catch {
      // keep existing path if transient error
    }
  }, []);

  const loadChapterList = useCallback(async (preferredId?: string | null) => {
    const res = await api.listChapters();
    setChapters(res.chapters);
    void loadLearningPath();
    // Without an explicit target, reopen the section the user last had open (not the last-modified one,
    // which a background generation job or a freshly created placeholder can bump to the top).
    const lastOpened = res.chapters
      .filter((c) => Boolean(c.lastOpenedAt))
      .sort((a, b) => String(b.lastOpenedAt).localeCompare(String(a.lastOpenedAt)))[0];
    const targetId =
      preferredId && res.chapters.some((c) => c.id === preferredId)
        ? preferredId
        : lastOpened?.id || res.chapters[0]?.id || null;
    activeIdRef.current = targetId;
    setActiveId(targetId);
    return targetId;
  }, [loadLearningPath]);

  const loadChapterDetail = useCallback(async (id: string) => {
    const seq = ++chapterLoadSeqRef.current;
    const res = await api.getChapter(id);
    if (seq !== chapterLoadSeqRef.current || (activeIdRef.current && activeIdRef.current !== id)) {
      return;
    }
    setChapter(res.chapter);
    setBpDraft(res.chapter.blueprint);
    setPolDraft(res.chapter.polished);
    setTitleDraft(res.chapter.title);
    setSubtitleDraft(res.chapter.subtitle);
  }, []);

  const bootstrapWorkspace = useCallback(
    async (session: AuthSessionResponse, preferredChapterId?: string | null) => {
      setClientProfileHeader(session.profile?.id || null);
      await loadConfig();
      if (session.role === 'admin') {
        await loadTree(false).catch(() => {});
      } else {
        setTree([]);
      }
      const firstId = await loadChapterList(preferredChapterId);
      if (firstId) {
        await loadChapterDetail(firstId);
        api.markChapterOpen(firstId).catch(() => {});
      } else {
        setChapter(null);
      }
    },
    [loadConfig, loadTree, loadChapterList, loadChapterDetail]
  );

  const handleSessionUpdated = useCallback(
    async (next: AuthSessionResponse) => {
      setAuthSession(next);
      setClientProfileHeader(next.profile?.id || null);
      if (next.authenticated && next.profile) {
        setPolMode('preview');
        setBpView('visual');
        setPendingQuote('');
        setActiveProblem(null);
        try {
          await bootstrapWorkspace(next, activeIdRef.current);
          void loadJobs();
        } catch (err) {
          showToast(err instanceof Error ? err.message : '加载学习档案失败');
        }
      }
    },
    [bootstrapWorkspace]
  );

  useEffect(() => {
    (async () => {
      try {
        const session = await api.getAuthSession();
        setAuthSession(session);
        setClientProfileHeader(session.profile?.id || null);
        if (session.authenticated && session.profile) {
          await bootstrapWorkspace(session);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '初始化失败');
      } finally {
        setBooting(false);
      }
    })();
  }, [bootstrapWorkspace, showToast]);

  // Keep next-section info synchronized for the current chapter
  useEffect(() => {
    if (!chapter?.id) {
      setNextSection(null);
      return;
    }
    let stale = false;
    api
      .getNextSection(chapter.id)
      .then((res) => {
        if (!stale) setNextSection(res);
      })
      .catch(() => {
        if (!stale) setNextSection(null);
      });
    return () => {
      stale = true;
    };
  }, [chapter?.id, chapter?.unitId, chapter?.sectionKey, learningPath]);

  // 生成 / 校验 jobs run on the server; poll while one is active and refresh whatever it touched.
  const loadJobs = useCallback(async () => {
    try {
      const next = await api.getJobs();
      setJobs(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!authSession?.authenticated || !authSession?.profile) return;
    void loadJobs();
  }, [loadJobs, authSession?.authenticated, authSession?.profile?.id]);

  const jobActive = Boolean(jobs.active);
  useEffect(() => {
    if (!jobActive) return;
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [jobActive, loadJobs]);

  useEffect(() => {
    const active = jobs.active;
    const signature = active
      ? `${active.id}:${active.items.map((it) => it.status).join(',')}`
      : `idle:${jobs.last?.id || ''}`;
    const prev = jobsSeenRef.current;
    if (signature === prev) return;
    jobsSeenRef.current = signature;
    if (!prev) return; // first poll after load: nothing changed yet
    void loadLearningPath();
    const openId = activeIdRef.current;
    const items = active?.items || jobs.last?.items || [];
    if (openId && items.some((it) => it.chapterId === openId && (it.status === 'done' || it.status === 'error'))) {
      void loadChapterDetail(openId);
    }
    if (!active && prev.startsWith('job_') && jobs.last) {
      const last = jobs.last;
      const what = last.kind === 'generate' ? '生成' : '校验';
      showToast(
        last.state === 'done'
          ? `「${last.unitTitle}」${what}完成（${last.doneCount} 节）`
          : last.state === 'cancelled'
            ? `已停止${what}`
            : `${what}没有全部完成：${last.message}`
      );
    }
  }, [jobs, loadLearningPath, loadChapterDetail, showToast]);

  const startJobRequest = useCallback(
    async (request: () => Promise<JobStartResult>, startedMsg: string) => {
      try {
        const res = await request();
        if (res.started) {
          setJobs((prev) => ({ active: res.job, last: prev.last }));
          showToast(startedMsg);
        } else {
          setJobs((prev) => ({ active: prev.active, last: res.last }));
          showToast(res.last.message || '没有需要处理的小节');
        }
        void loadLearningPath();
      } catch (err) {
        showToast(err instanceof Error ? err.message : '启动失败');
      }
    },
    [loadLearningPath, showToast]
  );

  const handleGenerateUnit = useCallback(
    (unitId: string, force = false) =>
      startJobRequest(
        () => api.generateUnit(unitId, { force }),
        '已开始在后台生成整章资料：先写本章导读，再逐节出讲义和题目'
      ),
    [startJobRequest]
  );
  const handleVerifyUnit = useCallback(
    (unitId: string) => startJobRequest(() => api.verifyUnit(unitId), '已开始逐节校验本章'),
    [startJobRequest]
  );
  const handleGenerateSection = useCallback(
    (chapterId: string, force = true) =>
      startJobRequest(() => api.generateChapter(chapterId, { force }), '已开始生成本节资料'),
    [startJobRequest]
  );
  const handleVerifySection = useCallback(
    (chapterId: string) => startJobRequest(() => api.verifyChapter(chapterId), '已开始校验本节'),
    [startJobRequest]
  );
  const handleCancelJob = useCallback(async () => {
    await api.cancelJob().catch(() => {});
    showToast('正在停止，当前这一步结束后就会停下');
    void loadJobs();
  }, [loadJobs, showToast]);

  const openDrawer = (tab: 'chapters' | 'files') => {
    if (drawerOpen && drawerTab === tab) {
      setDrawerOpen(false);
    } else {
      setDrawerTab(tab);
      setDrawerOpen(true);
    }
  };

  const openCommand = () => {
    setCmdOpen(true);
  };

  /** Open a chapter's overview page (本章总览) in the lecture area. */
  const openUnitView = (unitId: string) => {
    setUnitViewId(unitId);
    setDrawerOpen(false);
    setSelectionBar(null);
    monographScrollRef.current?.scrollTo({ top: 0 });
    void loadLearningPath();
  };

  // Clear floating selection bar when clicking outside or scrolling the manuscript
  useEffect(() => {
    if (!selectionBar) return;
    const clear = () => setSelectionBar(null);
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('.selection-popover')) return;
      setSelectionBar(null);
    };
    const scrollEl = monographScrollRef.current;
    document.addEventListener('mousedown', onMouseDown);
    scrollEl?.addEventListener('scroll', clear, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      scrollEl?.removeEventListener('scroll', clear);
    };
  }, [selectionBar]);

  const handleManuscriptMouseUp = useCallback(() => {
    if (polMode !== 'preview') return;
    window.setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        setSelectionBar(null);
        return;
      }
      const sheet = manuscriptSheetRef.current;
      const range = sel.getRangeAt(0);
      if (!sheet || !sheet.contains(range.commonAncestorContainer)) {
        setSelectionBar(null);
        return;
      }
      const clean = extractCleanSelectionText(sel);
      if (clean.length < 2) {
        setSelectionBar(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const clampedX = Math.max(150, Math.min(window.innerWidth - 150, rect.left + rect.width / 2));
      const clampedY = Math.max(66, rect.top - 10);
      setSelectionBar({ text: clean, x: clampedX, y: clampedY });
    }, 10);
  }, [polMode]);

  const handleSelectChapter = async (id: string) => {
    const prevId = activeIdRef.current;
    activeIdRef.current = id;
    setActiveId(id);
    setUnitViewId(null);
    setDrawerOpen(false);
    setPendingQuote('');
    setActiveProblem(null);
    setActiveSectionId(null);
    setFocusedProblemId(null);
    setSelectionBar(null);
    if (prevId && prevId !== id) {
      await flushChapterDraft(prevId).catch((error) =>
        showToast(error instanceof Error ? error.message : '上一章节草稿保存失败')
      );
    }
    await loadChapterDetail(id);
    api.markChapterOpen(id).catch(() => {});
  };

  const handleOpenPlanSection = async (unitId: string, key: string) => {
    const prevId = activeIdRef.current;
    if (prevId) {
      await flushChapterDraft(prevId).catch(() => {});
    }
    try {
      const { chapter: saved } = await api.createUnitSection(unitId, key);
      activeIdRef.current = saved.id;
      setActiveId(saved.id);
      setUnitViewId(null);
      setDrawerOpen(false);
      setPendingQuote('');
      setActiveProblem(null);
      setActiveSectionId(null);
      setFocusedProblemId(null);
      setSelectionBar(null);
      setPolMode('preview');
      setBpView('visual');
      await loadChapterList(saved.id);
      await loadChapterDetail(saved.id);
      api.markChapterOpen(saved.id).catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建计划小节失败');
    }
  };

  const handleToggleChapterComplete = async (targetId: string, completed: boolean, titleForToast?: string) => {
    try {
      const res = await api.setChapterComplete(targetId, completed);
      if (activeIdRef.current === targetId) {
        setChapter(res.chapter);
      }
      await loadLearningPath();
      showToast(
        completed
          ? `已标记「${titleForToast || res.chapter.title}」完成`
          : `已取消「${titleForToast || res.chapter.title}」完成标记`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新小节完成状态失败');
    }
  };

  const handleGoNextSection = async () => {
    if (!chapter || !nextSection || (nextSection.kind !== 'chapter' && nextSection.kind !== 'plan')) return;
    if (!chapter.completedAt) {
      await handleToggleChapterComplete(chapter.id, true, chapter.title);
    }
    if (nextSection.kind === 'chapter') {
      await handleSelectChapter(nextSection.chapterId);
      monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      await handleOpenPlanSection(nextSection.unitId, nextSection.planItem.key);
    }
  };

  const handleCreateChapter = async () => {
    const res = await api.createChapter({
      title: `新学习小节 ${chapters.length + 1}`,
      subtitle: '按同济教材一个小节组织（3～5 个核心分点）',
    });
    setUnitViewId(null);
    await loadChapterList(res.chapter.id);
    await loadChapterDetail(res.chapter.id);
    setPolMode('preview');
    setBpView('visual');
    setRightTab('tutor');
    setDrawerOpen(false);
    showToast('已新建小节，直接输入课本小节名（如 §4.3 分部积分法）后按回车');
    window.setTimeout(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }, 60);
  };

  const handleDeleteChapter = async (id: string) => {
    if (!window.confirm('确定删除这个学习章节及其快照吗？（不会影响你的原始高数资料）')) return;
    await api.deleteChapter(id);
    const nextId = await loadChapterList();
    if (nextId) await loadChapterDetail(nextId);
    else setChapter(null);
    showToast('已删除章节');
  };

  const flushChapterDraft = useCallback(async (id: string) => {
    // An import must commit after pending edits for this chapter have finished.
    for (let inFlight = savingDraftsRef.current.get(id); inFlight; inFlight = savingDraftsRef.current.get(id)) {
      await inFlight;
    }
    const pending = pendingDraftsRef.current.get(id);
    if (!pending) return;
    window.clearTimeout(pending.timer);
    const save = (async () => {
      const { chapter: saved } = await api.updateChapter(id, pending.patch);
      if (pendingDraftsRef.current.get(id) === pending) pendingDraftsRef.current.delete(id);
      setChapter((current) => current?.id === id ? {
        ...current,
        ...(pending.patch.blueprint !== undefined ? { blueprint: saved.blueprint, visual: saved.visual } : {}),
        ...(pending.patch.polished !== undefined ? { polished: saved.polished } : {}),
      } : current);
    })();
    savingDraftsRef.current.set(id, save);
    try {
      await save;
    } finally {
      if (savingDraftsRef.current.get(id) === save) savingDraftsRef.current.delete(id);
    }
  }, []);

  const persistChapterField = useCallback(
    (patch: Pick<Partial<ChapterDetail>, 'blueprint' | 'polished'>) => {
      if (!activeId) return;
      const previous = pendingDraftsRef.current.get(activeId);
      if (previous) window.clearTimeout(previous.timer);
      const timer = window.setTimeout(() => {
        flushChapterDraft(activeId).catch((error) => showToast(error instanceof Error ? error.message : '草稿保存失败'));
      }, 450);
      pendingDraftsRef.current.set(activeId, { patch: { ...previous?.patch, ...patch }, timer });
    },
    [activeId, flushChapterDraft, showToast]
  );

  const handleStudyChange = (change: StudyProgressChange): Promise<boolean> => {
    if (!chapter) return Promise.resolve(false);
    const id = chapter.id;
    const save = progressQueueRef.current.then(async () => {
      try {
        await flushChapterDraft(id);
        const { chapter: saved } = await api.saveStudyProgress(id, change);
        setChapter((current) => current?.id === id ? { ...current, visual: saved.visual } : current);
        if (change.type === 'review-problem') showToast('已标为卡壳并加入薄弱自查');
        if (change.type === 'add-pitfall') {
          showToast(change.category === 'derived' ? '已标记为「能独立现场推导」' : '已记入薄弱自查清单');
        }
        return true;
      } catch (error) {
        showToast(error instanceof Error ? error.message : '学习状态保存失败');
        return false;
      }
    });
    progressQueueRef.current = save;
    return save;
  };

  const handleAddPitfall = (title: string, checkAction: string, category: PitfallCategory = 'mistake') => {
    const note = preparePitfallNote(title, checkAction);
    if (!note) {
      showToast('选取内容过长，请缩小范围后再记入薄弱自查。');
      return Promise.resolve(false);
    }
    return handleStudyChange({ type: 'add-pitfall', ...note, category });
  };

  const handleCycleGraphMastery = (nodeId: string, next: MasteryKind) => {
    void handleStudyChange({ type: 'node-mastery', nodeId, mastery: next });
  };

  const handleExtractVisual = async (force: boolean) => {
    if (!chapter || extractingVisual) return;
    const targetId = chapter.id;
    setExtractingVisual(true);
    try {
      await flushChapterDraft(targetId);
      const res = await api.extractVisual(targetId, force);
      if (activeIdRef.current === targetId) {
        setChapter(res.chapter);
        setBpView('visual');
        showToast(
          res.source === 'embedded'
            ? '已解析内嵌结构化图谱'
            : '已智能更新知识脉络图谱'
        );
      } else {
        showToast('上一章节的知识脉络图谱已更新保存');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '抽取图谱失败');
    } finally {
      setExtractingVisual(false);
    }
  };

  const handleToggleAttachment = async (relPath: string) => {
    if (!chapter) return;
    const exists = chapter.attachments.includes(relPath);
    const next = exists
      ? chapter.attachments.filter((p) => p !== relPath)
      : [...chapter.attachments, relPath];
    const res = await api.updateChapter(chapter.id, { attachments: next });
    setChapter(res.chapter);
    await loadChapterList(chapter.id);
  };

  const handleTitleSave = async () => {
    if (!chapter) return;
    if (titleDraft === chapter.title && subtitleDraft === chapter.subtitle) return;
    const res = await api.updateChapter(chapter.id, {
      title: titleDraft,
      subtitle: subtitleDraft,
    });
    setChapter(res.chapter);
    await loadChapterList(chapter.id);
  };

  const handleImportCodex = async ({
    title,
    markdown,
    mode,
  }: {
    title: string;
    markdown: string;
    mode: 'replace' | 'append' | 'new-chapter';
  }) => {
    if (chapter) await flushChapterDraft(chapter.id);
    if (mode === 'new-chapter' || !chapter) {
      const res = await api.createChapter({
        title: title.slice(0, 42),
        subtitle: '导入自本地 Markdown',
        blueprint: markdown,
      });
      await loadChapterList(res.chapter.id);
      await loadChapterDetail(res.chapter.id);
      setBpView('visual');
      showToast('已新建章节并渲染右侧脉络');
      return;
    }

    const nextBp =
      mode === 'append' && bpDraft.trim() ? `${bpDraft.trim()}\n\n---\n\n${markdown}` : markdown;
    const res = await api.updateChapter(chapter.id, {
      blueprint: nextBp,
      visual: null,
      snapshot: true,
    });
    setChapter(res.chapter);
    setBpDraft(res.chapter.blueprint);
    setBpView('visual');
    await loadChapterList(chapter.id);
    showToast('已导入并刷新右侧脉络');
  };

  const handleImportBlueprint = async (payload: BlueprintImportInput) => {
    if (chapter) await flushChapterDraft(chapter.id);
    const mode = chapter ? payload.mode : 'new-chapter';
    const { chapter: saved } = await api.importBlueprint({ ...payload, mode, chapterId: chapter?.id });
    await loadChapterList(saved.id);
    await loadChapterDetail(saved.id);
    setBpView('visual');
    setFocusedProblemId(null);
    if (mode === 'new-chapter') {
      setActiveSectionId(null);
      setPendingQuote('');
      setActiveProblem(null);
    }
    showToast('已导入五块教研骨架');
  };

  const handleRestoreHistory = async (filename: string, kind: 'blueprint' | 'polished') => {
    if (!chapter || !filename) return;
    const targetId = chapter.id;
    await flushChapterDraft(targetId);
    const res = await api.readHistory(targetId, filename);
    if (kind === 'blueprint') {
      const updated = await api.updateChapter(targetId, {
        blueprint: res.content,
        snapshot: true,
        syncVisual: true,
      });
      if (activeIdRef.current === targetId) {
        setBpDraft(updated.chapter.blueprint);
        setChapter(updated.chapter);
      }
    } else {
      const updated = await api.updateChapter(targetId, { polished: res.content, snapshot: true });
      if (activeIdRef.current === targetId) {
        setPolDraft(updated.chapter.polished);
        setChapter(updated.chapter);
      }
    }
    showToast(`已恢复历史快照：${filename}`);
  };

  const runAntigravity = async (overridePrompt?: string, overrideMode?: 'polish' | 'refine') => {
    if (!chapter || agyRunning) return;
    const targetChapterId = chapter.id;
    const mode = overrideMode ?? agyRunMode;
    const instruction = (overridePrompt ?? agyPrompt).trim() || AGY_PRESETS[0].prompt;

    const controller = new AbortController();
    agyAbortRef.current = controller;
    setAgyRunning(true);
    setAgyStatus('正在组织直觉与精讲讲义…');
    setPolMode('preview');

    try {
      await streamSsePost(
        '/api/run/antigravity',
        {
          chapterId: targetChapterId,
          instruction,
          mode,
        },
        (ev) => {
          if (ev.type === 'start') {
            setAgyRunId(ev.runId || null);
            setAgyStatus(ev.status || '正在启动精讲…');
          } else if (ev.type === 'status') {
            setAgyStatus(ev.status || '精讲生成中…');
          } else if (ev.type === 'delta' && typeof ev.text === 'string') {
            setAgyStatus('正在实时排版讲义…');
            if (activeIdRef.current === targetChapterId) setPolDraft(ev.text);
          } else if (ev.type === 'done') {
            const stillHere = activeIdRef.current === targetChapterId;
            if (ev.chapter && stillHere) {
              setChapter(ev.chapter);
              setPolDraft(ev.chapter.polished);
              loadChapterList(ev.chapter.id);
            } else if (ev.chapter) {
              loadChapterList(activeIdRef.current);
            } else if (ev.text && stillHere) {
              setPolDraft(ev.text);
            }
            showToast(ev.cancelled ? '已中止精讲生成' : '讲义已更新并保存');
          } else if (ev.type === 'error') {
            reportEngineError('精讲 API', ev, () => runAntigravityRef.current(instruction, mode));
          }
        },
        controller.signal
      );
      if (!overridePrompt) setAgyPrompt('');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        reportEngineError('精讲 API', err, () => runAntigravityRef.current(instruction, mode));
      }
    } finally {
      setAgyRunning(false);
      setAgyStatus('');
      setAgyRunId(null);
      agyAbortRef.current = null;
    }
  };

  const stopAntigravity = async () => {
    if (agyRunId) {
      await api.cancelRun(agyRunId).catch(() => {});
    }
    agyAbortRef.current?.abort();
  };

  const jumpToDrill = (
    filter: DrillStageFilter,
    opts?: { problemId?: string | null; openTimer?: boolean; toastMsg?: string }
  ) => {
    const allProbs = (
      chapter?.visual?.problems ||
      buildFallbackVisual(bpDraft, chapter?.title || '')?.problems ||
      []
    ).filter((p) => p.tier !== 'demo');
    let targetId = opts?.problemId ?? null;
    let resolvedFilter: DrillStageFilter = filter;
    if (!targetId && allProbs.length > 0) {
      const warmupPool = allProbs.filter((p) => p.tier === 'warmup' || p.tier === 'independent');
      const challengePool = allProbs.filter(
        (p) => p.tier === 'challenge' || p.tier === 'spaced' || p.tier === 'exam_hold'
      );
      const reviewPool = allProbs.filter((p) => p.status === 'stuck' || p.tier === 'extra');

      if (resolvedFilter === 'warmup' && warmupPool.length === 0 && challengePool.length > 0) {
        resolvedFilter = 'challenge';
      }
      const pool =
        resolvedFilter === 'review'
          ? reviewPool
          : resolvedFilter === 'challenge'
            ? challengePool
            : warmupPool;
      const list = pool.length > 0 ? pool : allProbs;
      const firstUnfinished = list.find((p) => (p.status || 'todo') === 'todo' || p.status === 'stuck');
      targetId = (firstUnfinished || list[0])?.id || null;
    }
    stageReqSeqRef.current += 1;
    setDrillStageReq({ seq: stageReqSeqRef.current, filter: resolvedFilter, openTimer: opts?.openTimer });
    setFocusedProblemId(targetId);
    setFocusReading(false);
    setMobilePane('blueprint');
    setBpView('visual');
    setRightTab('problems');
    if (opts?.toastMsg) showToast(opts.toastMsg);
  };

  const handleGenerateExtraDrill = async (focusNote = '') => {
    if (!chapter || generatingExtra) return;
    const targetId = chapter.id;
    setGeneratingExtra(true);
    try {
      await flushChapterDraft(targetId);
      const res = await api.generateExtraDrill(targetId, focusNote);
      if (activeIdRef.current === targetId) {
        setChapter(res.chapter);
        if (res.added.length > 0) {
          jumpToDrill('review', {
            problemId: res.added[0].id,
            toastMsg: `已针对不熟项生成 ${res.added.length} 道定向加练题`,
          });
        }
      } else if (res.added.length > 0) {
        showToast(`上一章节已生成 ${res.added.length} 道定向加练题并保存`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '生成定向加练失败');
    } finally {
      setGeneratingExtra(false);
    }
  };

  const handleSendTutor = async ({
    message,
    quote,
    problem,
    images,
    suppressStickers,
  }: {
    message: string;
    quote?: string;
    problem?: VisualProblem | null;
    images?: PendingImageItem[];
    suppressStickers?: boolean;
  }) => {
    if (!chapter || tutorRunning) return;

    // 0ms Intent-to-UI Navigation for short study-stage commands (when no image/quote is attached)
    const trimmedMsg = message.trim();
    const hasExtraPayload = Boolean(quote?.trim() || (images && images.length > 0));
    const allProbs = chapter.visual?.problems || buildFallbackVisual(bpDraft, chapter.title)?.problems || [];
    if (!hasExtraPayload && !problem && trimmedMsg.length > 0 && trimmedMsg.length <= 24 && allProbs.length > 0) {
      if (/^(?:开始|去|进入|切到|打开)?(?:逐题)?(?:上手|试手|全覆盖)?(?:刷题|做题|练题|练习|刷上手)(?:吧|啦|！|!|。)?$/.test(trimmedMsg)) {
        jumpToDrill('warmup', { toastMsg: '已进入「逐题刷题」，先从上手题开练' });
        return;
      }
      if (/^(?:开始|去|刷|做)?(?:进阶|拔高|难题|综合检测)(?:题|练习)?(?:吧|啦|！|!|。)?$/.test(trimmedMsg)) {
        jumpToDrill('challenge', { toastMsg: '已进入「进阶 / 综合检测」' });
        return;
      }
      if (/^(?:开始|去|刷|复查|做)?(?:隔天)?(?:冷启动|错题|卡壳题|复盘|加练|定向加练)(?:吧|啦|！|!|。)?$/.test(trimmedMsg)) {
        jumpToDrill('review', { toastMsg: '已进入「复盘 / 加练」队列' });
        return;
      }
      if (/^(?:开始|去|打开|进入)?(?:综合|限时|考前)?(?:计时|模拟|限时模拟|综合练习)(?:吧|啦|！|!|。)?$/.test(trimmedMsg)) {
        jumpToDrill('challenge', {
          openTimer: true,
          toastMsg: '已进入进阶/综合检测并开启 45 分钟计时器',
        });
        return;
      }
      // Also support direct jump like "做上手 #1" / "刷进阶 #2"
      const compactInput = trimmedMsg.replace(/^(?:做|刷|看|打开|去做|去刷)/, '').replace(/\s+/g, '');
      const matchedNamed = allProbs
        .filter((p) => p.tier !== 'demo')
        .find((p) => {
          const key = p.label.split(/[｜|(（]/)[0].replace(/\s+/g, '');
          return (
            key.length >= 3 &&
            (compactInput === key || compactInput === key.replace('#', ''))
          );
        });
      if (matchedNamed) {
        const targetStage: DrillStageFilter =
          matchedNamed.status === 'stuck' || matchedNamed.tier === 'extra'
            ? 'review'
            : matchedNamed.tier === 'warmup' || matchedNamed.tier === 'independent'
              ? 'warmup'
              : 'challenge';
        jumpToDrill(targetStage, {
          problemId: matchedNamed.id,
          toastMsg: `已定位到「${matchedNamed.label.split(/[（(]/)[0]}」`,
        });
        return;
      }
    }

    const controller = new AbortController();
    tutorAbortRef.current = controller;
    const isAtriOn = configData?.config.atriEnabled !== false;
    setTutorRunning(true);
    setStreamingProblemId(problem?.id || null);
    setTutorStatus(
      images && images.length > 0
        ? isAtriOn
          ? '正在上传并交给 Atri 逐行批改…'
          : '正在上传并核对手写作答…'
        : isAtriOn
          ? '正在连接 Atri…'
          : '正在连接陪学 API…'
    );
    setTutorStreaming('');

    try {
      await streamSsePost(
        '/api/run/tutor',
        {
          chapterId: chapter.id,
          message,
          quote: quote || '',
          sectionLabel: activeSectionRef.current?.label || '',
          problemId: problem?.id || '',
          problemLabel: problem?.label || '',
          images: (images || []).map((im) => ({ dataUrl: im.dataUrl, filename: im.filename })),
          suppressStickers: Boolean(suppressStickers),
        },
        (ev) => {
          if (ev.type === 'start') {
            setTutorRunId(ev.runId || null);
            setTutorStatus(ev.status || '正在思考…');
          } else if (ev.type === 'status') {
            if (ev.chapter) setChapter(ev.chapter);
            if (ev.status) setTutorStatus(ev.status);
          } else if ((ev.type === 'delta' || ev.type === 'snapshot') && typeof ev.text === 'string') {
            setTutorStreaming(ev.text);
          } else if (ev.type === 'done') {
            if (ev.chapter) {
              setChapter(ev.chapter);
              loadChapterList(ev.chapter.id);
            }
            if (ev.cancelled) showToast('已中止本次回复');
          } else if (ev.type === 'error') {
            reportEngineError('陪学', ev, () =>
              sendTutorRef.current({ message, quote, problem, images, suppressStickers })
            );
          }
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        reportEngineError('陪学', err, () =>
          sendTutorRef.current({ message, quote, problem, images, suppressStickers })
        );
      }
    } finally {
      setTutorRunning(false);
      setStreamingProblemId(null);
      setTutorStatus('');
      setTutorStreaming('');
      setTutorRunId(null);
      tutorAbortRef.current = null;
    }
  };

  const stopTutor = async () => {
    if (tutorRunId) {
      await api.cancelRun(tutorRunId).catch(() => {});
    }
    tutorAbortRef.current?.abort();
  };

  const handleClearTutor = async () => {
    if (!chapter) return;
    try {
      const res = await api.clearTutorChat(chapter.id);
      setChapter(res.chapter);
      setPendingQuote('');
      setActiveProblem(null);
      showToast('已新开本章陪学对话');
    } catch {
      showToast('重置陪学对话失败');
    }
  };

  const handleCycleStickerStyle = async () => {
    const order: AtriStickerStyle[] = ['mixed', 'original', 'chibi', 'silent', 'off'];
    const labels: Record<AtriStickerStyle, string> = {
      mixed: '混用（小图 + 原作动图）',
      original: '原作表情（含动图）',
      chibi: '小图带字版',
      silent: '无字安静版',
      off: '已关闭表情',
    };
    const curr = (configData?.config.atriStickerStyle as AtriStickerStyle) || 'mixed';
    const next = order[(order.indexOf(curr) + 1) % order.length];
    try {
      await api.updateConfig({ atriStickerStyle: next });
      await loadConfig();
      showToast(`Atri 表情风格：${labels[next]}`);
    } catch {
      showToast('切换表情风格失败');
    }
  };

  const handleSelectModel = async (
    target: 'tutor' | 'agy' | 'codex' | 'codexEffort',
    value: string,
    label?: string
  ) => {
    const patchMap = {
      tutor: { agyTutorModel: value },
      agy: { agyModel: value },
      codex: { codexModel: value },
      codexEffort: { codexEffort: value },
    };
    const titleMap = {
      tutor: '陪学模型',
      agy: '精讲模型',
      codex: '教研模型',
      codexEffort: '教研推理强度',
    };
    try {
      await api.updateConfig(patchMap[target]);
      await loadConfig();
      showToast(`${titleMap[target]}已切换为：${label || value || '默认'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换模型失败');
    }
  };

  const handleRefreshModels = async () => {
    try {
      const res = await api.refreshModels();
      setConfigData((prev) =>
        prev
          ? {
              ...prev,
              models: {
                ...prev.models,
                antigravity: res.antigravity,
                codex: res.codex,
              },
            }
          : prev
      );
      showToast(
        res.live
          ? `已刷新已配置的 API 模型（共 ${res.antigravity.length} 个）`
          : '已刷新已配置的模型；可在双引擎设置中填写其他模型 ID'
      );
    } catch {
      showToast('同步模型列表失败');
    }
  };

  const handleAskTutorNode = (node: VisualNode) => {
    setFocusReading(false);
    setMobilePane('blueprint');
    setBpView('visual');
    setRightTab('tutor');
    const quoteText = `${node.title}${node.formula ? `：$${node.formula}$` : ''}${node.cue ? `（${node.cue}）` : ''}`;
    setPendingQuote(quoteText);
    setTutorFocusTick((n) => n + 1);
    handleSendTutor({
      message: '请小步讲清这一块怎么一眼识别、怎么处理，再给我一条容易记住的校验动作。',
      quote: quoteText,
    });
  };

  const handleGradeProblem = (prob: VisualProblem) => {
    setFocusReading(false);
    setMobilePane('blueprint');
    setBpView('visual');
    setRightTab('tutor');
    setActiveProblem(prob);
    setTutorFocusTick((n) => n + 1);
    showToast('已关联此题，可直接 Ctrl+V 粘贴手写照片批改');
  };

  const handleAskTutorProblem = (prob: VisualProblem, kind: 'hint' | 'answer' | 'solution') => {
    setFocusReading(false);
    setMobilePane('blueprint');
    setBpView('visual');
    setRightTab('tutor');
    setActiveProblem(prob);
    const msg =
      kind === 'hint'
        ? '没思路，只给我 1 步最小落笔提示，不要剧透后面做法。'
        : kind === 'answer'
          ? '先只给这道题的最终答案，不要写完整过程。'
          : '给我这道题的完整标准写法，系数、负号和微分落在用到的那一行，并附一条当场自查动作。';
    handleSendTutor({ message: msg, problem: prob });
  };

  const handleIntegrateToManuscript = (assistantText: string) => {
    const prompt = `请把下面这段陪学对话或审计报告里的系统总结、漏点补丁与关键对比，干净自然地融合补充到左侧当前讲义的对应小节中（保留左侧原有主体内容，不删原有题源和易错提醒，只补充清晰的系统对比表、边界条件或关键提醒）：\n\n${assistantText}`;
    runAntigravity(prompt, 'refine');
  };

  // Retry buttons always call the latest handler (current chapter, current settings).
  const runAntigravityRef = useRef(runAntigravity);
  runAntigravityRef.current = runAntigravity;
  const sendTutorRef = useRef(handleSendTutor);
  sendTutorRef.current = handleSendTutor;

  const handleSaveUnitOverviewNote = useCallback(
    async (unitId: string, overviewNote: string) => {
      try {
        const res = await api.updateUnitNote(unitId, overviewNote);
        setLearningPath({ units: res.units, unassigned: res.unassigned });
        showToast('已保存本章导读');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '保存导读失败');
        throw err;
      }
    },
    [showToast]
  );

  const handleCycleSectionProgress = async (headingId: string) => {
    if (!chapter) return;
    const prevMap = chapter.sectionProgress || {};
    const curr: SectionProgressStatus = prevMap[headingId] || 'todo';
    const nextMap = { ...prevMap, [headingId]: SECTION_NEXT_STATUS[curr] };
    setChapter({ ...chapter, sectionProgress: nextMap });
    try {
      const res = await api.saveSectionProgress(chapter.id, nextMap);
      setChapter(res.chapter);
    } catch {
      showToast('保存小点进度失败');
    }
  };

  const copyText = async (text: string, which: 'bp' | 'pol') => {
    await navigator.clipboard.writeText(text);
    setCopiedPane(which);
    window.setTimeout(() => setCopiedPane(null), 1500);
  };

  const resolvedVisual = useMemo(() => {
    if (chapter?.visual) return { data: chapter.visual, isFallback: false };
    const auto = buildFallbackVisual(bpDraft, chapter?.title || '');
    return { data: auto, isFallback: Boolean(auto) };
  }, [chapter?.visual, chapter?.title, bpDraft]);

  const bpHistory = useMemo(
    () => (chapter?.history || []).filter((h) => h.endsWith('_blueprint.md')),
    [chapter]
  );
  const polHistory = useMemo(
    () => (chapter?.history || []).filter((h) => h.endsWith('_polished.md')),
    [chapter]
  );

  const monographStats = useMemo(() => {
    const raw = polDraft || '';
    const clean = raw.replace(/```[\s\S]*?```/g, '').replace(/\$\$[\s\S]*?\$\$/g, ' ');
    const chars = clean.replace(/\s+/g, '').length;
    const minutes = Math.max(1, Math.round(chars / 380));
    const lines = raw.split(/\r?\n/);
    const headings: Array<{ label: string; id: string; startLine: number }> = [];
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(/^##\s+(.+)$/);
      if (!m) continue;
      const label = m[1].replace(/[*`$]/g, '').trim();
      const slug = label
        .toLowerCase()
        .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (slug) headings.push({ label, id: `sec-${slug}`, startLine: i });
    }
    const preamble = headings.length > 0 ? lines.slice(0, headings[0].startLine).join('\n').trim() : raw;
    const rawSections: MonographSection[] = headings.map((h, idx) => {
      const endLine = idx + 1 < headings.length ? headings[idx + 1].startLine : lines.length;
      const markdown = lines
        .slice(h.startLine, endLine)
        .join('\n')
        .replace(/\n---\s*$/, '')
        .trim();
      const role = classifyHeadingRole(h.label, idx, headings.length);
      return {
        id: h.id,
        label: h.label,
        shortLabel: shortSectionTitle(h.label, role) || h.label.slice(0, 12),
        role,
        markdown,
      };
    });

    const sections: MonographSection[] = [];
    if (rawSections.length > 0) {
      const hasOverview = rawSections[0].role === 'overview';
      const hasSummary = rawSections[rawSections.length - 1].role === 'summary';
      const pointItems = rawSections.filter((s) => s.role === 'point');
      pointItems.forEach((p, idx) => {
        p.pointIndex = idx + 1;
      });

      // Auto-synthesize an Overview bookend for legacy notes that start directly at point 1
      if (!hasOverview && pointItems.length > 0) {
        const overviewLines: string[] = ['## 总览｜本节知识点全貌'];
        const cleanPreamble = preamble.replace(/^#\s+[^\n]*\n?/, '').trim();
        if (cleanPreamble) overviewLines.push('', cleanPreamble);
        overviewLines.push(
          '',
          `### 本节核心分点（共 ${pointItems.length} 个）`,
          ...pointItems.map((p) => `${p.pointIndex}. **${p.label}**`)
        );
        sections.push({
          id: '__overview__',
          label: '总览｜本节全貌',
          shortLabel: '总览',
          role: 'overview',
          markdown: overviewLines.join('\n'),
          synthetic: true,
        });
      }

      sections.push(...rawSections);

      // Auto-synthesize a Summary bookend for legacy notes that have no closing synthesis
      if (!hasSummary && pointItems.length >= 2) {
        const summaryLines: string[] = [
          '## 总结｜本节核心分点收束',
          '',
          ...pointItems.map((p) => `- **分点 ${p.pointIndex}**：${p.label}`),
          '',
          '> **提示**：按 `Ctrl+K` 选择「重排为标准『总—分—总』结构」，可在此处自动生成「横向易混方法总对比表」与「硬背 / 3 秒推导公式分层卡」。',
        ];
        sections.push({
          id: '__summary__',
          label: '总结｜知识框架与收束',
          shortLabel: '总结',
          role: 'summary',
          markdown: summaryLines.join('\n'),
          synthetic: true,
        });
      }
    }

    const pointSections = sections.filter((s) => s.role === 'point');
    const overviewSection = sections.find((s) => s.role === 'overview') || null;
    const summarySection = sections.find((s) => s.role === 'summary') || null;
    const pointHeadings = pointSections.map((s) => ({ id: s.id, label: s.label }));

    return {
      chars,
      minutes,
      headings,
      preamble,
      sections,
      pointSections,
      overviewSection,
      summarySection,
      pointHeadings,
    };
  }, [polDraft, resolvedVisual.data]);

  const activeSectionIdx = useMemo(() => {
    if (monographStats.sections.length === 0) return -1;
    if (activeSectionId) {
      const idx = monographStats.sections.findIndex((s) => s.id === activeSectionId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [monographStats.sections, activeSectionId]);

  const activeSection = activeSectionIdx >= 0 ? monographStats.sections[activeSectionIdx] : null;
  activeSectionRef.current = activeSection;

  // Single-key shortcuts while reading: T = 今日, [ / ] = 上一 / 下一分点
  const sectionNavRef = useRef({ sections: monographStats.sections, idx: activeSectionIdx });
  sectionNavRef.current = { sections: monographStats.sections, idx: activeSectionIdx };
  const scrollToHeadingRef = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('.modal-backdrop')) return;
      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setTodayOpen(true);
      } else if (e.key === ']' || e.key === '[') {
        const { sections, idx } = sectionNavRef.current;
        const next = sections[idx + (e.key === ']' ? 1 : -1)];
        if (next) {
          e.preventDefault();
          scrollToHeadingRef.current(next.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Open 今日 automatically the first time the workbench is opened each day.
  useEffect(() => {
    if (chapters.length === 0 || authGateBlocking) return;
    const today = new Date().toLocaleDateString('sv-SE');
    const storageKey = `cs_today_seen_${authSession?.profile?.id || 'owner'}`;
    try {
      const lastSeen = localStorage.getItem(storageKey);
      if (lastSeen === today) return;
      localStorage.setItem(storageKey, today);
      // Start with the lesson on a fresh install. The daily overview remains available with T.
      if (!lastSeen && chapters.length > 0 && chapters.every(item => item.subtitle?.startsWith('示范课'))) return;
    } catch {
      return;
    }
    setTodayOpen(true);
  }, [chapters.length, authGateBlocking, authSession?.profile?.id]);

  const visualCounts = useMemo(() => {
    const v = resolvedVisual.data;
    const probs = v?.problems || [];
    const practiceProbs = probs.filter((p) => p.tier !== 'demo');
    const drillPool = practiceProbs.length > 0 ? practiceProbs : probs;
    const pits = v?.pitfalls || [];
    return {
      mastered: drillPool.filter((p) => p.status === 'mastered').length,
      stuckProb: drillPool.filter((p) => p.status === 'stuck').length,
      totalProb: drillPool.length,
      checkedPit: pits.filter((p) => p.checked).length,
      totalPit: pits.length,
      sources: (v?.sources || []).length,
      hasGraph: (v?.graph?.layers || []).length > 0,
    };
  }, [resolvedVisual.data]);

  // The chapter (unit) the open section belongs to, and what the background job is doing with it.
  const currentUnit = useMemo(
    () => (chapter?.unitId && learningPath ? learningPath.units.find((u) => u.id === chapter.unitId) || null : null),
    [chapter?.unitId, learningPath]
  );
  const unitViewUnit = useMemo(
    () => (unitViewId && learningPath ? learningPath.units.find((u) => u.id === unitViewId) || null : null),
    [unitViewId, learningPath]
  );
  const capstoneEnabled = configData?.config.chapterCapstone !== false;
  const targetUnit = unitViewUnit || currentUnit;
  const targetMissingSections = targetUnit
    ? targetUnit.sections.filter((s) => s.type === 'plan' || (!s.elective && !s.hasPolished)).length
    : 0;
  const targetMissingCapstone = Boolean(targetUnit && capstoneEnabled && !targetUnit.capstone?.hasPolished);
  const unitMissingCount = targetMissingSections + (targetMissingCapstone ? 1 : 0);
  const unitMissingSummary =
    targetMissingSections > 0 && targetMissingCapstone
      ? `还差 ${targetMissingSections} 节 + 本章综合`
      : targetMissingSections > 0
        ? `还差 ${targetMissingSections} 节`
        : targetMissingCapstone
          ? '还差本章综合'
          : '';
  const jobItemForChapter =
    chapter && jobs.active ? jobs.active.items.find((it) => it.chapterId === chapter.id) || null : null;
  const scrollToHeading = useCallback((id: string, highlight = false) => {
    setActiveSectionId(id);
    if (id === '__summary__' && sectionFocusMode === 'full') {
      setSectionFocusMode('focus');
      setTocOpen(false);
      monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (sectionFocusMode === 'focus') {
      setTocOpen(false);
      monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (id === '__overview__') {
      setTocOpen(false);
      monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const target = monographScrollRef.current?.querySelector(`#${CSS.escape(id)}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTocOpen(false);
      if (highlight) {
        target.classList.remove('sec-highlight-flash');
        void (target as HTMLElement).offsetWidth;
        target.classList.add('sec-highlight-flash');
        window.setTimeout(() => target.classList.remove('sec-highlight-flash'), 1600);
      }
    }
  }, [sectionFocusMode]);
  scrollToHeadingRef.current = (id: string) => scrollToHeading(id);

  const sectionProblemMap = useMemo(() => {
    const map: Record<string, VisualProblem[]> = {};
    const probs = resolvedVisual.data?.problems || [];
    const targetHeadings =
      monographStats.pointHeadings.length > 0 ? monographStats.pointHeadings : monographStats.headings;
    for (const p of probs) {
      const hid = matchProblemToHeadingId(p, targetHeadings);
      if (hid) {
        if (!map[hid]) map[hid] = [];
        map[hid].push(p);
      }
    }
    return map;
  }, [resolvedVisual.data, monographStats.pointHeadings, monographStats.headings]);

  const handleJumpToKnowledge = (prob: VisualProblem) => {
    setPolMode('preview');
    setMobilePane('primary');
    const targetHeadings =
      monographStats.pointHeadings.length > 0 ? monographStats.pointHeadings : monographStats.headings;
    const targetId = matchProblemToHeadingId(prob, targetHeadings);
    if (targetId) {
      setActiveSectionId(targetId);
      if (sectionFocusMode === 'focus') {
        monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        window.setTimeout(() => scrollToHeading(targetId, true), 40);
      }
      showToast('已定位到左侧对应知识点分点');
    } else {
      showToast('左侧暂未检测到对应知识点分点');
    }
  };

  const handleCameraAttach = (item: PendingImageItem, sendImmediately = false) => {
    const target = cameraTarget;
    if (!target) return;
    if (sendImmediately) {
      handleSendTutor({
        message: '请逐行批改我刚拍的草稿纸手写作答：先明确说对到哪一行，再把原式与订正分行写清，并给一条当场自查动作。',
        problem: target.problem,
        images: [item],
        suppressStickers: Boolean(target.timedActive),
      });
      return;
    }
    camSeqRef.current += 1;
    const payload = { seq: camSeqRef.current, item };
    if (target.mode === 'inline') {
      setInlineCapturedImg(payload);
    } else {
      setTutorCapturedImg(payload);
    }
  };

  return (
    <div
      className={`craft-app ${isDraggingSplit ? 'is-resizing' : ''} ${focusPane ? `is-focus-mode is-focus-${focusPane}` : ''}`}
    >
      {/* Slim Quiet Icon Rail (Left Edge) */}
      <nav className="icon-rail no-print" aria-label="主导航">
        <div className="rail-top">
          <button
            type="button"
            className="rail-brand"
            title="积微 · 章节目录"
            onClick={() => openDrawer('chapters')}
          >
            ∫
          </button>

          <button
            type="button"
            className={`rail-btn ${drawerOpen && drawerTab === 'chapters' ? 'active' : ''}`}
            aria-label="章节目录"
            title="章节目录 (Ctrl+B)"
            onClick={() => openDrawer('chapters')}
          >
            <BookOpen size={17} strokeWidth={1.75} aria-hidden="true" />
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                className={`rail-btn ${drawerOpen && drawerTab === 'files' ? 'active' : ''}`}
                aria-label="资料库"
                title="课程资料库"
                onClick={() => openDrawer('files')}
              >
                <FolderOpen size={17} strokeWidth={1.75} aria-hidden="true" />
                {(chapter?.attachments.length || 0) > 0 && <span className="rail-dot" aria-hidden="true" />}
              </button>

              <button
                type="button"
                className="rail-btn"
                aria-label="导入骨架记录"
                title="导入本地记录或历史骨架"
                onClick={() => setImportOpen(true)}
              >
                <Import size={17} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </>
          )}

          <button
            type="button"
            className={`rail-btn ${todayOpen ? 'active' : ''}`}
            aria-label="今日学习"
            title="今天该干什么：继续上次 · 到期复盘 · 各章进度（快捷键 T）"
            onClick={() => setTodayOpen(true)}
          >
            <CalendarCheck size={17} strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`rail-btn ${examOpen ? 'active' : ''}`}
            aria-label="整卷模拟"
            title="按考试时长做一套整卷模拟"
            onClick={() => setExamOpen(true)}
          >
            <ClipboardList size={17} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="rail-bottom">
          <button
            type="button"
            className="rail-btn"
            aria-label="切换学习档案"
            title={`当前学习档案：${authSession?.profile?.name || '管理员'}（点击切换或新建个人进度）`}
            onClick={() => setProfileModalOpen(true)}
          >
            <Users size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                className="rail-btn"
                aria-label="生成与校验资料"
                title="生成 / 校验资料 (Ctrl+K)"
                onClick={() => openCommand()}
              >
                <Command size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="rail-btn"
                aria-label="偏好与设置"
                title="规范、Atri、API 与多人共享设置"
                onClick={() => {
                  setStyleModalTab('atri');
                  setStyleOpen(true);
                }}
              >
                <Sliders size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </nav>

      {/* Slide-out Navigation Drawer */}
      {drawerOpen && (
        <>
          <div className="drawer-scrim no-print" onClick={() => setDrawerOpen(false)} />
          <div className="drawer-panel no-print">
            <LeftSidebar
              initialTab={drawerTab}
              onClose={() => setDrawerOpen(false)}
              chapters={chapters}
              learningPath={learningPath}
              activeChapterId={activeId}
              onSelectChapter={handleSelectChapter}
              onOpenPlanSection={(unitId, key) => void handleOpenPlanSection(unitId, key)}
              onOpenUnit={openUnitView}
              activeUnitViewId={unitViewId}
              job={jobs.active}
              readOnly={!isAdmin}
              onCreateChapter={handleCreateChapter}
              onDeleteChapter={handleDeleteChapter}
              tree={tree}
              showTmp={showTmp}
              onToggleShowTmp={(next) => {
                setShowTmp(next);
                loadTree(next);
              }}
              attachments={chapter?.attachments || []}
              onToggleAttachment={handleToggleAttachment}
              onPreviewFile={setPreviewNode}
            />
          </div>
        </>
      )}

      {/* Main Content Shell */}
      <div className="studio-main">
        {/* Single Quiet Top Context Bar */}
        <header className="studio-header no-print">
          <div className="header-chapter">
            {unitViewUnit ? (
              <>
                {chapter && (
                  <button
                    type="button"
                    className="header-unit-crumb"
                    title={`返回「${chapter.title}」`}
                    onClick={() => setUnitViewId(null)}
                  >
                    <ArrowLeft size={12} aria-hidden="true" />
                    <span>返回小节</span>
                  </button>
                )}
                <span className="header-unit-title">{unitViewUnit.title}</span>
              </>
            ) : (
              <>
                {currentUnit && (
                  <button
                    type="button"
                    className="header-unit-crumb"
                    title={`打开「${currentUnit.title}」本章总览：生成 / 校验整章资料`}
                    onClick={() => openUnitView(currentUnit.id)}
                  >
                    <span>{currentUnit.title.split(/\s+/)[0]}</span>
                    <span aria-hidden="true">›</span>
                  </button>
                )}
                {chapter && (
                  isAdmin ? (
                    <>
                      <input
                        ref={titleInputRef}
                        className="header-title-input"
                        aria-label="当前章节标题"
                        title={titleDraft}
                        size={Math.max(8, Math.min(28, titleDraft.length * 2 || 10))}
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onBlur={handleTitleSave}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.currentTarget.blur();
                            handleTitleSave();
                          }
                        }}
                        placeholder="未命名章节"
                      />
                      <span className="header-sep" aria-hidden="true">·</span>
                      <input
                        className="header-sub-input"
                        aria-label="章节范围或备注"
                        title={subtitleDraft}
                        value={subtitleDraft}
                        onChange={(e) => setSubtitleDraft(e.target.value)}
                        onBlur={handleTitleSave}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.currentTarget.blur();
                            handleTitleSave();
                          }
                        }}
                        placeholder="添加页码或考纲范围…"
                      />
                    </>
                  ) : (
                    <>
                      <span className="header-unit-title" title={chapter.title}>
                        {chapter.title}
                      </span>
                      {chapter.subtitle && (
                        <>
                          <span className="header-sep" aria-hidden="true">·</span>
                          <span className="muted-inline" title={chapter.subtitle}>
                            {chapter.subtitle}
                          </span>
                        </>
                      )}
                    </>
                  )
                )}
              </>
            )}
          </div>

          <div className="header-tools">
            {polMode === 'preview' && monographStats.headings.length > 0 && (
              <div className="popover-anchor" ref={tocWrapRef}>
                <button
                  type="button"
                  className={`tool-btn ${tocOpen ? 'active' : ''}`}
                  aria-expanded={tocOpen}
                  title="章节小节目录"
                  onClick={() => {
                    setFontMenuOpen(false);
                    setTocOpen((v) => !v);
                  }}
                >
                  <List size={14} aria-hidden="true" />
                  <span>目录</span>
                </button>
                {tocOpen && (
                  <div className="floating-menu toc-menu" role="menu" aria-label="讲义小节目录">
                    <div className="menu-caption">本节总分总大纲</div>
                    {monographStats.sections.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        role="menuitem"
                        className="menu-item"
                        onClick={() => scrollToHeading(h.id)}
                      >
                        {h.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="popover-anchor" ref={fontWrapRef}>
              <button
                type="button"
                className={`tool-btn ${fontMenuOpen ? 'active' : ''}`}
                aria-expanded={fontMenuOpen}
                title="切换配色、字体与排版"
                onClick={() => {
                  setTocOpen(false);
                  setFontMenuOpen((v) => !v);
                }}
              >
                <Type size={14} aria-hidden="true" />
                <span>外观</span>
              </button>
              {fontMenuOpen && (
                <div className="floating-menu appearance-menu" role="dialog" aria-label="界面风格与排版设置">
                  <div className="menu-group">
                    <div className="menu-caption">界面风格（三套独立设计）</div>
                    <div className="design-picker">
                      {DESIGN_OPTIONS.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={`design-card ${designId === d.id ? 'active' : ''}`}
                          onClick={() => setDesignId(d.id)}
                        >
                          <span className="design-card-swatch" aria-hidden="true">
                            <span className="design-card-rail" style={{ background: d.rail }} />
                            <span className="design-card-page" style={{ background: d.page }}>
                              <span className="design-card-bar" style={{ background: d.accent }} />
                            </span>
                          </span>
                          <strong>{d.label}</strong>
                          <span>{d.sub}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {designId !== 'classic' ? (
                    <div className="menu-group">
                      <div className="menu-caption">明暗模式</div>
                      <div className="lh-segmented">
                        <button
                          type="button"
                          className={!DARK_THEME_IDS.has(themeId) ? 'active' : ''}
                          onClick={() => setThemeId('xuan-paper')}
                        >
                          日间
                        </button>
                        <button
                          type="button"
                          className={DARK_THEME_IDS.has(themeId) ? 'active' : ''}
                          onClick={() => setThemeId('ink-scroll')}
                        >
                          夜间
                        </button>
                      </div>
                      <p className="design-mode-note">
                        当前风格的配色与字体由这套设计统一搭配；切回「古韵宣纸」可细调 9 款配色、纸纹与手写字体。
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="menu-group">
                        <div className="menu-caption">一键预设</div>
                        <div className="appearance-presets">
                          {APPEARANCE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              className={`appearance-preset ${
                                themeId === preset.theme && paperTexture === preset.paper && fontPreset === preset.font
                                  ? 'active'
                                  : ''
                              }`}
                              onClick={() => {
                                setThemeId(preset.theme);
                                setPaperTexture(preset.paper);
                                setFontPreset(preset.font);
                              }}
                            >
                              <strong>{preset.label}</strong>
                              <span>{preset.sub}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="menu-group">
                        <div className="menu-caption">配色主题（细调）</div>
                        <div className="theme-grid">
                          {THEME_OPTIONS.map((th) => (
                            <button
                              key={th.id}
                              type="button"
                              className={`theme-option ${themeId === th.id ? 'active' : ''}`}
                              onClick={() => setThemeId(th.id)}
                            >
                              <span
                                className="theme-swatch"
                                style={{ background: th.swatch, borderColor: th.accent }}
                              >
                                <span className="theme-swatch-dot" style={{ background: th.accent }} />
                              </span>
                              <span className="theme-label">{th.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="menu-group">
                        <div className="menu-caption">纸面肌理</div>
                        <div className="lh-segmented">
                          {PAPER_TEXTURE_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              className={paperTexture === opt.id ? 'active' : ''}
                              onClick={() => setPaperTexture(opt.id)}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="menu-group">
                        <div className="menu-caption">字体与手写风格</div>
                        <div className="font-list">
                          {FONT_OPTIONS.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              className={`font-option ${fontPreset === f.id ? 'active' : ''}`}
                              onClick={() => setFontPreset(f.id)}
                            >
                              <span className={`font-option-name ${f.previewClass}`}>{f.label}</span>
                              <span className="font-option-sub">{f.sub}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="menu-group">
                    <div className="menu-caption">字号与行距</div>
                    <div className="font-stepper-row">
                      <button
                        type="button"
                        className="stepper-btn"
                        disabled={readingFontSize <= 14}
                        onClick={() => setReadingFontSize((s) => Math.max(14, Number((s - 0.5).toFixed(1))))}
                      >
                        A-
                      </button>
                      <span className="stepper-val">{readingFontSize.toFixed(1)}px</span>
                      <button
                        type="button"
                        className="stepper-btn"
                        disabled={readingFontSize >= 18}
                        onClick={() => setReadingFontSize((s) => Math.min(18, Number((s + 0.5).toFixed(1))))}
                      >
                        A+
                      </button>
                    </div>
                    <div className="lh-segmented">
                      {LINE_HEIGHT_OPTIONS.map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          className={Math.abs(readingLineHeight - opt.value) < 0.05 ? 'active' : ''}
                          onClick={() => setReadingLineHeight(opt.value)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {isAdmin && polHistory.length > 0 && (
              <select
                className="header-select"
                aria-label="恢复讲义历史快照"
                value=""
                title="恢复讲义历史快照"
                onChange={(e) => handleRestoreHistory(e.target.value, 'polished')}
              >
                <option value="">版本 ({polHistory.length})</option>
                {polHistory.map((h) => (
                  <option key={h} value={h}>
                    {h.slice(0, 19).replace('T', ' ')}
                  </option>
                ))}
              </select>
            )}

            {isAdmin && (
              <button
                type="button"
                className={`tool-btn ${polMode === 'edit' ? 'active' : ''}`}
                title={polMode === 'preview' ? '编辑讲义 Markdown' : '返回阅读视图'}
                onClick={() => setPolMode((m) => (m === 'preview' ? 'edit' : 'preview'))}
              >
                {polMode === 'preview' ? (
                  <>
                    <Edit3 size={13} aria-hidden="true" />
                    <span>编辑</span>
                  </>
                ) : (
                  <>
                    <Eye size={13} aria-hidden="true" />
                    <span>阅读</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              className="tool-btn"
              aria-label="复制讲义 Markdown"
              title="复制讲义 Markdown"
              onClick={() => copyText(polDraft, 'pol')}
            >
              {copiedPane === 'pol' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            </button>

            <button
              type="button"
              className="tool-btn"
              title="打印或导出学术 PDF"
              onClick={() => window.print()}
            >
              <Printer size={14} aria-hidden="true" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              className="tool-btn desktop-only-btn"
              title="专注：铺满全屏，只留讲义或练习（Esc 退出）"
              onClick={() => enterFocus('lecture')}
            >
              <Maximize2 size={14} aria-hidden="true" />
              <span>专注</span>
            </button>

            {(authSession?.authEnabled || (authSession?.profiles?.length || 0) > 1) && (
              <button
                type="button"
                className="tool-btn profile-pill-btn"
                title="点击切换学习档案或新建个人独立进度"
                onClick={() => setProfileModalOpen(true)}
              >
                <Users size={13} aria-hidden="true" />
                <span>{authSession?.profile?.name || '选择档案'}</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                className="header-cmd-btn"
                title="生成整章资料、校验讲义或按要求修改（快捷键 Ctrl+K）"
                onClick={() => openCommand()}
              >
                {jobs.active ? (
                  <>
                    <Loader2 size={13} className="spin" aria-hidden="true" />
                    <span>
                      {jobs.active.kind === 'generate' ? '生成中' : '校验中'}{' '}
                      {jobs.active.items.filter((it) => it.status === 'done' || it.status === 'skipped').length}/
                      {jobs.active.items.length}
                    </span>
                  </>
                ) : (
                  <>
                    <Command size={13} aria-hidden="true" />
                    <span>生成 / 校验</span>
                    <kbd>Ctrl K</kbd>
                  </>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Narrow viewport switcher */}
        <div className="mobile-pane-switcher no-print" role="tablist" aria-label="切换阅读或图谱">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'primary'}
            className={mobilePane === 'primary' ? 'active' : ''}
            onClick={() => setMobilePane('primary')}
          >
            精讲讲义
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'blueprint'}
            className={mobilePane === 'blueprint' ? 'active' : ''}
            onClick={() => setMobilePane('blueprint')}
          >
            陪学与刷题
          </button>
        </div>

        {focusPane && (
          <div className="focus-bar no-print" role="toolbar" aria-label="专注模式">
            <div className="focus-bar-title" title={chapter?.title || ''}>
              {chapter?.title || '专注'}
            </div>
            <div className="focus-bar-switch" role="tablist" aria-label="只看讲义或只做练习">
              <button
                type="button"
                role="tab"
                aria-selected={focusPane === 'lecture'}
                className={focusPane === 'lecture' ? 'active' : ''}
                onClick={() => {
                  setFocusPane('lecture');
                  setMobilePane('primary');
                }}
              >
                <BookOpen size={14} aria-hidden="true" />
                <span>讲义</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={focusPane === 'practice'}
                className={focusPane === 'practice' ? 'active' : ''}
                onClick={() => {
                  setFocusPane('practice');
                  setMobilePane('blueprint');
                }}
              >
                <ListChecks size={14} aria-hidden="true" />
                <span>练习</span>
              </button>
            </div>
            <div className="focus-bar-actions">
              <button
                type="button"
                className="tool-btn"
                title={isFullscreen ? '退出网页全屏（保留专注）' : '网页全屏'}
                onClick={isFullscreen ? exitFullscreen : enterFullscreen}
              >
                {isFullscreen ? <Shrink size={14} aria-hidden="true" /> : <Expand size={14} aria-hidden="true" />}
                <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
              </button>
              <button type="button" className="tool-btn" title="回到双栏（Esc）" onClick={exitFocus}>
                <Minimize2 size={14} aria-hidden="true" />
                <span>双栏</span>
              </button>
            </div>
          </div>
        )}

        {/* Wide Craft Dual-Stage */}
        <div className={`dual-stage ${focusReading ? 'is-focus' : ''}`} ref={workspacePanesRef}>
          {/* LEFT STAGE: Tactile White Paper Manuscript (Craft / Apple Books aesthetic) */}
          <main
            className={`paper-stage print-target ${mobilePane === 'primary' ? 'mobile-visible' : 'mobile-hidden'} ${
              focusPane === 'practice' ? 'is-focus-hidden' : ''
            }`}
            style={
              focusReading
                ? { flex: '1 1 100%' }
                : { flex: `0 1 calc(${(splitRatio * 100).toFixed(2)}% - 8px)` }
            }
            ref={monographScrollRef}
          >
            {unitViewUnit ? (
              <div className="manuscript-sheet unit-sheet no-print">
                <UnitOverview
                  unit={unitViewUnit}
                  job={jobs.active}
                  lastJob={jobs.last}
                  activeChapterId={activeId}
                  capstoneEnabled={capstoneEnabled}
                  readOnly={!isAdmin}
                  onOpenSection={(id) => void handleSelectChapter(id)}
                  onOpenPlan={(unitId, key) => void handleOpenPlanSection(unitId, key)}
                  onGenerate={(force) => void handleGenerateUnit(unitViewUnit.id, Boolean(force))}
                  onVerify={() => void handleVerifyUnit(unitViewUnit.id)}
                  onCancelJob={() => void handleCancelJob()}
                  onSaveOverviewNote={
                    isAdmin ? (note) => handleSaveUnitOverviewNote(unitViewUnit.id, note) : undefined
                  }
                />
              </div>
            ) : (
            <article
              ref={manuscriptSheetRef}
              onMouseUp={handleManuscriptMouseUp}
              className="manuscript-sheet"
              data-section-role={
                polMode === 'preview' && sectionFocusMode === 'focus' && activeSection ? activeSection.role : 'full'
              }
              style={
                {
                  '--reading-size': `${readingFontSize}px`,
                  '--reading-lh': String(readingLineHeight),
                } as React.CSSProperties
              }
            >
              <div className="print-only-header">
                <div className="print-kicker">高等数学学习讲义</div>
                <h1>{chapter?.title}</h1>
                {chapter?.subtitle && <p>{chapter.subtitle}</p>}
              </div>

              {/* 生成 / 校验 status for this section */}
              {polMode === 'preview' &&
                (jobItemForChapter?.status === 'running' ||
                  jobItemForChapter?.status === 'pending' ||
                  (!jobs.active && (chapter?.gen?.state === 'running' || chapter?.gen?.state === 'queued'))) && (
                  <div className="gen-job-strip is-running no-print" role="status">
                    <Loader2 size={15} className="spin" aria-hidden="true" />
                    <div className="gen-job-text">
                      <strong>
                        {jobs.active?.kind === 'verify'
                          ? '正在校验本节…'
                          : jobItemForChapter?.status === 'pending'
                            ? '本节已排队，前面的小节生成完就轮到它'
                            : jobItemForChapter?.step === 'lecture'
                              ? '精讲 API 正在写本节讲义…'
                              : '教研 API 正在按教材出本节骨架和题目…'}
                      </strong>
                      {jobItemForChapter?.status === 'running' && (
                        <span>{jobs.active?.engineStatus || jobs.active?.statusText}</span>
                      )}
                    </div>
                    {chapter?.unitId && (
                      <button type="button" className="btn btn-sm" onClick={() => openUnitView(chapter.unitId as string)}>
                        本章进度
                      </button>
                    )}
                  </div>
                )}

              {polMode === 'preview' && !jobItemForChapter && chapter?.gen?.state === 'error' && chapter.gen.error && (
                <div className="gen-job-strip is-error no-print" role="alert">
                  <div className="gen-job-text">
                    <strong>本节生成失败：{chapter.gen.error.errorTitle}</strong>
                    <span>{chapter.gen.error.hint || chapter.gen.error.message}</span>
                  </div>
                  <div className="gen-job-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={Boolean(jobs.active)}
                      onClick={() => void handleGenerateSection(chapter.id, false)}
                    >
                      继续生成本节
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setStyleModalTab('engine');
                        setStyleOpen(true);
                      }}
                    >
                      换模型
                    </button>
                  </div>
                </div>
              )}

              {polMode === 'preview' && polDraft.trim() && !jobItemForChapter && chapter?.verify?.state === 'done' && (
                <details className="verify-strip no-print">
                  <summary>
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span className="verify-strip-title">
                      已对照教材校验
                      {chapter.verify.fixed ? ` · 自动修正 ${chapter.verify.fixed} 处` : ''}
                      {chapter.verify.unapplied ? ` · ${chapter.verify.unapplied} 处需要你看一眼` : ''}
                    </span>
                    {chapter.verify.summary && <span className="verify-strip-sub">{chapter.verify.summary}</span>}
                    <span className="verify-strip-toggle">查看报告</span>
                  </summary>
                  <div className="verify-strip-body">
                    <MathMarkdown
                      content={(chapter.verifyReport || '').replace(/(```|~~~)\s*workbench-fixes[\s\S]*?\1/gi, '').trim() || '（报告为空）'}
                    />
                  </div>
                </details>
              )}

              {polMode === 'preview' && !jobItemForChapter && chapter?.verify?.state === 'error' && chapter.verify.error && (
                <div className="gen-job-strip is-error no-print" role="alert">
                  <div className="gen-job-text">
                    <strong>校验没有完成：{chapter.verify.error.errorTitle}</strong>
                    <span>{chapter.verify.error.hint || chapter.verify.error.message}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={Boolean(jobs.active)}
                    onClick={() => void handleVerifySection(chapter.id)}
                  >
                    重新校验
                  </button>
                </div>
              )}
              {polMode === 'preview' && polDraft.trim() && (
                <div className="sheet-eyebrow no-print">
                  <span className="sheet-eyebrow-title">
                    <span className="classical-seal-chip" aria-hidden="true">
                      {sectionFocusMode === 'focus' && activeSection
                        ? activeSection.role === 'overview'
                          ? '总览'
                          : activeSection.role === 'summary'
                            ? '收束'
                            : '精讲'
                        : '善本'}
                    </span>
                    <span>精讲讲义</span>
                  </span>
                  <span className="sheet-metrics">
                    {monographStats.chars.toLocaleString()} 字 · 预计精读 {monographStats.minutes} 分钟
                  </span>
                </div>
              )}

              {/* Stage 1: Overview → Core Points → Summary (总 — 分 — 总) */}
              {polMode === 'preview' && monographStats.sections.length > 0 && (
                <div className="section-progress-strip no-print" aria-label="总分总学习进度条">
                  <div className="sec-strip-head">
                    <span className="sec-strip-title">
                      阶段 1 · 总分总精讲
                      {monographStats.pointSections.length > 0 && (
                        <>
                          （核心点已稳{' '}
                          {
                            monographStats.pointSections.filter(
                              (h) => (chapter?.sectionProgress || {})[h.id] === 'solid'
                            ).length
                          }
                          /{monographStats.pointSections.length}）
                        </>
                      )}
                    </span>
                    <div className="drill-mode-segmented" role="tablist" aria-label="讲义阅读粒度">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={sectionFocusMode === 'focus'}
                        className={`drill-mode-btn ${sectionFocusMode === 'focus' ? 'active' : ''}`}
                        onClick={() => setSectionFocusMode('focus')}
                      >
                        总分总单窗
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={sectionFocusMode === 'full'}
                        className={`drill-mode-btn ${sectionFocusMode === 'full' ? 'active' : ''}`}
                        onClick={() => setSectionFocusMode('full')}
                      >
                        看全文
                      </button>
                    </div>
                  </div>
                  {monographStats.pointSections.length > 0 && (
                    <div className="sec-progress-track" aria-hidden="true">
                      <div
                        className="sec-progress-fill"
                        style={{
                          width: `${Math.round(
                            (monographStats.pointSections.filter(
                              (h) => (chapter?.sectionProgress || {})[h.id] === 'solid'
                            ).length /
                              monographStats.pointSections.length) *
                              100
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                  <div className="sec-chips-row">
                    {monographStats.sections.map((h, idx) => {
                      const prev = idx > 0 ? monographStats.sections[idx - 1] : null;
                      const showSep =
                        (prev?.role === 'overview' && h.role === 'point') ||
                        (prev?.role === 'point' && h.role === 'summary');
                      const isCurrent = sectionFocusMode === 'focus' && activeSection?.id === h.id;

                      if (h.role === 'overview' || h.role === 'summary') {
                        return (
                          <React.Fragment key={h.id}>
                            {showSep && (
                              <span className="sec-track-sep" aria-hidden="true">
                                ›
                              </span>
                            )}
                            <button
                              type="button"
                              className={`sec-chip is-bookend is-${h.role} ${isCurrent ? 'is-current-sec' : ''}`}
                              title={h.label}
                              onClick={() => scrollToHeading(h.id, true)}
                            >
                              {h.role === 'overview' ? (
                                <Compass size={12} aria-hidden="true" />
                              ) : (
                                <Layers size={12} aria-hidden="true" />
                              )}
                              <span>{h.shortLabel}</span>
                            </button>
                          </React.Fragment>
                        );
                      }

                      const st: SectionProgressStatus = (chapter?.sectionProgress || {})[h.id] || 'todo';
                      const linked = (sectionProblemMap[h.id] || []).filter((p) => p.tier !== 'demo');
                      return (
                        <React.Fragment key={h.id}>
                          {showSep && (
                            <span className="sec-track-sep" aria-hidden="true">
                              ›
                            </span>
                          )}
                          <div
                            className={`sec-chip is-${st} ${isCurrent ? 'is-current-sec' : ''}`}
                            title={h.label}
                            onClick={() => scrollToHeading(h.id, true)}
                          >
                            <button
                              type="button"
                              className="sec-status-toggle"
                              title={`当前：${st === 'solid' ? '已稳' : st === 'learning' ? '学习中' : '待学'}，点击切换`}
                              aria-label={`${h.label} 状态切换`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCycleSectionProgress(h.id);
                              }}
                            >
                              {st === 'solid' && <Check size={9} strokeWidth={3} aria-hidden="true" />}
                            </button>
                            <span>
                              {h.pointIndex ?? idx + 1}. {h.shortLabel}
                            </span>
                            {linked.length > 0 && (
                              <span
                                className="sec-chip-drill-badge"
                                title={`点击直达本分点对应的 ${linked.length} 道练习题`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveSectionId(h.id);
                                  setFocusReading(false);
                                  setMobilePane('blueprint');
                                  setBpView('visual');
                                  setRightTab('problems');
                                  setFocusedProblemId(linked[0].id);
                                }}
                              >
                                {linked.length}题
                              </span>
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              )}

              {polMode === 'preview' ? (
                polDraft.trim() ? (
                  sectionFocusMode === 'focus' && activeSection ? (
                    <>
                      {/* In Summary window, lead with the wide interactive visual knowledge graph */}
                      {activeSection.role === 'summary' &&
                        resolvedVisual.data &&
                        (resolvedVisual.data.graph?.layers?.length || 0) > 0 && (
                          <div className="summary-graph-block">
                            <ConceptGraphFigure
                              visual={resolvedVisual.data}
                              atriEnabled={configData?.config.atriEnabled !== false}
                              isAutoFallback={resolvedVisual.isFallback}
                              extracting={extractingVisual}
                              onExtractVisual={handleExtractVisual}
                              onAskAgyNode={handleAskTutorNode}
                              onCycleMastery={handleCycleGraphMastery}
                            />
                          </div>
                        )}

                      <MathMarkdown content={activeSection.markdown} />

                      {/* In Overview window, show structured 5-source coordinates cleanly in one collapsible drawer */}
                      {activeSection.role === 'overview' &&
                        (resolvedVisual.data?.sources?.length || 0) > 0 &&
                        !/(?:五类资料|资料坐标|教材与题源)/.test(activeSection.markdown) && (
                          <details className="overview-sources-disclosure no-print">
                            <summary>
                              <span>教材、练习与讲义来源</span>
                              <span className="overview-sources-count">
                                {resolvedVisual.data!.sources.length} 处
                              </span>
                            </summary>
                            <div className="overview-sources-body">
                              <table className="booktabs-table">
                                <thead>
                                  <tr>
                                    <th style={{ width: '82px' }}>来源</th>
                                    <th>坐标与要点</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {resolvedVisual.data!.sources.map((s, idx) => (
                                    <tr key={idx}>
                                      <td className="src-cat-cell">{s.category}</td>
                                      <td>
                                        <div className="src-ref">{s.ref}</div>
                                        {s.note && <div className="src-note">{s.note}</div>}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        )}

                      {/* In Summary window, link cleanly to Right Weak-Spot checklist instead of duplicating pitfalls */}
                      {activeSection.role === 'summary' && visualCounts.totalPit > 0 && (
                        <div className="summary-pitfall-bridge no-print">
                          <div className="summary-bridge-text">
                            <strong>本节红线与薄弱自查</strong>
                            <span>
                              已在右侧清单核验 {visualCounts.checkedPit} / {visualCounts.totalPit} 条
                            </span>
                          </div>
                          <button
                            type="button"
                            className="focus-dec-btn"
                            onClick={() => {
                              setFocusReading(false);
                              setMobilePane('blueprint');
                              setBpView('visual');
                              setRightTab('pitfalls');
                            }}
                          >
                            <span>去右侧逐条核对</span>
                            <ArrowRight size={13} aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      {activeSectionIdx < monographStats.sections.length - 1 ? (
                        <div className="section-focus-footer no-print">
                          <div className="sec-footer-left">
                            {activeSectionIdx > 0 && (
                              <button
                                type="button"
                                className="focus-dec-btn"
                                onClick={() => {
                                  const prevSec = monographStats.sections[activeSectionIdx - 1];
                                  if (prevSec) {
                                    setActiveSectionId(prevSec.id);
                                    monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                                  }
                                }}
                              >
                                <ArrowLeft size={13} aria-hidden="true" />
                                <span>上一窗</span>
                              </button>
                            )}
                            {activeSection.role === 'overview' ? (
                              <span className="sec-footer-hint">先花 1 分钟看清全貌，再按核心分点逐个击破</span>
                            ) : (
                              <button
                                type="button"
                                className="focus-dec-btn"
                                onClick={() => handleCycleSectionProgress(activeSection.id)}
                              >
                                <Check size={13} aria-hidden="true" />
                                <span>
                                  {(chapter?.sectionProgress || {})[activeSection.id] === 'solid'
                                    ? '本分点已稳（再点取消）'
                                    : '标记本分点已稳'}
                                </span>
                              </button>
                            )}
                          </div>

                          {(() => {
                            const nextSec = monographStats.sections[activeSectionIdx + 1];
                            const nextText =
                              activeSection.role === 'overview'
                                ? `开始学第 1 点：${nextSec.shortLabel}`
                                : nextSec.role === 'summary'
                                  ? '分点已看完 · 进入本节总结'
                                  : `下一分点：${nextSec.shortLabel}`;
                            return (
                              <button
                                type="button"
                                className="focus-dec-btn primary"
                                onClick={() => {
                                  setActiveSectionId(nextSec.id);
                                  monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                              >
                                <span>{nextText}</span>
                                <ArrowRight size={13} aria-hidden="true" />
                              </button>
                            );
                          })()}
                        </div>
                      ) : (
                        <div className="section-wrapup-card no-print">
                          <div className="wrapup-head">
                            <div className="wrapup-title-group">
                              <strong>本小节收尾 · 完成条件参考</strong>
                              <span>手动标记完成，不会被单道卡壳题锁死进度</span>
                            </div>
                            <div className="wrapup-nav-mini">
                              {activeSectionIdx > 0 && (
                                <button
                                  type="button"
                                  className="focus-dec-btn"
                                  onClick={() => {
                                    const prevSec = monographStats.sections[activeSectionIdx - 1];
                                    if (prevSec) {
                                      setActiveSectionId(prevSec.id);
                                      monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                                    }
                                  }}
                                >
                                  <ArrowLeft size={13} aria-hidden="true" />
                                  <span>上一窗</span>
                                </button>
                              )}
                              <button
                                type="button"
                                className="focus-dec-btn"
                                onClick={() => {
                                  const first = monographStats.overviewSection || monographStats.sections[0];
                                  if (first) {
                                    setActiveSectionId(first.id);
                                    monographScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                                  }
                                }}
                              >
                                <Compass size={13} aria-hidden="true" />
                                <span>回看总览</span>
                              </button>
                            </div>
                          </div>

                          <ul className="wrapup-checklist">
                            <li>
                              分点已稳{' '}
                              <strong>
                                {
                                  monographStats.pointSections.filter(
                                    (h) => (chapter?.sectionProgress || {})[h.id] === 'solid'
                                  ).length
                                }{' '}
                                / {monographStats.pointSections.length}
                              </strong>
                            </li>
                            <li>
                              练习题已掌握{' '}
                              <strong>
                                {visualCounts.mastered} / {visualCounts.totalProb}
                              </strong>
                              {visualCounts.stuckProb > 0 && (
                                <span className="wrapup-stuck-note">
                                  {' '}
                                  · {visualCounts.stuckProb} 道不稳的题已排进复盘
                                </span>
                              )}
                            </li>
                            <li>
                              薄弱点已核对{' '}
                              <strong>
                                {visualCounts.checkedPit} / {visualCounts.totalPit}
                              </strong>
                            </li>
                          </ul>

                          <div className="wrapup-actions">
                            <button
                              type="button"
                              className="focus-dec-btn"
                              onClick={() => {
                                setFocusReading(false);
                                setMobilePane('blueprint');
                                setBpView('visual');
                                setRightTab('problems');
                                setFocusedProblemId(null);
                              }}
                            >
                              <span>去右侧刷题</span>
                            </button>

                            {chapter && (
                              <button
                                type="button"
                                className={`focus-dec-btn ${chapter.completedAt ? 'is-completed-btn' : ''}`}
                                onClick={() =>
                                  void handleToggleChapterComplete(
                                    chapter.id,
                                    !Boolean(chapter.completedAt),
                                    chapter.title
                                  )
                                }
                              >
                                <Check size={13} aria-hidden="true" />
                                <span>{chapter.completedAt ? '已完成（点击撤销）' : '标记本小节完成'}</span>
                              </button>
                            )}

                            {nextSection && (nextSection.kind === 'chapter' || nextSection.kind === 'plan') ? (
                              <button
                                type="button"
                                className="focus-dec-btn primary"
                                onClick={() => void handleGoNextSection()}
                              >
                                <span>
                                  {nextSection.kind === 'chapter' && nextSection.isCapstone
                                    ? `本章各节学完 · 进入「${nextSection.title}」`
                                    : nextSection.isLastInUnit
                                      ? `本章学完 · 进入 ${nextSection.title}`
                                      : `进入下一小节：${nextSection.title}`}
                                </span>
                                <ArrowRight size={13} aria-hidden="true" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="focus-dec-btn primary"
                                onClick={() => {
                                  setFocusReading(false);
                                  setMobilePane('blueprint');
                                  setBpView('visual');
                                  setRightTab('problems');
                                  setFocusedProblemId(null);
                                }}
                              >
                                <span>进入右侧逐题刷题（上手 → 进阶）</span>
                                <ArrowRight size={13} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <MathMarkdown content={polDraft} />
                      {resolvedVisual.data && (resolvedVisual.data.graph?.layers?.length || 0) > 0 && (
                        <details className="overview-sources-disclosure no-print">
                          <summary>
                            <span>本节交互知识决策框架</span>
                            <span className="overview-sources-count">点击展开</span>
                          </summary>
                          <div className="overview-sources-body">
                            <ConceptGraphFigure
                              visual={resolvedVisual.data}
                              atriEnabled={configData?.config.atriEnabled !== false}
                              isAutoFallback={resolvedVisual.isFallback}
                              extracting={extractingVisual}
                              onExtractVisual={handleExtractVisual}
                              onAskAgyNode={handleAskTutorNode}
                              onCycleMastery={handleCycleGraphMastery}
                            />
                          </div>
                        </details>
                      )}
                    </>
                  )
                ) : booting || (chapters.length > 0 && (!chapter || chapter.id !== activeId)) ? (
                  // Avoid flashing the empty-section onboarding while the section is still loading.
                  <div className="chapter-loading-hint no-print" aria-live="polite">
                    <Loader2 size={14} className="spin" aria-hidden="true" />
                    <span>正在打开小节…</span>
                  </div>
                ) : (
                  <div className="chapter-onboarding no-print">
                    <div className="onboard-kicker">同济《高等数学》第八版上册 · 整章生成，一次学一节</div>
                    <h2>{chapter?.kind === 'capstone' ? '本章综合还没生成' : '本节资料还没生成'}</h2>
                    <p>
                      资料按教材整章一起生成：教研模型先写本章导读和分节安排，再逐节按教材出骨架与题目，
                      精讲模型把每节写成讲义；全部在后台排队，已生成的小节随时可以先学。
                    </p>
                    {jobItemForChapter ? (
                      <p className="onboard-next-hint">
                        {jobItemForChapter.status === 'running'
                          ? '本节正在生成，完成后这里会自动刷新。'
                          : '本节已经排队，前面的小节生成完就轮到它。'}
                      </p>
                    ) : jobs.active ? (
                      <p className="onboard-next-hint">
                        正在{jobs.active.kind === 'generate' ? '生成' : '校验'}「{jobs.active.unitTitle}」，同一时间只跑一个任务，完成后再来。
                      </p>
                    ) : null}
                    {isAdmin ? (
                      <>
                        <div className="onboard-gen-actions">
                          {currentUnit && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={Boolean(jobs.active)}
                              onClick={() => void handleGenerateUnit(currentUnit.id)}
                            >
                              <Sparkles size={15} aria-hidden="true" />
                              <span>
                                生成「{currentUnit.title.split(/\s+/)[0]}」整章资料（{unitMissingSummary || `还差 ${unitMissingCount} 项`}）
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            className={currentUnit ? 'btn' : 'btn btn-primary'}
                            disabled={!chapter || Boolean(jobs.active)}
                            onClick={() => chapter && void handleGenerateSection(chapter.id, false)}
                          >
                            <RefreshCw size={14} aria-hidden="true" />
                            <span>只生成本节</span>
                          </button>
                          {currentUnit && (
                            <button type="button" className="btn btn-ghost" onClick={() => openUnitView(currentUnit.id)}>
                              <span>查看本章总览</span>
                              <ArrowRight size={14} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {!currentUnit && (
                          <p className="onboard-foot-note">
                            这一节还没归到某一章：把标题改成教材节号（如「§4.3 分部积分法」）就会自动归章，之后可以整章生成。
                          </p>
                        )}
                        <div className="onboard-prep-row">
                          <button type="button" className="tutor-mini-btn" onClick={() => setImportOpen(true)}>
                            <Import size={13} aria-hidden="true" />
                            <span>已有资料？导入教研骨架或对话</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="onboard-foot-note">
                        这一节管理员尚未发布讲义，可先点左上角章节目录切换学习已完成的小节，或在右侧直接向陪学提问预习。
                      </p>
                    )}
                  </div>
                )
              ) : (
                <textarea
                  className="md-editor"
                  aria-label="讲义 Markdown 编辑器"
                  value={polDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPolDraft(val);
                    persistChapterField({ polished: val });
                  }}
                  placeholder="直接编辑讲义 Markdown（自动保存）…"
                  spellCheck={false}
                />
              )}

              {polMode === 'preview' && polDraft.trim() && (
                <div className="scroll-colophon no-print" aria-hidden="true">
                  <span className="colophon-rule" />
                  <span className="colophon-motif">❖</span>
                  <span className="colophon-seal">
                    {monographStats.pointSections.length > 0 &&
                    monographStats.pointSections.every(
                      (h) => (chapter?.sectionProgress || {})[h.id] === 'solid'
                    )
                      ? '全稳'
                      : '卷终'}
                  </span>
                  <span className="colophon-motif">❖</span>
                  <span className="colophon-rule" />
                </div>
              )}
            </article>
            )}
          </main>

          {/* Subtle Tactile Resizer */}
          {!focusReading && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖拽或按左右方向键调整两栏比例，双击恢复默认"
              aria-valuenow={Math.round(splitRatio * 100)}
              aria-valuemin={40}
              aria-valuemax={72}
              tabIndex={0}
              className={`stage-resizer no-print ${isDraggingSplit ? 'active' : ''}`}
              title="拖拽调整栏宽（双击重置）"
              onMouseDown={(e) => {
                e.preventDefault();
                setIsDraggingSplit(true);
              }}
              onDoubleClick={() => setSplitRatio(0.58)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setSplitRatio((r) => Math.max(0.4, Number((r - 0.02).toFixed(2))));
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  setSplitRatio((r) => Math.min(0.72, Number((r + 0.02).toFixed(2))));
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  setSplitRatio(0.58);
                }
              }}
            >
              <span className="stage-resizer-pill" aria-hidden="true" />
              <span className="spine-fishtail" aria-hidden="true">
                <svg width="10" height="86" viewBox="0 0 10 86" fill="none">
                  <line x1="5" y1="0" x2="5" y2="20" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.45" />
                  <path d="M2 21 L8 21 L8 30 L5 26.5 L2 30 Z" fill="currentColor" fillOpacity="0.58" />
                  <circle cx="5" cy="43" r="1.6" fill="currentColor" fillOpacity="0.5" />
                  <path d="M2 65 L8 65 L8 56 L5 59.5 L2 56 Z" fill="currentColor" fillOpacity="0.58" />
                  <line x1="5" y1="66" x2="5" y2="86" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.45" />
                </svg>
              </span>
            </div>
          )}

          {/* RIGHT STAGE: Interactive Study Loop (Tutor · Drills · Weak-Spots · Graph · Sources) */}
          {(!focusReading || focusPane === 'practice') && (
            <aside
              className={`companion-card no-print ${mobilePane === 'blueprint' ? 'mobile-visible' : 'mobile-hidden'}`}
              style={
                focusPane === 'practice'
                  ? { flex: '1 1 100%' }
                  : { flex: `1 1 calc(${((1 - splitRatio) * 100).toFixed(2)}% - 8px)` }
              }
            >
              <div className="companion-tabbar">
                <div className="underline-tabs" role="tablist" aria-label="右侧学习阶段">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={bpView === 'visual' && rightTab === 'tutor'}
                    className={`u-tab ${bpView === 'visual' && rightTab === 'tutor' ? 'active' : ''}`}
                    onClick={() => {
                      setBpView('visual');
                      setRightTab('tutor');
                    }}
                  >
                    逐点学练
                    {(chapter?.tutorMessages?.length || 0) > 0 && (
                      <span className="u-count">{chapter?.tutorMessages?.length}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={bpView === 'visual' && rightTab === 'problems'}
                    className={`u-tab ${bpView === 'visual' && rightTab === 'problems' ? 'active' : ''}`}
                    onClick={() => {
                      setBpView('visual');
                      setRightTab('problems');
                    }}
                  >
                    逐题刷题 <span className="u-count">{visualCounts.mastered}/{visualCounts.totalProb}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={bpView === 'visual' && rightTab === 'pitfalls'}
                    className={`u-tab ${bpView === 'visual' && rightTab === 'pitfalls' ? 'active' : ''}`}
                    onClick={() => {
                      setBpView('visual');
                      setRightTab('pitfalls');
                    }}
                  >
                    薄弱自查 <span className="u-count">{visualCounts.checkedPit}/{visualCounts.totalPit}</span>
                  </button>
                </div>

                {isAdmin && (
                  <div className="companion-mini-tools">
                    {bpHistory.length > 0 && (
                      <select
                        className="header-select"
                        aria-label="恢复骨架历史快照"
                        value=""
                        title="恢复骨架历史快照"
                        onChange={(e) => handleRestoreHistory(e.target.value, 'blueprint')}
                      >
                        <option value="">快照 ({bpHistory.length})</option>
                        {bpHistory.map((h) => (
                          <option key={h} value={h}>
                            {h.slice(0, 19).replace('T', ' ')}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      className={`mini-text-btn ${bpView !== 'visual' ? 'active' : ''}`}
                      title={bpView === 'visual' ? '查看或编辑原文骨架' : '返回互动学习视图'}
                      onClick={() =>
                        setBpView((v) => (v === 'visual' ? 'raw' : v === 'raw' ? 'edit' : 'visual'))
                      }
                    >
                      {bpView === 'visual' ? '骨架' : bpView === 'raw' ? '编辑' : '返回'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn-tiny"
                      aria-label="复制骨架 Markdown"
                      title="复制骨架 Markdown"
                      onClick={() => copyText(bpDraft, 'bp')}
                    >
                      {copiedPane === 'bp' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    </button>
                  </div>
                )}
              </div>

              <div className={`companion-scroll ${bpView === 'visual' && rightTab === 'tutor' ? 'is-tutor-pane' : ''}`}>
                {bpView === 'visual' && rightTab === 'tutor' ? (
                  <TutorChatPanel
                    chapterId={chapter?.id || null}
                    messages={chapter?.tutorMessages || []}
                    hasSession={Boolean(chapter?.tutorMessages?.length)}
                    resumeNote={chapter?.resumeNote || ''}
                    running={tutorRunning}
                    statusText={tutorStatus}
                    streamingText={tutorStreaming}
                    pendingQuote={pendingQuote}
                    onClearQuote={() => setPendingQuote('')}
                    activeProblem={activeProblem}
                    onSelectProblem={setActiveProblem}
                    sectionRole={activeSection?.role}
                    sectionLabel={activeSection?.role === 'point' ? activeSection.label : undefined}
                    sectionShortLabel={activeSection?.shortLabel}
                    hasLecture={Boolean(polDraft.trim())}
                    sectionProblems={
                      activeSection?.role === 'point'
                        ? sectionProblemMap[activeSection.id] || []
                        : resolvedVisual.data?.problems || []
                    }
                    allProblems={resolvedVisual.data?.problems || []}
                    onOpenProblemInDrill={(prob) => {
                      const targetStage: DrillStageFilter =
                        prob.status === 'stuck' || prob.tier === 'extra'
                          ? 'review'
                          : prob.tier === 'warmup' || prob.tier === 'independent'
                            ? 'warmup'
                            : 'challenge';
                      jumpToDrill(targetStage, { problemId: prob.id });
                    }}
                    externalCapturedImage={tutorCapturedImg}
                    onOpenCamera={(prob) => setCameraTarget({ mode: 'tutor', problem: prob })}
                    onSend={handleSendTutor}
                    onStop={stopTutor}
                    onClearChat={handleClearTutor}
                    onSaveToPitfall={(title, checkAction, cat) => handleAddPitfall(title, checkAction, cat || 'mistake')}
                    onIntegrateToManuscript={isAdmin ? handleIntegrateToManuscript : undefined}
                    onFocusTrigger={tutorFocusTick}
                    atriEnabled={configData?.config.atriEnabled !== false}
                    atriStickerStyle={(configData?.config.atriStickerStyle as AtriStickerStyle) || 'mixed'}
                    tutorModel={configData?.config.agyTutorModel || configData?.config.agyModel || ''}
                    agyModel={configData?.config.agyModel || ''}
                    codexModel={configData?.config.codexModel || ''}
                    codexApiProtocol={configData?.config.codexApiProtocol}
                    codexEffort={configData?.config.codexEffort || 'medium'}
                    agyModels={configData?.models.antigravity || []}
                    codexModels={configData?.models.codex || []}
                    onSelectModel={isAdmin ? handleSelectModel : undefined}
                    onRefreshModels={isAdmin ? handleRefreshModels : undefined}
                    onCycleStickerStyle={isAdmin ? handleCycleStickerStyle : undefined}
                    onOpenAtriSettings={
                      isAdmin
                        ? () => {
                            setStyleModalTab('atri');
                            setStyleOpen(true);
                          }
                        : undefined
                    }
                  />
                ) : bpView === 'visual' ? (
                  <BlueprintVisualPanel
                    chapterId={chapter?.id || null}
                    visual={resolvedVisual.data}
                    sectionTab={rightTab as BlueprintSectionTab}
                    tutorMessages={chapter?.tutorMessages || []}
                    tutorRunning={tutorRunning}
                    streamingProblemId={streamingProblemId}
                    tutorStatus={tutorStatus}
                    tutorStreaming={tutorStreaming}
                    focusedProblemId={focusedProblemId}
                    onFocusProblemIdChange={setFocusedProblemId}
                    atriEnabled={configData?.config.atriEnabled !== false}
                    generatingExtra={generatingExtra}
                    onGenerateExtraDrill={handleGenerateExtraDrill}
                    externalStageRequest={drillStageReq}
                    externalCapturedImage={inlineCapturedImg}
                    onOpenCamera={(prob, timedActive) =>
                      setCameraTarget({ mode: 'inline', problem: prob, timedActive })
                    }
                    onGradeProblem={handleGradeProblem}
                    onAskTutorProblem={handleAskTutorProblem}
                    onSendInlineTutor={({ message, problem, images, suppressStickers }) =>
                      handleSendTutor({ message, problem, images, suppressStickers })
                    }
                    onStopTutor={stopTutor}
                    onJumpToKnowledge={handleJumpToKnowledge}
                    onStudyChange={handleStudyChange}
                    onOpenCommand={() => openCommand()}
                  />
                ) : bpView === 'raw' ? (
                  <div className="raw-blueprint-wrap">
                    <MathMarkdown
                      content={bpDraft.replace(
                        /```(?:workbench-blueprint|blueprint-json)\s*\r?\n[\s\S]*?```/gi,
                        ''
                      )}
                      emptyText="暂无骨架。在本章总览点「生成本章资料」，或按 Ctrl+K 生成本节。"
                    />
                  </div>
                ) : (
                  <div className="raw-blueprint-wrap">
                    <textarea
                      className="md-editor"
                      aria-label="骨架 Markdown 编辑器"
                      value={bpDraft}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBpDraft(val);
                        persistChapterField({ blueprint: val });
                      }}
                      placeholder="编辑骨架 Markdown（支持末尾附带 workbench-blueprint JSON 块）…"
                      spellCheck={false}
                    />
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* Left Manuscript Selection Floating Action Bar */}
      {selectionBar && (
        <div
          className="selection-popover no-print"
          role="toolbar"
          aria-label="所选原文快捷操作"
          style={{ left: `${selectionBar.x}px`, top: `${selectionBar.y}px` }}
        >
          <button
            type="button"
            className="sel-action-btn"
            onClick={() => {
              const txt = selectionBar.text;
              setSelectionBar(null);
              window.getSelection()?.removeAllRanges();
              setFocusReading(false);
              setMobilePane('blueprint');
              setBpView('visual');
              setRightTab('tutor');
              setPendingQuote(txt);
              setTutorFocusTick((n) => n + 1);
            }}
          >
            <MessageSquareQuote size={13} aria-hidden="true" />
            <span>引用追问</span>
          </button>
          <span className="sel-divider" aria-hidden="true" />
          <button
            type="button"
            className="sel-action-btn"
            onClick={() => {
              const txt = selectionBar.text;
              setSelectionBar(null);
              window.getSelection()?.removeAllRanges();
              void handleAddPitfall(txt, '隔天混练前遮住推导重回忆一次。', 'memorize');
            }}
          >
            <BookmarkPlus size={13} aria-hidden="true" />
            <span>记作不熟</span>
          </button>
          <span className="sel-divider" aria-hidden="true" />
          <button
            type="button"
            className="sel-action-btn"
            onClick={() => {
              const txt = selectionBar.text;
              setSelectionBar(null);
              window.getSelection()?.removeAllRanges();
              void handleAddPitfall(txt, '已确认可独立现场推导，无需死背。', 'derived');
            }}
          >
            <CheckCircle2 size={13} aria-hidden="true" />
            <span>我会现场推</span>
          </button>
        </div>
      )}

      {/* Serene Floating Live Status Pill (only appears while editing lecture) */}
      {agyRunning && (
        <div className="floating-status-pill no-print" role="status" aria-live="polite">
          <Loader2 size={14} className="spin" aria-hidden="true" />
          <span>{agyStatus}</span>
          <button type="button" className="status-stop-btn" onClick={stopAntigravity}>
            <Square size={10} aria-hidden="true" /> 停止
          </button>
        </div>
      )}

      {/* Centered Command Palette Modal */}
      <CommandPaletteModal
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        hasChapter={Boolean(chapter)}
        chapterTitle={chapter?.title || ''}
        unitTitle={targetUnit?.title || null}
        hasPolished={Boolean(polDraft.trim())}
        unitMissingCount={unitMissingCount}
        unitMissingSummary={unitMissingSummary}
        job={jobs.active}
        onGenerateUnit={() => targetUnit && void handleGenerateUnit(targetUnit.id)}
        onRegenerateSection={() => chapter && void handleGenerateSection(chapter.id, true)}
        onVerifySection={() => chapter && void handleVerifySection(chapter.id)}
        onVerifyUnit={() => targetUnit && void handleVerifyUnit(targetUnit.id)}
        onCancelJob={() => void handleCancelJob()}
        agyPrompt={agyPrompt}
        setAgyPrompt={setAgyPrompt}
        agyRunning={agyRunning}
        onRunAgy={runAntigravity}
      />
      {/* Modals */}
      <ImportModal
        open={importOpen}
        onClose={closeImport}
        onImport={handleImportCodex}
        onImportBlueprint={handleImportBlueprint}
      />

      <StyleGuideModal
        open={styleOpen && isAdmin}
        initialTab={styleModalTab}
        onClose={() => setStyleOpen(false)}
        configData={configData}
        profiles={authSession?.profiles || []}
        onConfigSaved={async () => {
          await loadConfig();
          const fresh = await api.getAuthSession().catch(() => null);
          if (fresh) setAuthSession(fresh);
        }}
      />

      <AuthGateModal
        open={authGateBlocking || profileModalOpen}
        blocking={authGateBlocking}
        session={authSession}
        onSessionUpdated={handleSessionUpdated}
        onClose={() => setProfileModalOpen(false)}
      />

      <FilePreviewModal
        node={previewNode}
        attached={Boolean(previewNode && chapter?.attachments.includes(previewNode.path))}
        onToggleAttach={handleToggleAttachment}
        onClose={() => setPreviewNode(null)}
      />

      <CameraCaptureModal
        open={Boolean(cameraTarget)}
        atriEnabled={configData?.config.atriEnabled !== false}
        onClose={() => setCameraTarget(null)}
        onAttach={handleCameraAttach}
      />

      <TodayPanel
        open={todayOpen}
        onClose={() => setTodayOpen(false)}
        activeChapterId={activeId}
        onOpenChapter={(id) => {
          setTodayOpen(false);
          if (id !== activeIdRef.current) void handleSelectChapter(id);
        }}
        onOpenPlanSection={(unitId, key) => {
          setTodayOpen(false);
          void handleOpenPlanSection(unitId, key);
        }}
        onChapterUpdated={(updated) => {
          if (updated.id === activeIdRef.current) setChapter(updated);
          void loadLearningPath();
        }}
        onOpenExam={() => {
          setTodayOpen(false);
          setExamOpen(true);
        }}
      />

      <ExamMockModal
        open={examOpen}
        onClose={() => setExamOpen(false)}
        onChapterUpdated={(updated) => {
          if (updated.id === activeIdRef.current) setChapter(updated);
        }}
      />

      <EngineErrorBanner
        error={engineError}
        onRetry={() => {
          const retry = engineRetryRef.current;
          setEngineError(null);
          retry?.();
        }}
        onSwitchModel={
          isAdmin
            ? () => {
                setEngineError(null);
                setStyleModalTab('engine');
                setStyleOpen(true);
              }
            : undefined
        }
        onDismiss={() => setEngineError(null)}
      />

      {toast && (
        <div className="toast no-print" role="status" aria-live="polite">
          <Check size={14} aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
