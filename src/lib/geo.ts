/**
 * Build-time geographic projection helpers for Japan outline maps.
 * Pure functions only; no DOM or runtime dependencies.
 */

export interface GeoPlaceInput {
  id: string;
  label: string;
  fullLabel?: string;
  lat: number;
  lon: number;
  href: string | null;
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

export interface GeoBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
  midLat: number;
  cosMidLat: number;
}

export interface ProjectedPlace {
  id: string;
  label: string;
  fullLabel: string;
  lat: number;
  lon: number;
  href: string | null;
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  labelAnchor: 'start' | 'end';
  hasLeader: boolean;
}

export interface JapanInset {
  x: number;
  y: number;
  width: number;
  height: number;
  outlinePaths: string[];
  extentRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface JapanMiniMap {
  width: number;
  height: number;
  bounds: GeoBounds;
  outlinePaths: string[];
  places: ProjectedPlace[];
  inset: JapanInset;
}

export interface MiniMapOptions {
  width?: number;
  height?: number;
  /** Minimum latitude span in degrees (defaults to Kinki region scale ~2.4 deg). */
  minLatSpan?: number;
  /** Minimum longitude span in degrees (defaults to Kinki region scale ~2.8 deg). */
  minLonSpan?: number;
  /** Padding ratio around the places bounding box. */
  padRatio?: number;
}

const DEFAULT_WIDTH = 460;
const DEFAULT_HEIGHT = 300;
const DEFAULT_MIN_LAT_SPAN = 2.4;
const DEFAULT_MIN_LON_SPAN = 2.8;
const DEFAULT_PAD_RATIO = 0.25;

// Japan-wide bounds for the overview inset (main archipelago: Kyushu through Hokkaido)
const JAPAN_INSET_BOUNDS: GeoBounds = {
  minLon: 128.0,
  maxLon: 146.5,
  minLat: 29.8,
  maxLat: 45.8,
  midLat: 37.8,
  cosMidLat: Math.cos((37.8 * Math.PI) / 180),
};

/**
 * Compute a sensible geographic bounding box around a list of places,
 * at least as wide/tall as the Kinki region and matched to the SVG aspect ratio.
 */
export function computeGeoBounds(
  places: readonly { lat: number; lon: number }[],
  options: MiniMapOptions = {}
): GeoBounds {
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const minLatSpan = options.minLatSpan ?? DEFAULT_MIN_LAT_SPAN;
  const minLonSpan = options.minLonSpan ?? DEFAULT_MIN_LON_SPAN;
  const padRatio = options.padRatio ?? DEFAULT_PAD_RATIO;

  if (places.length === 0) {
    // Fallback: Kinki region centered near Kyoto/Nara
    const centerLat = 34.8;
    const centerLon = 135.7;
    const cosMidLat = Math.cos((centerLat * Math.PI) / 180);
    return {
      minLon: centerLon - minLonSpan / 2,
      maxLon: centerLon + minLonSpan / 2,
      minLat: centerLat - minLatSpan / 2,
      maxLat: centerLat + minLatSpan / 2,
      midLat: centerLat,
      cosMidLat,
    };
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const p of places) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLon = (minLon + maxLon) / 2;
  const cosMidLat = Math.cos((centerLat * Math.PI) / 180);

  let latSpan = Math.max((maxLat - minLat) * (1 + padRatio * 2), minLatSpan);
  let lonSpan = Math.max((maxLon - minLon) * (1 + padRatio * 2), minLonSpan);

  // Match the SVG aspect ratio in equirectangular-projected units so shapes are not distorted
  const targetAspect = width / height;
  const currentAspect = (lonSpan * cosMidLat) / latSpan;

  if (currentAspect < targetAspect) {
    lonSpan = (latSpan * targetAspect) / cosMidLat;
  } else {
    latSpan = (lonSpan * cosMidLat) / targetAspect;
  }

  return {
    minLon: centerLon - lonSpan / 2,
    maxLon: centerLon + lonSpan / 2,
    minLat: centerLat - latSpan / 2,
    maxLat: centerLat + latSpan / 2,
    midLat: centerLat,
    cosMidLat,
  };
}

/**
 * Project a single (lon, lat) point into SVG (x, y) coordinates.
 */
export function projectPoint(
  lon: number,
  lat: number,
  bounds: GeoBounds,
  width: number,
  height: number
): { x: number; y: number } {
  const x = ((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * width;
  const y = ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * height;
  return { x, y };
}

function ringIntersectsBounds(ring: number[][], bounds: GeoBounds): boolean {
  let rMinLon = Infinity;
  let rMaxLon = -Infinity;
  let rMinLat = Infinity;
  let rMaxLat = -Infinity;

  for (const pt of ring) {
    const lon = pt[0];
    const lat = pt[1];
    if (lon < rMinLon) rMinLon = lon;
    if (lon > rMaxLon) rMaxLon = lon;
    if (lat < rMinLat) rMinLat = lat;
    if (lat > rMaxLat) rMaxLat = lat;
  }

  return !(
    rMaxLon < bounds.minLon ||
    rMinLon > bounds.maxLon ||
    rMaxLat < bounds.minLat ||
    rMinLat > bounds.maxLat
  );
}

/**
 * Convert a GeoJSON MultiPolygon into SVG path data strings, keeping only rings
 * whose bounding boxes intersect the map view.
 */
export function projectOutline(
  geojson: GeoJsonMultiPolygon,
  bounds: GeoBounds,
  width: number,
  height: number
): string[] {
  const paths: string[] = [];

  for (const polygon of geojson.coordinates) {
    const subpaths: string[] = [];
    for (const ring of polygon) {
      if (ring.length < 3 || !ringIntersectsBounds(ring, bounds)) continue;
      const cmds: string[] = [];
      for (let i = 0; i < ring.length; i++) {
        const { x, y } = projectPoint(ring[i][0], ring[i][1], bounds, width, height);
        cmds.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
      }
      cmds.push('Z');
      subpaths.push(cmds.join(''));
    }
    if (subpaths.length > 0) {
      paths.push(subpaths.join(' '));
    }
  }

  return paths;
}

/**
 * Build a complete cropped Japan mini-map for a set of places with deterministic
 * non-overlapping label placement.
 */
export function buildJapanMiniMap(
  places: readonly GeoPlaceInput[],
  outline: GeoJsonMultiPolygon,
  options: MiniMapOptions = {}
): JapanMiniMap {
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const bounds = computeGeoBounds(places, { ...options, width, height });
  const outlinePaths = projectOutline(outline, bounds, width, height);

  // Sort deterministically north-to-south, then west-to-east, then by id
  const sorted = [...places].sort((a, b) => {
    if (b.lat !== a.lat) return b.lat - a.lat;
    if (a.lon !== b.lon) return a.lon - b.lon;
    return a.id.localeCompare(b.id, 'en');
  });

  const projected: ProjectedPlace[] = sorted.map((p) => {
    const { x, y } = projectPoint(p.lon, p.lat, bounds, width, height);
    const preferLeft = x > width - 85;
    const labelAnchor: 'start' | 'end' = preferLeft ? 'end' : 'start';
    const labelX = preferLeft ? x - 10 : x + 10;
    const labelY = y + 4;
    return {
      id: p.id,
      label: p.label,
      fullLabel: p.fullLabel ?? p.label,
      lat: p.lat,
      lon: p.lon,
      href: p.href,
      x,
      y,
      labelX,
      labelY,
      labelAnchor,
      hasLeader: false,
    };
  });

  // Deterministic collision resolution for closely spaced place labels (e.g. Mikasa & Kasuga)
  const minVertGap = 18;
  const horizProximity = 70;
  for (let i = 0; i < projected.length; i++) {
    const cur = projected[i];
    for (let j = 0; j < i; j++) {
      const prev = projected[j];
      const sameSide = cur.labelAnchor === prev.labelAnchor;
      const dx = Math.abs(cur.labelX - prev.labelX);
      const dy = cur.labelY - prev.labelY;
      if (sameSide && dx < horizProximity && Math.abs(dy) < minVertGap) {
        // Push current label downward; if it would overflow bottom, push prev upward
        const nextY = prev.labelY + minVertGap;
        if (nextY <= height - 10) {
          cur.labelY = nextY;
        } else {
          prev.labelY = Math.max(16, prev.labelY - minVertGap / 2);
          cur.labelY = Math.min(height - 10, prev.labelY + minVertGap);
        }
      }
    }
  }

  // Clamp labels within viewport and flag leader lines when shifted noticeably
  for (const p of projected) {
    p.labelY = Math.max(16, Math.min(height - 10, p.labelY));
    const shift = Math.hypot(p.labelX - p.x, p.labelY - 4 - p.y);
    p.hasLeader = shift > 14;
  }

  // Build Japan-wide overview inset with a rectangle marking the zoomed bounds
  const insetW = 108;
  const insetH = 108;
  const insetPad = 10;

  // Prefer top-left (Sea of Japan); fall back to bottom-right if a place sits near top-left
  const topLeftClear = projected.every(
    (p) => p.x > insetPad + insetW + 18 || p.y > insetPad + insetH + 18
  );
  const insetX = topLeftClear ? insetPad : width - insetW - insetPad;
  const insetY = topLeftClear ? insetPad : height - insetH - insetPad;

  const insetOutlinePaths = projectOutline(outline, JAPAN_INSET_BOUNDS, insetW, insetH);
  const nw = projectPoint(bounds.minLon, bounds.maxLat, JAPAN_INSET_BOUNDS, insetW, insetH);
  const se = projectPoint(bounds.maxLon, bounds.minLat, JAPAN_INSET_BOUNDS, insetW, insetH);

  const rawW = Math.max(8, se.x - nw.x);
  const rawH = Math.max(6, se.y - nw.y);
  const rectX = Math.max(2, Math.min(insetW - rawW - 2, nw.x));
  const rectY = Math.max(2, Math.min(insetH - rawH - 2, nw.y));
  const rectW = Math.min(rawW, insetW - rectX - 2);
  const rectH = Math.min(rawH, insetH - rectY - 2);

  return {
    width,
    height,
    bounds,
    outlinePaths,
    places: projected,
    inset: {
      x: insetX,
      y: insetY,
      width: insetW,
      height: insetH,
      outlinePaths: insetOutlinePaths,
      extentRect: {
        x: rectX,
        y: rectY,
        width: rectW,
        height: rectH,
      },
    },
  };
}
