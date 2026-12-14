import React, { useEffect, useRef, useState } from 'react';
import { Check, KeyRound, LogOut, Plus, Shield, UserCheck, Users, X } from 'lucide-react';
import { api } from '../api';
import type { AuthSessionResponse, LearnerProfile } from '../types';

interface AuthGateModalProps {
  open: boolean;
  blocking: boolean;
  session: AuthSessionResponse | null;
  onSessionUpdated: (next: AuthSessionResponse) => Promise<void> | void;
  onClose?: () => void;
}

export const AuthGateModal: React.FC<AuthGateModalProps> = ({
  open,
  blocking,
  session,
  onSessionUpdated,
  onClose,
}) => {
  const [passcode, setPasscode] = useState('');
  const [newName, setNewName] = useState('');
  const [showAdminUnlock, setShowAdminUnlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const passInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const authenticated = Boolean(session?.authenticated);
  const isAdmin = session?.role === 'admin';
  const profiles: LearnerProfile[] = session?.profiles || [];
  const friendProfiles = profiles.filter((p) => !p.isOwner);
  const ownerProfile = profiles.find((p) => p.isOwner) || null;

  useEffect(() => {
    if (!open) {
      setPasscode('');
      setNewName('');
      setShowAdminUnlock(false);
      setError('');
      return;
    }
    const timer = window.setTimeout(() => {
      if (!authenticated || showAdminUnlock) {
        passInputRef.current?.focus();
      } else if (friendProfiles.length === 0) {
        nameInputRef.current?.focus();
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, authenticated, showAdminUnlock, friendProfiles.length]);

  if (!open) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.unlockWorkbench(passcode.trim());
      setPasscode('');
      setShowAdminUnlock(false);
      await onSessionUpdated({
        authEnabled: res.authEnabled,
        authenticated: res.authenticated,
        role: res.role,
        profile: res.profile,
        profiles: res.profiles,
      });
      if (res.profile && !blocking && onClose) {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '口令验证失败');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectProfile = async (profile: LearnerProfile) => {
    if (busy) return;
    if (profile.isOwner && session?.authEnabled && !isAdmin) {
      setShowAdminUnlock(true);
      setError('进入管理员档案请输入管理口令');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.selectLearnerProfile(profile.id);
      await onSessionUpdated({
        authEnabled: Boolean(session?.authEnabled),
        authenticated: true,
        role: res.role,
        profile: res.profile,
        profiles: res.profiles,
      });
      if (onClose) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换学习档案失败');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.createLearnerProfile(newName.trim());
      setNewName('');
      await onSessionUpdated({
        authEnabled: Boolean(session?.authEnabled),
        authenticated: true,
        role: res.role,
        profile: res.profile,
        profiles: res.profiles,
      });
      if (onClose) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建学习档案失败');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    setError('');
    try {
      await api.logoutWorkbench();
      const fresh = await api.getAuthSession();
      await onSessionUpdated(fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : '退出失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`modal-backdrop auth-gate-backdrop ${blocking ? 'is-blocking' : ''}`}
      onClick={() => {
        if (!blocking && onClose) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-gate-title"
        className="modal-card auth-gate-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="auth-gate-title">
              {!authenticated || showAdminUnlock ? (
                <>
                  <KeyRound size={16} aria-hidden="true" />{' '}
                  {showAdminUnlock ? '验证管理口令' : '进入高等数学学习工作台'}
                </>
              ) : (
                <>
                  <Users size={16} aria-hidden="true" /> 选择你的个人学习档案
                </>
              )}
            </h3>
            <span className="modal-sub">
              {!authenticated
                ? '输入朋友访问口令进入共学；管理员可直接输入管理口令进入管理员模式'
                : showAdminUnlock
                  ? '输入管理口令后可进入管理员档案并解锁讲义与引擎设置'
                  : '每个人拥有完全独立的做题记录、1-3-7 复盘排期与 Atri 批改对话'}
            </span>
          </div>
          {!blocking && onClose && (
            <button type="button" className="icon-btn" aria-label="关闭窗口" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="modal-body auth-gate-body">
          {!authenticated || showAdminUnlock ? (
            <form onSubmit={handleUnlock} className="auth-gate-form">
              <div className="form-group">
                <label>{showAdminUnlock ? '管理口令' : '访问口令'}</label>
                <input
                  ref={passInputRef}
                  type="password"
                  autoComplete="current-password"
                  placeholder={showAdminUnlock ? '输入管理口令…' : '输入访问口令…'}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                />
              </div>
              {error && <div className="auth-gate-error" role="alert">{error}</div>}
              <div className="auth-gate-actions">
                {showAdminUnlock && authenticated && (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => {
                      setShowAdminUnlock(false);
                      setError('');
                    }}
                  >
                    返回档案列表
                  </button>
                )}
                <button type="submit" className="btn btn-primary" disabled={busy || !passcode.trim()}>
                  {busy ? '验证中…' : showAdminUnlock ? '解锁管理员权限' : '验证并继续'}
                </button>
              </div>
            </form>
          ) : (
            <div className="auth-profile-picker">
              {friendProfiles.length > 0 && (
                <div className="auth-profile-section">
                  <div className="auth-section-label">选择已有学习档案</div>
                  <div className="auth-profile-grid">
                    {friendProfiles.map((p) => {
                      const active = session?.profile?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={busy}
                          className={`auth-profile-item ${active ? 'active' : ''}`}
                          onClick={() => handleSelectProfile(p)}
                        >
                          <UserCheck size={15} aria-hidden="true" />
                          <span className="auth-profile-name">{p.name}</span>
                          {active && <Check size={14} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateProfile} className="auth-create-box">
                <div className="auth-section-label">
                  {friendProfiles.length > 0 ? '第一次来？新建你的专属档案' : '新建你的专属学习档案'}
                </div>
                <div className="auth-create-row">
                  <input
                    ref={nameInputRef}
                    type="text"
                    maxLength={24}
                    placeholder="输入你的名字或昵称（如：学习者）…"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary" disabled={busy || !newName.trim()}>
                    <Plus size={14} aria-hidden="true" />
                    <span>开始学习</span>
                  </button>
                </div>
              </form>

              {ownerProfile && (
                <div className="auth-owner-row">
                  <button
                    type="button"
                    className={`auth-owner-btn ${session?.profile?.id === 'owner' ? 'active' : ''}`}
                    disabled={busy}
                    onClick={() => handleSelectProfile(ownerProfile)}
                  >
                    <Shield size={13} aria-hidden="true" />
                    <span>
                      {isAdmin
                        ? `进入管理员档案（${ownerProfile.name}）`
                        : `我是管理员（输入管理口令进入「${ownerProfile.name}」）`}
                    </span>
                    {session?.profile?.id === 'owner' && <Check size={13} aria-hidden="true" />}
                  </button>

                  {session?.authEnabled && (
                    <button
                      type="button"
                      className="tutor-mini-btn"
                      disabled={busy}
                      onClick={handleLogout}
                    >
                      <LogOut size={12} aria-hidden="true" />
                      <span>退出登录</span>
                    </button>
                  )}
                </div>
              )}

              {error && <div className="auth-gate-error" role="alert">{error}</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
