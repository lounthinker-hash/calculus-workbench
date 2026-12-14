import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FlipHorizontal2,
  RefreshCw,
  RotateCw,
  Send,
  Sparkles,
  SwitchCamera,
  X,
} from 'lucide-react';
import type { PendingImageItem } from './TutorChatPanel';

interface CameraCaptureModalProps {
  open: boolean;
  atriEnabled?: boolean;
  onClose: () => void;
  onAttach: (item: PendingImageItem, sendImmediately?: boolean) => void;
}

/**
 * Laptop webcam capture modal tailored for shooting handwritten calculus scratch paper:
 * - High-res stream (up to 1920x1080)
 * - Unmirrored by default so math symbols read naturally, optional mirror toggle
 * - Spacebar shutter so both hands can hold the notebook up
 * - Post-capture 90deg rotation + optional paper contrast boost for pencil/pen legibility
 * - 1-click "直接发给老师批改" or "加入待发（可连拍多页）"
 */
export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  atriEnabled = true,
  onClose,
  onAttach,
}) => {
  const tutorLabel = atriEnabled ? 'Atri' : '老师';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [mirrored, setMirrored] = useState(false);
  const [enhancePaper, setEnhancePaper] = useState(true);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [rawCapturedUrl, setRawCapturedUrl] = useState<string | null>(null);
  const [processedUrl, setProcessedUrl] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string>('');

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      stopStream();
      setError('');
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('当前浏览器不支持调用摄像头，请使用最新版 Chrome 或 Edge 打开 http://127.0.0.1:4178 。');
        return;
      }
      setStarting(true);
      try {
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: deviceId
            ? {
                deviceId: { exact: deviceId },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              }
            : {
                facingMode: 'environment',
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        // Enumerate video inputs after permission is granted
        const all = await navigator.mediaDevices.enumerateDevices();
        const cams = all.filter((d) => d.kind === 'videoinput');
        setDevices(cams);
        const activeTrack = stream.getVideoTracks()[0];
        const activeId = activeTrack?.getSettings?.().deviceId || '';
        if (activeId) setSelectedDeviceId(activeId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/Permission|NotAllowed|denied/i.test(msg)) {
          setError('浏览器尚未允许摄像头权限，请点击地址栏左侧的锁/摄像头图标允许后点「重试」。');
        } else if (/NotFound|DevicesNotFound/i.test(msg)) {
          setError('未检测到可用的笔记本或外接摄像头。');
        } else if (/NotReadable|in use|TrackStartError/i.test(msg)) {
          setError('摄像头正被其他软件占用（如微信/腾讯会议/系统相机），关闭后点「重试」。');
        } else {
          setError(`打开摄像头失败：${msg || '请检查摄像头连接与权限'}`);
        }
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  // Start camera when modal opens and release immediately on close
  useEffect(() => {
    if (!open) {
      stopStream();
      setRawCapturedUrl(null);
      setProcessedUrl(null);
      setRotation(0);
      setError('');
      return;
    }
    if (!rawCapturedUrl) {
      startCamera(selectedDeviceId || undefined);
    }
    return () => {
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Re-render processed preview when rotation or paper-enhance toggles after capture
  useEffect(() => {
    if (!rawCapturedUrl) {
      setProcessedUrl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const swap = rotation === 90 || rotation === 270;
      const w = swap ? img.naturalHeight : img.naturalWidth;
      const h = swap ? img.naturalWidth : img.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (enhancePaper) {
        // Gentle clarity boost for handwritten math on paper without crushing faint subscripts
        ctx.filter = 'contrast(1.18) brightness(1.05) saturate(0.85)';
      }
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      const out = canvas.toDataURL('image/jpeg', 0.9);
      if (!cancelled) setProcessedUrl(out);
    };
    img.src = rawCapturedUrl;
    return () => {
      cancelled = true;
    };
  }, [rawCapturedUrl, rotation, enhancePaper]);

  const handleCapture = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (mirrored) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    stopStream();
    setRotation(0);
    setRawCapturedUrl(dataUrl);
  }, [mirrored, stopStream]);

  const commitPhoto = useCallback(
    (sendImmediately: boolean) => {
      const finalUrl = processedUrl || rawCapturedUrl;
      if (!finalUrl) return;
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
      onAttach(
        {
          id: `cam_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: finalUrl,
          filename: `camera_${stamp}.jpg`,
        },
        sendImmediately
      );
      onClose();
    },
    [processedUrl, rawCapturedUrl, onAttach, onClose]
  );

  // Keyboard shortcuts: Esc to close, Space to snap while live, Enter to send / R to rotate after snap
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.code === 'Space' && !rawCapturedUrl && !starting && !error) {
        e.preventDefault();
        handleCapture();
      } else if (e.key === 'Enter' && rawCapturedUrl && !e.shiftKey) {
        e.preventDefault();
        commitPhoto(true);
      } else if ((e.key === 'r' || e.key === 'R') && rawCapturedUrl) {
        e.preventDefault();
        setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, rawCapturedUrl, starting, error, handleCapture, commitPhoto, onClose]);

  const handleRetake = () => {
    setRawCapturedUrl(null);
    setProcessedUrl(null);
    setRotation(0);
    startCamera(selectedDeviceId || undefined);
  };

  const handleSwitchCamera = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = devices[(idx + 1) % devices.length];
    if (next) {
      setSelectedDeviceId(next.deviceId);
      startCamera(next.deviceId);
    }
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="笔记本摄像头拍摄手写作答"
        className="camera-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="camera-head">
          <div>
            <h3>拍摄手写作答</h3>
            <span className="camera-sub">
              {rawCapturedUrl
                ? `确认公式清晰无倒置，按「Enter」直接发给 ${tutorLabel} 逐行批改（按 R 旋转）`
                : '把草稿纸举在镜头前，按「空格键」即可直接快门拍摄'}
            </span>
          </div>
          <button type="button" className="icon-btn" aria-label="关闭摄像头窗口" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="camera-stage">
          {error ? (
            <div className="camera-error-box">
              <p>{error}</p>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => startCamera(selectedDeviceId || undefined)}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>重新连接摄像头</span>
              </button>
            </div>
          ) : rawCapturedUrl ? (
            <img
              src={processedUrl || rawCapturedUrl}
              alt="已拍摄的手写作答预览"
              className="camera-preview-img"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`camera-video ${mirrored ? 'is-mirrored' : ''}`}
              />
              {starting && (
                <div className="camera-loading-overlay">正在打开笔记本摄像头…</div>
              )}
              <div className="camera-guide-frame" aria-hidden="true" />
            </>
          )}
        </div>

        <div className="camera-footer">
          {!rawCapturedUrl ? (
            <>
              <div className="camera-left-tools">
                <button
                  type="button"
                  className={`tutor-mini-btn ${mirrored ? 'active' : ''}`}
                  title="切换画面左右镜像（默认正向，公式不会反着）"
                  onClick={() => setMirrored((m) => !m)}
                >
                  <FlipHorizontal2 size={13} aria-hidden="true" />
                  <span>{mirrored ? '已镜像' : '正向显示'}</span>
                </button>
                {devices.length > 1 && (
                  <button
                    type="button"
                    className="tutor-mini-btn"
                    title="切换摄像头设备"
                    onClick={handleSwitchCamera}
                  >
                    <SwitchCamera size={13} aria-hidden="true" />
                    <span>切换镜头 ({devices.length})</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                className="camera-shutter-btn"
                disabled={starting || Boolean(error)}
                onClick={handleCapture}
              >
                <Camera size={15} aria-hidden="true" />
                <span>拍摄（空格）</span>
              </button>
            </>
          ) : (
            <>
              <div className="camera-left-tools">
                <button type="button" className="tutor-mini-btn" onClick={handleRetake}>
                  <RefreshCw size={12} aria-hidden="true" />
                  <span>重拍</span>
                </button>
                <button
                  type="button"
                  className="tutor-mini-btn"
                  title="顺时针旋转 90 度"
                  onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
                >
                  <RotateCw size={12} aria-hidden="true" />
                  <span>旋转 90°</span>
                </button>
                <button
                  type="button"
                  className={`tutor-mini-btn ${enhancePaper ? 'active' : ''}`}
                  title="提高草稿纸字迹对比度，帮助识别铅笔/淡色笔迹"
                  onClick={() => setEnhancePaper((v) => !v)}
                >
                  <Sparkles size={12} aria-hidden="true" />
                  <span>{enhancePaper ? '字迹增强：开' : '字迹增强：关'}</span>
                </button>
              </div>

              <div className="camera-confirm-btns">
                <button
                  type="button"
                  className="btn btn-sm"
                  title="放入待发图片栏，可继续补充文字或再拍第二页"
                  onClick={() => commitPhoto(false)}
                >
                  <Check size={13} aria-hidden="true" />
                  <span>加入待发</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => commitPhoto(true)}
                >
                  <Send size={13} aria-hidden="true" />
                  <span>直接发给 {tutorLabel} 批改</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
