import { contentKey, readBlueprintDocument } from '../src/utils/blueprintDocument.ts';
import { getBaseVisual, getChapter, createChapter, updateChapter } from './storage.js';
import { problemKey } from './studyProgress.js';

export const maxBlueprintBytes = 2 * 1024 * 1024;

export function previewBlueprint(markdown, title) {
  if (typeof markdown !== 'string' || !markdown.trim()) {
    throw Object.assign(new Error('教研骨架为空'), { status: 400 });
  }
  if (Buffer.byteLength(markdown, 'utf8') > maxBlueprintBytes) {
    throw Object.assign(new Error('教研骨架超过 2 MB'), { status: 413 });
  }
  try {
    return readBlueprintDocument(markdown, title);
  } catch (error) {
    error.status = 400;
    throw error;
  }
}

const nodeIdentity = (node) => contentKey(node.title + '\n' + (node.formula || ''));
const pitfallIdentity = (pitfall) => contentKey(pitfall.title + '\n' + pitfall.checkAction);
const sourceIdentity = (source) => contentKey(source.category + '\n' + source.ref);

function mergeItems(previous, incoming, identity, prefix, append) {
  const kept = append ? [...previous] : [];
  const knownIds = new Set(previous.map((item) => item.id));
  const previousByIdentity = new Map(previous.map((item) => [identity(item), item]));
  const incomingIds = new Map();
  for (const item of incoming) {
    const key = identity(item);
    const existing = previousByIdentity.get(key);
    let id = existing?.id || item.id;
    if (!existing && knownIds.has(id)) {
      const base = prefix + '_' + key;
      id = base;
      let suffix = 1;
      while (knownIds.has(id)) id = base + '_' + suffix++;
    }
    incomingIds.set(item.id, id);
    knownIds.add(id);
    if (append && existing) continue;
    if (!kept.some((entry) => entry.id === id)) kept.push({ ...item, id });
  }
  return { kept, incomingIds };
}

function combineVisual(current, incoming, append) {
  if (!current) return incoming;
  const problems = mergeItems(current.problems, incoming.problems, problemKey, 'problem', append).kept;
  const pitfalls = mergeItems(current.pitfalls, incoming.pitfalls, pitfallIdentity, 'pit', append).kept;
  const nodes = mergeItems(
    current.graph.layers.flatMap((layer) => layer.nodes), incoming.graph.layers.flatMap((layer) => layer.nodes),
    nodeIdentity, 'node', append,
  );
  const layerIds = new Set(current.graph.layers.map((layer) => layer.id));
  const renderedNodes = new Set(append ? current.graph.layers.flatMap((layer) => layer.nodes.map((node) => node.id)) : []);
  const layers = append ? [...current.graph.layers] : [];
  for (const layer of incoming.graph.layers) {
    const mapped = layer.nodes.flatMap((node) => {
      const id = nodes.incomingIds.get(node.id);
      if (renderedNodes.has(id)) return [];
      renderedNodes.add(id);
      return [{ ...node, id }];
    });
    if (!mapped.length) continue;
    const base = 'layer_' + contentKey(layer.label);
    let layerId = layer.id;
    let suffix = 1;
    if (append && layerIds.has(layerId)) {
      layerId = base;
      while (layerIds.has(layerId)) layerId = base + '_' + suffix++;
    }
    layerIds.add(layerId);
    layers.push({ ...layer, id: layerId, nodes: mapped });
  }
  const edges = append ? [...current.graph.edges] : [];
  for (const edge of incoming.graph.edges) {
    const from = nodes.incomingIds.get(edge.from);
    const to = nodes.incomingIds.get(edge.to);
    if (!edges.some((entry) => entry.from === from && entry.to === to && entry.label === edge.label)) {
      edges.push({ ...edge, from, to });
    }
  }
  const sources = append ? [...current.sources] : [];
  for (const source of incoming.sources) {
    if (!sources.some((existing) => sourceIdentity(existing) === sourceIdentity(source))) sources.push(source);
  }
  return { ...(append ? current : incoming), graph: { layers, edges }, sources, problems, pitfalls };
}

const normalizeCompare = (value) => value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

export function importBlueprint(courseRoot, { title, markdown, mode, chapterId }) {
  const preview = previewBlueprint(markdown, title);
  if (mode === 'new-chapter') return createChapter(courseRoot, {
    title: preview.title.slice(0, 100),
    subtitle: '导入自五块教研骨架',
    blueprint: markdown,
    visual: preview.visual,
  });
  if (mode !== 'append' && mode !== 'replace') {
    throw Object.assign(new Error('教研骨架导入方式无效'), { status: 400 });
  }
  const saved = getChapter(courseRoot, chapterId);
  if (!saved) throw Object.assign(new Error('当前章节不存在，请重新选择'), { status: 404 });
  const append = mode === 'append';
  const separator = '\n\n---\n\n';
  const savedNorm = normalizeCompare(saved.blueprint);
  const incomingNorm = normalizeCompare(markdown);
  if (append && saved.visual && (savedNorm === incomingNorm || savedNorm.endsWith(separator + incomingNorm))) {
    return saved;
  }
  const visual = combineVisual(getBaseVisual(courseRoot, chapterId), preview.visual, append);
  const appendChunk = markdown.replace(/^\uFEFF/, '');
  const blueprint = append && saved.blueprint.trim() ? saved.blueprint + separator + appendChunk : markdown;
  return updateChapter(courseRoot, chapterId, { blueprint, visual, snapshot: true });
}
