/**
 * Build a deterministic force-directed layout for the whole japanese-texts graph.
 *
 * Reads data/build/index.json and data/build/passages/<path>.json, runs d3-force
 * with a fixed PRNG seed and fixed iteration count, and writes
 * data/build/graph-layout.json.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from 'd3-force';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const BUILD_DIR = join(ROOT, 'data', 'build');
const INDEX_PATH = join(BUILD_DIR, 'index.json');
const PASSAGES_DIR = join(BUILD_DIR, 'passages');
const OUT_PATH = join(BUILD_DIR, 'graph-layout.json');
const DISPLAY_PATH = join(ROOT, 'data', 'works-display.json');

const SEED = 20261213;
const TICKS = 220;
const CANVAS_WIDTH = 1600;
const CANVAS_HEIGHT = 1100;
const PADDING = 48;

// Optional anchor hints for external source clusters; work groups and any
// unlisted external sources are positioned deterministically in buildGroupAnchors().
const EXTERNAL_ANCHOR_HINTS = {
  wakatext: { x: -240, y: -120 },
  jpsearch: { x: -200, y: 170 },
  'dlm-poem': { x: 40, y: -220 },
  'dlm-spot': { x: 140, y: -270 },
  linkdata: { x: 460, y: 20 },
  kochu: { x: 440, y: 170 },
};

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildGroupAnchors(nodes) {
  const workGroups = [...new Set(nodes.filter((n) => n.kind === 'passage').map((n) => n.g))].sort(
    cmpAsc
  );
  const externalGroups = [
    ...new Set(nodes.filter((n) => n.kind === 'external').map((n) => n.g)),
  ].sort(cmpAsc);

  const anchors = new Map();

  if (workGroups.length === 1) {
    anchors.set(workGroups[0], { x: 0, y: 0 });
  } else if (workGroups.length === 2) {
    anchors.set(workGroups[0], { x: -120, y: 20 });
    anchors.set(workGroups[1], { x: 340, y: 80 });
  } else {
    const cx = 110;
    const cy = 50;
    const rx = 260;
    const ry = 180;
    workGroups.forEach((slug, idx) => {
      const angle = Math.PI + (2 * Math.PI * idx) / workGroups.length;
      anchors.set(slug, {
        x: round1(cx + Math.cos(angle) * rx),
        y: round1(cy + Math.sin(angle) * ry),
      });
    });
  }

  for (const ext of externalGroups) {
    if (EXTERNAL_ANCHOR_HINTS[ext]) {
      anchors.set(ext, EXTERNAL_ANCHOR_HINTS[ext]);
    } else {
      const angle = (hashString(ext) / 4294967296) * 2 * Math.PI;
      anchors.set(ext, {
        x: round1(110 + Math.cos(angle) * 380),
        y: round1(50 + Math.sin(angle) * 260),
      });
    }
  }

  return anchors;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cmpAsc(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function passageEnLabel(passage, display) {
  const workItemLabel =
    display?.works?.[passage.work.slug]?.kinds?.[passage.kind]?.labels?.[passage.number]?.en;
  const kindItemLabel = display?.kinds?.[passage.kind]?.labels?.[passage.number]?.en;
  const customSuffix = workItemLabel ?? kindItemLabel;
  if (customSuffix) {
    return `${passage.work.name.en} — ${customSuffix}`;
  }
  if (passage.label?.en) {
    return passage.label.en;
  }
  return `${passage.work.name.en} ${passage.number}`;
}

function main() {
  const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8'));
  const display = existsSync(DISPLAY_PATH) ? JSON.parse(readFileSync(DISPLAY_PATH, 'utf8')) : {};

  const nodeMap = new Map();
  const edgeMap = new Map();

  function addEdge(sourceId, targetId, relation, status) {
    if (sourceId === targetId) return;
    const [a, b] = cmpAsc(sourceId, targetId) < 0 ? [sourceId, targetId] : [targetId, sourceId];
    const key = `${a}|${b}`;
    const existing = edgeMap.get(key);
    if (!existing) {
      edgeMap.set(key, {
        source: a,
        target: b,
        rel: relation,
        proposed: status === 'proposed',
      });
    } else if (status === 'proposed') {
      existing.proposed = true;
    }
  }

  // 1. Register all passage nodes first
  const passages = [];
  for (const entry of index) {
    const passage = JSON.parse(
      readFileSync(join(PASSAGES_DIR, `${entry.path}.json`), 'utf8')
    );
    passages.push(passage);
    nodeMap.set(passage.uri, {
      id: passage.uri,
      kind: 'passage',
      g: passage.work.slug,
      ja: passage.label.ja ?? `${passage.work.name.ja} ${passage.number}`,
      en: passageEnLabel(passage, display),
      num: passage.number,
      path: passage.path,
      href: null,
      fallbackPath: null,
    });
  }

  // 2. Register linked external resources and edges
  for (const passage of passages) {
    for (const link of passage.links) {
      if (link.source === 'japanese-texts') {
        addEdge(passage.uri, link.target, link.relation, link.status);
        continue;
      }

      if (!nodeMap.has(link.target)) {
        nodeMap.set(link.target, {
          id: link.target,
          kind: 'external',
          g: link.source,
          ja: link.label?.ja ?? link.target,
          en: link.label?.en ?? link.label?.ja ?? link.target,
          num: null,
          path: null,
          href: link.open ?? null,
          fallbackPath: link.open ? null : passage.path,
        });
      }

      if (link.source === 'dlm-spot' && typeof link.via === 'string') {
        // Two-step place link: connect the dlm-poem node to the dlm-spot node.
        addEdge(link.via, link.target, link.relation, link.status);
      } else {
        addEdge(passage.uri, link.target, link.relation, link.status);
      }
    }
  }

  // 3. Deterministic ordering and index assignment
  const nodes = [...nodeMap.values()].sort((a, b) => cmpAsc(a.id, b.id));
  const idToIndex = new Map();
  nodes.forEach((n, i) => {
    n.i = i;
    idToIndex.set(n.id, i);
  });

  const edges = [...edgeMap.values()]
    .filter((e) => idToIndex.has(e.source) && idToIndex.has(e.target))
    .sort((a, b) => cmpAsc(`${a.source}|${a.target}`, `${b.source}|${b.target}`))
    .map((e) => ({
      s: idToIndex.get(e.source),
      t: idToIndex.get(e.target),
      rel: e.rel,
      proposed: e.proposed,
    }));

  // Compute degree for sizing hubs (e.g. places and bridged poems)
  const degree = new Int32Array(nodes.length);
  for (const e of edges) {
    degree[e.s]++;
    degree[e.t]++;
  }

  for (const n of nodes) {
    if (n.g === 'dlm-spot') {
      n.r = round1(Math.min(8.5, 4.2 + Math.sqrt(degree[n.i]) * 0.9));
    } else if (n.kind === 'passage') {
      n.r = round1(Math.min(6.0, 3.6 + Math.max(0, degree[n.i] - 2) * 0.45));
    } else if (n.g === 'dlm-poem') {
      n.r = 3.2;
    } else {
      n.r = 2.6;
    }
  }

  // 4. Deterministic initial positions around group anchors
  const groupAnchors = buildGroupAnchors(nodes);
  const randInit = mulberry32(SEED);
  const groupCounts = new Map();
  for (const n of nodes) {
    const anchor = groupAnchors.get(n.g) ?? { x: 0, y: 0 };
    const idx = groupCounts.get(n.g) ?? 0;
    groupCounts.set(n.g, idx + 1);
    const angle = idx * 2.399963229728653; // golden angle
    const radius = 14 + Math.sqrt(idx) * 14 + randInit() * 6;
    n.x = anchor.x + Math.cos(angle) * radius;
    n.y = anchor.y + Math.sin(angle) * radius;
  }

  // 5. Run deterministic d3-force simulation
  const simLinks = edges.map((e) => ({
    source: e.s,
    target: e.t,
    rel: e.rel,
  }));

  const simulation = forceSimulation(nodes)
    .randomSource(mulberry32(SEED ^ 0x9e3779b9))
    .force(
      'link',
      forceLink(simLinks)
        .distance((l) => {
          if (l.rel === 'samePoem') return 26;
          if (l.rel === 'mentionsPlace') return 22;
          if (l.rel === 'identifies') return 20;
          return 14;
        })
        .strength((l) => {
          if (l.rel === 'samePoem') return 0.7;
          if (l.rel === 'mentionsPlace') return 0.6;
          return 0.55;
        })
    )
    .force('charge', forceManyBody().strength(-16).distanceMax(180))
    .force(
      'x',
      forceX((n) => groupAnchors.get(n.g)?.x ?? 0).strength((n) =>
        (groupAnchors.get(n.g)?.x ?? 0) > 200 ? 0.12 : 0.08
      )
    )
    .force(
      'y',
      forceY((n) => groupAnchors.get(n.g)?.y ?? 0).strength(0.08)
    )
    .force(
      'collide',
      forceCollide((n) => n.r + 1.4).iterations(1)
    )
    .stop();

  for (let t = 0; t < TICKS; t++) {
    simulation.tick();
  }

  // 6. Normalize coordinates to fit the SVG viewBox cleanly
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const availW = CANVAS_WIDTH - PADDING * 2;
  const availH = CANVAS_HEIGHT - PADDING * 2;
  const scale = Math.min(availW / spanX, availH / spanY);
  const offsetX = PADDING + (availW - spanX * scale) / 2;
  const offsetY = PADDING + (availH - spanY * scale) / 2;

  const groupTotals = {};
  const outNodes = nodes.map((n) => {
    groupTotals[n.g] = (groupTotals[n.g] ?? 0) + 1;
    const item = {
      i: n.i,
      kind: n.kind,
      g: n.g,
      x: round1((n.x - minX) * scale + offsetX),
      y: round1((n.y - minY) * scale + offsetY),
      r: n.r,
      ja: n.ja,
      en: n.en,
    };
    if (n.num !== null) item.num = n.num;
    if (n.path !== null) item.path = n.path;
    if (n.href !== null) item.href = n.href;
    if (n.fallbackPath !== null) item.fallbackPath = n.fallbackPath;
    return item;
  });

  const outEdges = edges.map((e) => {
    const item = { s: e.s, t: e.t, rel: e.rel };
    if (e.proposed) item.p = 1;
    return item;
  });

  const passageCount = outNodes.filter((n) => n.kind === 'passage').length;
  const externalCount = outNodes.length - passageCount;

  const layout = {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    seed: SEED,
    ticks: TICKS,
    stats: {
      nodes: outNodes.length,
      passages: passageCount,
      external: externalCount,
      edges: outEdges.length,
      groups: groupTotals,
    },
    nodes: outNodes,
    edges: outEdges,
  };

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, JSON.stringify(layout) + '\n', 'utf8');

  console.log(
    `Built graph layout: ${outNodes.length} nodes (${passageCount} passages, ${externalCount} external), ${outEdges.length} edges -> data/build/graph-layout.json`
  );
}

main();
