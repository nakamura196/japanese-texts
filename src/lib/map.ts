export type Lang = 'en' | 'ja';

export interface BilingualText {
  ja: string;
  en: string;
}

export interface GraphNode {
  id: string;
  name: BilingualText;
  count: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  relation: string;
  count: number;
  status: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    assertions: number;
    proposed: number;
    plainOnly: number;
  };
}

export interface TableRow {
  from: string;
  relation: string;
  to: string;
  count: string;
  status: string;
  isProposed: boolean;
}

export type MapSide = 'left' | 'hub' | 'right';

const RELATION_LABELS: Record<string, BilingualText> = {
  samePoem: { en: 'same poem', ja: '同じ歌' },
  textOf: { en: 'text of', ja: '翻刻の本文' },
  identifies: { en: 'identifies', ja: '同じ箇所を指す' },
  commentaryOn: { en: 'commentary on', ja: '注釈' },
  mentionsPlace: { en: 'linked place', ja: '結ばれた場所' },
  sameAs: { en: 'same as', ja: '同一' },
  seeAlso: { en: 'see also', ja: '参照' },
};

const STATUS_LABELS: Record<string, BilingualText> = {
  verified: { en: 'verified', ja: '確認済み' },
  proposed: { en: 'proposed', ja: '候補' },
};

const COLUMN_HEADINGS: Record<MapSide, BilingualText> = {
  left: {
    ja: 'この箇所を指すデータ',
    en: 'Data that points to these passages',
  },
  hub: {
    ja: 'japanese-texts',
    en: 'japanese-texts',
  },
  right: {
    ja: 'この箇所から参照するデータ',
    en: 'Data these passages point to',
  },
};

// Generic three-column geometry constants (no per-source or per-work coordinates)
const SVG_WIDTH = 900;
const COL_MARGIN = 10;
const EXT_BOX_W = 204;
const HUB_BOX_W = 168;
const LEFT_COL_X = COL_MARGIN;
const CENTER_COL_X = (SVG_WIDTH - HUB_BOX_W) / 2;
const RIGHT_COL_X = SVG_WIDTH - COL_MARGIN - EXT_BOX_W;
const CENTER_MID_X = SVG_WIDTH / 2;

const HEADING_Y = 22;
const CONTENT_TOP_Y = 50;
const MIN_EXT_H = 58;
const MIN_HUB_H = 68;
const EXT_GAP_Y = 18;
const HUB_MIN_GAP_Y = 56;
const LABEL_MIN_GAP_Y = 16;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  side: MapSide;
  lines: string[];
}

const EN_SMALL_NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

function formatEnList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

export function relationLabel(relation: string, lang: Lang): string {
  return RELATION_LABELS[relation]?.[lang] ?? relation;
}

export function statusLabel(status: string, lang: Lang): string {
  return STATUS_LABELS[status]?.[lang] ?? status;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function charUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code > 0x2e7f) return 1.85;
  if ('ilI1.,;:!|()[] '.includes(ch)) return 0.6;
  if ('WM@%—'.includes(ch)) return 1.35;
  return 1.0;
}

function stringUnits(str: string): number {
  let sum = 0;
  for (const ch of str) sum += charUnits(ch);
  return sum;
}

function wrapLabel(text: string, maxUnits: number): string[] {
  const hasSpaces = text.includes(' ');
  const tokens: string[] = [];

  if (hasSpaces) {
    // Split on spaces, preferring breaks before '（' when a token is too wide
    for (const part of text.split(' ')) {
      if (stringUnits(part) <= maxUnits) {
        tokens.push(part);
      } else {
        let buf = '';
        for (const ch of part) {
          if (
            buf &&
            (stringUnits(buf + ch) > maxUnits ||
              (ch === '（' && stringUnits(buf) > maxUnits * 0.35))
          ) {
            tokens.push(buf);
            buf = ch;
          } else {
            buf += ch;
          }
        }
        if (buf) tokens.push(buf);
      }
    }
  } else {
    // Pure CJK / no-space string: split by characters, preferring break before '（'
    let buf = '';
    for (const ch of text) {
      if (buf && (stringUnits(buf + ch) > maxUnits || (ch === '（' && stringUnits(buf) > maxUnits * 0.45))) {
        tokens.push(buf);
        buf = ch;
      } else {
        buf += ch;
      }
    }
    if (buf) tokens.push(buf);
    return tokens;
  }

  const lines: string[] = [];
  let current = '';
  for (const tok of tokens) {
    if (!current) {
      current = tok;
    } else if (stringUnits(`${current} ${tok}`) <= maxUnits) {
      current = `${current} ${tok}`;
    } else {
      lines.push(current);
      current = tok;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function isHubNodeId(id: string): boolean {
  return id.startsWith('japanese-texts:');
}

/**
 * Decide left / hub / right column for each connected node purely from edge directions:
 * - Hub works stay in the centre ('hub').
 * - External sources whose edges predominantly point INTO hub works go on the 'left'.
 * - External sources hub works point TO go on the 'right' (tie -> 'right').
 * - External sources only linked to other external sources go on the target side ('right')
 *   when pointed to, or 'left' when pointing out.
 */
export function classifyNodeSides(graph: GraphData): Map<string, MapSide> {
  const connectedIds = new Set<string>();
  for (const e of graph.edges) {
    connectedIds.add(e.from);
    connectedIds.add(e.to);
  }

  const sides = new Map<string, MapSide>();
  const intoHub = new Map<string, number>();
  const fromHub = new Map<string, number>();
  const extIn = new Map<string, number>();
  const extOut = new Map<string, number>();

  for (const id of connectedIds) {
    if (isHubNodeId(id)) {
      sides.set(id, 'hub');
    } else {
      intoHub.set(id, 0);
      fromHub.set(id, 0);
      extIn.set(id, 0);
      extOut.set(id, 0);
    }
  }

  for (const e of graph.edges) {
    const fromIsHub = isHubNodeId(e.from);
    const toIsHub = isHubNodeId(e.to);
    if (!fromIsHub && toIsHub) {
      intoHub.set(e.from, (intoHub.get(e.from) ?? 0) + 1);
    } else if (fromIsHub && !toIsHub) {
      fromHub.set(e.to, (fromHub.get(e.to) ?? 0) + 1);
    } else if (!fromIsHub && !toIsHub) {
      extOut.set(e.from, (extOut.get(e.from) ?? 0) + 1);
      extIn.set(e.to, (extIn.get(e.to) ?? 0) + 1);
    }
  }

  for (const id of connectedIds) {
    if (isHubNodeId(id)) continue;
    const into = intoHub.get(id) ?? 0;
    const from = fromHub.get(id) ?? 0;
    if (into > 0 || from > 0) {
      sides.set(id, into > from ? 'left' : 'right');
    } else {
      const eIn = extIn.get(id) ?? 0;
      const eOut = extOut.get(id) ?? 0;
      sides.set(id, eOut > eIn ? 'left' : 'right');
    }
  }

  return sides;
}

function measureNode(node: GraphNode, isHub: boolean, lang: Lang): { lines: string[]; h: number } {
  const maxUnits = isHub ? 22 : 28;
  const lines = wrapLabel(node.name[lang], maxUnits);
  const lineHeight = isHub ? 16 : 15;
  const countHeight = 16;
  const padY = 18;
  const minH = isHub ? MIN_HUB_H : MIN_EXT_H;
  const h = Math.max(minH, lines.length * lineHeight + countHeight + padY);
  return { lines, h };
}

function layoutSideColumn(
  sideNodes: GraphNode[],
  colX: number,
  side: MapSide,
  measured: Map<string, { lines: string[]; h: number }>,
  primaryY: Map<string, number>,
  secondaryY: Map<string, number>,
  boxes: Map<string, Box>
): void {
  if (sideNodes.length === 0) return;

  const sorted = [...sideNodes].sort((a, b) => {
    const pa = primaryY.get(a.id) ?? CONTENT_TOP_Y;
    const pb = primaryY.get(b.id) ?? CONTENT_TOP_Y;
    if (Math.abs(pa - pb) > 0.5) return pa - pb;
    const sa = secondaryY.get(a.id) ?? pa;
    const sb = secondaryY.get(b.id) ?? pb;
    if (Math.abs(sa - sb) > 0.5) return sa - sb;
    return a.id.localeCompare(b.id, 'en');
  });

  // Group consecutive nodes with the same primary barycentre so each group centres
  // around its target hub work before the non-overlap sweep.
  const idealY = new Map<string, number>();
  let idx = 0;
  while (idx < sorted.length) {
    const groupStart = idx;
    const groupTarget = primaryY.get(sorted[idx].id) ?? CONTENT_TOP_Y;
    while (
      idx < sorted.length &&
      Math.abs((primaryY.get(sorted[idx].id) ?? CONTENT_TOP_Y) - groupTarget) <= 0.5
    ) {
      idx++;
    }
    const group = sorted.slice(groupStart, idx);
    const groupH =
      group.reduce((sum, n) => sum + (measured.get(n.id)?.h ?? MIN_EXT_H), 0) +
      Math.max(0, group.length - 1) * EXT_GAP_Y;
    let cursor = groupTarget - groupH / 2;
    for (const n of group) {
      idealY.set(n.id, cursor);
      cursor += (measured.get(n.id)?.h ?? MIN_EXT_H) + EXT_GAP_Y;
    }
  }

  let prevBottom = CONTENT_TOP_Y - EXT_GAP_Y;
  for (const node of sorted) {
    const m = measured.get(node.id)!;
    const y = Math.max(idealY.get(node.id) ?? CONTENT_TOP_Y, prevBottom + EXT_GAP_Y, CONTENT_TOP_Y);
    boxes.set(node.id, {
      x: colX,
      y,
      w: EXT_BOX_W,
      h: m.h,
      side,
      lines: m.lines,
    });
    prevBottom = y + m.h;
  }
}

interface PlacedEdge {
  edge: GraphEdge;
  pathD: string;
  labelX: number;
  labelY: number;
  anchor: 'start' | 'middle' | 'end';
  zone: 'left-gap' | 'center' | 'right-gap';
  label: string;
  isProposed: boolean;
}

function findCentreGapY(hubBoxes: Box[], desiredY: number): number {
  if (hubBoxes.length === 0) return desiredY;
  const sorted = [...hubBoxes].sort((a, b) => a.y - b.y);
  const candidates: { y: number; clearance: number }[] = [];

  // Above top hub box
  candidates.push({ y: Math.max(CONTENT_TOP_Y - 12, sorted[0].y - 22), clearance: 36 });

  // Between consecutive hub boxes
  for (let i = 0; i < sorted.length - 1; i++) {
    const top = sorted[i].y + sorted[i].h;
    const bottom = sorted[i + 1].y;
    const clearance = bottom - top;
    if (clearance >= 24) {
      candidates.push({ y: (top + bottom) / 2, clearance });
    }
  }

  // Below bottom hub box
  const last = sorted[sorted.length - 1];
  candidates.push({ y: last.y + last.h + 24, clearance: 36 });

  let best = candidates[0];
  let bestDist = Math.abs(best.y - desiredY);
  for (const c of candidates.slice(1)) {
    const dist = Math.abs(c.y - desiredY);
    if (dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  return best.y;
}

export function buildTableRows(graph: GraphData, lang: Lang): TableRow[] {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  return graph.edges.map((e) => ({
    from: nodeById.get(e.from)?.name[lang] ?? e.from,
    relation: relationLabel(e.relation, lang),
    to: nodeById.get(e.to)?.name[lang] ?? e.to,
    count: formatCount(e.count),
    status: statusLabel(e.status, lang),
    isProposed: e.status === 'proposed',
  }));
}

export function renderMapSvg(graph: GraphData, lang: Lang): string {
  const sides = classifyNodeSides(graph);
  const nodes = graph.nodes.filter((n) => sides.has(n.id));
  const hubNodes = nodes
    .filter((n) => sides.get(n.id) === 'hub')
    .sort((a, b) => a.id.localeCompare(b.id, 'en'));
  const leftNodes = nodes.filter((n) => sides.get(n.id) === 'left');
  const rightNodes = nodes.filter((n) => sides.get(n.id) === 'right');

  const measured = new Map<string, { lines: string[]; h: number }>();
  for (const node of nodes) {
    measured.set(node.id, measureNode(node, sides.get(node.id) === 'hub', lang));
  }

  const sumHeight = (list: GraphNode[], gap: number) =>
    list.reduce((sum, n) => sum + (measured.get(n.id)?.h ?? MIN_EXT_H), 0) +
    Math.max(0, list.length - 1) * gap;

  const leftTotalH = sumHeight(leftNodes, EXT_GAP_Y);
  const rightTotalH = sumHeight(rightNodes, EXT_GAP_Y);
  const hubMinH = sumHeight(hubNodes, HUB_MIN_GAP_Y);
  const layoutSpan = Math.max(leftTotalH, rightTotalH, hubMinH, 240);

  const boxes = new Map<string, Box>();

  // Place hub work nodes in the centre column, preserving works order
  if (hubNodes.length === 1) {
    const m = measured.get(hubNodes[0].id)!;
    const y = CONTENT_TOP_Y + Math.max(0, (layoutSpan - m.h) / 2);
    boxes.set(hubNodes[0].id, {
      x: CENTER_COL_X,
      y,
      w: HUB_BOX_W,
      h: m.h,
      side: 'hub',
      lines: m.lines,
    });
  } else if (hubNodes.length >= 2) {
    const inset = 24;
    const firstH = measured.get(hubNodes[0].id)!.h;
    const lastH = measured.get(hubNodes[hubNodes.length - 1].id)!.h;
    const startCenter = CONTENT_TOP_Y + inset + firstH / 2;
    const endCenter = Math.max(
      startCenter + (hubNodes.length - 1) * (MIN_HUB_H + HUB_MIN_GAP_Y),
      CONTENT_TOP_Y + layoutSpan - inset - lastH / 2
    );
    const step = (endCenter - startCenter) / (hubNodes.length - 1);

    let prevBottom = CONTENT_TOP_Y - HUB_MIN_GAP_Y;
    hubNodes.forEach((node, idx) => {
      const m = measured.get(node.id)!;
      const targetY = startCenter + idx * step - m.h / 2;
      const y = Math.max(targetY, prevBottom + HUB_MIN_GAP_Y, CONTENT_TOP_Y);
      boxes.set(node.id, {
        x: CENTER_COL_X,
        y,
        w: HUB_BOX_W,
        h: m.h,
        side: 'hub',
        lines: m.lines,
      });
      prevBottom = y + m.h;
    });
  }

  // Compute barycentre target y for each external node from its connected hub works
  const hubNeighbors = new Map<string, Set<string>>();
  const allNeighbors = new Map<string, Set<string>>();
  for (const n of nodes) {
    hubNeighbors.set(n.id, new Set());
    allNeighbors.set(n.id, new Set());
  }
  for (const e of graph.edges) {
    allNeighbors.get(e.from)?.add(e.to);
    allNeighbors.get(e.to)?.add(e.from);
    if (sides.get(e.from) === 'hub' && sides.get(e.to) !== 'hub') {
      hubNeighbors.get(e.to)?.add(e.from);
    } else if (sides.get(e.to) === 'hub' && sides.get(e.from) !== 'hub') {
      hubNeighbors.get(e.from)?.add(e.to);
    }
  }

  const primaryY = new Map<string, number>();
  const fallbackY = CONTENT_TOP_Y + layoutSpan / 2;

  for (const node of hubNodes) {
    const b = boxes.get(node.id)!;
    primaryY.set(node.id, b.y + b.h / 2);
  }

  for (const node of [...leftNodes, ...rightNodes]) {
    const hubs = [...(hubNeighbors.get(node.id) ?? [])];
    if (hubs.length > 0) {
      const mean = hubs.reduce((sum, id) => sum + (primaryY.get(id) ?? fallbackY), 0) / hubs.length;
      primaryY.set(node.id, mean);
    }
  }

  // Second pass for external nodes that only connect to other external nodes
  for (const node of [...leftNodes, ...rightNodes]) {
    if (primaryY.has(node.id)) continue;
    const nbrs = [...(allNeighbors.get(node.id) ?? [])].filter((id) => primaryY.has(id));
    if (nbrs.length > 0) {
      const mean = nbrs.reduce((sum, id) => sum + (primaryY.get(id) ?? fallbackY), 0) / nbrs.length;
      primaryY.set(node.id, mean);
    } else {
      primaryY.set(node.id, fallbackY);
    }
  }

  // Secondary barycentre (all neighbors) breaks ties so linked cross-column nodes sit closer
  const secondaryY = new Map<string, number>();
  for (const node of [...leftNodes, ...rightNodes]) {
    const nbrs = [...(allNeighbors.get(node.id) ?? [])].filter((id) => primaryY.has(id));
    if (nbrs.length > 0) {
      const mean = nbrs.reduce((sum, id) => sum + (primaryY.get(id) ?? fallbackY), 0) / nbrs.length;
      secondaryY.set(node.id, mean);
    } else {
      secondaryY.set(node.id, primaryY.get(node.id) ?? fallbackY);
    }
  }

  layoutSideColumn(leftNodes, LEFT_COL_X, 'left', measured, primaryY, secondaryY, boxes);
  layoutSideColumn(rightNodes, RIGHT_COL_X, 'right', measured, primaryY, secondaryY, boxes);

  const hubBoxes = hubNodes.map((n) => boxes.get(n.id)!);

  // Fan out edge attachment points along each side face of every box
  const portKey = (nodeId: string, face: 'left' | 'right') => `${nodeId}|${face}`;
  const portEdges = new Map<string, { edgeIdx: number; otherY: number }[]>();

  graph.edges.forEach((edge, edgeIdx) => {
    const fromBox = boxes.get(edge.from);
    const toBox = boxes.get(edge.to);
    if (!fromBox || !toBox) return;
    if (fromBox.side === toBox.side) return; // vertical edge

    const goingRight = toBox.x > fromBox.x;
    const fromFace: 'left' | 'right' = goingRight ? 'right' : 'left';
    const toFace: 'left' | 'right' = goingRight ? 'left' : 'right';
    const fromCY = fromBox.y + fromBox.h / 2;
    const toCY = toBox.y + toBox.h / 2;

    const k1 = portKey(edge.from, fromFace);
    const list1 = portEdges.get(k1) ?? [];
    list1.push({ edgeIdx, otherY: toCY });
    portEdges.set(k1, list1);

    const k2 = portKey(edge.to, toFace);
    const list2 = portEdges.get(k2) ?? [];
    list2.push({ edgeIdx, otherY: fromCY });
    portEdges.set(k2, list2);
  });

  const portY = new Map<string, number>();
  for (const [k, items] of portEdges.entries()) {
    const nodeId = k.split('|')[0];
    const box = boxes.get(nodeId)!;
    items.sort((a, b) => a.otherY - b.otherY || a.edgeIdx - b.edgeIdx);
    const count = items.length;
    items.forEach((item, idx) => {
      const frac = count === 1 ? 0.5 : 0.22 + (idx / (count - 1)) * 0.56;
      portY.set(`${k}|${item.edgeIdx}`, box.y + box.h * frac);
    });
  }

  // Group parallel edges between the same unordered pair for label positioning
  const pairGroups = new Map<string, number[]>();
  graph.edges.forEach((edge, idx) => {
    const key = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    const list = pairGroups.get(key) ?? [];
    list.push(idx);
    pairGroups.set(key, list);
  });

  const pad = 2;
  const placedEdges: PlacedEdge[] = [];

  graph.edges.forEach((edge, edgeIdx) => {
    const fromBox = boxes.get(edge.from);
    const toBox = boxes.get(edge.to);
    if (!fromBox || !toBox) return;

    const isProposed = edge.status === 'proposed';
    const relText = relationLabel(edge.relation, lang);
    const countText = formatCount(edge.count);
    const label = isProposed
      ? lang === 'ja'
        ? `${relText} ${countText}（${statusLabel(edge.status, lang)}）`
        : `${relText} ${countText} (${statusLabel(edge.status, lang)})`
      : `${relText} ${countText}`;

    const pairKey = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    const group = pairGroups.get(pairKey) ?? [edgeIdx];
    const rankInPair = group.indexOf(edgeIdx);

    // 1. Vertical edge (same column)
    if (fromBox.side === toBox.side) {
      const fcx = fromBox.x + fromBox.w / 2;
      const goingDown = toBox.y > fromBox.y;
      const y1 = goingDown ? fromBox.y + fromBox.h + pad : fromBox.y - pad;
      const y2 = goingDown ? toBox.y - pad : toBox.y + toBox.h + pad;
      const midY = (y1 + y2) / 2;
      placedEdges.push({
        edge,
        pathD: `M ${fcx.toFixed(1)} ${y1.toFixed(1)} L ${fcx.toFixed(1)} ${y2.toFixed(1)}`,
        labelX: fcx,
        labelY: midY + 4,
        anchor: 'middle',
        zone: 'center',
        label,
        isProposed,
      });
      return;
    }

    const goingRight = toBox.x > fromBox.x;
    const fromFace: 'left' | 'right' = goingRight ? 'right' : 'left';
    const toFace: 'left' | 'right' = goingRight ? 'left' : 'right';
    const x1 = goingRight ? fromBox.x + fromBox.w + pad : fromBox.x - pad;
    const x2 = goingRight ? toBox.x - pad : toBox.x + toBox.w + pad;
    const y1 = portY.get(`${portKey(edge.from, fromFace)}|${edgeIdx}`) ?? fromBox.y + fromBox.h / 2;
    const y2 = portY.get(`${portKey(edge.to, toFace)}|${edgeIdx}`) ?? toBox.y + toBox.h / 2;

    // 2. Cross-column edge (left <-> right, bypassing centre hub column)
    if (
      (fromBox.side === 'left' && toBox.side === 'right') ||
      (fromBox.side === 'right' && toBox.side === 'left')
    ) {
      const gapY = findCentreGapY(hubBoxes, (y1 + y2) / 2);
      const cx1 = (x1 + CENTER_MID_X) / 2;
      const cx2 = (CENTER_MID_X + x2) / 2;
      const pathD = [
        `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
        `C ${cx1.toFixed(1)} ${y1.toFixed(1)}, ${cx1.toFixed(1)} ${gapY.toFixed(1)}, ${CENTER_MID_X.toFixed(1)} ${gapY.toFixed(1)}`,
        `C ${cx2.toFixed(1)} ${gapY.toFixed(1)}, ${cx2.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      ].join(' ');
      placedEdges.push({
        edge,
        pathD,
        labelX: CENTER_MID_X,
        labelY: gapY - 8,
        anchor: 'middle',
        zone: 'center',
        label,
        isProposed,
      });
      return;
    }

    // 3. Adjacent-column edge (left <-> hub or hub <-> right)
    const zone: 'left-gap' | 'right-gap' =
      fromBox.side === 'left' || toBox.side === 'left' ? 'left-gap' : 'right-gap';
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    let labelOffsetY = -8;
    if (group.length > 1) {
      labelOffsetY = rankInPair === 0 ? -9 : 14;
    }

    placedEdges.push({
      edge,
      pathD: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      labelX: midX,
      labelY: midY + labelOffsetY,
      anchor: 'middle',
      zone,
      label,
      isProposed,
    });
  });

  // De-overlap edge labels within each horizontal zone
  for (const zone of ['left-gap', 'center', 'right-gap'] as const) {
    const inZone = placedEdges
      .filter((e) => e.zone === zone)
      .sort((a, b) => a.labelY - b.labelY);
    for (let i = 1; i < inZone.length; i++) {
      const prev = inZone[i - 1];
      const curr = inZone[i];
      if (curr.labelY - prev.labelY < LABEL_MIN_GAP_Y) {
        curr.labelY = prev.labelY + LABEL_MIN_GAP_Y;
      }
    }
  }

  const maxBoxBottom = Math.max(
    ...[...boxes.values()].map((b) => b.y + b.h),
    ...placedEdges.map((e) => e.labelY + 6),
    260
  );
  const legendY = maxBoxBottom + 34;
  const height = legendY + 18;

  const titleId = `map-title-${lang}`;
  const descId = `map-desc-${lang}`;
  const titleText =
    lang === 'ja'
      ? 'japanese-texts とつながる資料の地図'
      : 'Map of resources connected through japanese-texts';
  const workNamesJa = hubNodes.map((n) => n.name.ja).join('・');
  const workNamesEn = formatEnList(hubNodes.map((n) => n.name.en));
  const enCountWord = EN_SMALL_NUMBERS[hubNodes.length] ?? String(hubNodes.length);
  const enWorkNoun = hubNodes.length === 1 ? 'work' : 'works';
  const descText =
    lang === 'ja'
      ? `左列にこの箇所を指すデータ、中央に japanese-texts の ${hubNodes.length} 作品（${workNamesJa}）、右列にこの箇所から参照するデータを置き、${graph.edges.length} 本の矢印で結んだ図。破線は候補（未検証）の関係を示す。`
      : `Three-column diagram with data pointing to these passages on the left, the ${enCountWord} japanese-texts ${enWorkNoun} (${workNamesEn}) in the centre, and data these passages point to on the right, linked by ${graph.edges.length} directed edges. Dashed arrows mark proposed (unverified) relations.`;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVG_WIDTH} ${height}" role="img" aria-labelledby="${titleId} ${descId}" class="hub-map">`
  );
  parts.push(`<title id="${titleId}">${escapeXml(titleText)}</title>`);
  parts.push(`<desc id="${descId}">${escapeXml(descText)}</desc>`);

  // Arrowhead markers
  parts.push(`<defs>
  <marker id="arrow-verified" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--ds-fg-muted)" />
  </marker>
  <marker id="arrow-proposed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--jt-proposed)" />
  </marker>
</defs>`);

  // Column headings
  parts.push('<g class="map-column-headings">');
  parts.push(
    `<text class="hub-map__col-heading" data-col="left" x="${(LEFT_COL_X + EXT_BOX_W / 2).toFixed(1)}" y="${HEADING_Y}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--ds-fg-muted)">${escapeXml(COLUMN_HEADINGS.left[lang])}</text>`
  );
  parts.push(
    `<text class="hub-map__col-heading" data-col="hub" x="${(CENTER_COL_X + HUB_BOX_W / 2).toFixed(1)}" y="${HEADING_Y}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ds-primary)">${escapeXml(COLUMN_HEADINGS.hub[lang])}</text>`
  );
  parts.push(
    `<text class="hub-map__col-heading" data-col="right" x="${(RIGHT_COL_X + EXT_BOX_W / 2).toFixed(1)}" y="${HEADING_Y}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--ds-fg-muted)">${escapeXml(COLUMN_HEADINGS.right[lang])}</text>`
  );
  parts.push('</g>');

  // Subtle hub enclosure around the centre works
  if (hubBoxes.length > 0) {
    const hx1 = Math.min(...hubBoxes.map((b) => b.x)) - 14;
    const hy1 = Math.min(...hubBoxes.map((b) => b.y)) - 14;
    const hx2 = Math.max(...hubBoxes.map((b) => b.x + b.w)) + 14;
    const hy2 = Math.max(...hubBoxes.map((b) => b.y + b.h)) + 14;
    parts.push(
      `<rect class="hub-map__enclosure" x="${hx1}" y="${hy1}" width="${hx2 - hx1}" height="${hy2 - hy1}" rx="10" fill="var(--ds-surface)" stroke="var(--ds-primary)" stroke-width="1" />`
    );
  }

  // Draw edges (paths first, then labels on top so labels remain legible)
  parts.push('<g class="map-edges">');
  for (const pe of placedEdges) {
    const stroke = pe.isProposed ? 'var(--jt-proposed)' : 'var(--ds-fg-muted)';
    const dash = pe.isProposed ? ' stroke-dasharray="6 4"' : '';
    const marker = pe.isProposed ? 'url(#arrow-proposed)' : 'url(#arrow-verified)';
    parts.push(
      `<path d="${pe.pathD}" fill="none" stroke="${stroke}" stroke-width="1.5"${dash} marker-end="${marker}" />`
    );
  }
  for (const pe of placedEdges) {
    const labelColor = pe.isProposed ? 'var(--jt-proposed)' : 'var(--ds-fg-muted)';
    parts.push(
      `<text x="${pe.labelX.toFixed(1)}" y="${pe.labelY.toFixed(1)}" text-anchor="${pe.anchor}" font-size="10.5" fill="${labelColor}" paint-order="stroke" stroke="var(--ds-bg)" stroke-width="4" stroke-linejoin="round">${escapeXml(pe.label)}</text>`
    );
  }
  parts.push('</g>');

  // Draw nodes
  parts.push('<g class="map-nodes">');
  for (const node of nodes) {
    const box = boxes.get(node.id);
    if (!box) continue;

    const isHub = box.side === 'hub';
    const hubAnchor = isHub ? `#${node.id.slice('japanese-texts:'.length)}` : null;

    if (hubAnchor) {
      parts.push(`<a href="${escapeXml(hubAnchor)}" class="hub-map__link">`);
    }

    const fill = isHub ? 'var(--ds-bg)' : 'var(--ds-surface)';
    const stroke = isHub ? 'var(--ds-primary)' : 'var(--ds-border-strong)';
    const strokeWidth = isHub ? '1.8' : '1.2';
    parts.push(
      `<rect class="${isHub ? 'hub-map__box hub-map__box--hub' : 'hub-map__box'}" data-node-id="${escapeXml(node.id)}" data-side="${box.side}" x="${box.x}" y="${box.y.toFixed(1)}" width="${box.w}" height="${box.h}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`
    );

    const fontSize = isHub ? 12.5 : 11.5;
    const lineHeight = isHub ? 16 : 15;
    const countHeight = 16;
    const totalTextHeight = box.lines.length * lineHeight + countHeight;
    const startY = box.y + (box.h - totalTextHeight) / 2 + fontSize * 0.85;
    const cx = box.x + box.w / 2;

    box.lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="${isHub ? '600' : '500'}" fill="var(--ds-fg)">${escapeXml(line)}</text>`
      );
    });

    const countY = startY + box.lines.length * lineHeight + 2;
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${countY.toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--ds-fg-muted)">${escapeXml(formatCount(node.count))}</text>`
    );

    if (hubAnchor) {
      parts.push('</a>');
    }
  }
  parts.push('</g>');

  // Legend
  const verifiedText = lang === 'ja' ? '確認済み' : 'verified';
  const proposedText = lang === 'ja' ? '候補（未検証）' : 'proposed (unverified)';
  parts.push('<g class="map-legend">');
  parts.push(
    `<line x1="12" y1="${legendY}" x2="42" y2="${legendY}" stroke="var(--ds-fg-muted)" stroke-width="1.5" marker-end="url(#arrow-verified)" />`
  );
  parts.push(
    `<text x="50" y="${legendY + 4}" font-size="11" fill="var(--ds-fg-muted)">${escapeXml(verifiedText)}</text>`
  );
  parts.push(
    `<line x1="136" y1="${legendY}" x2="166" y2="${legendY}" stroke="var(--jt-proposed)" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url(#arrow-proposed)" />`
  );
  parts.push(
    `<text x="174" y="${legendY + 4}" font-size="11" fill="var(--jt-proposed)">${escapeXml(proposedText)}</text>`
  );
  parts.push('</g>');

  parts.push('</svg>');
  return parts.join('\n');
}
