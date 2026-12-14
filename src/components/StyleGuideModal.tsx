import React, { useEffect, useRef, useState } from 'react';
import { Save, Sliders, X } from 'lucide-react';
import { api } from '../api';
import type { ApiProtocol, AtriStickerStyle, ConfigResponse, LearnerProfile } from '../types';

interface ApiDraft {
  protocol: ApiProtocol;
  baseUrl: string;
  key: string;
  clearKey: boolean;
}

const defaultAddresses: Record<ApiProtocol, string> = {
  responses: 'https://api.openai.com/v1',
  'chat-completions': 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  anthropic: 'https://api.anthropic.com/v1',
};

const ApiConnectionFields: React.FC<{
  label: string;
  value: ApiDraft;
  onChange: (value: ApiDraft) => void;
  keyConfigured: boolean;
}> = ({ label, value, onChange, keyConfigured }) => (
  <>
    <h4>{label}</h4>
    <div className="form-row-2">
      <div className="form-group">
        <label>接口协议</label>
        <select value={value.protocol} onChange={(event) => {
          const protocol = event.target.value as ApiProtocol;
          const isDefault = Object.values(defaultAddresses).includes(value.baseUrl);
          onChange({ ...value, protocol, baseUrl: isDefault ? defaultAddresses[protocol] : value.baseUrl });
        }}>
          <option value="responses">OpenAI Responses</option>
          <option value="chat-completions">OpenAI 兼容 Chat Completions</option>
          <option value="gemini">Gemini 原生接口</option>
          <option value="anthropic">Anthropic Messages</option>
        </select>
      </div>
      <div className="form-group">
        <label>服务地址（Base URL）</label>
        <input type="url" spellCheck={false} value={value.baseUrl}
          placeholder={defaultAddresses[value.protocol]}
          onChange={(event) => onChange({ ...value, baseUrl: event.target.value })} />
      </div>
    </div>
    <div className="form-group">
      <label>API 密钥{keyConfigured ? '（已配置）' : '（待填写）'}</label>
      <input type="password" autoComplete="new-password" spellCheck={false} value={value.key}
        placeholder={keyConfigured ? '留空保留已保存的密钥' : '填写服务商提供的 API Key'}
        onChange={(event) => onChange({ ...value, key: event.target.value, clearKey: false })} />
    </div>
    <label className="prefetch-toggle-row">
      <input type="checkbox" checked={value.clearKey}
        onChange={(event) => onChange({ ...value, clearKey: event.target.checked, key: '' })} />
      <span>保存时清除这一路已保存的密钥</span>
    </label>
  </>
);

export type StyleModalTab = 'style' | 'atri' | 'engine' | 'sharing';

interface StyleGuideModalProps {
  open: boolean;
  initialTab?: StyleModalTab;
  onClose: () => void;
  configData: ConfigResponse | null;
  profiles?: LearnerProfile[];
  onConfigSaved: () => Promise<void>;
}

export const StyleGuideModal: React.FC<StyleGuideModalProps> = ({
  open,
  initialTab = 'style',
  onClose,
  configData,
  profiles = [],
  onConfigSaved,
}) => {
  const [tab, setTab] = useState<StyleModalTab>(initialTab);
  const [styleText, setStyleText] = useState('');
  const [codexModel, setCodexModel] = useState('');
  const [codexEffort, setCodexEffort] = useState('');
  const [agyModel, setAgyModel] = useState('');
  const [agyTutorModel, setAgyTutorModel] = useState('');
  const [codexApi, setCodexApi] = useState<ApiDraft>({
    protocol: 'responses', baseUrl: defaultAddresses.responses, key: '', clearKey: false,
  });
  const [agyApi, setAgyApi] = useState<ApiDraft>({
    protocol: 'gemini', baseUrl: defaultAddresses.gemini, key: '', clearKey: false,
  });
  const [chapterCapstone, setChapterCapstone] = useState(true);
  const usesServiceDefaultReasoning = codexApi.protocol === 'gemini' || codexApi.protocol === 'anthropic';

  // Atri settings
  const [atriEnabled, setAtriEnabled] = useState(true);
  const [atriUserAddress, setAtriUserAddress] = useState('');
  const [atriStickerStyle, setAtriStickerStyle] = useState<AtriStickerStyle>('mixed');
  const [atriDir, setAtriDir] = useState('');
  const [previewStickers, setPreviewStickers] = useState<
    Array<{ id: string; label: string; kind: string; url: string }>
  >([]);

  // Sharing & passcode settings
  const [ownerProfileName, setOwnerProfileName] = useState('管理员');
  const [sitePasscode, setSitePasscode] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [clearPasscodes, setClearPasscodes] = useState(false);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

  useEffect(() => {
    if (!open) {
      setCodexApi(previous => ({ ...previous, key: '' }));
      setAgyApi(previous => ({ ...previous, key: '' }));
      setSitePasscode('');
      setAdminPasscode('');
      setClearPasscodes(false);
      return;
    }
    setMsg('');
    api.getStyleGuide().then((res) => setStyleText(res.content)).catch(() => {});
    if (configData) {
      setCodexModel(configData.config.codexModel || '');
      setCodexEffort(configData.config.codexEffort || '');
      setAgyModel(configData.config.agyModel || '');
      setAgyTutorModel(configData.config.agyTutorModel || '');
      setCodexApi({
        protocol: configData.config.codexApiProtocol || 'responses',
        baseUrl: configData.config.codexApiBaseUrl || '',
        key: '', clearKey: false,
      });
      setAgyApi({
        protocol: configData.config.agyApiProtocol || 'gemini',
        baseUrl: configData.config.agyApiBaseUrl || '',
        key: '', clearKey: false,
      });
      setChapterCapstone(configData.config.chapterCapstone !== false);
      setAtriEnabled(configData.config.atriEnabled !== false);
      setAtriUserAddress(configData.config.atriUserAddress || '');
      setAtriStickerStyle((configData.config.atriStickerStyle as AtriStickerStyle) || 'mixed');
      setAtriDir(configData.config.atriDir || '');
      setOwnerProfileName(configData.config.ownerProfileName || '管理员');
    }
  }, [open, configData]);

  useEffect(() => {
    if (!open || tab !== 'atri') return;
    if (atriStickerStyle === 'off') {
      setPreviewStickers([]);
      return;
    }
    api
      .getAtriStickerPreview(atriStickerStyle)
      .then((res) => setPreviewStickers(res.stickers || []))
      .catch(() => setPreviewStickers([]));
  }, [open, tab, atriStickerStyle]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    setMsg('');
    try {
      if (tab === 'style') {
        await api.saveStyleGuide(styleText);
        setMsg('已保存左侧讲义表达风格规范，后续 API 精讲自动生效');
      } else if (tab === 'atri') {
        const patch: Record<string, unknown> = {
          atriEnabled,
          atriUserAddress,
          atriStickerStyle,
        };
        if (!configData?.config.publicGateEnabled) {
          patch.atriDir = atriDir;
        }
        await api.updateConfig(patch);
        await onConfigSaved();
        setMsg('已保存 Atri 陪学设定（在右栏点一下「新会话」即可按新设定立刻接手）');
      } else if (tab === 'sharing') {
        await api.updateConfig({
          ownerProfileName: ownerProfileName.trim() || '管理员',
          sitePasscode: clearPasscodes ? '' : sitePasscode,
          sitePasscodeClear: clearPasscodes,
          adminPasscode: clearPasscodes ? '' : adminPasscode,
          adminPasscodeClear: clearPasscodes,
        });
        await onConfigSaved();
        setSitePasscode('');
        setAdminPasscode('');
        setClearPasscodes(false);
        setMsg(
          clearPasscodes
            ? '已关闭口令保护，恢复为纯本机免密模式'
            : '已保存多人共享与口令设置（你当前的管理员会话已自动续期）'
        );
      } else {
        await api.updateConfig({
          codexModel,
          codexEffort,
          agyModel,
          agyTutorModel,
          codexApiProtocol: codexApi.protocol,
          codexApiBaseUrl: codexApi.baseUrl,
          codexApiKey: codexApi.key,
          codexApiKeyClear: codexApi.clearKey,
          agyApiProtocol: agyApi.protocol,
          agyApiBaseUrl: agyApi.baseUrl,
          agyApiKey: agyApi.key,
          agyApiKeyClear: agyApi.clearKey,
          chapterCapstone,
        });
        await onConfigSaved();
        setCodexApi(previous => ({ ...previous, key: '', clearKey: false }));
        setAgyApi(previous => ({ ...previous, key: '', clearKey: false }));
        setMsg('已保存 API 配置，模型和密钥填齐后即可使用');
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="style-modal-title"
        tabIndex={-1}
        className="modal-card modal-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 id="style-modal-title">
              <Sliders size={16} aria-hidden="true" /> 规范、Atri 与 API 设置
            </h3>
            <span className="modal-sub">
              左栏讲义保持学术精讲体，右栏陪学与批改由 Atri 陪伴推进
            </span>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭设置窗口" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-tabs">
          <button type="button" className={tab === 'atri' ? 'active' : ''} onClick={() => setTab('atri')}>
            Atri 陪学设定
          </button>
          <button type="button" className={tab === 'style' ? 'active' : ''} onClick={() => setTab('style')}>
            左侧讲义风格规范
          </button>
          <button type="button" className={tab === 'engine' ? 'active' : ''} onClick={() => setTab('engine')}>
            API 与模型
          </button>
          <button type="button" className={tab === 'sharing' ? 'active' : ''} onClick={() => setTab('sharing')}>
            多人共享与口令
          </button>
        </div>

        <div className="modal-body">
          {tab === 'style' ? (
            <textarea
              className="style-textarea"
              value={styleText}
              onChange={(e) => setStyleText(e.target.value)}
              spellCheck={false}
            />
          ) : tab === 'atri' ? (
            <div className="settings-form">
              <label className="atri-switch-row">
                <input
                  type="checkbox"
                  checked={atriEnabled}
                  onChange={(e) => setAtriEnabled(e.target.checked)}
                />
                <div>
                  <strong>启用 Atri 说话方式（仅右栏陪学与批改生效）</strong>
                  <div className="atri-switch-sub">
                    自动读取本地说话习惯设定；左侧精讲讲义与红队审计保持冷静学术排版
                  </div>
                </div>
              </label>

              <div className="form-row-2">
                <div className="form-group">
                  <label>Atri 对我的称呼（留空则平时自然省去）</label>
                  <input
                    type="text"
                    placeholder="留空默认不强行加称呼，或填你的名字…"
                    value={atriUserAddress}
                    onChange={(e) => setAtriUserAddress(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label>Atri 聊天表情包风格</label>
                  <select
                    value={atriStickerStyle}
                    onChange={(e) => setAtriStickerStyle(e.target.value as AtriStickerStyle)}
                  >
                    <option value="mixed">混用（小图带字 + 原作动图，推荐）</option>
                    <option value="original">原作表情（含动图 GIF）</option>
                    <option value="chibi">小图带字版</option>
                    <option value="silent">无字安静版</option>
                    <option value="off">关闭表情（纯文字与公式）</option>
                  </select>
                </div>
              </div>

              {previewStickers.length > 0 && (
                <div className="atri-preview-box">
                  <div className="atri-preview-label">当前风格示例（情绪到位时偶尔发 1 张，限时计时自动静音）</div>
                  <div className="atri-preview-strip">
                    {previewStickers.map((st) => (
                      <div key={st.id} className="atri-preview-item">
                        <img src={st.url} alt={st.label} />
                        <span>{st.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="form-group">
                <label>本地 Atri 资料目录</label>
                <input
                  type="text"
                  value={atriDir}
                  disabled={Boolean(configData?.config.publicGateEnabled)}
                  onChange={(e) => setAtriDir(e.target.value)}
                />
                {configData?.config.publicGateEnabled && (
                  <span className="muted-inline">开启公网口令保护后已锁定本地磁盘目录，防止越权读取</span>
                )}
              </div>

              <div className="engine-diagnostics">
                <div>
                  <strong>说话习惯文件：</strong>
                  {configData?.status.atriPersonaReady ? '已加载' : '未找到（请检查目录）'}
                </div>
                <div>
                  <strong>本地表情索引：</strong>
                  {configData?.status.atriStickersReady
                    ? `已就绪（共 ${configData.status.atriStickerCount || 0} 张，含动图）`
                    : '未检测到表情索引'}
                </div>
              </div>
            </div>
          ) : tab === 'engine' ? (
            <div className="settings-form">
              <div className="form-group">
                <label>当前课程根目录</label>
                <input type="text" value={configData?.config.courseRoot || ''} disabled />
              </div>

              <ApiConnectionFields label="教研与校验 API" value={codexApi} onChange={setCodexApi}
                keyConfigured={Boolean(configData?.config.codexApiKeyConfigured)} />
              <div className="form-row-2">
                <div className="form-group">
                  <label>教研与校验模型 ID</label>
                  <input type="text" value={codexModel} spellCheck={false} list="research-api-models"
                    placeholder="填写 API 服务商提供的模型 ID"
                    onChange={(event) => setCodexModel(event.target.value)} />
                  <datalist id="research-api-models">
                    {(configData?.models.codex || []).map(model => <option key={model.id} value={model.id} />)}
                  </datalist>
                </div>
                <div className="form-group">
                  <label>推理强度（服务商支持时使用）</label>
                  <select value={usesServiceDefaultReasoning ? '' : codexEffort} disabled={usesServiceDefaultReasoning} onChange={(event) => setCodexEffort(event.target.value)}>
                    <option value="">使用服务商默认值</option>
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="xhigh">xhigh</option>
                    <option value="max">max（服务商支持时使用）</option>
                  </select>
                  {usesServiceDefaultReasoning && <span className="muted-inline">此接口使用服务商默认推理设置</span>}
                </div>
              </div>

              <ApiConnectionFields label="精讲与 Atri 陪学 API" value={agyApi} onChange={setAgyApi}
                keyConfigured={Boolean(configData?.config.agyApiKeyConfigured)} />
              <div className="form-row-2">
                <div className="form-group">
                  <label>精讲模型 ID</label>
                  <input type="text" value={agyModel} spellCheck={false} list="lecture-api-models"
                    placeholder="填写 API 服务商提供的模型 ID"
                    onChange={(event) => setAgyModel(event.target.value)} />
                </div>
                <div className="form-group">
                  <label>Atri 陪学与批改模型 ID</label>
                  <input type="text" value={agyTutorModel} spellCheck={false} list="lecture-api-models"
                    placeholder="留空使用精讲模型"
                    onChange={(event) => setAgyTutorModel(event.target.value)} />
                </div>
                <datalist id="lecture-api-models">
                  {(configData?.models.antigravity || []).map(model => <option key={model.id} value={model.id} />)}
                </datalist>
              </div>

              <div className="form-group">
                <label className="prefetch-toggle-row">
                  <input
                    type="checkbox"
                    checked={chapterCapstone}
                    onChange={(e) => setChapterCapstone(e.target.checked)}
                  />
                  <span>生成整章资料时，最后附带一节「本章综合」（跨节方法串联 + 6～8 道综合检测题）</span>
                </label>
              </div>

              <div className="engine-diagnostics">
                <div><strong>教研与校验：</strong>{configData?.status.codexReady ? '已配置' : '待填写地址、模型和密钥'}</div>
                <div><strong>精讲与陪学：</strong>{configData?.status.agyReady ? '已配置' : '待填写地址、模型和密钥'}</div>
                <div>密钥保存于本机后端配置文件；更换 Base URL 时需重新填写对应密钥。</div>
              </div>
            </div>
          ) : (
            <div className="settings-form">
              <div className="engine-diagnostics">
                <div>
                  <strong>当前访问保护：</strong>
                  {configData?.config.publicGateEnabled
                    ? '已开启公网口令保护（未输口令无法访问任何接口）'
                    : '未开启（仅限本机单人使用，挂公网前请务必设置下面两道口令）'}
                </div>
                <div>
                  <strong>进度隔离方式：</strong>
                  朋友输入「朋友访问口令」后点选或新建自己的名字，做题进度、1-3-7 复盘、模拟卷和 Atri 对话完全一人一份；输入「管理口令」直接进入你的个人进度与管理模式。
                </div>
              </div>

              <div className="form-group">
                <label>管理员档案显示名称（你本人使用的主进度）</label>
                <input
                  type="text"
                  maxLength={24}
                  value={ownerProfileName}
                  onChange={(e) => setOwnerProfileName(e.target.value)}
                  placeholder="管理员"
                />
              </div>

              <div className="form-row-2">
                <div className="form-group">
                  <label>
                    朋友访问口令{configData?.config.sitePasscodeConfigured ? '（已设置）' : '（待设置）'}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={clearPasscodes}
                    placeholder={
                      configData?.config.sitePasscodeConfigured
                        ? '留空保留原口令，输入新值则替换'
                        : '发给朋友的统一进入口令（至少 4 位）'
                    }
                    value={sitePasscode}
                    onChange={(e) => setSitePasscode(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label>
                    管理口令{configData?.config.adminPasscodeConfigured ? '（已设置）' : '（必填）'}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={clearPasscodes}
                    placeholder={
                      configData?.config.adminPasscodeConfigured
                        ? '留空保留原口令，输入新值则替换'
                        : '仅你自己使用的管理口令（勿与朋友口令相同）'
                    }
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                  />
                </div>
              </div>

              {configData?.config.publicGateEnabled && (
                <label className="prefetch-toggle-row">
                  <input
                    type="checkbox"
                    checked={clearPasscodes}
                    onChange={(e) => {
                      setClearPasscodes(e.target.checked);
                      if (e.target.checked) {
                        setSitePasscode('');
                        setAdminPasscode('');
                      }
                    }}
                  />
                  <span>保存时清除两道口令，切回纯本机单人免密模式</span>
                </label>
              )}

              {profiles.filter((p) => !p.isOwner).length > 0 && (
                <div className="form-group">
                  <label>已创建的朋友学习档案（共 {profiles.filter((p) => !p.isOwner).length} 人）</label>
                  <div className="sharing-profile-tags">
                    {profiles
                      .filter((p) => !p.isOwner)
                      .map((p) => (
                        <span key={p.id} className="sharing-profile-tag">
                          {p.name}
                        </span>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {msg && <div className="success-banner">{msg}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
          <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSave}>
            <Save size={14} /> {saving ? '保存中…' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
};
