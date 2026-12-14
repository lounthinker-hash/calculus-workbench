import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Paperclip, X } from 'lucide-react';
import { api } from '../api';
import type { TreeNode } from '../types';
import { MathMarkdown } from './MathMarkdown';

interface FilePreviewModalProps {
  node: TreeNode | null;
  attached: boolean;
  onToggleAttach: (path: string) => void;
  onClose: () => void;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  node,
  attached,
  onToggleAttach,
  onClose,
}) => {
  const [textContent, setTextContent] = useState<string>('');
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const nodePath = node?.path ?? null;

  useEffect(() => {
    if (!nodePath) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      prevFocused?.focus?.();
    };
  }, [nodePath]);

  useEffect(() => {
    if (!node) return;
    setError('');
    setTextContent('');
    if (node.kind === 'md' || node.kind === 'json') {
      api
        .getFileText(node.path)
        .then((res) => setTextContent(res.content))
        .catch((err) => setError(err.message));
    }
  }, [node]);

  if (!node) return null;

  const rawUrl = api.fileRawUrl(node.path);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-modal-title"
        tabIndex={-1}
        className="modal-card modal-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="preview-modal-title">{node.name}</h3>
            <span className="modal-sub">{node.path}</span>
          </div>
          <div className="btn-row">
            <button
              type="button"
              className={`btn btn-sm ${attached ? 'btn-primary' : ''}`}
              onClick={() => onToggleAttach(node.path)}
            >
              <Paperclip size={13} aria-hidden="true" />
              {attached ? '已附加到当前章节' : '附加为章节参考资料'}
            </button>
            <a className="btn btn-sm" href={rawUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={13} aria-hidden="true" /> 新标签打开
            </a>
            <button type="button" className="icon-btn" aria-label="关闭预览窗口" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="preview-body">
          {error ? (
            <div className="error-banner">{error}</div>
          ) : node.kind === 'html' ? (
            <iframe title={node.name} src={rawUrl} sandbox="" className="preview-iframe" />
          ) : node.kind === 'pdf' ? (
            <iframe title={node.name} src={rawUrl} className="preview-iframe" />
          ) : node.kind === 'image' ? (
            <div className="preview-img-wrap">
              <img src={rawUrl} alt={node.name} />
            </div>
          ) : node.kind === 'md' ? (
            <div className="preview-md-wrap">
              <MathMarkdown content={textContent} emptyText="正在加载 Markdown…" />
            </div>
          ) : node.kind === 'json' ? (
            <pre className="preview-code">{textContent || '加载中…'}</pre>
          ) : (
            <div className="center-muted">
              该文件类型（{node.kind}）暂不支持内置预览，可点击右上角在新标签打开，或直接勾选附加给 Codex / Antigravity 查阅。
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
