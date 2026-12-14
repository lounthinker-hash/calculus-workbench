import React, { useEffect, useRef } from 'react';
import { CornerDownLeft, Loader2, RefreshCw, ShieldCheck, Sparkles, Square, X } from 'lucide-react';
import type { ActiveJob } from '../types';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  hasChapter: boolean;
  chapterTitle: string;
  unitTitle: string | null;
  hasPolished: boolean;
  /** Sections of the current chapter that still have no lecture (incl. capstone when enabled). */
  unitMissingCount: number;
  unitMissingSummary?: string;
  job: ActiveJob | null;
  onGenerateUnit: () => void;
  onRegenerateSection: () => void;
  onVerifySection: () => void;
  onVerifyUnit: () => void;
  onCancelJob: () => void;
  // Free-form edit of the current lecture (Antigravity, streamed into the left pane)
  agyPrompt: string;
  setAgyPrompt: (val: string) => void;
  agyRunning: boolean;
  onRunAgy: (overridePrompt?: string, overrideMode?: 'polish' | 'refine') => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  hasChapter,
  chapterTitle,
  unitTitle,
  hasPolished,
  unitMissingCount,
  unitMissingSummary,
  job,
  onGenerateUnit,
  onRegenerateSection,
  onVerifySection,
  onVerifyUnit,
  onCancelJob,
  agyPrompt,
  setAgyPrompt,
  agyRunning,
  onRunAgy,
}) => {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const busy = Boolean(job);
  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const submitEdit = () => {
    if (!hasChapter || agyRunning || !hasPolished || !agyPrompt.trim()) return;
    onRunAgy(undefined, 'refine');
    onClose();
  };

  return (
    <div className="cmd-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="生成与校验资料"
        className="cmd-dialog materials-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cmd-head">
          <div className="materials-head-title">
            <strong>资料</strong>
            <span>{unitTitle ? `${unitTitle} · ${chapterTitle}` : chapterTitle}</span>
          </div>
          <div className="cmd-head-right">
            <span className="cmd-kbd">Esc</span>
            <button type="button" className="icon-btn" aria-label="关闭资料面板" onClick={onClose}>
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {job && (
          <div className="gen-job-strip is-running materials-job" role="status" aria-live="polite">
            <Loader2 size={15} className="spin" aria-hidden="true" />
            <div className="gen-job-text">
              <strong>
                {job.kind === 'generate' ? '正在生成' : '正在校验'}「{job.unitTitle}」
                （{job.items.filter((it) => it.status === 'done' || it.status === 'skipped').length}/{job.items.length}）
              </strong>
              <span>{job.engineStatus || job.statusText}</span>
            </div>
            <button type="button" className="btn btn-sm" onClick={onCancelJob}>
              <Square size={12} aria-hidden="true" />
              <span>停止</span>
            </button>
          </div>
        )}

        <div className="materials-grid">
          <div className="materials-col">
            <div className="materials-col-label">生成 · 按同济教材</div>
            <button
              type="button"
              className="materials-action is-primary"
              disabled={!unitTitle || busy || unitMissingCount === 0}
              onClick={run(onGenerateUnit)}
            >
              <Sparkles size={16} aria-hidden="true" />
              <span className="materials-action-text">
                <strong>
                  {unitMissingCount > 0
                    ? `生成本章资料（${unitMissingSummary || `还差 ${unitMissingCount} 项`}）`
                    : '本章资料已齐全'}
                </strong>
                <span>整章一次排队：本章导读 → 每节骨架、讲义、题目 → 本章综合</span>
              </span>
            </button>
            <button
              type="button"
              className="materials-action"
              disabled={!hasChapter || busy}
              onClick={() => {
                if (!hasPolished || window.confirm(`重新生成「${chapterTitle}」？旧讲义会存进历史快照，学习进度保留。`)) {
                  onRegenerateSection();
                  onClose();
                }
              }}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span className="materials-action-text">
                <strong>{hasPolished ? '重新生成本节' : '只生成本节'}</strong>
                <span>只处理当前这一节</span>
              </span>
            </button>
          </div>

          <div className="materials-col">
            <div className="materials-col-label">校验 · 对照教材挑错</div>
            <button
              type="button"
              className="materials-action"
              disabled={!hasChapter || busy || !hasPolished}
              onClick={run(onVerifySection)}
            >
              <ShieldCheck size={16} aria-hidden="true" />
              <span className="materials-action-text">
                <strong>校验本节</strong>
                <span>核对公式、定理条件、例题与答案；能确定的错直接改好</span>
              </span>
            </button>
            <button
              type="button"
              className="materials-action"
              disabled={!unitTitle || busy}
              onClick={run(onVerifyUnit)}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span className="materials-action-text">
                <strong>校验本章</strong>
                <span>逐节校验本章所有已生成的讲义</span>
              </span>
            </button>
          </div>
        </div>

        <div className="cmd-input-wrap materials-edit">
          <div className="materials-col-label">按你的要求改讲义（可选）</div>
          <textarea
            ref={inputRef}
            rows={2}
            className="cmd-textarea"
            aria-label="输入对当前讲义的修改要求"
            value={agyPrompt}
            disabled={!hasPolished}
            onChange={(e) => setAgyPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submitEdit();
              }
            }}
            placeholder={
              hasPolished
                ? '例如：分点二的例题讲得再慢一点；补一个反例…（Ctrl+Enter 提交）'
                : '本节还没有讲义，先生成资料'
            }
          />
          <div className="cmd-input-foot">
            <span className="cmd-muted">只改当前小节，旧版本自动存快照</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!hasChapter || agyRunning || !hasPolished || !agyPrompt.trim()}
              onClick={submitEdit}
            >
              <span>修改讲义</span>
              <CornerDownLeft size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
