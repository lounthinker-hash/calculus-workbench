import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Loader2, RefreshCw } from 'lucide-react';
import type { BlueprintVisual, MasteryKind, VisualNode } from '../types';
import { MathMarkdown } from './MathMarkdown';

interface ConceptGraphFigureProps {
  visual: BlueprintVisual;
  atriEnabled?: boolean;
  isAutoFallback?: boolean;
  extracting?: boolean;
  onExtractVisual?: (force: boolean) => void;
  onAskAgyNode: (node: VisualNode) => void;
  onCycleMastery: (nodeId: string, next: MasteryKind) => void;
}

interface ComputedEdge {
  key: string;
  d: string;
  mx: number;
  my: number;
  pillW: number;
  label?: string;
  style: 'solid' | 'dashed';
  from: string;
  to: string;
}

const MASTERY_META: Record<MasteryKind, { label: string; next: MasteryKind }> = {
  solid: { label: '已稳', next: 'watch' },
  watch: { label: '盯防', next: 'new' },
  new: { label: '新学', next: 'solid' },
};

function estimateLabelWidth(label: string): number {
  let width = 0;
  for (const ch of label) {
    if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) {
      width += 10.6;
    } else if (/[A-Z]/.test(ch)) {
      width += 6.8;
    } else {
      width += 5.8;
    }
  }
  return Math.max(40, Math.ceil(width + 16));
}

function evalCubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

function boxesOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  pad = 4
): boolean {
  return (
    Math.abs(ax - bx) < (aw + bw) / 2 + pad &&
    Math.abs(ay - by) < (ah + bh) / 2 + pad
  );
}

function cleanStageLabel(raw: string, idx: number): string {
  const stripped = (raw || '').replace(/^STAGE\s+[IVX\d]+\s*[·:：\-–—]\s*/i, '').trim();
  const cnNum = ['一', '二', '三', '四', '五'][idx] || String(idx + 1);
  return stripped ? `${cnNum}、${stripped}` : `阶段 ${cnNum}`;
}

export const ConceptGraphFigure: React.FC<ConceptGraphFigureProps> = ({
  visual,
  atriEnabled = true,
  isAutoFallback = false,
  extracting = false,
  onExtractVisual,
  onAskAgyNode,
  onCycleMastery,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const layerRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [paths, setPaths] = useState<ComputedEdge[]>([]);
  const [svgSize, setSvgSize] = useState({ w: 0, h: 0 });

  const layers = visual.graph?.layers || [];
  const edges = visual.graph?.edges || [];

  const recomputeEdges = () => {
    const container = canvasRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    setSvgSize({ w: cRect.width, h: cRect.height });

    // Map each node id to its parent layer element so edge pills stay strictly in the clean inter-layer channel
    const nodeToLayer: Record<string, string> = {};
    const layerIndex: Record<string, number> = {};
    layers.forEach((layer, idx) => {
      layerIndex[layer.id] = idx;
      for (const n of layer.nodes) nodeToLayer[n.id] = layer.id;
    });

    const computed: ComputedEdge[] = [];
    const placedBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];
    const pillH = 20;
    const railCount = { left: 0, right: 0 };

    const placePill = (mx0: number, my0: number, pillW: number) => {
      const safeMinX = pillW / 2 + 8;
      const safeMaxX = Math.max(safeMinX, cRect.width - pillW / 2 - 8);
      const offsets: Array<[number, number]> = [];
      // Nearest-first scan across the whole channel width so crowded gaps still find a free slot.
      for (let step = 0; step * 8 <= cRect.width; step++) {
        for (const dy of [0, -12, 12]) {
          if (step === 0) offsets.push([0, dy]);
          else offsets.push([-step * 8, dy], [step * 8, dy]);
        }
      }
      for (const [dx, dy] of offsets) {
        const tryX = Math.min(Math.max(mx0 + dx, safeMinX), safeMaxX);
        const tryY = my0 + dy;
        if (!placedBoxes.some((b) => boxesOverlap(tryX, tryY, pillW, pillH, b.x, b.y, b.w, b.h, 5))) {
          return { mx: tryX, my: tryY };
        }
      }
      return { mx: Math.min(Math.max(mx0, safeMinX), safeMaxX), my: my0 };
    };

    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      const fromEl = nodeRefs.current[edge.from];
      const toEl = nodeRefs.current[edge.to];
      if (!fromEl || !toEl) continue;

      const fRect = fromEl.getBoundingClientRect();
      const tRect = toEl.getBoundingClientRect();

      const x1 = fRect.left - cRect.left + fRect.width / 2;
      const y1 = fRect.bottom - cRect.top;
      const x2 = tRect.left - cRect.left + tRect.width / 2;
      const y2 = tRect.top - cRect.top;

      const pillW = edge.label ? estimateLabelWidth(edge.label) : 0;
      const fromIdx = layerIndex[nodeToLayer[edge.from]] ?? 0;
      const toIdx = layerIndex[nodeToLayer[edge.to]] ?? 0;

      // Same-row horizontal connection fallback if target is roughly on the same vertical band
      let d: string;
      let mx: number;
      let my: number;
      if (Math.abs(fRect.top - tRect.top) < 28) {
        const leftToRight = fRect.left < tRect.left;
        const bx1 = fRect.left - cRect.left + fRect.width * (leftToRight ? 0.62 : 0.38);
        const bx2 = tRect.left - cRect.left + tRect.width * (leftToRight ? 0.38 : 0.62);
        const by = Math.max(fRect.bottom, tRect.bottom) - cRect.top;
        mx = (bx1 + bx2) / 2;
        my = by + 20;
        d = `M ${bx1} ${by} Q ${mx} ${by + 30}, ${bx2} ${by + 3}`;
        if (edge.label) ({ mx, my } = placePill(mx, my, pillW));
      } else if (Math.abs(toIdx - fromIdx) >= 2 || toIdx < fromIdx) {
        // Edge skips a stage or points back upward: route it along the side gutter so it never cuts through cards.
        const side: 'left' | 'right' = x1 <= cRect.width / 2 ? 'left' : 'right';
        const k = Math.min(railCount[side]++, 2);
        const railX = side === 'left' ? 6 + k * 4 : cRect.width - 6 - k * 4;
        const sx = side === 'left' ? fRect.left - cRect.left : fRect.right - cRect.left;
        const sy = fRect.top - cRect.top + Math.min(fRect.height / 2, 26);
        const tx = side === 'left' ? tRect.left - cRect.left - 3 : tRect.right - cRect.left + 3;
        const ty = tRect.top - cRect.top + Math.min(tRect.height / 2, 26);
        const r = 8;
        const dir = side === 'left' ? 1 : -1;
        const down = ty > sy ? 1 : -1;
        d = [
          `M ${sx} ${sy}`,
          `H ${railX + dir * r}`,
          `Q ${railX} ${sy}, ${railX} ${sy + down * r}`,
          `V ${ty - down * r}`,
          `Q ${railX} ${ty}, ${railX + dir * r} ${ty}`,
          `H ${tx}`,
        ].join(' ');
        // Pill sits in the first inter-stage gap next to the rail.
        const neighborIdx = fromIdx + (toIdx > fromIdx ? 1 : -1);
        const upperLayer = layers[Math.min(fromIdx, neighborIdx)];
        const lowerLayer = layers[Math.max(fromIdx, neighborIdx)];
        const upperEl = upperLayer ? layerRefs.current[upperLayer.id] : null;
        const lowerEl = lowerLayer ? layerRefs.current[lowerLayer.id] : null;
        const gTop = upperEl ? upperEl.getBoundingClientRect().bottom - cRect.top : sy;
        const gBot = lowerEl ? lowerEl.getBoundingClientRect().top - cRect.top : gTop + 40;
        mx = side === 'left' ? railX + pillW / 2 + 6 : railX - pillW / 2 - 6;
        my = (gTop + gBot) / 2;
        if (edge.label) ({ mx, my } = placePill(mx, my, pillW));
      } else {
        // Compute clean gap between source layer bottom and target layer top
        const fromLayerEl = layerRefs.current[nodeToLayer[edge.from]];
        const toLayerEl = layerRefs.current[nodeToLayer[edge.to]];
        const gapTop = fromLayerEl ? fromLayerEl.getBoundingClientRect().bottom - cRect.top : y1;
        const gapBot = toLayerEl ? toLayerEl.getBoundingClientRect().top - cRect.top : y2;
        const gapMid = (gapTop + gapBot) / 2;

        // Curve enters steeply through the gap so it stays clear of the target layer's left-aligned title label
        const c1y = y1 + Math.max(20, (gapMid - y1) * 0.9);
        const c2y = y2 - Math.max(20, (y2 - gapMid) * 0.9);
        const targetY = y2 - 3;
        d = `M ${x1} ${y1} C ${x1} ${c1y}, ${x2} ${c2y}, ${x2} ${targetY}`;

        // Place edge pill strictly inside the white inter-layer gap (never overlapping stage headers or borders!)
        const tMid = (gapMid - y1) / Math.max(1, targetY - y1);
        const clampedT = Math.min(0.75, Math.max(0.25, tMid));
        mx = evalCubic(x1, x1, x2, x2, clampedT);
        my = gapBot > gapTop + 22 ? gapMid : evalCubic(y1, c1y, c2y, targetY, clampedT);

        if (edge.label) ({ mx, my } = placePill(mx, my, pillW));
      }

      if (edge.label) {
        placedBoxes.push({ x: mx, y: my, w: pillW, h: pillH });
      }

      computed.push({
        key: `${edge.from}-${edge.to}-${i}`,
        d,
        mx,
        my,
        pillW,
        label: edge.label,
        style: edge.style === 'dashed' ? 'dashed' : 'solid',
        from: edge.from,
        to: edge.to,
      });
    }
    setPaths(computed);
  };

  useLayoutEffect(() => {
    recomputeEdges();
    const container = canvasRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => recomputeEdges());
    ro.observe(container);
    const timer = window.setTimeout(recomputeEdges, 180);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [visual]);

  if (layers.length === 0) return null;

  const connectedNodeIds = new Set<string>();
  if (selectedId) {
    connectedNodeIds.add(selectedId);
    for (const edge of edges) {
      if (edge.from === selectedId) connectedNodeIds.add(edge.to);
      if (edge.to === selectedId) connectedNodeIds.add(edge.from);
    }
  }

  return (
    <figure className="paper-figure">
      <div className="paper-figure-topbar">
        <div className="fig-title-group">
          <span className="fig-tag">本节知识决策框架</span>
          {isAutoFallback && onExtractVisual && (
            <button
              type="button"
              className="fig-upgrade-link"
              disabled={extracting}
              title="让 AI 按教研骨架重新抽取更完整的结构化决策图谱"
              onClick={() => onExtractVisual(true)}
            >
              {extracting ? (
                <Loader2 size={11} className="spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={11} aria-hidden="true" />
              )}
              <span>升级完整图谱</span>
            </button>
          )}
        </div>
        <div className="fig-legend">
          <span className="legend-dot dot-solid">已稳</span>
          <span className="legend-dot dot-watch">盯防</span>
          <span className="legend-dot dot-new">新学</span>
        </div>
      </div>

      <div className="fig-canvas" ref={canvasRef}>
        {/* Vector Edge Overlay: render all paths first, then all label pills on top */}
        <svg className="fig-edges-svg" width={svgSize.w} height={svgSize.h} aria-hidden="true">
          <defs>
            <marker
              id="ccf-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5.5"
              markerHeight="5.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.4 L 8.2 5 L 0 8.6 z" fill="var(--graph-edge)" />
            </marker>
            <marker
              id="ccf-arrow-active"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.4 L 8.2 5 L 0 8.6 z" fill="var(--accent)" />
            </marker>
          </defs>

          <g className="fig-edge-lines">
            {paths.map((p) => {
              const active = Boolean(selectedId && (p.from === selectedId || p.to === selectedId));
              const dimmed = Boolean(selectedId && !active);
              return (
                <path
                  key={`line-${p.key}`}
                  d={p.d}
                  fill="none"
                  opacity={dimmed ? 0.18 : 1}
                  stroke={active ? 'var(--accent)' : 'var(--graph-edge)'}
                  strokeWidth={active ? 1.8 : 1.25}
                  strokeDasharray={p.style === 'dashed' ? '4 3' : undefined}
                  markerEnd={active ? 'url(#ccf-arrow-active)' : 'url(#ccf-arrow)'}
                />
              );
            })}
          </g>
        </svg>

        {/* Label pills live in their own layer above the cards (lines stay beneath the cards). */}
        <svg className="fig-edges-svg is-labels" width={svgSize.w} height={svgSize.h} aria-hidden="true">
          <g className="fig-edge-labels">
            {paths.map((p) => {
              if (!p.label) return null;
              const active = Boolean(selectedId && (p.from === selectedId || p.to === selectedId));
              const dimmed = Boolean(selectedId && !active);
              const halfW = p.pillW / 2;
              return (
                <g key={`label-${p.key}`} transform={`translate(${p.mx}, ${p.my})`} opacity={dimmed ? 0.25 : 1}>
                  <rect
                    x={-halfW}
                    y={-10}
                    width={p.pillW}
                    height={20}
                    rx={10}
                    fill="var(--bg-surface)"
                    stroke={active ? 'var(--accent)' : 'var(--hairline)'}
                    strokeWidth={active ? 1.15 : 0.9}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="10.5"
                    fontWeight={active ? 600 : 500}
                    fill={active ? 'var(--accent)' : 'var(--ink-secondary)'}
                  >
                    {p.label}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Layered Soft Grouping Stages */}
        <div className="fig-layers">
          {layers.map((layer, layerIdx) => {
            const tone = layer.tone || 'slate';
            return (
              <div
                key={layer.id}
                ref={(el) => {
                  layerRefs.current[layer.id] = el;
                }}
                className={`fig-layer tone-${tone}`}
              >
                <div className="fig-layer-label">{cleanStageLabel(layer.label, layerIdx)}</div>
                <div
                  className="fig-nodes-grid"
                  style={{
                    gridTemplateColumns:
                      layer.nodes.length === 1 ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                  }}
                >
                  {layer.nodes.map((node) => {
                    const mastery = node.mastery || 'new';
                    const isSelected = selectedId === node.id;
                    const isDimmed = Boolean(selectedId && !connectedNodeIds.has(node.id));
                    return (
                      <div
                        key={node.id}
                        ref={(el) => {
                          nodeRefs.current[node.id] = el;
                        }}
                        className={`fig-node tone-${tone} ${isSelected ? 'selected' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
                        onClick={(e) => {
                          if ((e.target as HTMLElement)?.closest?.('button')) return;
                          setSelectedId((curr) => (curr === node.id ? null : node.id));
                        }}
                      >
                        <div className="fig-node-head">
                          <button
                            type="button"
                            className="fig-node-title fig-node-title-btn"
                            aria-expanded={isSelected}
                            onClick={() => setSelectedId((curr) => (curr === node.id ? null : node.id))}
                          >
                            {node.title}
                          </button>
                          <button
                            type="button"
                            className={`mastery-pill mastery-${mastery}`}
                            title="点击切换掌握状态"
                            aria-label={`${node.title} 掌握状态：${MASTERY_META[mastery].label}，点击切换`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onCycleMastery(node.id, MASTERY_META[mastery].next);
                            }}
                          >
                            {MASTERY_META[mastery].label}
                          </button>
                        </div>

                        {node.formula && (
                          <div className="fig-node-formula">
                            <MathMarkdown content={`$${node.formula}$`} />
                          </div>
                        )}

                        {node.cue && <div className="fig-node-cue">{node.cue}</div>}

                        {isSelected && (
                          <div className="fig-node-actions">
                            <button
                              type="button"
                              className="node-action-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAskAgyNode(node);
                              }}
                            >
                              <span>{atriEnabled ? '问 Atri 此点' : '在陪学里追问此点'}</span>
                              <ArrowUpRight size={12} aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <figcaption className="paper-figcaption">
        点击任意节点高亮关联路径 · 点状态标签切换掌握度 · 选中后可让 {atriEnabled ? 'Atri' : '右侧陪学'} 在右栏实时展开
      </figcaption>
    </figure>
  );
};
