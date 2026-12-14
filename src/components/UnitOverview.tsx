import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  Check,
  CircleDashed,
  Edit3,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import { MathMarkdown } from './MathMarkdown';
import type {
  ActiveJob,
  FinishedJob,
  LearningPathChapterItem,
  LearningPathSection,
  LearningPathUnit,
} from '../types';

interface UnitOverviewProps {
  unit: LearningPathUnit;
  job: ActiveJob | null;
  lastJob: FinishedJob | null;
  activeChapterId: string | null;
  capstoneEnabled: boolean;
  readOnly?: boolean;
  onOpenSection: (chapterId: string) => void;
  onOpenPlan: (unitId: string, key: string) => void;
  onGenerate: (force?: boolean) => void;
  onVerify: () => void;
  onCancelJob: () => void;
  onSaveOverviewNote?: (note: string) => Promise<void>;
}

type NodeState = 'empty' | 'queued' | 'generating' | 'ready' | 'verified' | 'error' | 'done';

function nodeState(item: LearningPathSection, job: ActiveJob | null): NodeState {
  if (item.type === 'plan') return 'empty';
  const jobItem = job?.items.find((it) => it.chapterId === item.chapterId);
  if (jobItem?.status === 'running') return 'generating';
  if (item.gen?.state === 'running') return 'generating';
  if (item.gen?.state === 'queued' || jobItem?.status === 'pending') return 'queued';
  if (item.gen?.state === 'error' || item.verify?.state === 'error') return 'error';
  if (item.completedAt) return 'done';
  if (!item.hasPolished) return 'empty';
  if (item.verify?.state === 'done') return 'verified';
  return 'ready';
}

const STATE_LABEL: Record<NodeState, string> = {
  empty: '未生成',
  queued: '排队中',
  generating: '生成中',
  ready: '已生成',
  verified: '已校验',
  error: '出错',
  done: '已学完',
};

function stepLabel(item: LearningPathChapterItem, job: ActiveJob | null): string {
  const jobItem = job?.items.find((it) => it.chapterId === item.chapterId);
  const step = jobItem?.step || item.gen?.step;
  if (step === 'blueprint') return 'Codex 出骨架';
  if (step === 'lecture') return 'Antigravity 写讲义';
  if (step === 'verify') return 'Codex 校验';
  return '';
}

function NodeIcon({ state }: { state: NodeState }) {
  if (state === 'generating') return <Loader2 size={14} className="spin" aria-hidden="true" />;
  if (state === 'done') return <Check size={14} strokeWidth={2.6} aria-hidden="true" />;
  if (state === 'verified') return <ShieldCheck size={14} aria-hidden="true" />;
  if (state === 'error') return <AlertTriangle size={14} aria-hidden="true" />;
  if (state === 'ready') return <BookOpenCheck size={14} aria-hidden="true" />;
  return <CircleDashed size={14} aria-hidden="true" />;
}

export const UnitOverview: React.FC<UnitOverviewProps> = ({
  unit,
  job,
  lastJob,
  activeChapterId,
  capstoneEnabled,
  readOnly = false,
  onOpenSection,
  onOpenPlan,
  onGenerate,
  onVerify,
  onCancelJob,
  onSaveOverviewNote,
}) => {
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(unit.overviewNote || '');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setEditingNote(false);
    setNoteDraft(unit.overviewNote || '');
  }, [unit.id, unit.overviewNote]);

  const chapterItems = unit.sections.filter((s): s is LearningPathChapterItem => s.type === 'chapter');
  const total = unit.plannedCount;
  const generated = unit.generatedCount;
  const missingSections = Math.max(0, total - generated);
  const missingCapstone = Boolean(capstoneEnabled && !unit.capstone?.hasPolished);
  const missing = missingSections + (missingCapstone ? 1 : 0);
  const generateBtnLabel =
    generated === 0
      ? `一键生成本章资料（${total} 节${capstoneEnabled ? ' + 本章综合' : ''}）`
      : missingSections > 0 && missingCapstone
        ? `继续生成剩下的 ${missingSections} 节 + 本章综合`
        : missingSections > 0
          ? `继续生成剩下的 ${missingSections} 节`
          : '生成「本章综合」';
  const jobHere = Boolean(job && job.unitId === unit.id);
  const jobElsewhere = Boolean(job && job.unitId !== unit.id);
  const busy = Boolean(job);
  const lastHere = !job && lastJob && lastJob.unitId === unit.id ? lastJob : null;

  const startHere =
    chapterItems.find((c) => !c.elective && c.hasPolished && !c.completedAt) ||
    (unit.capstone && unit.capstone.hasPolished && !unit.capstone.completedAt ? unit.capstone : null);

  const jobDone = job ? job.items.filter((it) => it.status === 'done' || it.status === 'skipped').length : 0;
  const jobTotal = job ? job.items.length : 0;

  const renderNode = (item: LearningPathSection, idx: number, isCapstone = false) => {
    const state = nodeState(item, jobHere ? job : null);
    const isCurrent = item.type === 'chapter' && item.chapterId === activeChapterId;
    const key = item.type === 'chapter' ? item.chapterId : `${item.unitId}:${item.sectionKey}`;
    const step = item.type === 'chapter' && state === 'generating' ? stepLabel(item, job) : '';
    const meta =
      item.type === 'chapter' && item.problemTotal > 0
        ? `题目 ${item.problemMastered}/${item.problemTotal}${item.problemStuck > 0 ? ` · 不稳 ${item.problemStuck}` : ''}`
        : '';
    const verifyNote =
      item.type === 'chapter' && item.verify?.state === 'done'
        ? item.verify.fixed
          ? `校验修正 ${item.verify.fixed} 处`
          : '校验通过'
        : '';
    return (
      <li key={key}>
        <button
          type="button"
          className={`unit-ov-node is-${state} ${state === 'done' ? 'is-done' : ''} ${
            state === 'generating' ? 'is-generating' : ''
          } ${state === 'error' ? 'is-error' : ''} ${isCurrent ? 'is-current' : ''} ${isCapstone ? 'is-capstone' : ''}`}
          disabled={readOnly && item.type === 'plan'}
          onClick={() => {
            if (item.type === 'chapter') onOpenSection(item.chapterId);
            else if (!readOnly) onOpenPlan(item.unitId, item.sectionKey);
          }}
        >
          <span className="unit-ov-node-index" aria-hidden="true">
            {isCapstone ? '综' : idx + 1}
          </span>
          <span className="unit-ov-node-body">
            <span className="unit-ov-node-title">{item.title}</span>
            <span className="unit-ov-node-meta">
              <span className={`unit-ov-chip is-${state}`}>
                <NodeIcon state={state} />
                {step || STATE_LABEL[state]}
              </span>
              {meta && <span>{meta}</span>}
              {verifyNote && <span>{verifyNote}</span>}
            </span>
          </span>
          <ArrowRight size={14} className="unit-ov-node-go" aria-hidden="true" />
        </button>
      </li>
    );
  };

  return (
    <section className="unit-overview" aria-label={`${unit.title} 本章总览`}>
      <header className="unit-ov-head">
        <div className="unit-ov-kicker">同济《高等数学》第八版 · 上册</div>
        <h2>{unit.title}</h2>
        <p className="unit-ov-stats">
          共 {total} 节 · 资料已生成 {generated} 节 · 已校验 {unit.verifiedCount} 节 · 已学完 {unit.completedCount} 节
        </p>
      </header>

      <div className="unit-ov-actions">
        {!readOnly && (
          <>
            {missing > 0 ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onGenerate(false)}>
                <Sparkles size={15} aria-hidden="true" />
                <span>{generateBtnLabel}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`重新生成「${unit.title}」全部小节的讲义和题目？\n旧版本会存进历史快照，学习进度保留。`)) {
                    onGenerate(true);
                  }
                }}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>全部重新生成</span>
              </button>
            )}
            <button type="button" className="btn" disabled={busy || generated === 0} onClick={onVerify}>
              <ShieldCheck size={15} aria-hidden="true" />
              <span>校验本章</span>
            </button>
          </>
        )}
        {startHere && (
          <button type="button" className="btn btn-ghost unit-ov-start" onClick={() => onOpenSection(startHere.chapterId)}>
            <span>从「{startHere.title}」开始学</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {jobHere && job && (
        <div className="gen-job-strip is-running" role="status" aria-live="polite">
          <Loader2 size={16} className="spin" aria-hidden="true" />
          <div className="gen-job-text">
            <strong>
              {job.kind === 'generate' ? '正在生成本章资料' : '正在校验本章'}（{jobDone}/{jobTotal}）
            </strong>
            <span>{job.engineStatus || job.statusText}</span>
            <span className="gen-job-sub">
              在后台进行，每节约 5～10 分钟；已生成的小节现在就可以开始学。
            </span>
          </div>
          {!readOnly && (
            <button type="button" className="btn btn-sm" onClick={onCancelJob}>
              <Square size={12} aria-hidden="true" />
              <span>停止</span>
            </button>
          )}
        </div>
      )}
      {jobElsewhere && job && (
        <div className="gen-job-strip is-running" role="status">
          <Loader2 size={16} className="spin" aria-hidden="true" />
          <div className="gen-job-text">
            <strong>正在处理「{job.unitTitle}」</strong>
            <span>同一时间只跑一个任务，完成后再来生成本章。</span>
          </div>
        </div>
      )}
      {lastHere && lastHere.state !== 'done' && (
        <div className={`gen-job-strip ${lastHere.state === 'error' ? 'is-error' : ''}`} role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <div className="gen-job-text">
            <strong>{lastHere.state === 'cancelled' ? '上次任务已停止' : '上次任务没有全部完成'}</strong>
            <span>{lastHere.message || '再点一次会从没完成的小节继续。'}</span>
          </div>
        </div>
      )}
      {lastHere && lastHere.state === 'done' && (
        <div className="gen-job-strip is-done" role="status">
          <Check size={16} aria-hidden="true" />
          <div className="gen-job-text">
            <strong>{lastHere.kind === 'generate' ? '本章资料已生成' : '本章校验完成'}</strong>
            <span>
              {lastHere.message ||
                `完成 ${lastHere.doneCount} 节${lastHere.skippedCount ? `，跳过 ${lastHere.skippedCount} 节（已有资料）` : ''}。`}
            </span>
          </div>
        </div>
      )}

      <ol className="unit-ov-map">
        {unit.sections.map((s, idx) => renderNode(s, idx))}
        {unit.capstone && renderNode(unit.capstone, unit.sections.length, true)}
      </ol>

      <div className="unit-ov-note">
        <div className="unit-ov-note-head">
          <div className="unit-ov-note-title">本章导读与分节安排</div>
          {onSaveOverviewNote && !editingNote && (
            <button
              type="button"
              className="mini-text-btn"
              onClick={() => {
                setNoteDraft(unit.overviewNote || '');
                setEditingNote(true);
              }}
            >
              <Edit3 size={12} aria-hidden="true" />
              <span>编辑</span>
            </button>
          )}
        </div>
        {editingNote ? (
          <div>
            <textarea
              className="unit-ov-note-editor"
              aria-label="编辑本章导读"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="写下本章的整体思路、各节衔接或考试重点（支持 Markdown 和 LaTeX）…"
            />
            <div className="unit-ov-note-actions">
              <button
                type="button"
                className="btn btn-sm"
                disabled={savingNote}
                onClick={() => {
                  setEditingNote(false);
                  setNoteDraft(unit.overviewNote || '');
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={savingNote}
                onClick={async () => {
                  if (!onSaveOverviewNote) return;
                  setSavingNote(true);
                  try {
                    await onSaveOverviewNote(noteDraft);
                    setEditingNote(false);
                  } finally {
                    setSavingNote(false);
                  }
                }}
              >
                {savingNote ? '保存中…' : '保存导读'}
              </button>
            </div>
          </div>
        ) : unit.overviewNote.trim() ? (
          <MathMarkdown content={unit.overviewNote} />
        ) : (
          <p className="unit-ov-note-empty">
            生成本章资料时，Codex 会先按教材写好本章导读（这一章解决什么问题、各节怎么衔接、期末怎么考），再逐节出讲义和题目。
          </p>
        )}
      </div>
    </section>
  );
};
