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

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  isHub: boolean;
}

// Optional position hints for external source boxes; hub work nodes and any
// unlisted external nodes are positioned generically in renderMapSvg().
const EXTERNAL_LAYOUT_HINTS: Record<string, Box> = {
  wakatext: { x: 6, y: 14, w: 174, h: 80, isHub: false },
  'dlm-poem': { x: 6, y: 132, w: 174, h: 72, isHub: false },
  'dlm-spot': { x: 6, y: 256, w: 174, h: 72, isHub: false },
  kochu: { x: 6, y: 358, w: 174, h: 78, isHub: false },
  jpsearch: { x: 540, y: 60, w: 174, h: 86, isHub: false },
  linkdata: { x: 540, y: 358, w: 174, h: 78, isHub: false },
};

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

interface EdgeGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
  anchor: 'start' | 'middle' | 'end';
}

function computeEdgeGeometry(
  edge: GraphEdge,
  fromBox: Box,
  toBox: Box,
  hasReverse: boolean
): EdgeGeometry {
  const fcx = fromBox.x + fromBox.w / 2;
  const fcy = fromBox.y + fromBox.h / 2;
  const tcx = toBox.x + toBox.w / 2;
  const tcy = toBox.y + toBox.h / 2;
  const pad = 2;

  // Vertical connection (same column)
  if (Math.abs(fcx - tcx) < 10) {
    const goingDown = tcy > fcy;
    const y1 = goingDown ? fromBox.y + fromBox.h + pad : fromBox.y - pad;
    const y2 = goingDown ? toBox.y - pad : toBox.y + toBox.h + pad;
    const midY = (y1 + y2) / 2;
    return {
      x1: fcx,
      y1,
      x2: tcx,
      y2,
      labelX: fcx + 10,
      labelY: midY + 4,
      anchor: 'start',
    };
  }

  // Horizontal or diagonal connection between columns
  const goingRight = tcx > fcx;
  const x1 = goingRight ? fromBox.x + fromBox.w + pad : fromBox.x - pad;
  const x2 = goingRight ? toBox.x - pad : toBox.x + toBox.w + pad;

  // Same row (horizontal)
  if (Math.abs(fcy - tcy) < 10) {
    if (hasReverse) {
      // Offset opposite directions vertically so arrows and labels stay apart
      const offset = goingRight ? 15 : -15;
      const y = fcy + offset;
      return {
        x1,
        y1: y,
        x2,
        y2: y,
        labelX: (x1 + x2) / 2,
        labelY: goingRight ? y + 16 : y - 9,
        anchor: 'middle',
      };
    }
    return {
      x1,
      y1: fcy,
      x2,
      y2: tcy,
      labelX: (x1 + x2) / 2,
      labelY: fcy - 10,
      anchor: 'middle',
    };
  }

  // Diagonal connection between columns
  const fromAbove = fcy < tcy;
  const y1 = fcy;
  const y2 = fromAbove ? toBox.y + toBox.h * 0.3 : toBox.y + toBox.h * 0.72;
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  return {
    x1,
    y1,
    x2,
    y2,
    labelX: midX + 6,
    labelY: fromAbove ? midY - 18 : midY + 28,
    anchor: 'middle',
  };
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
  const connectedIds = new Set<string>();
  for (const e of graph.edges) {
    connectedIds.add(e.from);
    connectedIds.add(e.to);
  }

  const nodes = graph.nodes.filter((n) => connectedIds.has(n.id));
  const hubNodes = nodes.filter((n) => n.id.startsWith('japanese-texts:'));
  const externalNodes = nodes.filter((n) => !n.id.startsWith('japanese-texts:'));
  const boxes = new Map<string, Box>();

  // Place hub work nodes generically in the centre column
  if (hubNodes.length === 1) {
    boxes.set(hubNodes[0].id, { x: 296, y: 211, w: 128, h: 78, isHub: true });
  } else if (hubNodes.length === 2) {
    boxes.set(hubNodes[0].id, { x: 296, y: 64, w: 128, h: 78, isHub: true });
    boxes.set(hubNodes[1].id, { x: 296, y: 358, w: 128, h: 78, isHub: true });
  } else if (hubNodes.length >= 3) {
    const step = Math.max(108, Math.floor(294 / (hubNodes.length - 1)));
    hubNodes.forEach((node, idx) => {
      boxes.set(node.id, { x: 296, y: 64 + idx * step, w: 128, h: 78, isHub: true });
    });
  }

  let extraIndex = 0;
  for (const node of externalNodes) {
    const preset = EXTERNAL_LAYOUT_HINTS[node.id];
    if (preset) {
      boxes.set(node.id, preset);
    } else {
      const col = extraIndex % 3;
      const row = Math.floor(extraIndex / 3);
      boxes.set(node.id, {
        x: 6 + col * 267,
        y: 460 + row * 96,
        w: 174,
        h: 76,
        isHub: false,
      });
      extraIndex++;
    }
  }

  const maxBoxBottom = Math.max(...[...boxes.values()].map((b) => b.y + b.h), 436);
  const legendY = maxBoxBottom + 34;
  const height = legendY + 18;
  const width = 720;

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
      ? `中央に japanese-texts の ${hubNodes.length} 作品（${workNamesJa}）を置き、周辺の資料と ${graph.edges.length} 本の矢印で結んだ図。破線は候補（未検証）の関係を示す。`
      : `Diagram with the ${enCountWord} japanese-texts ${enWorkNoun} (${workNamesEn}) in the centre, linked to surrounding sources by ${graph.edges.length} directed edges. Dashed arrows mark proposed (unverified) relations.`;

  const edgePairs = new Set(graph.edges.map((e) => `${e.from}|${e.to}`));

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${titleId} ${descId}" class="hub-map">`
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

  // Subtle hub enclosure around the center works
  const hubBoxes = [...boxes.values()].filter((b) => b.isHub);
  if (hubBoxes.length > 0) {
    const hx1 = Math.min(...hubBoxes.map((b) => b.x)) - 14;
    const hy1 = Math.min(...hubBoxes.map((b) => b.y)) - 30;
    const hx2 = Math.max(...hubBoxes.map((b) => b.x + b.w)) + 14;
    const hy2 = Math.max(...hubBoxes.map((b) => b.y + b.h)) + 14;
    parts.push(
      `<rect class="hub-map__enclosure" x="${hx1}" y="${hy1}" width="${hx2 - hx1}" height="${hy2 - hy1}" rx="10" fill="var(--ds-surface)" stroke="var(--ds-primary)" stroke-width="1" />`
    );
    parts.push(
      `<text class="hub-map__enclosure-label" x="${(hx1 + hx2) / 2}" y="${hy1 + 19}" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--ds-primary)">japanese-texts</text>`
    );
  }

  // Draw edges
  parts.push('<g class="map-edges">');
  for (const edge of graph.edges) {
    const fromBox = boxes.get(edge.from);
    const toBox = boxes.get(edge.to);
    if (!fromBox || !toBox) continue;

    const hasReverse = edgePairs.has(`${edge.to}|${edge.from}`);
    const geom = computeEdgeGeometry(edge, fromBox, toBox, hasReverse);
    const isProposed = edge.status === 'proposed';
    const stroke = isProposed ? 'var(--jt-proposed)' : 'var(--ds-fg-muted)';
    const dash = isProposed ? ' stroke-dasharray="6 4"' : '';
    const marker = isProposed ? 'url(#arrow-proposed)' : 'url(#arrow-verified)';

    parts.push(
      `<line x1="${geom.x1.toFixed(1)}" y1="${geom.y1.toFixed(1)}" x2="${geom.x2.toFixed(1)}" y2="${geom.y2.toFixed(1)}" stroke="${stroke}" stroke-width="1.5"${dash} marker-end="${marker}" />`
    );

    const relText = relationLabel(edge.relation, lang);
    const countText = formatCount(edge.count);
    const label = isProposed
      ? lang === 'ja'
        ? `${relText} ${countText}（${statusLabel(edge.status, lang)}）`
        : `${relText} ${countText} (${statusLabel(edge.status, lang)})`
      : `${relText} ${countText}`;

    const labelColor = isProposed ? 'var(--jt-proposed)' : 'var(--ds-fg-muted)';
    parts.push(
      `<text x="${geom.labelX.toFixed(1)}" y="${geom.labelY.toFixed(1)}" text-anchor="${geom.anchor}" font-size="11" fill="${labelColor}" paint-order="stroke" stroke="var(--ds-bg)" stroke-width="4" stroke-linejoin="round">${escapeXml(label)}</text>`
    );
  }
  parts.push('</g>');

  // Draw nodes
  parts.push('<g class="map-nodes">');
  for (const node of nodes) {
    const box = boxes.get(node.id);
    if (!box) continue;

    const hubAnchor = node.id.startsWith('japanese-texts:')
      ? `#${node.id.slice('japanese-texts:'.length)}`
      : null;

    if (hubAnchor) {
      parts.push(`<a href="${escapeXml(hubAnchor)}" class="hub-map__link">`);
    }

    const fill = box.isHub ? 'var(--ds-bg)' : 'var(--ds-surface)';
    const stroke = box.isHub ? 'var(--ds-primary)' : 'var(--ds-border-strong)';
    const strokeWidth = box.isHub ? '1.8' : '1.2';
    parts.push(
      `<rect class="${box.isHub ? 'hub-map__box hub-map__box--hub' : 'hub-map__box'}" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="7" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`
    );

    const maxUnits = box.isHub ? 17 : 24;
    const lines = wrapLabel(node.name[lang], maxUnits);
    const fontSize = box.isHub ? 12.5 : 11.5;
    const lineHeight = box.isHub ? 16 : 15;
    const countHeight = 16;
    const totalTextHeight = lines.length * lineHeight + countHeight;
    const startY = box.y + (box.h - totalTextHeight) / 2 + fontSize * 0.85;
    const cx = box.x + box.w / 2;

    lines.forEach((line, idx) => {
      const y = startY + idx * lineHeight;
      parts.push(
        `<text x="${cx}" y="${y.toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="${box.isHub ? '600' : '500'}" fill="var(--ds-fg)">${escapeXml(line)}</text>`
      );
    });

    const countY = startY + lines.length * lineHeight + 2;
    parts.push(
      `<text x="${cx}" y="${countY.toFixed(1)}" text-anchor="middle" font-size="11" fill="var(--ds-fg-muted)">${escapeXml(formatCount(node.count))}</text>`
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
