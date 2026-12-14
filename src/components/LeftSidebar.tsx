import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Paperclip,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActiveJob,
  ChapterSummary,
  LearningPathChapterItem,
  LearningPathResponse,
  TreeNode,
} from '../types';

interface LeftSidebarProps {
  initialTab?: 'chapters' | 'files';
  onClose?: () => void;
  chapters: ChapterSummary[];
  learningPath?: LearningPathResponse | null;
  activeChapterId: string | null;
  onSelectChapter: (id: string) => void;
  onOpenPlanSection?: (unitId: string, key: string) => void;
  /** Open the chapter overview page (本章总览). */
  onOpenUnit?: (unitId: string) => void;
  activeUnitViewId?: string | null;
  job?: ActiveJob | null;
  readOnly?: boolean;
  onCreateChapter: () => void;
  onDeleteChapter: (id: string) => void;
  tree: TreeNode[];
  showTmp: boolean;
  onToggleShowTmp: (next: boolean) => void;
  attachments: string[];
  onToggleAttachment: (relPath: string) => void;
  onPreviewFile: (node: TreeNode) => void;
}

function fileIcon(kind?: TreeNode['kind']) {
  switch (kind) {
    case 'pdf':
      return <FileText size={14} className="icon-pdf" />;
    case 'ppt':
      return <FileSpreadsheet size={14} className="icon-ppt" />;
    case 'image':
      return <FileImage size={14} className="icon-img" />;
    case 'md':
      return <BookOpen size={14} className="icon-md" />;
    case 'html':
    case 'json':
      return <FileCode2 size={14} className="icon-code" />;
    default:
      return <FileText size={14} className="icon-muted" />;
  }
}

function filterTree(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q.trim()) return nodes;
  const lower = q.trim().toLowerCase();
  const out: TreeNode[] = [];
  for (const node of nodes) {
    if (node.isDir) {
      const children = filterTree(node.children || [], q);
      if (children.length > 0 || node.name.toLowerCase().includes(lower)) {
        out.push({ ...node, children });
      }
    } else if (node.name.toLowerCase().includes(lower) || node.path.toLowerCase().includes(lower)) {
      out.push(node);
    }
  }
  return out;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  initialTab = 'chapters',
  onClose,
  chapters,
  learningPath,
  activeChapterId,
  onSelectChapter,
  onOpenPlanSection,
  onOpenUnit,
  activeUnitViewId = null,
  job = null,
  readOnly = false,
  onCreateChapter,
  onDeleteChapter,
  tree,
  showTmp,
  onToggleShowTmp,
  attachments,
  onToggleAttachment,
  onPreviewFile,
}) => {
  const [tab, setTab] = useState<'chapters' | 'files'>(initialTab);
  const [search, setSearch] = useState('');
  const [unitOpen, setUnitOpen] = useState<Record<string, boolean>>({});
  const [creatingPlanKey, setCreatingPlanKey] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Automatically expand the unit containing the active chapter (or the first unit with chapters).
  useEffect(() => {
    if (!learningPath) return;
    const owner = learningPath.units.find(
      (u) =>
        u.sections.some((s) => s.type === 'chapter' && s.chapterId === activeChapterId) ||
        u.capstone?.chapterId === activeChapterId
    );
    const activeInUnassigned = learningPath.unassigned.some((c) => c.chapterId === activeChapterId);
    const fallbackUnit =
      learningPath.units.find((u) => u.sections.some((s) => s.type === 'chapter')) || learningPath.units[0];
    setUnitOpen((prev) => {
      const next = { ...prev };
      if (owner && !(owner.id in next)) next[owner.id] = true;
      else if (!owner && !activeInUnassigned && fallbackUnit && Object.keys(next).length === 0) {
        next[fallbackUnit.id] = true;
      }
      if (activeInUnassigned && !('__unassigned__' in next)) {
        next.__unassigned__ = true;
      }
      return next;
    });
  }, [learningPath, activeChapterId]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    '配套课件': true,
    output: true,
    'output/pdf': true,
    'output/对话记录': true,
  });

  const attachmentSet = useMemo(() => new Set(attachments), [attachments]);
  const filteredTree = useMemo(() => filterTree(tree, search), [tree, search]);

  const toggleDir = (p: string) => {
    setExpanded((prev) => ({ ...prev, [p]: !prev[p] }));
  };

  const renderNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.isDir) {
        const isOpen = search.trim() ? true : Boolean(expanded[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              className="tree-row tree-dir"
              style={{ paddingLeft: `${10 + depth * 14}px` }}
              onClick={() => toggleDir(node.path)}
            >
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {isOpen ? <FolderOpen size={14} className="icon-folder" /> : <Folder size={14} className="icon-folder" />}
              <span className="tree-label" title={node.name}>
                {node.name}
              </span>
            </button>
            {isOpen && node.children && node.children.length > 0 && (
              <div>{renderNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const attached = attachmentSet.has(node.path);
      return (
        <div
          key={node.path}
          className={`tree-row tree-file ${attached ? 'is-attached' : ''}`}
          style={{ paddingLeft: `${18 + depth * 14}px` }}
        >
          <input
            type="checkbox"
            checked={attached}
            aria-label={`附加参考资料：${node.name}`}
            title="勾选以作为当前章节的参考资料"
            onChange={() => onToggleAttachment(node.path)}
          />
          {fileIcon(node.kind)}
          <button
            type="button"
            className="tree-label tree-label-btn"
            title={node.path}
            onClick={() => onPreviewFile(node)}
          >
            {node.name}
          </button>
          <button
            type="button"
            className="icon-btn-tiny"
            title="预览文件"
            aria-label={`预览 ${node.name}`}
            onClick={() => onPreviewFile(node)}
          >
            <Eye size={13} aria-hidden="true" />
          </button>
        </div>
      );
    });

  return (
    <aside className="left-sidebar">
      <div className="sidebar-top-bar">
        <div className="sidebar-tabs">
          <button
            type="button"
            className={`sidebar-tab ${tab === 'chapters' ? 'active' : ''}`}
            onClick={() => setTab('chapters')}
          >
            章节 <span className="tab-num">{chapters.length}</span>
          </button>
          {!readOnly && (
            <button
              type="button"
              className={`sidebar-tab ${tab === 'files' ? 'active' : ''}`}
              onClick={() => setTab('files')}
            >
              资料库
              {attachments.length > 0 && <span className="tab-num">{attachments.length}</span>}
            </button>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            className="icon-btn-tiny"
            aria-label="收起侧栏"
            title="收起侧栏 (Ctrl+B)"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {tab === 'chapters' ? (
        <div className="sidebar-body">
          <div className="chapter-list unit-tree-list">
            {learningPath ? (
              <>
                {learningPath.units.map((unit) => {
                  const isOpen = Boolean(unitOpen[unit.id]);
                  const renderChapterRow = (item: LearningPathChapterItem, isCapstone = false) => {
                    const active = item.chapterId === activeChapterId;
                    const jobItem = job?.items.find((it) => it.chapterId === item.chapterId);
                    const genState =
                      jobItem?.status === 'running'
                        ? 'running'
                        : jobItem?.status === 'pending'
                          ? 'queued'
                          : item.gen?.state === 'running' || item.gen?.state === 'queued'
                            ? job
                              ? item.gen.state
                              : null
                            : item.gen?.state === 'error'
                              ? 'error'
                              : null;
                    const verified = item.verify?.state === 'done';
                    return (
                      <div
                        key={item.chapterId}
                        role="button"
                        tabIndex={0}
                        aria-current={active ? 'page' : undefined}
                        className={`unit-section-row ${active ? 'active' : ''} ${item.completedAt ? 'is-completed' : ''} ${isCapstone ? 'is-capstone' : ''}`}
                        onClick={() => onSelectChapter(item.chapterId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectChapter(item.chapterId);
                          }
                        }}
                      >
                        <span className="unit-sec-mark" aria-hidden="true">
                          {item.completedAt ? (
                            <Check size={12} strokeWidth={2.6} />
                          ) : genState === 'running' ? (
                            <Loader2 size={11} className="spin" />
                          ) : (
                            <span className={`unit-sec-dot ${item.hasPolished ? 'is-ready' : ''}`} />
                          )}
                        </span>
                        <span className="unit-sec-main">
                          <span className="unit-sec-title">{item.title}</span>
                          <span className="unit-sec-meta">
                            {isCapstone && <span className="unit-badge is-capstone">本章综合</span>}
                            {genState === 'running' && <span className="unit-badge is-running">生成中</span>}
                            {genState === 'queued' && <span className="unit-badge is-running">排队中</span>}
                            {genState === 'error' && (
                              <span className="unit-badge is-error">
                                <AlertTriangle size={10} aria-hidden="true" /> 生成失败
                              </span>
                            )}
                            {!genState && (
                              <span className="unit-sec-state">
                                {item.hasPolished ? '讲义就绪' : item.hasBlueprint ? '只有骨架' : '未生成'}
                              </span>
                            )}
                            {!genState && verified && (
                              <span className="unit-badge is-ready" title={item.verify?.summary || '已对照教材校验'}>
                                <ShieldCheck size={10} aria-hidden="true" /> 已校验
                              </span>
                            )}
                            {item.problemTotal > 0 && (
                              <span className="unit-sec-state">
                                题 {item.problemMastered}/{item.problemTotal}
                              </span>
                            )}
                            {item.attachmentsCount > 0 && (
                              <span className="meta-attach">
                                <Paperclip size={10} aria-hidden="true" /> {item.attachmentsCount}
                              </span>
                            )}
                          </span>
                        </span>
                        {!readOnly && chapters.length > 1 && (
                          <button
                            type="button"
                            className="icon-btn-tiny danger-hover unit-sec-del"
                            title="删除小节"
                            aria-label={`删除小节 ${item.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteChapter(item.chapterId);
                            }}
                          >
                            <Trash2 size={12} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  };

                  const unitBusy = Boolean(job && job.unitId === unit.id);
                  return (
                    <div key={unit.id} className="unit-group">
                      <div
                        className={`unit-group-head is-split ${isOpen ? 'is-open' : ''} ${
                          activeUnitViewId === unit.id ? 'is-viewing' : ''
                        }`}
                      >
                        <button
                          type="button"
                          className="unit-head-toggle"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? '收起' : '展开'} ${unit.title}`}
                          onClick={() => setUnitOpen((prev) => ({ ...prev, [unit.id]: !prev[unit.id] }))}
                        >
                          {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        </button>
                        <button
                          type="button"
                          className="unit-head-open"
                          title={`打开「${unit.title}」本章总览：资料已生成 ${unit.generatedCount} / ${unit.plannedCount} 节，已学完 ${unit.completedCount} 节`}
                          onClick={() => {
                            setUnitOpen((prev) => ({ ...prev, [unit.id]: true }));
                            onOpenUnit?.(unit.id);
                          }}
                        >
                          <span className="unit-head-title">{unit.title}</span>
                          <span className="unit-head-count">
                            {unitBusy && <Loader2 size={11} className="spin" aria-hidden="true" />}
                            {unit.completedCount}/{unit.plannedCount}
                          </span>
                        </button>
                      </div>

                      {isOpen && (
                        <div className="unit-group-items">
                          {unit.sections.map((sec) => {
                            if (sec.type === 'chapter') {
                              return renderChapterRow(sec, false);
                            }
                            const busyKey = `${unit.id}:${sec.sectionKey}`;
                            const isBusy = creatingPlanKey === busyKey;
                            return (
                              <button
                                key={busyKey}
                                type="button"
                                className="unit-section-row is-plan"
                                disabled={isBusy || readOnly}
                                title={readOnly ? '该小节暂未生成' : `点击新建并打开 ${sec.title}`}
                                onClick={async () => {
                                  if (readOnly || !onOpenPlanSection) return;
                                  setCreatingPlanKey(busyKey);
                                  try {
                                    await onOpenPlanSection(unit.id, sec.sectionKey);
                                  } finally {
                                    setCreatingPlanKey((k) => (k === busyKey ? null : k));
                                  }
                                }}
                              >
                                <span className="unit-sec-mark" aria-hidden="true">
                                  {isBusy ? <Loader2 size={11} className="spin" /> : <Plus size={11} />}
                                </span>
                                <span className="unit-sec-main">
                                  <span className="unit-sec-title">{sec.title}</span>
                                </span>
                                <span className="unit-plan-tag">未生成</span>
                              </button>
                            );
                          })}
                          {unit.capstone && renderChapterRow(unit.capstone, true)}
                        </div>
                      )}
                    </div>
                  );
                })}

                {learningPath.unassigned.length > 0 && (
                  <div className="unit-group">
                    <button
                      type="button"
                      className={`unit-group-head ${unitOpen.__unassigned__ ? 'is-open' : ''}`}
                      aria-expanded={Boolean(unitOpen.__unassigned__)}
                      onClick={() =>
                        setUnitOpen((prev) => ({ ...prev, __unassigned__: !prev.__unassigned__ }))
                      }
                    >
                      <span className="unit-head-left">
                        {unitOpen.__unassigned__ ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <span className="unit-head-title">未归章</span>
                      </span>
                      <span className="unit-head-count">{learningPath.unassigned.length}</span>
                    </button>
                    {unitOpen.__unassigned__ && (
                      <div className="unit-group-items">
                        {learningPath.unassigned.map((item) => {
                          const active = item.chapterId === activeChapterId;
                          return (
                            <div
                              key={item.chapterId}
                              role="button"
                              tabIndex={0}
                              aria-current={active ? 'page' : undefined}
                              className={`unit-section-row ${active ? 'active' : ''} ${item.completedAt ? 'is-completed' : ''}`}
                              onClick={() => onSelectChapter(item.chapterId)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onSelectChapter(item.chapterId);
                                }
                              }}
                            >
                              <span className="unit-sec-mark" aria-hidden="true">
                                {item.completedAt ? (
                                  <Check size={12} strokeWidth={2.6} />
                                ) : (
                                  <span className="unit-sec-dot" />
                                )}
                              </span>
                              <span className="unit-sec-main">
                                <span className="unit-sec-title">{item.title}</span>
                                <span className="unit-sec-meta">
                                  <span className="unit-sec-state">
                                    {item.hasPolished ? '已精讲' : item.hasBlueprint ? '已有骨架' : '空白'}
                                  </span>
                                </span>
                              </span>
                              {!readOnly && chapters.length > 1 && (
                                <button
                                  type="button"
                                  className="icon-btn-tiny danger-hover unit-sec-del"
                                  title="删除章节"
                                  aria-label={`删除章节 ${item.title}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteChapter(item.chapterId);
                                  }}
                                >
                                  <Trash2 size={12} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              chapters.map((ch) => {
                const active = ch.id === activeChapterId;
                return (
                  <div
                    key={ch.id}
                    role="button"
                    tabIndex={0}
                    aria-current={active ? 'page' : undefined}
                    className={`chapter-card ${active ? 'active' : ''}`}
                    onClick={() => onSelectChapter(ch.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectChapter(ch.id);
                      }
                    }}
                  >
                    <div className="chapter-card-top">
                      <span className="chapter-title">{ch.title}</span>
                      {!readOnly && chapters.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn-tiny danger-hover"
                          title="删除章节"
                          aria-label={`删除章节 ${ch.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteChapter(ch.id);
                          }}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    {ch.subtitle && <div className="chapter-subtitle">{ch.subtitle}</div>}
                    <div className="chapter-meta-line">
                      <span>{ch.hasPolished ? '已精讲' : ch.hasBlueprint ? '已有骨架' : '空白章节'}</span>
                      {ch.attachments.length > 0 && (
                        <span className="meta-attach">
                          <Paperclip size={10} aria-hidden="true" /> {ch.attachments.length}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {!readOnly && (
            <div className="sidebar-footer-action">
              <button type="button" className="sidebar-new-btn" onClick={onCreateChapter}>
                <Plus size={14} aria-hidden="true" />
                新建学习小节
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="sidebar-body">
          <div className="file-filter-bar">
            <div className="search-input-wrap">
              <Search size={13} />
              <input
                type="text"
                placeholder="筛选课件、真题、讲义…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <label className="tmp-toggle">
              <input
                type="checkbox"
                checked={showTmp}
                onChange={(e) => onToggleShowTmp(e.target.checked)}
              />
              显示 tmp 目录
            </label>
          </div>
          <div className="file-tree-hint">
            勾选资料附加到当前章节，点击文件名可预览
          </div>
          <div className="file-tree-scroll">{renderNodes(filteredTree)}</div>
        </div>
      )}
    </aside>
  );
};
