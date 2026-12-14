export type AtriStickerStyle = 'mixed' | 'chibi' | 'original' | 'silent' | 'off';

export type ApiProtocol = 'responses' | 'chat-completions' | 'gemini' | 'anthropic';

export interface AppConfig {
  courseRoot: string;
  port: number;
  codexModel: string;
  codexEffort: string;
  agyModel: string;
  agyTutorModel?: string;
  agyEffort: string;
  aiTransport: 'api';
  codexApiProtocol: ApiProtocol;
  codexApiBaseUrl: string;
  codexApiKeyConfigured: boolean;
  agyApiProtocol: ApiProtocol;
  agyApiBaseUrl: string;
  agyApiKeyConfigured: boolean;
  atriEnabled?: boolean;
  atriDir?: string;
  atriUserAddress?: string;
  atriStickerStyle?: AtriStickerStyle;
  chapterCapstone?: boolean;
  ownerProfileName?: string;
  sitePasscodeConfigured?: boolean;
  adminPasscodeConfigured?: boolean;
  publicGateEnabled?: boolean;
}

export interface LearnerProfile {
  id: string;
  name: string;
  isOwner: boolean;
  createdAt?: string | null;
}

export interface AuthSessionResponse {
  authEnabled: boolean;
  authenticated: boolean;
  role: 'admin' | 'member' | null;
  profile: LearnerProfile | null;
  profiles: LearnerProfile[];
}

export interface EngineStatus {
  courseExists: boolean;
  codexReady: boolean;
  codexBaseUrl: string;
  agyReady: boolean;
  agyBaseUrl: string;
  atriPersonaReady?: boolean;
  atriStickersReady?: boolean;
  atriStickerCount?: number;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface ConfigResponse {
  config: AppConfig;
  status: EngineStatus;
  models: {
    codex: ModelOption[];
    antigravity: ModelOption[];
  };
}

export interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  kind?: 'pdf' | 'ppt' | 'md' | 'html' | 'image' | 'json' | 'other';
  size?: number;
  children?: TreeNode[];
}

export type ToneKind = 'slate' | 'teal' | 'ochre' | 'plum';
export type MasteryKind = 'solid' | 'watch' | 'new';
export type ProblemTier = 'demo' | 'warmup' | 'independent' | 'challenge' | 'spaced' | 'exam_hold' | 'extra';
export type ProblemStatus = 'todo' | 'stuck' | 'mastered' | 'skipped';
export type SectionProgressStatus = 'todo' | 'learning' | 'solid';
export type PitfallCategory = 'mistake' | 'memorize' | 'derived';

export type StudyProgressChange =
  | { type: 'problem-status'; problemId: string; statement: string; status: ProblemStatus }
  | { type: 'review-problem'; problemId: string; statement: string }
  | { type: 'review-result'; problemId: string; statement: string; correct: boolean }
  | { type: 'node-mastery'; nodeId: string; mastery: MasteryKind }
  | { type: 'add-pitfall'; title: string; checkAction: string; category: PitfallCategory }
  | { type: 'check-pitfall'; pitfallId: string; checked: boolean }
  | { type: 'delete-pitfall'; pitfallId: string };

export type BlueprintImportMode = 'append' | 'replace' | 'new-chapter';
export interface BlueprintImportInput {
  title: string;
  markdown: string;
  mode: BlueprintImportMode;
  chapterId?: string;
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  quote?: string;
  problemId?: string;
  problemLabel?: string;
  images?: string[];
  createdAt: string;
}

export interface VisualSource {
  category: string;
  ref: string;
  note?: string;
}

export interface VisualNode {
  id: string;
  title: string;
  formula?: string;
  cue?: string;
  mastery?: MasteryKind;
}

export interface VisualLayer {
  id: string;
  label: string;
  tone?: ToneKind;
  nodes: VisualNode[];
}

export interface VisualEdge {
  from: string;
  to: string;
  label?: string;
  style?: 'solid' | 'dashed';
}

export interface VisualProblem {
  id: string;
  label: string;
  tier: ProblemTier;
  sectionHint?: string;
  source: string;
  statement: string;
  hint?: string;
  keySteps?: string;
  checkAction?: string;
  status?: ProblemStatus;
}

export interface VisualPitfall {
  id: string;
  title: string;
  symptom: string;
  checkAction: string;
  checked?: boolean;
  category?: PitfallCategory;
}

export interface BlueprintVisual {
  sectionTitle: string;
  goalTag?: string;
  figureCaption?: string;
  sources: VisualSource[];
  graph: {
    layers: VisualLayer[];
    edges: VisualEdge[];
  };
  problems: VisualProblem[];
  pitfalls: VisualPitfall[];
}

export interface PrefetchErrorInfo {
  errorKind?: string;
  errorTitle: string;
  hint?: string;
  message: string;
}

export interface PrefetchState {
  state: 'running' | 'done' | 'error';
  step: 'scan' | 'blueprint';
  startedAt: string;
  finishedAt: string | null;
  error: PrefetchErrorInfo | null;
}

export interface EngineErrorInfo {
  errorKind?: string;
  errorTitle: string;
  hint?: string;
  message?: string;
}

/** Per-section 生成 state (written by the background chapter job). */
export interface GenState {
  state: 'queued' | 'running' | 'done' | 'error';
  step: 'blueprint' | 'lecture' | null;
  startedAt?: string | null;
  finishedAt: string | null;
  error: EngineErrorInfo | null;
}

/** Per-section 校验 state. */
export interface VerifyState {
  state: 'running' | 'done' | 'error';
  startedAt?: string | null;
  finishedAt: string | null;
  error: EngineErrorInfo | null;
  summary?: string;
  issues?: number;
  high?: number;
  mid?: number;
  low?: number;
  fixed?: number;
  unapplied?: number;
}

export interface JobItem {
  chapterId: string;
  title: string;
  sectionKey: string | null;
  kind: 'section' | 'capstone';
  status: 'pending' | 'running' | 'done' | 'error' | 'skipped';
  step: 'blueprint' | 'lecture' | 'verify' | null;
  error: EngineErrorInfo | null;
}

export interface ActiveJob {
  id: string;
  kind: 'generate' | 'verify';
  scope: 'unit' | 'sections';
  unitId: string | null;
  unitTitle: string;
  phase: 'queued' | 'outline' | 'sections';
  statusText: string;
  engineStatus?: string;
  startedAt: string;
  currentChapterId: string | null;
  items: JobItem[];
}

export interface FinishedJob {
  id: string;
  kind: 'generate' | 'verify';
  scope: 'unit' | 'sections';
  unitId: string | null;
  unitTitle: string;
  state: 'done' | 'error' | 'cancelled';
  message: string;
  startedAt: string;
  finishedAt: string;
  doneCount: number;
  errorCount: number;
  skippedCount: number;
  items: JobItem[];
}

export interface JobsState {
  active: ActiveJob | null;
  last: FinishedJob | null;
}

export interface ChapterSummary {
  id: string;
  title: string;
  subtitle: string;
  unitId?: string | null;
  sectionKey?: string | null;
  kind?: 'section' | 'capstone';
  completedAt?: string | null;
  lastOpenedAt?: string | null;
  prefetch?: PrefetchState | null;
  gen?: GenState | null;
  verify?: VerifyState | null;
  attachments: string[];
  resumeNote?: string;
  sectionProgress?: Record<string, SectionProgressStatus>;
  createdAt: string;
  updatedAt: string;
  hasBlueprint: boolean;
  hasPolished: boolean;
  hasVisual?: boolean;
}

export interface LearningPathChapterItem {
  type: 'chapter';
  chapterId: string;
  /** 选读小节：显示但不计入进度 */
  elective?: boolean;
  unitId: string | null;
  sectionKey: string | null;
  kind: 'section' | 'capstone';
  title: string;
  subtitle: string;
  completedAt: string | null;
  lastOpenedAt: string | null;
  updatedAt: string;
  prefetch: PrefetchState | null;
  gen: GenState | null;
  verify: VerifyState | null;
  hasBlueprint: boolean;
  hasPolished: boolean;
  hasVisual: boolean;
  attachmentsCount: number;
  problemTotal: number;
  problemMastered: number;
  problemStuck: number;
  sectionSolid: number;
  sectionLearning: number;
}

export interface LearningPathPlanItem {
  type: 'plan';
  unitId: string;
  sectionKey: string;
  planTitle: string;
  title: string;
}

export type LearningPathSection = LearningPathChapterItem | LearningPathPlanItem;

export interface LearningPathUnit {
  id: string;
  title: string;
  order: number;
  overviewNote: string;
  capstoneChapterId: string | null;
  completedCount: number;
  plannedCount: number;
  generatedCount: number;
  verifiedCount: number;
  sections: LearningPathSection[];
  capstone: LearningPathChapterItem | null;
}

export interface LearningPathResponse {
  units: LearningPathUnit[];
  unassigned: LearningPathChapterItem[];
}

export type NextSectionResult =
  | {
      kind: 'chapter';
      unitId: string;
      unitTitle: string;
      sectionKey: string | null;
      title: string;
      chapterId: string;
      prefetch: PrefetchState | null;
      isLastInUnit: boolean;
      crossesUnit: boolean;
      isCapstone?: boolean;
      currentUnitId?: string;
      currentUnitTitle?: string;
    }
  | {
      kind: 'plan';
      unitId: string;
      unitTitle: string;
      sectionKey: string;
      title: string;
      planItem: { key: string; title: string };
      isLastInUnit: boolean;
      crossesUnit: boolean;
      currentUnitId?: string;
      currentUnitTitle?: string;
    }
  | {
      kind: 'end';
      isLastInUnit: true;
      crossesUnit: false;
      currentUnitId: string;
      currentUnitTitle: string;
    }
  | {
      kind: 'none';
      isLastInUnit: false;
      crossesUnit: false;
    };

export interface ChapterDetail extends ChapterSummary {
  blueprint: string;
  polished: string;
  visual: BlueprintVisual | null;
  tutorMessages?: TutorMessage[];
  history: string[];
  verifyReport?: string;
}

export interface LocalTranscriptSummary {
  name: string;
  relPath: string;
  tag?: '教研骨架' | '对话记录';
  size: number;
  updatedAt: string;
}

export interface TranscriptTurn {
  index: number;
  role: 'user' | 'assistant';
  phase: string;
  timestamp: string;
  text: string;
}

export interface ParsedTranscript {
  id?: string;
  relPath?: string;
  title: string;
  cwd?: string;
  turns: TranscriptTurn[];
}

export interface SseEvent {
  type: 'start' | 'status' | 'delta' | 'snapshot' | 'done' | 'error';
  runId?: string;
  engine?: 'codex' | 'antigravity';
  status?: string;
  delta?: string;
  text?: string;
  cancelled?: boolean;
  chapter?: ChapterDetail;
  message?: string;
  errorKind?: string;
  errorTitle?: string;
  hint?: string;
}

export interface DueReview {
  chapterId: string;
  chapterTitle: string;
  problem: VisualProblem;
  stage: number;
  due: string;
  overdueDays: number;
  misses: number;
}

export interface ChapterOverview {
  id: string;
  title: string;
  unitId?: string | null;
  sectionKey?: string | null;
  kind?: 'section' | 'capstone';
  completedAt?: string | null;
  lastOpenedAt?: string | null;
  updatedAt: string;
  resumeNote: string;
  problemTotal: number;
  problemMastered: number;
  problemStuck: number;
  sectionSolid: number;
  sectionLearning: number;
  hasPolished: boolean;
}

export type ContinueAction =
  | {
      mode: 'continue';
      chapterId: string;
      title: string;
      sectionKey: string | null;
      resumeNote: string;
    }
  | {
      mode: 'next';
      fromTitle: string;
      fromSectionKey: string | null;
      chapterId: string;
      unitId: string;
      sectionKey: string | null;
      title: string;
    }
  | {
      mode: 'next-plan';
      fromTitle: string;
      fromSectionKey: string | null;
      unitId: string;
      sectionKey: string;
      title: string;
      planItem: { key: string; title: string };
    };

export interface StudyOverview {
  today: string;
  chapters: ChapterOverview[];
  due: DueReview[];
  upcoming: number;
  lastChapterId: string | null;
  continueAction?: ContinueAction | null;
}

export interface ExamPoolItem {
  chapterId: string;
  chapterTitle: string;
  problem: VisualProblem;
}

export interface ExamResultItem {
  chapterId: string;
  chapterTitle: string;
  problemId: string;
  label: string;
  points: number;
  earned: number;
}

export interface ExamResult {
  id: string;
  finishedAt: string;
  score: number;
  durationMinutes: number;
  usedMinutes: number;
  items: ExamResultItem[];
}
