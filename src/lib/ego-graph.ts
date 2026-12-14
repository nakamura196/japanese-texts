/**
 * Deterministic radial ego-graph layout for a single passage.
 * Pure functions only; no DOM, no randomness, no runtime dependencies.
 */

export type Lang = 'ja' | 'en';

export interface BilingualText {
  ja: string;
  en?: string;
}

export interface SourceInput {
  id: string;
  name: { ja: string; en: string };
  home: string | null;
  licence: string | null;
}

export interface RawLinkInput {
  source: string;
  direction: 'in' | 'out';
  relation: string;
  target: string;
  open: string | null;
  label: BilingualText;
  lat?: number;
  lon?: number;
  status: 'verified' | 'proposed';
  method: string | null;
  score: number | null;
  via: string | null;
}

export interface PassageInput {
  uri: string;
  path: string;
  work: {
    uri: string;
    slug: string;
    name: { ja: string; en: string };
  };
  kind: string;
  number: string;
  label: BilingualText;
  url: string | null;
  links: RawLinkInput[];
}

export interface PlaceCoord {
  lat: number;
  lon: number;
  iri?: string;
}

export type PlacesInput =
  | Record<string, PlaceCoord>
  | { places: Record<string, PlaceCoord> };

export interface SourceStyle {
  id: string;
  fill: string;
  stroke: string;
  dot: string;
  dashed?: boolean;
}

export interface EgoNode {
  id: string;
  kind: 'center' | 'neighbor' | 'place';
  source: string;
  ring: 0 | 1 | 2;
  target: string;
  href: string | null;
  isInternal: boolean;
  label: string;
  fullLabel: string;
  x: number;
  y: number;
  r: number;
  angle: number;
  labelX: number;
  labelY: number;
  labelAnchor: 'start' | 'middle' | 'end';
  style: SourceStyle;
  unpublished: boolean;
}

export interface EgoEdge {
  id: string;
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
  relations: string[];
  relationLabel: string;
  status: 'verified' | 'proposed';
  showLabel: boolean;
}

export interface EgoLegendSource {
  id: string;
  name: { ja: string; en: string };
  count: number;
  style: SourceStyle;
}

export interface EgoPlace {
  id: string;
  target: string;
  label: string;
  fullLabel: string;
  lat: number;
  lon: number;
  href: string | null;
}

export interface EgoGraphResult {
  width: number;
  height: number;
  cx: number;
  cy: number;
  nodes: EgoNode[];
  edges: EgoEdge[];
  legendSources: EgoLegendSource[];
  hasProposed: boolean;
  hasUnpublished: boolean;
  places: EgoPlace[];
}

export interface EgoGraphOptions {
  lang?: Lang;
  baseUrl?: string;
}

const BASE_URI = 'https://w3id.org/japanese-texts/';
const SPOT_PREFIX = 'https://digital-literary-map-of-japan.github.io/spots/';

const SOURCE_ORDER = [
  'wakatext',
  'jpsearch',
  'shohon',
  'dlm-poem',
  'dlm-spot',
  'linkdata',
  'kochu',
  'japanese-texts',
] as const;

export const RELATION_LABELS: Record<string, { ja: string; en: string }> = {
  textOf: { ja: '翻刻の本文', en: 'text of' },
  identifies: { ja: '同じ箇所', en: 'identifies' },
  commentaryOn: { ja: '注釈', en: 'commentary' },
  mentionsPlace: { ja: '場所', en: 'place' },
  samePoem: { ja: '同じ歌', en: 'same poem' },
  sameAs: { ja: '同一', en: 'same as' },
  seeAlso: { ja: '参考', en: 'see also' },
  url: { ja: '表示ページ', en: 'page' },
};

const SOURCE_STYLES: Record<string, SourceStyle> = {
  center: {
    id: 'center',
    fill: 'var(--ds-title-band)',
    stroke: 'var(--ds-accent)',
    dot: 'var(--ds-title-band)',
  },
  'japanese-texts': {
    id: 'japanese-texts',
    fill: 'var(--ds-blue-100)',
    stroke: 'var(--ds-blue-800)',
    dot: 'var(--ds-blue-800)',
  },
  wakatext: {
    id: 'wakatext',
    fill: 'var(--ds-blue-50)',
    stroke: 'var(--ds-blue-700)',
    dot: 'var(--ds-blue-700)',
  },
  jpsearch: {
    id: 'jpsearch',
    fill: 'var(--ds-surface)',
    stroke: 'var(--ds-blue-600)',
    dot: 'var(--ds-blue-600)',
  },
  shohon: {
    id: 'shohon',
    fill: 'var(--ds-surface-2)',
    stroke: 'var(--ds-gray-700)',
    dot: 'var(--ds-gray-700)',
  },
  'dlm-poem': {
    id: 'dlm-poem',
    fill: 'var(--ds-blue-200)',
    stroke: 'var(--ds-blue-900)',
    dot: 'var(--ds-blue-900)',
  },
  'dlm-spot': {
    id: 'dlm-spot',
    fill: 'var(--ds-accent)',
    stroke: 'var(--ds-gray-800)',
    dot: 'var(--ds-accent)',
  },
  linkdata: {
    id: 'linkdata',
    fill: 'var(--ds-gray-100)',
    stroke: 'var(--ds-gray-600)',
    dot: 'var(--ds-gray-600)',
  },
  kochu: {
    id: 'kochu',
    fill: 'var(--ds-gray-50)',
    stroke: 'var(--ds-gray-500)',
    dot: 'var(--ds-gray-500)',
    dashed: true,
  },
};

const DEFAULT_SOURCE_STYLE: SourceStyle = {
  id: 'other',
  fill: 'var(--ds-surface)',
  stroke: 'var(--ds-gray-600)',
  dot: 'var(--ds-gray-600)',
};

export function styleForSource(sourceId: string): SourceStyle {
  return SOURCE_STYLES[sourceId] ?? { ...DEFAULT_SOURCE_STYLE, id: sourceId };
}

function charWidthUnits(ch: string): number {
  const code = ch.codePointAt(0) ?? 0;
  if (code > 0x2e7f) return 1.8;
  if ('ilI1.,;:!|()[] '.includes(ch)) return 0.6;
  return 1.0;
}

function stringWidthUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += charWidthUnits(ch);
  }
  return units;
}

interface Box2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: Box2D, b: Box2D, pad = 0): boolean {
  return (
    a.x1 - pad < b.x2 &&
    a.x2 + pad > b.x1 &&
    a.y1 - pad < b.y2 &&
    a.y2 + pad > b.y1
  );
}

function textBox(
  text: string,
  x: number,
  y: number,
  anchor: 'start' | 'middle' | 'end',
  unitPx: number,
  ascent: number,
  descent: number
): Box2D {
  const w = stringWidthUnits(text) * unitPx;
  const x1 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
  return {
    x1,
    y1: y - ascent,
    x2: x1 + w,
    y2: y + descent,
  };
}

export function truncateLabel(text: string, maxUnits = 20): string {
  let units = 0;
  let out = '';
  for (const ch of text) {
    const w = charWidthUnits(ch);
    if (units + w > maxUnits) {
      return `${out.trimEnd()}…`;
    }
    units += w;
    out += ch;
  }
  return out;
}

function formatRelationList(relations: string[], lang: Lang): string {
  return relations
    .map((rel) => RELATION_LABELS[rel]?.[lang] ?? rel)
    .join(' / ');
}

function pickLabel(label: BilingualText, lang: Lang): string {
  if (lang === 'en' && label.en) return label.en;
  return label.ja || label.en || '';
}

function normalizePlacesMap(
  places?: PlacesInput | null
): Record<string, PlaceCoord> {
  if (!places) return {};
  if ('places' in places && places.places && typeof places.places === 'object') {
    return places.places as Record<string, PlaceCoord>;
  }
  return places as Record<string, PlaceCoord>;
}

function spotKeyFromUri(uri: string): string {
  const id = uri.startsWith(SPOT_PREFIX)
    ? uri.slice(SPOT_PREFIX.length).replace(/\/$/, '')
    : uri;
  return `dlm-spot:${id}`;
}

interface GroupedTarget {
  source: string;
  target: string;
  href: string | null;
  isInternal: boolean;
  label: BilingualText;
  relations: string[];
  status: 'verified' | 'proposed';
  lat?: number;
  lon?: number;
}

interface OuterPlaceGroup {
  target: string;
  href: string | null;
  label: BilingualText;
  status: 'verified' | 'proposed';
  relations: string[];
  parentTargets: string[];
  lat?: number;
  lon?: number;
}

/**
 * Compute deterministic radial ego-graph nodes, edges, legend entries, and place coordinates.
 */
export function egoGraph(
  passage: PassageInput,
  sources: readonly SourceInput[],
  places?: PlacesInput | null,
  options: EgoGraphOptions = {}
): EgoGraphResult {
  const lang: Lang = options.lang ?? 'ja';
  const base = (options.baseUrl ?? '/japanese-texts').replace(/\/$/, '');
  const placesMap = normalizePlacesMap(places);
  const sourceById = new Map<string, SourceInput>(sources.map((s) => [s.id, s]));

  // Identify dlm-poem targets present on this passage so two-step dlm-spot links attach to them
  const dlmPoemTargets = new Set<string>(
    passage.links
      .filter((l) => l.source === 'dlm-poem')
      .map((l) => l.target)
  );

  const ring1Map = new Map<string, GroupedTarget>();
  const ring2Map = new Map<string, OuterPlaceGroup>();

  // Optional shohon link from passage.url
  if (passage.url) {
    const shohonSource = sourceById.get('shohon');
    const shohonLabel: BilingualText = {
      ja: shohonSource?.name.ja ?? 'くらべて読む古典籍',
      en: shohonSource?.name.en ?? 'Kurabete yomu kotenseki',
    };
    ring1Map.set(`shohon|${passage.url}`, {
      source: 'shohon',
      target: passage.url,
      href: passage.url,
      isInternal: false,
      label: shohonLabel,
      relations: ['url'],
      status: 'verified',
    });
  }

  for (const link of passage.links) {
    // Two-step Literary Map place: attach as outer ring child of its dlm-poem
    if (
      link.source === 'dlm-spot' &&
      link.via &&
      dlmPoemTargets.has(link.via)
    ) {
      const existing = ring2Map.get(link.target);
      const coordFallback = placesMap[spotKeyFromUri(link.target)];
      const lat = typeof link.lat === 'number' ? link.lat : coordFallback?.lat;
      const lon = typeof link.lon === 'number' ? link.lon : coordFallback?.lon;

      if (existing) {
        if (!existing.parentTargets.includes(link.via)) {
          existing.parentTargets.push(link.via);
        }
        if (!existing.relations.includes(link.relation)) {
          existing.relations.push(link.relation);
        }
        if (link.status === 'proposed') {
          existing.status = 'proposed';
        }
        if (existing.lat === undefined && lat !== undefined) existing.lat = lat;
        if (existing.lon === undefined && lon !== undefined) existing.lon = lon;
      } else {
        ring2Map.set(link.target, {
          target: link.target,
          href: link.open,
          label: link.label,
          status: link.status,
          relations: [link.relation],
          parentTargets: [link.via],
          lat,
          lon,
        });
      }
      continue;
    }

    const key = `${link.source}|${link.target}`;
    const existing = ring1Map.get(key);
    const coordFallback =
      link.source === 'dlm-spot'
        ? placesMap[spotKeyFromUri(link.target)]
        : undefined;
    const lat = typeof link.lat === 'number' ? link.lat : coordFallback?.lat;
    const lon = typeof link.lon === 'number' ? link.lon : coordFallback?.lon;

    if (existing) {
      if (!existing.relations.includes(link.relation)) {
        existing.relations.push(link.relation);
      }
      if (link.status === 'proposed') {
        existing.status = 'proposed';
      }
      if (existing.lat === undefined && lat !== undefined) existing.lat = lat;
      if (existing.lon === undefined && lon !== undefined) existing.lon = lon;
      continue;
    }

    const isInternal =
      link.source === 'japanese-texts' && link.target.startsWith(BASE_URI);
    const href = isInternal
      ? `${base}/${link.target.slice(BASE_URI.length)}`
      : link.open;

    ring1Map.set(key, {
      source: link.source,
      target: link.target,
      href,
      isInternal,
      label: link.label,
      relations: [link.relation],
      status: link.status,
      lat,
      lon,
    });
  }

  // Group Ring-1 targets by source in deterministic order
  const bySource = new Map<string, GroupedTarget[]>();
  for (const item of ring1Map.values()) {
    if (!bySource.has(item.source)) bySource.set(item.source, []);
    bySource.get(item.source)!.push(item);
  }
  for (const list of bySource.values()) {
    list.sort((a, b) => a.target.localeCompare(b.target, 'en'));
  }

  const orderedSourceIds = [...bySource.keys()].sort((a, b) => {
    const ia = SOURCE_ORDER.indexOf(a as (typeof SOURCE_ORDER)[number]);
    const ib = SOURCE_ORDER.indexOf(b as (typeof SOURCE_ORDER)[number]);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'en');
  });

  const ring1Count = [...ring1Map.values()].length;
  const hasRing2 = ring2Map.size > 0;

  // Compute responsive radii and canvas dimensions to keep labels >= 13px at rendered size
  const rCenter = 16;
  const rRing1 = 10;
  const rRing2 = 8;

  const R1 =
    ring1Count <= 8
      ? 132
      : 132 + Math.min(76, (ring1Count - 8) * 6);
  const R2 = R1 + 80;
  const outerRadius = hasRing2 ? R2 : R1;

  const horizMargin = 192;
  const vertMargin = 48;
  const width = Math.max(620, Math.ceil((outerRadius + horizMargin) * 2));
  const height = Math.max(360, Math.ceil((outerRadius + vertMargin) * 2));
  const cx = width / 2;
  const cy = height / 2;

  const nodes: EgoNode[] = [];
  const edges: EgoEdge[] = [];

  // Centre node (the current passage)
  const centerFull =
    lang === 'en'
      ? `${passage.work.name.en} ${passage.number}`
      : passage.label.ja || `${passage.work.name.ja} ${passage.number}`;
  const centerNode: EgoNode = {
    id: 'center',
    kind: 'center',
    source: 'center',
    ring: 0,
    target: passage.uri,
    href: null,
    isInternal: true,
    label: truncateLabel(centerFull, 16),
    fullLabel: centerFull,
    x: cx,
    y: cy,
    r: rCenter,
    angle: 0,
    labelX: cx,
    labelY: cy + rCenter + 20,
    labelAnchor: 'middle',
    style: styleForSource('center'),
    unpublished: false,
  };
  nodes.push(centerNode);

  // Allocate angular sectors to active Ring-1 sources
  const ring1NodeByTarget = new Map<string, EgoNode>();
  const ring1TargetsWithChildren = new Set<string>();
  for (const spot of ring2Map.values()) {
    for (const parentTarget of spot.parentTargets) {
      ring1TargetsWithChildren.add(parentTarget);
    }
  }

  const sectorCount = orderedSourceIds.length;
  const sectorGap =
    sectorCount >= 2 ? Math.min(0.24, (0.3 * Math.PI) / sectorCount) : 0;
  const usableAngle = Math.max(0.1, 2 * Math.PI - sectorCount * sectorGap);

  let cursorAngle = -Math.PI / 2 + sectorGap / 2;
  let globalIdx = 0;

  for (const sourceId of orderedSourceIds) {
    const items = bySource.get(sourceId)!;
    const sectorSpan =
      ring1Count > 0 ? usableAngle * (items.length / ring1Count) : 0;

    items.forEach((item, idx) => {
      let angle: number;
      if (ring1Count === 1) {
        angle = 0;
      } else {
        angle = cursorAngle + ((idx + 0.5) / items.length) * sectorSpan;
      }

      const x = cx + R1 * Math.cos(angle);
      const y = cy + R1 * Math.sin(angle);
      const fullLabel = pickLabel(item.label, lang);
      const shortLabel = truncateLabel(fullLabel, 20);

      const hasOuterChild = ring1TargetsWithChildren.has(item.target);
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      let labelAnchor: 'start' | 'middle' | 'end';
      let labelX: number;
      let labelY: number;

      if (hasOuterChild) {
        // Keep the Ring-1 label off the outward spoke to Ring 2
        if (Math.abs(sinA) < 0.45) {
          labelAnchor = 'middle';
          labelX = x;
          labelY = y - rRing1 - 10;
        } else if (cosA >= 0) {
          labelAnchor = 'start';
          labelX = x + rRing1 + 8;
          labelY = y + 4;
        } else {
          labelAnchor = 'end';
          labelX = x - rRing1 - 8;
          labelY = y + 4;
        }
      } else if (Math.abs(cosA) < 0.18) {
        labelAnchor = 'middle';
        labelX = x;
        labelY = sinA < 0 ? y - rRing1 - 8 : y + rRing1 + 16;
      } else if (cosA > 0) {
        labelAnchor = 'start';
        labelX = x + rRing1 + 8;
        labelY = y + 4;
      } else {
        labelAnchor = 'end';
        labelX = x - rRing1 - 8;
        labelY = y + 4;
      }

      const nodeId = `n-${globalIdx}`;
      const node: EgoNode = {
        id: nodeId,
        kind: 'neighbor',
        source: item.source,
        ring: 1,
        target: item.target,
        href: item.href,
        isInternal: item.isInternal,
        label: shortLabel,
        fullLabel,
        x,
        y,
        r: rRing1,
        angle,
        labelX,
        labelY,
        labelAnchor,
        style: styleForSource(item.source),
        unpublished: item.href === null,
      };
      nodes.push(node);
      ring1NodeByTarget.set(item.target, node);

      // Edge from centre to Ring-1 node (trimmed at circle boundaries)
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const x1 = cx + ux * (rCenter + 3);
      const y1 = cy + uy * (rCenter + 3);
      const x2 = x - ux * (rRing1 + 3);
      const y2 = y - uy * (rRing1 + 3);

      // Stagger edge labels slightly when there are many neighbours
      const t = ring1Count > 10 ? (globalIdx % 2 === 0 ? 0.45 : 0.62) : 0.52;
      const edgeLabelX = x1 + (x2 - x1) * t;
      const edgeLabelY = y1 + (y2 - y1) * t - 4;

      edges.push({
        id: `e-${globalIdx}`,
        from: centerNode.id,
        to: nodeId,
        x1,
        y1,
        x2,
        y2,
        labelX: edgeLabelX,
        labelY: edgeLabelY,
        relations: item.relations,
        relationLabel: formatRelationList(item.relations, lang),
        status: item.status,
        showLabel: ring1Count <= 14,
      });

      globalIdx++;
    });

    cursorAngle += sectorSpan + sectorGap;
  }

  // Place Ring-2 outer nodes (dlm-spot places connected via dlm-poem)
  const spotsByParent = new Map<string, OuterPlaceGroup[]>();
  const sortedSpots = [...ring2Map.values()].sort((a, b) =>
    a.target.localeCompare(b.target, 'en')
  );

  for (const spot of sortedSpots) {
    const primaryParent = spot.parentTargets[0];
    if (!spotsByParent.has(primaryParent)) spotsByParent.set(primaryParent, []);
    spotsByParent.get(primaryParent)!.push(spot);
  }

  const ring2NodeByTarget = new Map<string, EgoNode>();

  for (const spot of sortedSpots) {
    const parentNodes = spot.parentTargets
      .map((t) => ring1NodeByTarget.get(t))
      .filter((n): n is EgoNode => Boolean(n));
    if (parentNodes.length === 0) continue;

    // Average parent angle, fanned symmetrically if a parent has multiple spots
    let sumX = 0;
    let sumY = 0;
    for (const pn of parentNodes) {
      sumX += Math.cos(pn.angle);
      sumY += Math.sin(pn.angle);
    }
    let angle = Math.atan2(sumY, sumX);

    const siblings = spotsByParent.get(spot.parentTargets[0]) ?? [spot];
    if (siblings.length > 1) {
      const sibIdx = siblings.indexOf(spot);
      const fanStep = 0.22;
      angle += (sibIdx - (siblings.length - 1) / 2) * fanStep;
    }

    const x = cx + R2 * Math.cos(angle);
    const y = cy + R2 * Math.sin(angle);
    const fullLabel = pickLabel(spot.label, lang);
    const shortLabel = truncateLabel(fullLabel, 16);

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    let labelAnchor: 'start' | 'middle' | 'end';
    let labelX: number;
    let labelY: number;

    if (Math.abs(cosA) < 0.18) {
      labelAnchor = 'middle';
      labelX = x;
      labelY = sinA < 0 ? y - rRing2 - 7 : y + rRing2 + 15;
    } else if (cosA > 0) {
      labelAnchor = 'start';
      labelX = x + rRing2 + 7;
      labelY = y + 4;
    } else {
      labelAnchor = 'end';
      labelX = x - rRing2 - 7;
      labelY = y + 4;
    }

    const nodeId = `p-${ring2NodeByTarget.size}`;
    const placeNode: EgoNode = {
      id: nodeId,
      kind: 'place',
      source: 'dlm-spot',
      ring: 2,
      target: spot.target,
      href: spot.href,
      isInternal: false,
      label: shortLabel,
      fullLabel,
      x,
      y,
      r: rRing2,
      angle,
      labelX,
      labelY,
      labelAnchor,
      style: styleForSource('dlm-spot'),
      unpublished: spot.href === null,
    };
    nodes.push(placeNode);
    ring2NodeByTarget.set(spot.target, placeNode);

    // Connect each parent dlm-poem to this dlm-spot
    parentNodes.forEach((pn, pIdx) => {
      const dx = x - pn.x;
      const dy = y - pn.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;
      const x1 = pn.x + ux * (pn.r + 2);
      const y1 = pn.y + uy * (pn.r + 2);
      const x2 = x - ux * (rRing2 + 2);
      const y2 = y - uy * (rRing2 + 2);

      edges.push({
        id: `ep-${nodeId}-${pIdx}`,
        from: pn.id,
        to: nodeId,
        x1,
        y1,
        x2,
        y2,
        labelX: (x1 + x2) / 2,
        labelY: (y1 + y2) / 2 - 4,
        relations: spot.relations,
        relationLabel: formatRelationList(spot.relations, lang),
        status: spot.status,
        showLabel: ring1Count <= 14,
      });
    });
  }

  // Deterministic vertical collision avoidance for left and right side labels
  const minLabelGap = 21;
  for (const side of ['start', 'end'] as const) {
    const sideNodes = nodes
      .filter((n) => n.ring > 0 && n.labelAnchor === side)
      .sort((a, b) => a.labelY - b.labelY || a.id.localeCompare(b.id, 'en'));

    for (let i = 1; i < sideNodes.length; i++) {
      const prev = sideNodes[i - 1];
      const cur = sideNodes[i];
      if (Math.abs(cur.labelX - prev.labelX) < 120) {
        if (cur.labelY - prev.labelY < minLabelGap) {
          cur.labelY = prev.labelY + minLabelGap;
        }
      }
    }
  }

  // Deterministic collision avoidance for edge labels against node circles, node labels, and other edge labels
  const obstacles: Box2D[] = [];
  for (const n of nodes) {
    obstacles.push({
      x1: n.x - n.r - 4,
      y1: n.y - n.r - 4,
      x2: n.x + n.r + 4,
      y2: n.y + n.r + 4,
    });
    if (n.kind !== 'center') {
      obstacles.push(textBox(n.label, n.labelX, n.labelY, n.labelAnchor, 8.4, 13, 3));
    }
  }

  const tCandidates = [0.54, 0.46, 0.62, 0.38, 0.7];
  for (const edge of edges) {
    if (!edge.showLabel) continue;
    const dx = edge.x2 - edge.x1;
    const dy = edge.y2 - edge.y1;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const ny = dx / dist;
    const offsets: [number, number][] = [
      [0, -5],
      [nx * 10, ny * 10],
      [-nx * 10, -ny * 10],
      [0, 12],
    ];

    let placed = false;
    for (const t of tCandidates) {
      const bx = edge.x1 + dx * t;
      const by = edge.y1 + dy * t;
      for (const [ox, oy] of offsets) {
        const lx = bx + ox;
        const ly = by + oy;
        const box = textBox(edge.relationLabel, lx, ly, 'middle', 6.8, 10, 3);
        if (box.x1 < 6 || box.x2 > width - 6 || box.y1 < 6 || box.y2 > height - 6) {
          continue;
        }
        const collides = obstacles.some((obs) => boxesOverlap(box, obs, 3));
        if (!collides) {
          edge.labelX = lx;
          edge.labelY = ly;
          obstacles.push(box);
          placed = true;
          break;
        }
      }
      if (placed) break;
    }

    if (!placed) {
      edge.showLabel = false;
    }
  }

  // Build legend sources in deterministic order (including dlm-spot if present on Ring 2)
  const sourceCounts = new Map<string, number>();
  for (const n of nodes) {
    if (n.ring === 0) continue;
    sourceCounts.set(n.source, (sourceCounts.get(n.source) ?? 0) + 1);
  }
  const legendSourceIds = [...sourceCounts.keys()].sort((a, b) => {
    const ia = SOURCE_ORDER.indexOf(a as (typeof SOURCE_ORDER)[number]);
    const ib = SOURCE_ORDER.indexOf(b as (typeof SOURCE_ORDER)[number]);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'en');
  });

  const legendSources: EgoLegendSource[] = legendSourceIds.map((id) => {
    const src = sourceById.get(id);
    return {
      id,
      name: src?.name ?? { ja: id, en: id },
      count: sourceCounts.get(id) ?? 0,
      style: styleForSource(id),
    };
  });

  // Collect all unique places with geographic coordinates for the Japan mini-map
  const placesOut = new Map<string, EgoPlace>();
  for (const spot of ring2Map.values()) {
    if (typeof spot.lat === 'number' && typeof spot.lon === 'number') {
      placesOut.set(spot.target, {
        id: spotKeyFromUri(spot.target),
        target: spot.target,
        label: pickLabel(spot.label, lang),
        fullLabel:
          spot.label.en && spot.label.en !== spot.label.ja
            ? `${spot.label.ja} / ${spot.label.en}`
            : spot.label.ja,
        lat: spot.lat,
        lon: spot.lon,
        href: spot.href,
      });
    }
  }
  for (const item of ring1Map.values()) {
    if (
      item.source === 'dlm-spot' &&
      typeof item.lat === 'number' &&
      typeof item.lon === 'number' &&
      !placesOut.has(item.target)
    ) {
      placesOut.set(item.target, {
        id: spotKeyFromUri(item.target),
        target: item.target,
        label: pickLabel(item.label, lang),
        fullLabel:
          item.label.en && item.label.en !== item.label.ja
            ? `${item.label.ja} / ${item.label.en}`
            : item.label.ja,
        lat: item.lat,
        lon: item.lon,
        href: item.href,
      });
    }
  }

  return {
    width,
    height,
    cx,
    cy,
    nodes,
    edges,
    legendSources,
    hasProposed: edges.some((e) => e.status === 'proposed'),
    hasUnpublished: nodes.some((n) => n.unpublished),
    places: [...placesOut.values()].sort((a, b) =>
      a.target.localeCompare(b.target, 'en')
    ),
  };
}
