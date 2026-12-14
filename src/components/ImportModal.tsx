import React, { useEffect, useRef, useState } from 'react';
import { CheckSquare, FileText, Loader2, Square, X } from 'lucide-react';
import { api } from '../api';
import { MathMarkdown } from './MathMarkdown';
import type { BlueprintImportInput, BlueprintImportMode, LocalTranscriptSummary, ParsedTranscript } from '../types';
import type { BlueprintPreview } from '../utils/blueprintDocument';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportBlueprint: (payload: BlueprintImportInput) => Promise<void>;
  onImport: (payload: {
    title: string;
    markdown: string;
    mode: 'replace' | 'append' | 'new-chapter';
  }) => Promise<void>;
}

export const ImportModal: React.FC<ImportModalProps> = ({ open, onClose, onImport, onImportBlueprint }) => {
  const [sourceTab, setSourceTab] = useState<'blueprint' | 'local'>('blueprint');
  const [loadingList, setLoadingList] = useState(false);
  const [localRecords, setLocalRecords] = useState<LocalTranscriptSummary[]>([]);
  const [localBlueprints, setLocalBlueprints] = useState<LocalTranscriptSummary[]>([]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [blueprint, setBlueprint] = useState<{ markdown: string; preview: BlueprintPreview } | null>(null);
  const selectionVersion = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const [loadingTurns, setLoadingTurns] = useState(false);
  const [parsed, setParsed] = useState<ParsedTranscript | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const importingRef = useRef(importing);
  importingRef.current = importing;

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !importingRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      prevFocused?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setLoadingList(true);
    let stale = false;
    const load = async () => {
      if (sourceTab === 'blueprint') {
        const { files } = await api.listLocalBlueprints();
        if (!stale) setLocalBlueprints(files);
      } else {
        const result = await api.listLocalTranscripts();
        if (!stale) {
          setLocalRecords(result.localTranscripts.filter((file) => file.tag !== '教研骨架'));
        }
      }
    };
    load().catch((err) => { if (!stale) setError(err.message); })
      .finally(() => { if (!stale) setLoadingList(false); });
    return () => { stale = true; };
  }, [open, sourceTab]);

  if (!open) return null;

  const chooseTab = (tab: typeof sourceTab) => {
    if (tab === sourceTab || importing) return;
    selectionVersion.current += 1;
    setSourceTab(tab);
    setSelectedKey(null);
    setParsed(null);
    setBlueprint(null);
    setLoadingTurns(false);
    setError('');
  };

  const loadSelection = async (key: string, load: () => Promise<void>) => {
    const version = ++selectionVersion.current;
    setSelectedKey(key);
    setLoadingTurns(true);
    setParsed(null);
    setBlueprint(null);
    setError('');
    try {
      await load();
    } catch (err) {
      if (version === selectionVersion.current) {
        setError(err instanceof Error ? err.message : '读取 Markdown 失败');
      }
    } finally {
      if (version === selectionVersion.current) setLoadingTurns(false);
    }
  };

  const openTranscript = (key: string, read: () => Promise<ParsedTranscript>) => {
    const version = selectionVersion.current + 1;
    return loadSelection(key, async () => {
      const transcript = await read();
      if (version !== selectionVersion.current) return;
      setParsed(transcript);
      const assistantIds = transcript.turns.filter((turn) => turn.role === 'assistant').map((turn) => turn.index);
      setSelectedIndices(new Set(assistantIds.length > 0 ? assistantIds : transcript.turns.map((turn) => turn.index)));
    });
  };

  const openLocalBlueprint = (file: LocalTranscriptSummary) => {
    const version = selectionVersion.current + 1;
    return loadSelection(file.relPath, async () => {
      const payload = await api.readLocalBlueprint(file.relPath);
      if (version === selectionVersion.current) setBlueprint(payload);
    });
  };

  const openPickedBlueprint = (file: File) => {
    const version = selectionVersion.current + 1;
    return loadSelection(file.name, async () => {
      if (!/\.md$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
        throw new Error('请选择 2 MB 以内的 .md 文件');
      }
      const markdown = await file.text();
      const { preview } = await api.previewBlueprint(markdown, file.name.replace(/\.md$/i, ''));
      if (version === selectionVersion.current) setBlueprint({ markdown, preview });
    });
  };

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectPreset = (kind: 'all' | 'assistant' | 'none') => {
    if (!parsed) return;
    if (kind === 'none') {
      setSelectedIndices(new Set());
    } else if (kind === 'all') {
      setSelectedIndices(new Set(parsed.turns.map((t) => t.index)));
    } else {
      setSelectedIndices(new Set(parsed.turns.filter((t) => t.role === 'assistant').map((t) => t.index)));
    }
  };

  const buildMarkdown = () => {
    if (!parsed) return '';
    const picked = parsed.turns.filter((t) => selectedIndices.has(t.index));
    const header = `# ${parsed.title}（导入自本地记录）\n\n`;
    const body = picked
      .map((t) => {
        const label = t.role === 'user' ? '【用户需求 / 进度】' : '【教研输出】';
        return `### ${label}\n\n${t.text}`;
      })
      .join('\n\n---\n\n');
    return header + body;
  };

  const canImport = !loadingTurns && !importing && (sourceTab === 'blueprint' ? !!blueprint : !!parsed && selectedIndices.size > 0);
  const handleImport = async (mode: BlueprintImportMode) => {
    if (!canImport) return;
    setImporting(true);
    setError('');
    try {
      if (sourceTab === 'blueprint' && blueprint) {
        await onImportBlueprint({ title: blueprint.preview.title, markdown: blueprint.markdown, mode });
      } else if (parsed) {
        await onImport({
          title: parsed.title,
          markdown: buildMarkdown(),
          mode,

        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImporting(false);
    }
  };

  const visibleLocalFiles = sourceTab === 'blueprint' ? localBlueprints : localRecords;
  const close = () => { if (!importing) onClose(); };

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-modal-title"
        tabIndex={-1}
        className="modal-card modal-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="import-modal-title">导入教研骨架或对话</h3>
            <span className="modal-sub">
              选取来源，确认预览后导入工作台
            </span>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭导入窗口" onClick={close} disabled={importing}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <div className="import-layout">
          <div className="import-left">
            <div className="import-source-tabs">
              <button
                type="button"
                className={sourceTab === 'blueprint' ? 'active' : ''}
                onClick={() => chooseTab('blueprint')}
                disabled={importing}
              >
                <FileText size={14} /> 教研骨架 ({localBlueprints.length})
              </button>
              <button
                type="button"
                className={sourceTab === 'local' ? 'active' : ''}
                onClick={() => chooseTab('local')}
                disabled={importing}
              >
                <FileText size={14} /> 本地对话 ({localRecords.length})
              </button>
            </div>

            {sourceTab === 'blueprint' && (
              <div className="import-search">
                <input
                  hidden
                  ref={fileInput}
                  type="file"
                  accept=".md,text/markdown"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void openPickedBlueprint(file);
                  }}
                />
                <button type="button" className="btn btn-xs" onClick={() => fileInput.current?.click()} disabled={importing}>
                  选择电脑里的 .md
                </button>
              </div>
            )}

            <div className="import-list">
              {loadingList ? (
                <div className="center-muted">
                  <Loader2 size={16} className="spin" /> 扫描中…
                </div>
              ) : (
                visibleLocalFiles.map((f) => (
                  <button
                    key={f.relPath}
                    type="button"
                    className={`import-item ${selectedKey === f.relPath ? 'active' : ''}`}
                    disabled={importing}
                    onClick={() => sourceTab === 'blueprint'
                      ? void openLocalBlueprint(f)
                      : void openTranscript(f.relPath, async () => (await api.readLocalTranscript(f.relPath)).transcript)}
                  >
                    <div className="import-item-top">
                      <span className="import-item-title">{f.name}</span>
                      <span className="course-pill">{f.tag || '本地文件'}</span>
                    </div>
                    <div className="import-item-meta">
                      <span>{Math.round(f.size / 1024)} KB</span>
                      <span>{f.updatedAt.slice(0, 10)}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="import-right">
            {loadingTurns ? (
              <div className="center-muted">
                <Loader2 size={18} className="spin" /> 正在解析…
              </div>
            ) : sourceTab === 'blueprint' ? (
              blueprint ? (
                <>
                  <div className="import-turns-toolbar">
                    <strong>{blueprint.preview.title}</strong>
                    <span className="muted-inline">五块教研骨架</span>
                  </div>
                  <div className="import-turns-list">
                    <div className="turn-card">
                      <strong>资料坐标（{blueprint.preview.visual.sources.length}）</strong>
                      <ul>
                        {blueprint.preview.visual.sources.map((source, index) => (
                          <li key={`${source.category}-${index}`}><strong>{source.category}</strong> {source.ref}</li>
                        ))}
                      </ul>
                      {blueprint.preview.warnings.map((warning) => <p key={warning}>{warning}</p>)}
                    </div>
                    <div className="turn-card">
                      <strong>题单</strong>
                      <p>
                        示范 {blueprint.preview.visual.problems.filter((p) => p.tier === 'demo').length} 道 ·
                        当堂 {blueprint.preview.visual.problems.filter((p) => p.tier === 'warmup' || p.tier === 'independent').length} 道 ·
                        隔天/进阶 {blueprint.preview.visual.problems.filter((p) => p.tier === 'challenge' || p.tier === 'spaced').length} 道 ·
                        预留 {blueprint.preview.visual.problems.filter((p) => p.tier === 'exam_hold').length} 道
                      </p>
                    </div>
                    <div className="turn-card">
                      <strong>薄弱自查（{blueprint.preview.visual.pitfalls.length}）</strong>
                      <ul>{blueprint.preview.visual.pitfalls.map((pitfall) => <li key={pitfall.id}><MathMarkdown content={pitfall.title} /></li>)}</ul>
                    </div>
                  </div>
                </>
              ) : <div className="center-muted">选择五块教研骨架，核对资料坐标、题目分组和薄弱点</div>
            ) : !parsed ? (
              <div className="center-muted">在左侧选择一条对话，勾选要导入的片段</div>
            ) : (
              <>
                <div className="import-turns-toolbar">
                  <div>
                    <strong>{parsed.title}</strong>
                    <span className="muted-inline">
                      已选 {selectedIndices.size} / {parsed.turns.length} 段
                    </span>
                  </div>
                  <div className="btn-row">
                    <button type="button" className="btn btn-xs" onClick={() => selectPreset('assistant')}>
                      仅选助手回复
                    </button>
                    <button type="button" className="btn btn-xs" onClick={() => selectPreset('all')}>
                      全选
                    </button>
                    <button type="button" className="btn btn-xs" onClick={() => selectPreset('none')}>
                      清空
                    </button>
                  </div>
                </div>

                <div className="import-turns-list">
                  {parsed.turns.map((turn) => {
                    const checked = selectedIndices.has(turn.index);
                    return (
                      <div
                        key={turn.index}
                        role="checkbox"
                        aria-checked={checked}
                        tabIndex={0}
                        className={`turn-card ${checked ? 'checked' : ''} role-${turn.role}`}
                        onClick={() => toggleIndex(turn.index)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleIndex(turn.index);
                          }
                        }}
                      >
                        <div className="turn-card-head">
                          {checked ? <CheckSquare size={15} className="accent-check" /> : <Square size={15} />}
                          <span className={`role-tag role-${turn.role}`}>
                            {turn.role === 'user' ? '用户' : 'Codex'}
                          </span>
                          <span className="turn-ts">
                            {turn.timestamp ? turn.timestamp.replace('T', ' ').slice(0, 19) : `#${turn.index + 1}`}
                          </span>
                        </div>
                        <pre className="turn-preview">
                          {turn.text.length > 700 ? `${turn.text.slice(0, 700)}…` : turn.text}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={close} disabled={importing}>
            取消
          </button>
          <div className="btn-row">
            <button
              type="button"
              className="btn"
              disabled={!canImport}
              onClick={() => handleImport('append')}
            >
              追加到当前章节骨架
            </button>
            <button
              type="button"
              className="btn"
              disabled={!canImport}
              onClick={() => handleImport('replace')}
            >
              覆盖当前章节骨架
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canImport}
              onClick={() => handleImport('new-chapter')}
            >
              {importing ? '导入中…' : '新建章节并导入'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
