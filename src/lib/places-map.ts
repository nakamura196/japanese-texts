import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Lang = 'en' | 'ja';

export interface BilingualText {
  ja: string;
  en: string;
}

export interface PlacePassage {
  path: string;
  workSlug: string;
  workName: BilingualText;
  kind: string;
  number: string;
  label: BilingualText;
}

export interface PlaceEntry {
  /** Key in data/places.json, e.g. "dlm-spot:567554d2f61afaaed2aaef20" */
  id: string;
  /** Safe HTML id fragment, e.g. "place-567554d2f61afaaed2aaef20" */
  anchorId: string;
  label: BilingualText;
  lat: number;
  lon: number;
  iri: string;
  passages: PlacePassage[];
}

export interface OutlineSource {
  name: string;
  url: string;
  file?: string;
  version?: string;
  licence: string;
}

export interface PlacesSource {
  name: BilingualText;
  url: string;
  licence: string;
  licenceUrl: string;
}

export interface PlacesDataset {
  places: PlaceEntry[];
  totalLinks: number;
  uniquePassages: number;
  outlineSource: OutlineSource;
  placesSource: PlacesSource;
}

interface RawPlacesJson {
  source: PlacesSource;
  places: Record<string, { lat: number; lon: number; iri: string }>;
}

interface RawOutlineJson {
  source: OutlineSource;
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

interface RawIndexEntry {
  path: string;
}

interface RawPassageLink {
  source?: string;
  relation?: string;
  target?: string;
}

interface RawPassageJson {
  path: string;
  work: {
    slug: string;
    name: BilingualText;
  };
  kind: string;
  number: string;
  label: { ja?: string; en?: string };
  links?: RawPassageLink[];
}

const DATA_DIR = join(process.cwd(), 'data');

function normalizeIri(iri: string): string {
  return iri.replace(/\/$/, '');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function comparePassages(a: PlacePassage, b: PlacePassage): number {
  if (a.workSlug !== b.workSlug) {
    return a.workSlug.localeCompare(b.workSlug);
  }
  const numA = Number(a.number);
  const numB = Number(b.number);
  if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.number.localeCompare(b.number);
}

function loadOutline(): RawOutlineJson {
  return JSON.parse(readFileSync(join(DATA_DIR, 'japan-outline.json'), 'utf8')) as RawOutlineJson;
}

/**
 * Load all 52 Literary Map places and attach passages that reference them
 * via `mentionsPlace` links in `data/build/passages/**`.
 */
export function loadPlacesDataset(lang: Lang): PlacesDataset {
  const placesRaw = JSON.parse(
    readFileSync(join(DATA_DIR, 'places.json'), 'utf8')
  ) as RawPlacesJson;
  const labelsRaw = JSON.parse(
    readFileSync(join(DATA_DIR, 'place-labels.json'), 'utf8')
  ) as Record<string, BilingualText>;
  const outlineRaw = loadOutline();
  const indexRaw = JSON.parse(
    readFileSync(join(DATA_DIR, 'build', 'index.json'), 'utf8')
  ) as RawIndexEntry[];

  const byIri = new Map<string, PlaceEntry>();
  const entries: PlaceEntry[] = [];

  for (const [id, info] of Object.entries(placesRaw.places)) {
    const slug = id.replace(/^dlm-spot:/, '').replace(/[^a-zA-Z0-9_-]/g, '-');
    const label = labelsRaw[id] ?? { ja: slug, en: slug };
    const entry: PlaceEntry = {
      id,
      anchorId: `place-${slug}`,
      label,
      lat: info.lat,
      lon: info.lon,
      iri: info.iri,
      passages: [],
    };
    byIri.set(normalizeIri(info.iri), entry);
    entries.push(entry);
  }

  let totalLinks = 0;
  const uniquePassagePaths = new Set<string>();

  for (const idx of indexRaw) {
    const passagePath = join(DATA_DIR, 'build', 'passages', `${idx.path}.json`);
    const passage = JSON.parse(readFileSync(passagePath, 'utf8')) as RawPassageJson;
    const seenForPassage = new Set<string>();

    for (const link of passage.links ?? []) {
      if (link.relation !== 'mentionsPlace' || !link.target) continue;
      const key = normalizeIri(link.target);
      const place = byIri.get(key);
      if (!place || seenForPassage.has(key)) continue;

      seenForPassage.add(key);
      totalLinks += 1;
      uniquePassagePaths.add(passage.path);

      const jaLabel = passage.label.ja ?? `${passage.work.name.ja} ${passage.number}`;
      const enLabel = passage.label.en ?? `${passage.work.name.en} ${passage.number}`;

      place.passages.push({
        path: passage.path,
        workSlug: passage.work.slug,
        workName: passage.work.name,
        kind: passage.kind,
        number: passage.number,
        label: { ja: jaLabel, en: enLabel },
      });
    }
  }

  for (const entry of entries) {
    entry.passages.sort(comparePassages);
  }

  // Sort places by passage count descending, then alphabetically by label
  const locale = lang === 'ja' ? 'ja' : 'en';
  entries.sort((a, b) => {
    if (b.passages.length !== a.passages.length) {
      return b.passages.length - a.passages.length;
    }
    return a.label[lang].localeCompare(b.label[lang], locale);
  });

  return {
    places: entries,
    totalLinks,
    uniquePassages: uniquePassagePaths.size,
    outlineSource: outlineRaw.source,
    placesSource: placesRaw.source,
  };
}

function mercatorY(latDeg: number): number {
  const rad = (latDeg * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

function dotRadius(count: number): number {
  return Number((3.2 + 1.45 * Math.sqrt(Math.max(count, 1))).toFixed(2));
}

function formatCoord(n: number): string {
  return n.toFixed(1);
}

/**
 * Render a build-time SVG map of Japan (Mercator projection fitted to Japan's bounds)
 * with all 52 Literary Map places as clickable `<a href="#place-...">` dots sized by
 * passage count. Uses only `var(--ds-*)` CSS custom properties; no JS, no external tiles.
 */
export function renderPlacesMapSvg(places: PlaceEntry[], lang: Lang): string {
  const outline = loadOutline();

  // Compute geographic bounds from the outline polygons
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const polygon of outline.coordinates) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }

  // Small geographic padding so coastal islands and markers sit comfortably inside the frame
  const padLon = 0.7;
  const padLat = 0.7;
  minLon -= padLon;
  maxLon += padLon;
  minLat -= padLat;
  maxLat += padLat;

  const minXRad = (minLon * Math.PI) / 180;
  const maxXRad = (maxLon * Math.PI) / 180;
  const minYRad = mercatorY(minLat);
  const maxYRad = mercatorY(maxLat);

  const width = 760;
  const padPx = 20;
  const innerW = width - padPx * 2;
  const scale = innerW / (maxXRad - minXRad);
  const innerH = (maxYRad - minYRad) * scale;
  const height = Math.round(innerH + padPx * 2);

  const project = (lon: number, lat: number): [number, number] => {
    const x = padPx + ((lon * Math.PI) / 180 - minXRad) * scale;
    const y = padPx + (maxYRad - mercatorY(lat)) * scale;
    return [x, y];
  };

  // Build SVG path data for the Japan MultiPolygon
  const landPaths: string[] = [];
  for (const polygon of outline.coordinates) {
    const ringParts: string[] = [];
    for (const ring of polygon) {
      if (ring.length < 2) continue;
      const cmds = ring.map(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        return `${i === 0 ? 'M' : 'L'}${formatCoord(x)},${formatCoord(y)}`;
      });
      ringParts.push(`${cmds.join(' ')} Z`);
    }
    if (ringParts.length > 0) {
      landPaths.push(ringParts.join(' '));
    }
  }

  // Draw larger dots first so smaller nearby dots remain visible and clickable on top
  const sortedForDraw = [...places].sort((a, b) => b.passages.length - a.passages.length);

  const dotElements = sortedForDraw
    .map((place) => {
      const [x, y] = project(place.lon, place.lat);
      const r = dotRadius(place.passages.length);
      const count = place.passages.length;
      const countText =
        lang === 'ja'
          ? `${count} 件`
          : `${count} ${count === 1 ? 'passage' : 'passages'}`;
      const label = `${place.label[lang]} (${countText})`;
      return [
        `<a class="places-map__dot-link" href="#${escapeXml(place.anchorId)}" aria-label="${escapeXml(label)}">`,
        `<title>${escapeXml(label)}</title>`,
        `<circle class="places-map__dot" cx="${formatCoord(x)}" cy="${formatCoord(y)}" r="${r}" />`,
        `</a>`,
      ].join('');
    })
    .join('\n    ');

  // Compact size legend placed in the empty northwest Sea of Japan area
  const legendTitle = lang === 'ja' ? '箇所数（点の大きさ）' : 'Passages (dot size)';
  const legendSamples = [1, 5, 20];
  const legendX = 32;
  const legendY = 36;
  const legendItems = legendSamples
    .map((n, idx) => {
      const cx = legendX + 18 + idx * 54;
      const cy = legendY + 42;
      const r = dotRadius(n);
      const text = lang === 'ja' ? `${n}` : `${n}`;
      return [
        `<circle class="places-map__legend-dot" cx="${cx}" cy="${cy}" r="${r}" />`,
        `<text class="places-map__legend-label" x="${cx}" y="${cy + 24}" text-anchor="middle">${text}</text>`,
      ].join('');
    })
    .join('\n      ');

  const svgTitle =
    lang === 'ja'
      ? `日本の地図上に示した文学ゆかりの場所（${places.length} 件）`
      : `Map of Japan showing ${places.length} literary places`;
  const svgDesc =
    lang === 'ja'
      ? `日本の輪郭図上に、日本のデジタル文学地図の ${places.length} か所を箇所数に応じた大きさの点で配置した地図。各点は下の場所カードへリンクしています。`
      : `Outline map of Japan plotting ${places.length} places from the Digital Literary Map of Japan, sized by linked passage count. Each dot links to its place card below.`;

  return [
    `<svg class="places-map__svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="places-map-title places-map-desc" xmlns="http://www.w3.org/2000/svg">`,
    `  <title id="places-map-title">${escapeXml(svgTitle)}</title>`,
    `  <desc id="places-map-desc">${escapeXml(svgDesc)}</desc>`,
    `  <rect class="places-map__ocean" x="0" y="0" width="${width}" height="${height}" rx="8" />`,
    `  <g class="places-map__land">`,
    `    <path d="${landPaths.join(' ')}" />`,
    `  </g>`,
    `  <g class="places-map__legend" aria-hidden="true">`,
    `    <rect class="places-map__legend-box" x="${legendX - 8}" y="${legendY - 12}" width="182" height="90" rx="6" />`,
    `    <text class="places-map__legend-title" x="${legendX + 4}" y="${legendY + 8}">${escapeXml(legendTitle)}</text>`,
    `    ${legendItems}`,
    `  </g>`,
    `  <g class="places-map__dots">`,
    `    ${dotElements}`,
    `  </g>`,
    `</svg>`,
  ].join('\n');
}
