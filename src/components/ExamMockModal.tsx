import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ClipboardList, Flag, Timer, X } from 'lucide-react';
import { api } from '../api';
import type { ChapterDetail, ExamPoolItem, ExamResult } from '../types';
import { MathMarkdown } from './MathMarkdown';

interface ExamMockModalProps {
  open: boolean;
  onClose: () => void;
  onChapterUpdated: (chapter: ChapterDetail) => void;
}

type Phase = 'setup' | 'doing' | 'grading' | 'result';
type Grade = 'full' | 'half' | 'zero';

const COUNT_OPTIONS = [6, 8, 10, 12];
const DURATION_OPTIONS = [60, 90, 120];
// Exam-style problems first, then the rest.
const TIER_WEIGHT: Record<string, number> = { exam_hold: 3, challenge: 2, spaced: 2, extra: 1.5, warmup: 1, independent: 1 };

function shuffle<T>(list: T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Spread picks across chapters (round-robin) and prefer exam-style tiers inside each chapter. */
function samplePaper(pool: ExamPoolItem[], count: number): ExamPoolItem[] {
  const byChapter = new Map<string, ExamPoolItem[]>();
  for (const item of shuffle(pool)) {
    const list = byChapter.get(item.chapterId) || [];
    list.push(item);
    byChapter.set(item.chapterId, list);
  }
  const lanes = [...byChapter.values()].map((list) =>
    list
      .map((item) => ({ item, key: Math.random() * (TIER_WEIGHT[item.problem.tier] || 1) }))
      .sort((a, b) => b.key - a.key)
      .map((x) => x.item)
  );
  const picked: ExamPoolItem[] = [];
  while (picked.length < count && lanes.some((l) => l.length)) {
    for (const lane of shuffle(lanes)) {
      const next = lane.shift();
      if (next) picked.push(next);
      if (picked.length >= count) break;
    }
  }
  return picked;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return (h ? `${h}:` : '') + `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const ExamMockModal: React.FC<ExamMockModalProps> = ({ open, onClose, onChapterUpdated }) => {
  const [phase, setPhase] = useState<Phase>('setup');
  const [pool, setPool] = useState<ExamPoolItem[]>([]);
  const [history, setHistory] = useState<ExamResult[]>([]);
  const [error, setError] = useState('');
  const [count, setCount] = useState(8);
  const [duration, setDuration] = useState(120);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [paper, setPaper] = useState<ExamPoolItem[]>([]);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [usedMinutes, setUsedMinutes] = useState(0);
  const [grades, setGrades] = useState<Record<number, Grade>>({});
  const [sendToReview, setSendToReview] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ExamResult | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const inProgress = phase === 'doing' || phase === 'grading';

  const requestClose = useCallback(() => {
    if (inProgress && !window.confirm('模拟卷还没交卷/保存，确定退出吗？本次作答不会保存。')) return;
    onClose();
  }, [inProgress, onClose]);

  useEffect(() => {
    if (!open) return;
    setPhase('setup');
    setResult(null);
    setError('');
    api
      .getExamPool()
      .then((data) => {
        setPool(data.pool);
        setHistory(data.results);
      })
      .catch((err) => setError(err instanceof Error ? err.message : '读取题池失败'));
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, requestClose]);

  const chapters = useMemo(() => {
    const map = new Map<string, { id: string; title: string; n: number }>();
    for (const item of pool) {
      const entry = map.get(item.chapterId) || { id: item.chapterId, title: item.chapterTitle, n: 0 };
      entry.n += 1;
      map.set(item.chapterId, entry);
    }
    return [...map.values()];
  }, [pool]);

  const available = pool.filter((item) => !excluded.has(item.chapterId));
  const remaining = duration * 60 - (now - startedAt) / 1000;

  const submit = useCallback(() => {
    setUsedMinutes(Math.round((Date.now() - startedAt) / 60000));
    setPhase('grading');
  }, [startedAt]);

  useEffect(() => {
    if (phase !== 'doing') return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase === 'doing' && remaining <= 0) submit();
  }, [phase, remaining, submit]);

  if (!open) return null;

  const start = () => {
    const picked = samplePaper(available, count);
    if (picked.length === 0) return;
    setPaper(picked);
    setGrades({});
    setStartedAt(Date.now());
    setNow(Date.now());
    setPhase('doing');
  };

  const points = paper.length ? 100 / paper.length : 0;
  const earnedOf = (g?: Grade) => (g === 'full' ? points : g === 'half' ? points / 2 : 0);
  const allGraded = paper.length > 0 && paper.every((_, i) => grades[i]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const items = paper.map((item, i) => ({
        chapterId: item.chapterId,
        chapterTitle: item.chapterTitle,
        problemId: item.problem.id,
        label: item.problem.label,
        points,
        earned: earnedOf(grades[i]),
      }));
      const score = items.reduce((sum, it) => sum + it.earned, 0);
      const res = await api.saveExamResult({ score, durationMinutes: duration, usedMinutes, items });
      if (sendToReview) {
        for (const [i, item] of paper.entries()) {
          if (grades[i] === 'full') continue;
          try {
            const updated = await api.saveStudyProgress(item.chapterId, {
              type: 'review-problem',
              problemId: item.problem.id,
              statement: item.problem.statement,
            });
            onChapterUpdated(updated.chapter);
          } catch {
            // The problem may have been edited since the pool was loaded; the score is still saved.
          }
        }
      }
      setResult(res.result);
      setHistory((h) => [res.result, ...h]);
      setPhase('result');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存成绩失败');
    } finally {
      setSaving(false);
    }
  };

  const lossByChapter = result
    ? Object.values(
        result.items.reduce<Record<string, { title: string; lost: number; total: number }>>((acc, it) => {
          const entry = acc[it.chapterId] || { title: it.chapterTitle, lost: 0, total: 0 };
          entry.lost += it.points - it.earned;
          entry.total += it.points;
          acc[it.chapterId] = entry;
          return acc;
        }, {})
      ).sort((a, b) => b.lost - a.lost)
    : [];

  return (
    <div className="modal-backdrop" onClick={requestClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-title"
        tabIndex={-1}
        className="modal-card modal-xl exam-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="exam-title">整卷模拟</h3>
            <span className="modal-sub">
              {phase === 'setup' && `题池 ${pool.length} 题 · 来自 ${chapters.length} 章`}
              {phase === 'doing' && `${paper.length} 题 · 每题 ${points.toFixed(1)} 分 · 草稿纸作答，做完再交卷`}
              {phase === 'grading' && `用时 ${usedMinutes} 分钟 · 对照关键步给自己判分`}
              {phase === 'result' && result && `已保存 · ${new Date(result.finishedAt).toLocaleString()}`}
            </span>
          </div>
          <div className="btn-row">
            {phase === 'doing' && (
              <>
                <span className={`exam-clock ${remaining < 600 ? 'is-low' : ''}`}>
                  <Timer size={14} aria-hidden="true" /> {formatClock(remaining)}
                </span>
                <button type="button" className="btn btn-sm btn-primary" onClick={submit}>
                  <Flag size={13} aria-hidden="true" /> 交卷
                </button>
              </>
            )}
            <button type="button" className="icon-btn" aria-label="关闭整卷模拟" onClick={requestClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="modal-body exam-body">
          {error && <div className="error-banner">{error}</div>}

          {phase === 'setup' && (
            <div className="exam-setup">
              <div className="exam-field">
                <span className="exam-field-label">题量</span>
                <div className="lh-segmented">
                  {COUNT_OPTIONS.map((n) => (
                    <button key={n} type="button" className={count === n ? 'active' : ''} onClick={() => setCount(n)}>
                      {n} 题
                    </button>
                  ))}
                </div>
              </div>
              <div className="exam-field">
                <span className="exam-field-label">时长</span>
                <div className="lh-segmented">
                  {DURATION_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={duration === n ? 'active' : ''}
                      onClick={() => setDuration(n)}
                    >
                      {n} 分钟
                    </button>
                  ))}
                </div>
              </div>
              <div className="exam-field">
                <span className="exam-field-label">范围</span>
                <div className="exam-chapters">
                  {chapters.map((c) => (
                    <label key={c.id} className="exam-chapter">
                      <input
                        type="checkbox"
                        checked={!excluded.has(c.id)}
                        onChange={(e) =>
                          setExcluded((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.delete(c.id);
                            else next.add(c.id);
                            return next;
                          })
                        }
                      />
                      <span>{c.title}</span>
                      <em>{c.n} 题</em>
                    </label>
                  ))}
                  {chapters.length === 0 && <div className="center-muted">题池为空：先在章节里生成题单。</div>}
                </div>
              </div>
              <p className="exam-note">
                优先抽「估分保留 / 进阶」题，并在各章之间轮流抽。交卷后对照关键步自己判分，没拿满分的题可以自动送进复盘。
              </p>
              <div className="exam-start-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={available.length === 0}
                  onClick={start}
                >
                  <ClipboardList size={14} aria-hidden="true" /> 开始（{Math.min(count, available.length)} 题 · {duration} 分钟）
                </button>
              </div>

              {history.length > 0 && (
                <div className="exam-history">
                  <h4 className="today-h">最近成绩</h4>
                  <ul>
                    {history.slice(0, 6).map((h) => (
                      <li key={h.id}>
                        <span>{new Date(h.finishedAt).toLocaleDateString()}</span>
                        <b>{h.score}</b>
                        <em>
                          {h.items.length} 题 · 用时 {h.usedMinutes}/{h.durationMinutes} 分钟
                        </em>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {(phase === 'doing' || phase === 'grading') && (
            <ol className="exam-paper">
              {paper.map((item, i) => (
                <li key={item.chapterId + item.problem.id} className="exam-q">
                  <div className="exam-q-head">
                    <span className="exam-q-no">{i + 1}</span>
                    <span className="exam-q-pts">（{points.toFixed(1)} 分）</span>
                    {phase === 'grading' && <span className="review-chip">{item.chapterTitle}</span>}
                  </div>
                  <MathMarkdown content={item.problem.statement} />
                  {phase === 'grading' && (
                    <>
                      <div className="review-reveal">
                        <div className="review-reveal-cap">关键步与答案</div>
                        <MathMarkdown content={item.problem.keySteps || item.problem.hint || '没有存关键步，请对照讲义判分。'} />
                      </div>
                      <div className="exam-grade" role="radiogroup" aria-label={`第 ${i + 1} 题得分`}>
                        {(
                          [
                            ['full', '满分'],
                            ['half', '一半'],
                            ['zero', '0 分'],
                          ] as const
                        ).map(([g, label]) => (
                          <button
                            key={g}
                            type="button"
                            role="radio"
                            aria-checked={grades[i] === g}
                            className={`exam-grade-btn is-${g} ${grades[i] === g ? 'active' : ''}`}
                            onClick={() => setGrades((prev) => ({ ...prev, [i]: g }))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ol>
          )}

          {phase === 'grading' && (
            <div className="exam-footer">
              <label className="exam-chapter">
                <input type="checkbox" checked={sendToReview} onChange={(e) => setSendToReview(e.target.checked)} />
                <span>没拿满分的题送进复盘（明天到期）</span>
              </label>
              <button type="button" className="btn btn-primary" disabled={!allGraded || saving} onClick={() => void save()}>
                <Check size={14} aria-hidden="true" /> {allGraded ? '保存成绩' : `还有 ${paper.length - Object.keys(grades).length} 题没判分`}
              </button>
            </div>
          )}

          {phase === 'result' && result && (
            <div className="exam-result">
              <div className="exam-score">
                <span className="exam-score-num">{result.score}</span>
                <span className="exam-score-unit">分</span>
                <span className="exam-score-sub">
                  用时 {result.usedMinutes} / {result.durationMinutes} 分钟
                </span>
              </div>
              <h4 className="today-h">失分分布</h4>
              {lossByChapter.every((c) => c.lost < 0.05) ? (
                <p className="exam-note">全部满分。</p>
              ) : (
                <ul className="exam-loss">
                  {lossByChapter.map((c) => (
                    <li key={c.title}>
                      <span className="today-chapter-title">{c.title}</span>
                      <span className="today-bar is-loss" aria-hidden="true">
                        <span style={{ width: `${c.total ? (c.lost / c.total) * 100 : 0}%` }} />
                      </span>
                      <span className="today-chapter-meta">
                        丢 {c.lost.toFixed(1)} / {c.total.toFixed(1)} 分
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="exam-start-row">
                <button type="button" className="btn" onClick={() => setPhase('setup')}>
                  再来一套
                </button>
                <button type="button" className="btn btn-primary" onClick={onClose}>
                  完成
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
