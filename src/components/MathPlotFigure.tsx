import React, { useId, useMemo, useState } from 'react';

type Tone = 'ink' | 'ochre' | 'danger' | 'muted' | 'pos' | 'neg' | 'neutral';

export interface PlotTick {
  at: number;
  label?: string;
}

export interface PlotCurve {
  expr: string;
  domain?: [number, number];
  style?: 'solid' | 'dashed' | 'dotted';
  tone?: Tone;
  width?: number;
  label?: string;
  labelAt?: [number, number];
}

export interface PlotShade {
  from: number;
  to: number;
  expr: string;
  lowerExpr?: string;
  tone?: 'pos' | 'neg' | 'neutral';
  label?: string;
  labelAt?: [number, number];
}

export interface PlotRiemann {
  from: number;
  to: number;
  expr: string;
  n?: number;
  sample?: 'left' | 'mid' | 'right';
  interactive?: boolean;
  exact?: number;
  exactLabel?: string;
}

export interface PlotVLine {
  x: number;
  yFrom?: number;
  yTo?: number;
  style?: 'dashed' | 'asymptote' | 'solid';
  tone?: Tone;
  label?: string;
}

export interface PlotHLine {
  y: number;
  xFrom?: number;
  xTo?: number;
  style?: 'dashed' | 'solid';
  tone?: Tone;
  label?: string;
}

export interface PlotRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  style?: 'dashed' | 'solid';
  tone?: 'ochre' | 'neutral';
  label?: string;
}

export interface PlotSegment {
  from: [number, number];
  to: [number, number];
  style?: 'dashed' | 'solid';
  tone?: Tone;
  arrow?: boolean;
  label?: string;
}

export interface PlotPoint {
  x: number;
  y: number;
  open?: boolean;
  tone?: Tone;
  label?: string;
  pos?: 'top' | 'bottom' | 'left' | 'right' | 'tr' | 'tl' | 'br' | 'bl';
}

export interface PlotAnnotation {
  x: number;
  y: number;
  text: string;
  tone?: Tone;
  align?: 'start' | 'middle' | 'end';
}

export interface TriangleSpec {
  subtitle?: string;
  angle?: string;
  opposite: string;
  adjacent: string;
  hypotenuse: string;
  note?: string;
}

export interface MathPlotPanelSpec {
  kind?: 'cartesian' | 'triangle';
  subtitle?: string;
  domain?: [number, number];
  range?: [number, number];
  xLabel?: string;
  yLabel?: string;
  xTicks?: Array<number | PlotTick>;
  yTicks?: Array<number | PlotTick>;
  grid?: boolean;
  shades?: PlotShade[];
  riemann?: PlotRiemann;
  rects?: PlotRect[];
  curves?: PlotCurve[];
  vLines?: PlotVLine[];
  hLines?: PlotHLine[];
  segments?: PlotSegment[];
  points?: PlotPoint[];
  annotations?: PlotAnnotation[];
  // Triangle fields
  angle?: string;
  opposite?: string;
  adjacent?: string;
  hypotenuse?: string;
  note?: string;
  triangles?: TriangleSpec[];
}

export interface MathPlotSpec extends MathPlotPanelSpec {
  title?: string;
  caption?: string;
  height?: number;
  panels?: MathPlotPanelSpec[];
}

// ---------------- Safe Recursive-Descent Math Evaluator (Zero eval) ----------------

type Tok =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'eof' };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      if (j < src.length && (src[j] === 'e' || src[j] === 'E')) {
        let k = j + 1;
        if (k < src.length && (src[k] === '+' || src[k] === '-')) k++;
        if (k < src.length && /[0-9]/.test(src[k])) {
          j = k;
          while (j < src.length && /[0-9]/.test(src[j])) j++;
        }
      }
      out.push({ t: 'num', v: Number(src.slice(i, j)) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '==' || two === '!=') {
      out.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/^()?,:<>'.includes(ch)) {
      out.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    i++;
  }
  out.push({ t: 'eof' });
  return out;
}

const FUNCS_1: Record<string, (a: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: (a) => 1 / Math.cos(a),
  csc: (a) => 1 / Math.sin(a),
  cot: (a) => Math.cos(a) / Math.sin(a),
  asin: Math.asin,
  arcsin: Math.asin,
  acos: Math.acos,
  arccos: Math.acos,
  atan: Math.atan,
  arctan: Math.atan,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
};

export function compileMathExpr(raw: string): (x: number) => number {
  const tokens = tokenize(raw || '0');
  let pos = 0;
  const peek = () => tokens[pos] || { t: 'eof' as const };
  const next = () => tokens[pos++] || { t: 'eof' as const };
  const matchOp = (op: string) => {
    const tk = peek();
    if (tk.t === 'op' && tk.v === op) {
      pos++;
      return true;
    }
    return false;
  };

  function parseTernary(): (x: number) => number {
    const cond = parseCompare();
    if (matchOp('?')) {
      const yes = parseTernary();
      matchOp(':');
      const no = parseTernary();
      return (x) => (cond(x) !== 0 ? yes(x) : no(x));
    }
    return cond;
  }

  function parseCompare(): (x: number) => number {
    let left = parseAdd();
    for (;;) {
      const tk = peek();
      if (tk.t === 'op' && ['<', '<=', '>', '>=', '==', '!='].includes(tk.v)) {
        const op = tk.v;
        next();
        const right = parseAdd();
        const prev = left;
        left = (x) => {
          const a = prev(x);
          const b = right(x);
          if (op === '<') return a < b ? 1 : 0;
          if (op === '<=') return a <= b ? 1 : 0;
          if (op === '>') return a > b ? 1 : 0;
          if (op === '>=') return a >= b ? 1 : 0;
          if (op === '==') return Math.abs(a - b) < 1e-9 ? 1 : 0;
          return Math.abs(a - b) >= 1e-9 ? 1 : 0;
        };
      } else {
        break;
      }
    }
    return left;
  }

  function parseAdd(): (x: number) => number {
    let left = parseMul();
    for (;;) {
      if (matchOp('+')) {
        const right = parseMul();
        const prev = left;
        left = (x) => prev(x) + right(x);
      } else if (matchOp('-')) {
        const right = parseMul();
        const prev = left;
        left = (x) => prev(x) - right(x);
      } else {
        break;
      }
    }
    return left;
  }

  function parseMul(): (x: number) => number {
    let left = parseUnary();
    for (;;) {
      if (matchOp('*')) {
        const right = parseUnary();
        const prev = left;
        left = (x) => prev(x) * right(x);
      } else if (matchOp('/')) {
        const right = parseUnary();
        const prev = left;
        left = (x) => prev(x) / right(x);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): (x: number) => number {
    if (matchOp('+')) return parseUnary();
    if (matchOp('-')) {
      const inner = parseUnary();
      return (x) => -inner(x);
    }
    return parsePower();
  }

  function parsePower(): (x: number) => number {
    const base = parsePrimary();
    if (matchOp('^')) {
      const exp = parseUnary();
      return (x) => {
        const b = base(x);
        const e = exp(x);
        return b < 0 && Math.abs(e - Math.round(e)) > 1e-9 ? NaN : Math.pow(b, e);
      };
    }
    return base;
  }

  function parsePrimary(): (x: number) => number {
    const tk = peek();
    if (tk.t === 'num') {
      next();
      return () => tk.v;
    }
    if (tk.t === 'id') {
      next();
      const name = tk.v.toLowerCase();
      if (matchOp('(')) {
        const args: Array<(x: number) => number> = [];
        if (!matchOp(')')) {
          args.push(parseTernary());
          while (matchOp(',')) args.push(parseTernary());
          matchOp(')');
        }
        if (name === 'max' && args.length >= 2) return (x) => Math.max(...args.map((fn) => fn(x)));
        if (name === 'min' && args.length >= 2) return (x) => Math.min(...args.map((fn) => fn(x)));
        if (name === 'pow' && args.length >= 2) return (x) => Math.pow(args[0](x), args[1](x));
        const fn1 = FUNCS_1[name];
        const a0 = args[0] || (() => 0);
        return fn1 ? (x) => fn1(a0(x)) : a0;
      }
      if (name === 'pi') return () => Math.PI;
      if (name === 'e') return () => Math.E;
      if (name === 'x' || name === 't' || name === 'u' || name === 'theta') return (x) => x;
      return () => 0;
    }
    if (matchOp('(')) {
      const inner = parseTernary();
      matchOp(')');
      return inner;
    }
    next();
    return () => 0;
  }

  try {
    return parseTernary();
  } catch {
    return () => NaN;
  }
}

// ---------------- Helpers ----------------

function toneColor(tone?: Tone): string {
  if (tone === 'ochre' || tone === 'pos') return 'var(--ochre)';
  if (tone === 'danger' || tone === 'neg') return 'var(--danger)';
  if (tone === 'muted' || tone === 'neutral') return 'var(--ink-muted)';
  return 'var(--ink-main)';
}

function formatNum(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  if (Math.abs(v - Math.round(v)) < 1e-6) return String(Math.round(v));
  return Number(v.toFixed(2)).toString();
}

function normalizeTicks(ticks: Array<number | PlotTick> | undefined, min: number, max: number): PlotTick[] {
  if (Array.isArray(ticks)) {
    return ticks
      .map((t) => (typeof t === 'number' ? { at: t, label: formatNum(t) } : { at: t.at, label: t.label ?? formatNum(t.at) }))
      .filter((t) => t.at >= min - 1e-6 && t.at <= max + 1e-6);
  }
  const span = max - min;
  if (span <= 0) return [];
  const rawStep = span / 5;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const out: PlotTick[] = [];
  const first = Math.ceil(min / step) * step;
  for (let v = first; v <= max + 1e-7; v += step) {
    if (Math.abs(v) < step * 1e-4) continue; // skip 0 on axes
    out.push({ at: v, label: formatNum(v) });
  }
  return out;
}

function pointOffset(pos: PlotPoint['pos'] = 'tr'): { dx: number; dy: number; anchor: 'start' | 'middle' | 'end' } {
  switch (pos) {
    case 'top':
      return { dx: 0, dy: -9, anchor: 'middle' };
    case 'bottom':
      return { dx: 0, dy: 15, anchor: 'middle' };
    case 'left':
      return { dx: -8, dy: 4, anchor: 'end' };
    case 'right':
      return { dx: 8, dy: 4, anchor: 'start' };
    case 'tl':
      return { dx: -7, dy: -7, anchor: 'end' };
    case 'bl':
      return { dx: -7, dy: 14, anchor: 'end' };
    case 'br':
      return { dx: 7, dy: 14, anchor: 'start' };
    case 'tr':
    default:
      return { dx: 7, dy: -7, anchor: 'start' };
  }
}

// ---------------- Right-Triangle Sub-Renderer ----------------

const TriangleCard: React.FC<{ item: TriangleSpec }> = ({ item }) => {
  const W = 250;
  const H = 176;
  // Vertices: A (left-bottom acute angle), C (right-bottom 90 deg), B (right-top)
  const offset = (item.opposite?.length ?? 0) > 4 ? 19 : 0;
  const ax = 36 - offset;
  const ay = 134;
  const cx = 186 - offset;
  const cy = 134;
  const bx = cx;
  const by = 34;

  return (
    <div className="math-plot-tri-card">
      {item.subtitle && <div className="math-plot-sub">{item.subtitle}</div>}
      <svg viewBox={`0 0 ${W} ${H}`} className="math-plot-svg" role="img" aria-label={item.subtitle || '辅助直角三角形'}>
        {/* Shaded interior */}
        <polygon points={`${ax},${ay} ${cx},${cy} ${bx},${by}`} fill="var(--ochre)" fillOpacity={0.07} />
        {/* Right-angle square at C */}
        <polyline
          points={`${cx - 12},${cy} ${cx - 12},${cy - 12} ${cx},${cy - 12}`}
          fill="none"
          stroke="var(--ink-muted)"
          strokeWidth={1.2}
        />
        {/* Acute angle arc at A */}
        <path
          d={`M ${ax + 26} ${ay} A 26 26 0 0 0 ${ax + 21.6} ${ay - 14.4}`}
          fill="none"
          stroke="var(--ochre)"
          strokeWidth={1.5}
        />
        <text x={ax + 33} y={ay - 5} fill="var(--ochre)" fontSize={13} fontStyle="italic" fontWeight={600}>
          {item.angle || 't'}
        </text>
        {/* Triangle edges */}
        <polygon
          points={`${ax},${ay} ${cx},${cy} ${bx},${by}`}
          fill="none"
          stroke="var(--ink-main)"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        {/* Adjacent (bottom) */}
        <text x={(ax + cx) / 2} y={ay + 21} textAnchor="middle" fill="var(--ink-main)" fontSize={12.5}>
          {item.adjacent}
        </text>
        {/* Opposite (right) */}
        <text x={cx + 10} y={(by + cy) / 2 + 4} textAnchor="start" fill="var(--ink-main)" fontSize={12.5}>
          {item.opposite}
        </text>
        {/* Hypotenuse (top-left) */}
        <text x={(ax + bx) / 2 - 10} y={(ay + by) / 2 - 8} textAnchor="end" fill="var(--ochre)" fontSize={12.5} fontWeight={600}>
          {item.hypotenuse}
        </text>
      </svg>
      {item.note && <div className="math-plot-tri-note">{item.note}</div>}
    </div>
  );
};

// ---------------- Cartesian Panel Sub-Renderer ----------------

const CartesianPanel: React.FC<{
  spec: MathPlotPanelSpec;
  uid: string;
  height: number;
  compact: boolean;
}> = ({ spec, uid, height, compact }) => {
  const riemannCfg = spec.riemann;
  const [riemannN, setRiemannN] = useState<number>(riemannCfg?.n ?? 8);
  const [riemannMode, setRiemannMode] = useState<'left' | 'mid' | 'right'>(riemannCfg?.sample ?? 'right');

  const W = compact ? 340 : 620;
  const H = height;
  const padL = 40;
  const padR = 26;
  const padT = 22;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const [xMin, xMax] = spec.domain || [-2, 2];
  const [yMin, yMax] = spec.range || [-1.5, 2.5];
  const spanX = Math.max(1e-6, xMax - xMin);
  const spanY = Math.max(1e-6, yMax - yMin);

  const sx = (x: number) => padL + ((x - xMin) / spanX) * plotW;
  const sy = (y: number) => padT + ((yMax - y) / spanY) * plotH;

  const xAxisY = Math.min(padT + plotH, Math.max(padT, sy(0)));
  const yAxisX = Math.min(padL + plotW, Math.max(padL, sx(0)));
  const showXAxis = yMin <= 0 && yMax >= 0;
  const showYAxis = xMin <= 0 && xMax >= 0;

  const xTicks = useMemo(() => normalizeTicks(spec.xTicks, xMin, xMax), [spec.xTicks, xMin, xMax]);
  const yTicks = useMemo(() => normalizeTicks(spec.yTicks, yMin, yMax), [spec.yTicks, yMin, yMax]);

  const shadePaths = useMemo(() => {
    return (spec.shades || []).map((sh, idx) => {
      const fnTop = compileMathExpr(sh.expr);
      const fnBot = compileMathExpr(sh.lowerExpr || '0');
      const a = Math.max(xMin, Math.min(sh.from, sh.to));
      const b = Math.min(xMax, Math.max(sh.from, sh.to));
      const steps = 120;
      const topPts: string[] = [];
      const botPts: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const x = a + ((b - a) * i) / steps;
        const yt = Math.max(yMin - spanY * 0.25, Math.min(yMax + spanY * 0.25, fnTop(x)));
        const yb = Math.max(yMin - spanY * 0.25, Math.min(yMax + spanY * 0.25, fnBot(x)));
        if (Number.isFinite(yt) && Number.isFinite(yb)) {
          topPts.push(`${sx(x).toFixed(1)},${sy(yt).toFixed(1)}`);
          botPts.unshift(`${sx(x).toFixed(1)},${sy(yb).toFixed(1)}`);
        }
      }
      const d = topPts.length > 1 ? `M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z` : '';
      return { key: `sh_${idx}`, d, sh };
    });
  }, [spec.shades, xMin, xMax, yMin, yMax, spanX, spanY, plotW, plotH]);

  const riemannData = useMemo(() => {
    if (!riemannCfg) return null;
    const fn = compileMathExpr(riemannCfg.expr);
    const n = Math.max(1, Math.min(60, riemannN));
    const a = riemannCfg.from;
    const b = riemannCfg.to;
    const dx = (b - a) / n;
    let sum = 0;
    const bars: Array<{ x: number; y: number; w: number; h: number; neg: boolean }> = [];
    for (let i = 0; i < n; i++) {
      const x0 = a + i * dx;
      const x1 = x0 + dx;
      const xi = riemannMode === 'left' ? x0 : riemannMode === 'mid' ? 0.5 * (x0 + x1) : x1;
      const val = fn(xi);
      if (!Number.isFinite(val)) continue;
      sum += val * dx;
      const y0 = sy(Math.max(0, val));
      const y1 = sy(Math.min(0, val));
      bars.push({
        x: sx(x0),
        y: y0,
        w: Math.max(1, sx(x1) - sx(x0)),
        h: Math.max(0.5, y1 - y0),
        neg: val < 0,
      });
    }
    return { bars, sum };
  }, [riemannCfg, riemannN, riemannMode, xMin, xMax, yMin, yMax, plotW, plotH]);

  const curveSegments = useMemo(() => {
    return (spec.curves || []).map((cv, idx) => {
      const fn = compileMathExpr(cv.expr);
      const a = cv.domain ? Math.max(xMin, cv.domain[0]) : xMin;
      const b = cv.domain ? Math.min(xMax, cv.domain[1]) : xMax;
      const steps = compact ? 220 : 320;
      const subpaths: string[] = [];
      let cur: string[] = [];
      let prevX = NaN;
      let prevY = NaN;
      const yLo = yMin - spanY * 0.45;
      const yHi = yMax + spanY * 0.45;

      for (let i = 0; i <= steps; i++) {
        const x = a + ((b - a) * i) / steps;
        const y = fn(x);
        if (!Number.isFinite(y) || y < yLo || y > yHi) {
          if (cur.length > 1) subpaths.push(`M ${cur.join(' L ')}`);
          cur = [];
          prevY = NaN;
          continue;
        }
        if (Number.isFinite(prevY) && Math.abs(y - prevY) > spanY * 0.42) {
          const midY = fn(0.5 * (prevX + x));
          const isJump =
            !Number.isFinite(midY) ||
            Math.abs(midY - 0.5 * (prevY + y)) > 0.35 * Math.abs(y - prevY);
          if (isJump) {
            if (cur.length > 1) subpaths.push(`M ${cur.join(' L ')}`);
            cur = [];
          }
        }
        cur.push(`${sx(x).toFixed(1)},${sy(y).toFixed(1)}`);
        prevX = x;
        prevY = y;
      }
      if (cur.length > 1) subpaths.push(`M ${cur.join(' L ')}`);
      return { key: `cv_${idx}`, d: subpaths.join(' '), cv };
    });
  }, [spec.curves, xMin, xMax, yMin, yMax, spanX, spanY, plotW, plotH, compact]);

  const clipId = `clip_${uid}`;
  const patPosId = `pat_pos_${uid}`;
  const patNegId = `pat_neg_${uid}`;
  const arrowId = `arr_${uid}`;

  return (
    <div className="math-plot-panel">
      {spec.subtitle && <div className="math-plot-sub">{spec.subtitle}</div>}

      {riemannCfg?.interactive && riemannData && (
        <div className="math-plot-controls">
          <label className="math-plot-slider-lbl">
            <span>分割数 n = <strong>{riemannN}</strong></span>
            <input
              type="range"
              min={2}
              max={40}
              step={1}
              value={riemannN}
              onChange={(e) => setRiemannN(Number(e.target.value))}
              aria-label="分割矩形份数 n"
            />
          </label>
          <div className="math-plot-mode-group" role="group" aria-label="取样点位置">
            {([
              ['left', '左端点'],
              ['mid', '中点'],
              ['right', '右端点'],
            ] as const).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                className={`math-plot-pill ${riemannMode === m ? 'active' : ''}`}
                onClick={() => setRiemannMode(m)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <span className="math-plot-readout">
            S<sub>{riemannN}</sub> ≈ <strong>{riemannData.sum.toFixed(4)}</strong>
            {riemannCfg.exact !== undefined && (
              <span className="math-plot-exact">
                （精确值 {riemannCfg.exactLabel || riemannCfg.exact.toFixed(4)}）
              </span>
            )}
          </span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="math-plot-svg"
        role="img"
        aria-label={spec.subtitle || '函数与几何示意图'}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={padL} y={padT} width={plotW} height={plotH} />
          </clipPath>
          <pattern id={patPosId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="var(--ochre)" strokeWidth="1" strokeOpacity="0.22" />
          </pattern>
          <pattern id={patNegId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="var(--danger)" strokeWidth="1" strokeOpacity="0.22" />
          </pattern>
          <marker id={arrowId} viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1.2 L 7 4 L 0 6.8 z" fill="var(--ink-muted)" />
          </marker>
        </defs>

        {/* Subtle grid */}
        {spec.grid !== false && (
          <g className="math-plot-grid">
            {xTicks.map((t, i) => (
              <line
                key={`gx_${i}`}
                x1={sx(t.at)}
                y1={padT}
                x2={sx(t.at)}
                y2={padT + plotH}
                stroke="var(--border)"
                strokeWidth={0.8}
              />
            ))}
            {yTicks.map((t, i) => (
              <line
                key={`gy_${i}`}
                x1={padL}
                y1={sy(t.at)}
                x2={padL + plotW}
                y2={sy(t.at)}
                stroke="var(--border)"
                strokeWidth={0.8}
              />
            ))}
          </g>
        )}

        {/* Clipped geometric plot content */}
        <g clipPath={`url(#${clipId})`}>
          {/* Shaded integral regions (fill + subtle directional hatch for accessibility) */}
          {shadePaths.map(({ key, d, sh }) => {
            if (!d) return null;
            const isNeg = sh.tone === 'neg';
            const isNeutral = sh.tone === 'neutral';
            const baseColor = isNeg ? 'var(--danger)' : isNeutral ? 'var(--ink-muted)' : 'var(--ochre)';
            return (
              <g key={key}>
                <path d={d} fill={baseColor} fillOpacity={isNeutral ? 0.1 : 0.13} />
                {!isNeutral && <path d={d} fill={`url(#${isNeg ? patNegId : patPosId})`} />}
              </g>
            );
          })}

          {/* Explicit rectangles (e.g. Mean Value Theorem equal-area rectangle) */}
          {(spec.rects || []).map((rc, i) => {
            const rx = sx(Math.min(rc.x0, rc.x1));
            const rw = Math.abs(sx(rc.x1) - sx(rc.x0));
            const ry = sy(Math.max(rc.y0, rc.y1));
            const rh = Math.abs(sy(rc.y1) - sy(rc.y0));
            const strokeCol = rc.tone === 'neutral' ? 'var(--ink-secondary)' : 'var(--ochre)';
            return (
              <rect
                key={`rc_${i}`}
                x={rx}
                y={ry}
                width={rw}
                height={rh}
                fill={strokeCol}
                fillOpacity={0.08}
                stroke={strokeCol}
                strokeWidth={1.4}
                strokeDasharray={rc.style === 'dashed' ? '5 4' : undefined}
              />
            );
          })}

          {/* Riemann sum rectangles */}
          {riemannData?.bars.map((b, i) => (
            <rect
              key={`rm_${i}`}
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              fill={b.neg ? 'var(--danger)' : 'var(--ochre)'}
              fillOpacity={0.18}
              stroke={b.neg ? 'var(--danger)' : 'var(--ochre)'}
              strokeWidth={0.9}
              strokeOpacity={0.65}
            />
          ))}

          {/* Vertical helper / asymptote lines */}
          {(spec.vLines || []).map((vl, i) => {
            const x = sx(vl.x);
            const y1 = vl.yFrom !== undefined ? sy(vl.yFrom) : padT;
            const y2 = vl.yTo !== undefined ? sy(vl.yTo) : padT + plotH;
            const col = vl.style === 'asymptote' ? 'var(--danger)' : toneColor(vl.tone || 'muted');
            return (
              <line
                key={`vl_${i}`}
                x1={x}
                y1={y1}
                x2={x}
                y2={y2}
                stroke={col}
                strokeWidth={vl.style === 'asymptote' ? 1.35 : 1.1}
                strokeDasharray={vl.style === 'solid' ? undefined : vl.style === 'asymptote' ? '5 3' : '4 4'}
              />
            );
          })}

          {/* Horizontal helper lines */}
          {(spec.hLines || []).map((hl, i) => {
            const y = sy(hl.y);
            const x1 = hl.xFrom !== undefined ? sx(hl.xFrom) : padL;
            const x2 = hl.xTo !== undefined ? sx(hl.xTo) : padL + plotW;
            return (
              <line
                key={`hl_${i}`}
                x1={x1}
                y1={y}
                x2={x2}
                y2={y}
                stroke={toneColor(hl.tone || 'muted')}
                strokeWidth={1.15}
                strokeDasharray={hl.style === 'solid' ? undefined : '4 4'}
              />
            );
          })}

          {/* Arbitrary segments */}
          {(spec.segments || []).map((sg, i) => (
            <line
              key={`sg_${i}`}
              x1={sx(sg.from[0])}
              y1={sy(sg.from[1])}
              x2={sx(sg.to[0])}
              y2={sy(sg.to[1])}
              stroke={toneColor(sg.tone)}
              strokeWidth={1.4}
              strokeDasharray={sg.style === 'dashed' ? '4 3' : undefined}
            />
          ))}

          {/* Function curves */}
          {curveSegments.map(({ key, d, cv }) =>
            d ? (
              <path
                key={key}
                d={d}
                fill="none"
                stroke={toneColor(cv.tone)}
                strokeWidth={cv.width ?? 2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={
                  cv.style === 'dashed' ? '6 4' : cv.style === 'dotted' ? '2 3' : undefined
                }
              />
            ) : null
          )}
        </g>

        {/* Coordinate axes */}
        {showXAxis && (
          <line
            x1={padL}
            y1={xAxisY}
            x2={padL + plotW + 6}
            y2={xAxisY}
            stroke="var(--ink-muted)"
            strokeWidth={1.2}
            markerEnd={`url(#${arrowId})`}
          />
        )}
        {showYAxis && (
          <line
            x1={yAxisX}
            y1={padT + plotH}
            x2={yAxisX}
            y2={padT - 6}
            stroke="var(--ink-muted)"
            strokeWidth={1.2}
            markerEnd={`url(#${arrowId})`}
          />
        )}

        {/* Origin O */}
        {showXAxis && showYAxis && (
          <text x={yAxisX - 6} y={xAxisY + 13} textAnchor="end" fill="var(--ink-muted)" fontSize={11}>
            O
          </text>
        )}

        {/* Axis labels */}
        {showXAxis && (
          <text
            x={padL + plotW + 10}
            y={xAxisY + 4}
            fill="var(--ink-secondary)"
            fontSize={12}
            fontStyle="italic"
          >
            {spec.xLabel || 'x'}
          </text>
        )}
        {showYAxis && (
          <text
            x={yAxisX + 7}
            y={padT - 4}
            fill="var(--ink-secondary)"
            fontSize={12}
            fontStyle="italic"
          >
            {spec.yLabel || 'y'}
          </text>
        )}

        {/* Ticks */}
        {xTicks.map((t, i) => {
          const x = sx(t.at);
          return (
            <g key={`xt_${i}`}>
              <line x1={x} y1={xAxisY - 3} x2={x} y2={xAxisY + 3} stroke="var(--ink-muted)" strokeWidth={1} />
              {t.label && (
                <text x={x} y={xAxisY + 15} textAnchor="middle" fill="var(--ink-muted)" fontSize={11}>
                  {t.label}
                </text>
              )}
            </g>
          );
        })}
        {yTicks.map((t, i) => {
          const y = sy(t.at);
          return (
            <g key={`yt_${i}`}>
              <line x1={yAxisX - 3} y1={y} x2={yAxisX + 3} y2={y} stroke="var(--ink-muted)" strokeWidth={1} />
              {t.label && (
                <text x={yAxisX - 6} y={y + 3.5} textAnchor="end" fill="var(--ink-muted)" fontSize={11}>
                  {t.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Shade labels */}
        {(spec.shades || []).map((sh, i) => {
          if (!sh.label) return null;
          const lx = sh.labelAt ? sx(sh.labelAt[0]) : sx(0.5 * (sh.from + sh.to));
          const ly = sh.labelAt ? sy(sh.labelAt[1]) : sy(0.35 * compileMathExpr(sh.expr)(0.5 * (sh.from + sh.to)));
          if (!Number.isFinite(lx) || !Number.isFinite(ly)) return null;
          const col = sh.tone === 'neg' ? 'var(--danger)' : sh.tone === 'neutral' ? 'var(--ink-secondary)' : 'var(--ochre)';
          return (
            <text key={`shl_${i}`} x={lx} y={ly} textAnchor="middle" fill={col} fontSize={11.5} fontWeight={600}>
              {sh.label}
            </text>
          );
        })}

        {/* Curve labels */}
        {(spec.curves || []).map((cv, i) => {
          if (!cv.label || !cv.labelAt) return null;
          return (
            <text
              key={`cvl_${i}`}
              x={sx(cv.labelAt[0])}
              y={sy(cv.labelAt[1])}
              fill={toneColor(cv.tone)}
              fontSize={11.5}
              fontWeight={600}
            >
              {cv.label}
            </text>
          );
        })}

        {/* VLine & HLine labels */}
        {(spec.vLines || []).map((vl, i) =>
          vl.label ? (
            <text
              key={`vll_${i}`}
              x={sx(vl.x) + 4}
              y={padT + 13}
              fill={vl.style === 'asymptote' ? 'var(--danger)' : toneColor(vl.tone || 'muted')}
              fontSize={11}
            >
              {vl.label}
            </text>
          ) : null
        )}
        {(spec.hLines || []).map((hl, i) =>
          hl.label ? (
            <text
              key={`hll_${i}`}
              x={padL + plotW - 4}
              y={sy(hl.y) - 5}
              textAnchor="end"
              fill={toneColor(hl.tone || 'ochre')}
              fontSize={11}
              fontWeight={600}
            >
              {hl.label}
            </text>
          ) : null
        )}

        {/* Points (solid or open hollow circles for discontinuities!) */}
        {(spec.points || []).map((pt, i) => {
          const px = sx(pt.x);
          const py = sy(pt.y);
          const col = toneColor(pt.tone);
          const off = pointOffset(pt.pos);
          return (
            <g key={`pt_${i}`}>
              <circle
                cx={px}
                cy={py}
                r={pt.open ? 4 : 3.6}
                fill={pt.open ? 'var(--bg-surface)' : col}
                stroke={col}
                strokeWidth={1.8}
              />
              {pt.label && (
                <text
                  x={px + off.dx}
                  y={py + off.dy}
                  textAnchor={off.anchor}
                  fill={col}
                  fontSize={11.5}
                  fontWeight={500}
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Free text annotations */}
        {(spec.annotations || []).map((an, i) => (
          <text
            key={`an_${i}`}
            x={sx(an.x)}
            y={sy(an.y)}
            textAnchor={an.align || 'middle'}
            fill={toneColor(an.tone)}
            fontSize={11.5}
            fontWeight={500}
          >
            {an.text}
          </text>
        ))}
      </svg>
    </div>
  );
};

// ---------------- Main Exported Component ----------------

export const MathPlotFigure: React.FC<{ rawJson: string }> = React.memo(({ rawJson }) => {
  const uid = useId().replace(/[^A-Za-z0-9]/g, '');

  const spec = useMemo<MathPlotSpec | null>(() => {
    try {
      const parsed = JSON.parse(rawJson);
      return parsed && typeof parsed === 'object' ? (parsed as MathPlotSpec) : null;
    } catch {
      return null;
    }
  }, [rawJson]);

  if (!spec) {
    return null;
  }

  const panels: MathPlotPanelSpec[] =
    Array.isArray(spec.panels) && spec.panels.length > 0 ? spec.panels : [spec];
  const isMulti = panels.length > 1;
  const height = spec.height || (isMulti ? 210 : 236);

  return (
    <figure className="math-plot-figure">
      {spec.title && (
        <div className="math-plot-head">
          <span className="math-plot-kicker">几何直观</span>
          <span className="math-plot-title">{spec.title}</span>
        </div>
      )}

      {spec.kind === 'triangle' && Array.isArray(spec.triangles) && spec.triangles.length > 0 ? (
        <div className={`math-plot-grid-wrap cols-${Math.min(3, spec.triangles.length)}`}>
          {spec.triangles.map((tri, i) => (
            <TriangleCard key={i} item={tri} />
          ))}
        </div>
      ) : (
        <div className={`math-plot-grid-wrap cols-${Math.min(3, panels.length)}`}>
          {panels.map((p, idx) =>
            p.kind === 'triangle' ? (
              <TriangleCard
                key={idx}
                item={{
                  subtitle: p.subtitle,
                  angle: p.angle,
                  opposite: p.opposite || '',
                  adjacent: p.adjacent || '',
                  hypotenuse: p.hypotenuse || '',
                  note: p.note,
                }}
              />
            ) : (
              <CartesianPanel
                key={idx}
                spec={p}
                uid={`${uid}_${idx}`}
                height={height}
                compact={isMulti}
              />
            )
          )}
        </div>
      )}

      {spec.caption && <figcaption className="math-plot-caption">{spec.caption}</figcaption>}
    </figure>
  );
});
