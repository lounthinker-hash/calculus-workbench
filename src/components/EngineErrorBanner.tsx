import React from 'react';
import { AlertTriangle, RotateCcw, Settings2, X } from 'lucide-react';

export interface EngineErrorInfo {
  /** Which action failed, e.g. 「Codex 备料」 */
  label: string;
  title: string;
  message: string;
  hint: string;
}

interface EngineErrorBannerProps {
  error: EngineErrorInfo | null;
  onRetry: () => void;
  onSwitchModel?: () => void;
  onDismiss: () => void;
}

export const EngineErrorBanner: React.FC<EngineErrorBannerProps> = ({ error, onRetry, onSwitchModel, onDismiss }) => {
  if (!error) return null;
  return (
    <div className="engine-error no-print" role="alert">
      <AlertTriangle size={18} className="engine-error-icon" aria-hidden="true" />
      <div className="engine-error-body">
        <div className="engine-error-title">
          {error.label}失败：{error.title}
        </div>
        <div className="engine-error-hint">{error.hint}</div>
        <details className="engine-error-raw">
          <summary>原始报错</summary>
          <pre>{error.message}</pre>
        </details>
        <div className="engine-error-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={onRetry}>
            <RotateCcw size={13} aria-hidden="true" /> 重试
          </button>
          {onSwitchModel && (
            <button type="button" className="btn btn-sm" onClick={onSwitchModel}>
              <Settings2 size={13} aria-hidden="true" /> 换模型
            </button>
          )}
        </div>
      </div>
      <button type="button" className="icon-btn" aria-label="关闭报错提示" onClick={onDismiss}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
};
