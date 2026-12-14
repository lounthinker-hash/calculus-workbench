import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ClipboardList, Eye, RotateCcw, X } from 'lucide-react';
import { api } from '../api';
import type { ChapterDetail, DueReview, StudyOverview } from '../types';
import { MathMarkdown } from './MathMarkdown';

interface TodayPanelProps {
  open: boolean;
  onClose: () => void;
  activeChapterId: string | null;
  onOpenChapter: (id: string) => void;
  onOpenPlanSection?: (unitId: string, key: string) => void;
  onChapterUpdated: (chapter: ChapterDetail) => void;
  onOpenExam: () => void;
}

const STAGE_LABEL = ['第 1 天', '第 3 天', '第 7 天'];

export const TodayPanel: React.FC<TodayPanelProps> = ({
  open,
  onClose,
  onOpenChapter,
  onOpenPlanSection,
  onChapterUpdated,
  onOpenExam,
}) => {
  const [overview, setOverview] = useState<StudyOverview | null>(null);
  const [error, setError] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [queue, setQueue] = useState<DueReview[]>([]);
  const [reveal, setReveal] = useState<'none' | 'hint' | 'steps'>('none');
  const [saving, setSaving] = useState(false);
  const [doneCount, setDoneCount] = useState({ right: 0, wrong: 0 });
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await api.getStudyOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取今日总览失败');
    }
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setReviewing(false);
    setDoneCount({ right: 0, wrong: 0 });
    void load();
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, load]);

  const current = queue[0] || null;

  const answer = useCallback(
    async (correct: boolean) => {
      if (!current || saving) return;
      setSaving(true);
      try {
        const res = await api.saveStudyProgress(current.chapterId, {
          type: 'review-result',
          problemId: current.problem.id,
          statement: current.problem.statement,
          correct,
        });
        onChapterUpdated(res.chapter);
        setDoneCount((c) => (correct ? { ...c, right: c.right + 1 } : { ...c, wrong: c.wrong + 1 }));
        setQueue((q) => q.slice(1));
        setReveal('none');
      } catch (err) {
        setError(err instanceof Error ? err.message : '保存复盘结果失败');
      } finally {
        setSaving(false);
      }
    },
    [current, saving, onChapterUpdated]
  );

  // Review keys: 1 = 做对了, 2 = 还不稳, Space = 展开下一级提示
  useEffect(() => {
    if (!open || !reviewing || !current) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === '1') void answer(true);
      else if (e.key === '2') void answer(false);
      else if (e.key === ' ') {
        e.preventDefault();
        setReveal((r) => (r === 'none' && current.problem.hint ? 'hint' : 'steps'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, reviewing, current, answer]);

  if (!open) return null;

  const today = overview?.today || new Date().toLocaleDateString('sv-SE');
  const last = overview?.chapters.find((c) => c.id === overview.lastChapterId) || null;
  const continueAction = overview?.continueAction || null;
  const dueCount = overview?.due.length || 0;

  const shortRef = (key: string | null | undefined, fallback: string) =>
    key ? `§${key}` : fallback.slice(0, 12);

  const handleContinueClick = () => {
    if (!continueAction) {
      if (last) onOpenChapter(last.id);
      return;
    }
    if (continueAction.mode === 'continue' || continueAction.mode === 'next') {
      onOpenChapter(continueAction.chapterId);
    } else if (continueAction.mode === 'next-plan' && onOpenPlanSection) {
      onOpenPlanSection(continueAction.unitId, continueAction.sectionKey);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="today-title"
        tabIndex={-1}
        className="modal-card modal-lg today-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="today-title">{reviewing ? '到期复盘' : '今天该干什么'}</h3>
            <span className="modal-sub">
              {today}
            </span>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭今日面板" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body today-body">
          {error && <div className="error-banner">{error}</div>}
          {!overview && !error && <div className="center-muted">正在汇总各章进度…</div>}

          {overview && !reviewing && (
            <>
              <section className="today-block today-hero">
                <div className="today-steps">
                  <button
                    type="button"
                    className="today-step"
                    disabled={!last && !continueAction}
                    onClick={handleContinueClick}
                  >
                    <span className="today-step-no">1</span>
                    <span className="today-step-text">
                      {continueAction && (continueAction.mode === 'next' || continueAction.mode === 'next-plan') ? (
                        <>
                          <strong>
                            上次学完 {shortRef(continueAction.fromSectionKey, continueAction.fromTitle)} → 开始{' '}
                            {shortRef(continueAction.sectionKey, continueAction.title)}
                          </strong>
                          <span>{continueAction.title}</span>
                        </>
                      ) : (
                        <>
                          <strong>继续上次</strong>
                          <span>{continueAction?.title || last?.title || '还没有章节'}</span>
                          {(continueAction?.mode === 'continue' ? continueAction.resumeNote : last?.resumeNote) && (
                            <em>{continueAction?.mode === 'continue' ? continueAction.resumeNote : last?.resumeNote}</em>
                          )}
                        </>
                      )}
                    </span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`today-step ${dueCount > 0 ? 'is-urgent' : ''}`}
                    disabled={dueCount === 0}
                    onClick={() => {
                      setQueue(overview.due);
                      setReveal('none');
                      setReviewing(true);
                    }}
                  >
                    <span className="today-step-no">2</span>
                    <span className="today-step-text">
                      <strong>{dueCount > 0 ? `复盘 ${dueCount} 道到期题` : '今天没有到期的复盘'}</strong>
                      <span>
                        {dueCount > 0
                          ? '先把不稳的题清掉，再学新内容'
                          : overview.upcoming > 0
                            ? `还有 ${overview.upcoming} 道排在后面几天`
                            : '标记「不稳」的题会按 1 / 3 / 7 天排进来'}
                      </span>
                    </span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                  <button type="button" className="today-step" onClick={onOpenExam}>
                    <span className="today-step-no">3</span>
                    <span className="today-step-text">
                      <strong>整卷模拟</strong>
                      <span>按考试时长做一套，看失分分布</span>
                    </span>
                    <ClipboardList size={15} aria-hidden="true" />
                  </button>
                </div>
              </section>

              <section className="today-block">
                <h4 className="today-h">各章进度</h4>
                {overview.chapters.length === 0 && <div className="center-muted">还没有章节。</div>}
                <ul className="today-chapters">
                  {overview.chapters.map((c) => {
                    const pct = c.problemTotal ? Math.round((c.problemMastered / c.problemTotal) * 100) : 0;
                    return (
                      <li key={c.id}>
                        <button type="button" className="today-chapter" onClick={() => onOpenChapter(c.id)}>
                          <span className="today-chapter-title">{c.title}</span>
                          <span className="today-bar" aria-hidden="true">
                            <span style={{ width: `${pct}%` }} />
                          </span>
                          <span className="today-chapter-meta">
                            {c.problemTotal ? `${c.problemMastered}/${c.problemTotal} 题已掌握` : '暂无题单'}
                            {c.problemStuck > 0 && <b> · {c.problemStuck} 不稳</b>}
                            {!c.hasPolished && ' · 讲义未生成'}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </>
          )}

          {overview && reviewing && (
            <section className="today-review">
              {current ? (
                <>
                  <div className="review-meta">
                    <span className="review-chip">{current.chapterTitle}</span>
                    <span className="review-chip">{STAGE_LABEL[current.stage] || '复盘'}</span>
                    {current.overdueDays > 0 && <span className="review-chip is-late">逾期 {current.overdueDays} 天</span>}
                    <span className="review-left">剩 {queue.length} 题</span>
                  </div>
                  <h4 className="review-label">{current.problem.label}</h4>
                  <div className="review-statement">
                    <MathMarkdown content={current.problem.statement} />
                  </div>
                  {reveal !== 'none' && current.problem.hint && (
                    <div className="review-reveal">
                      <div className="review-reveal-cap">提示</div>
                      <MathMarkdown content={current.problem.hint} />
                    </div>
                  )}
                  {reveal === 'steps' && (
                    <div className="review-reveal">
                      <div className="review-reveal-cap">关键步与答案</div>
                      <MathMarkdown content={current.problem.keySteps || '这道题没有存关键步，请对照讲义或问陪学。'} />
                    </div>
                  )}
                  <div className="review-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setReveal((r) => (r === 'none' && current.problem.hint ? 'hint' : 'steps'))}
                      disabled={reveal === 'steps'}
                    >
                      <Eye size={13} aria-hidden="true" /> {reveal === 'none' && current.problem.hint ? '看提示' : '看关键步'}
                      <kbd>空格</kbd>
                    </button>
                    <span className="review-actions-gap" />
                    <button type="button" className="btn btn-sm" disabled={saving} onClick={() => void answer(false)}>
                      <RotateCcw size={13} aria-hidden="true" /> 还不稳 <kbd>2</kbd>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={saving}
                      onClick={() => void answer(true)}
                    >
                      <Check size={13} aria-hidden="true" /> 做对了 <kbd>1</kbd>
                    </button>
                  </div>
                  <p className="review-rule">
                    先在草稿纸上独立做完再点。做对进下一档（1→3→7 天），7 天那档也做对就算掌握；做错回到明天。
                  </p>
                </>
              ) : (
                <div className="review-finished">
                  <Check size={28} aria-hidden="true" />
                  <h4>今天的复盘清完了</h4>
                  <p>
                    做对 {doneCount.right} 题，还不稳 {doneCount.wrong} 题（明天会再出现）。
                  </p>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      setReviewing(false);
                      void load();
                    }}
                  >
                    回到今日
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
