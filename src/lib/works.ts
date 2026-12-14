import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BilingualText, GraphData, Lang } from './map';
import { formatCount } from './map';

export interface IndexEntry {
  path: string;
  label: { ja?: string; en?: string };
  work: string;
  kind: string;
  number: string;
  parent?: string;
  firstLine?: string;
  linkCount: number;
}

export interface PassageSnippet {
  numbering?: string | null;
  text?: {
    lines?: string[];
    author?: string | null;
  } | null;
}

export interface KindDisplayConfig {
  ja: string;
  en: string;
  enPlural: string;
  jaSection?: string;
  enSection?: string;
  enShort?: string;
  order?: number;
  style?: 'list' | 'grid';
  labels?: Record<string, BilingualText>;
}

export interface WorkKindDisplayOverride {
  labels?: Record<string, BilingualText>;
}

export interface WorkDisplayConfig {
  numbering?: BilingualText;
  kinds?: Record<string, WorkKindDisplayOverride>;
}

export interface WorksDisplayConfig {
  featuredPassage?: string;
  examplePassage?: string;
  kinds?: Record<string, KindDisplayConfig>;
  works?: Record<string, WorkDisplayConfig>;
  graphGroups?: Record<string, BilingualText>;
}

export interface WorkKindSummary {
  kind: string;
  items: IndexEntry[];
}

export interface WorkSummary {
  slug: string;
  uri: string;
  name: BilingualText;
  passageCount: number;
  prefaceCount: number;
  poemCount: number;
  otherCount: number;
  linkCount: number;
  linkedPassageCount: number;
  numbering: string | null;
  sampleLines: string[] | null;
  examplePassages: IndexEntry[];
  kinds: WorkKindSummary[];
  prefaces: IndexEntry[];
  poems: IndexEntry[];
  others: IndexEntry[];
}

export interface PassageGroup {
  id: string;
  label: string;
  parentPath?: string;
  items: IndexEntry[];
}

export interface WorkSection {
  id: string;
  label: string;
  jumpLabel: string;
  style: 'list' | 'grid' | 'lines';
  ariaLabel: string;
  parentPath?: string;
  items: IndexEntry[];
}

const BASE_URI = 'https://w3id.org/japanese-texts/';

let cachedDisplay: WorksDisplayConfig | null = null;

export function loadWorksDisplay(): WorksDisplayConfig {
  if (cachedDisplay) return cachedDisplay;
  const displayPath = join(process.cwd(), 'data', 'works-display.json');
  if (existsSync(displayPath)) {
    try {
      cachedDisplay = JSON.parse(readFileSync(displayPath, 'utf8')) as WorksDisplayConfig;
      return cachedDisplay;
    } catch {
      cachedDisplay = {};
      return cachedDisplay;
    }
  }
  cachedDisplay = {};
  return cachedDisplay;
}

export function getFeaturedPassagePath(passages: IndexEntry[]): string | null {
  const configured = loadWorksDisplay().featuredPassage;
  if (configured && passages.some((p) => p.path === configured)) {
    return configured;
  }
  return passages[0]?.path ?? null;
}

export function getExamplePassagePath(passages: IndexEntry[]): string {
  const configured = loadWorksDisplay().examplePassage;
  if (configured && passages.some((p) => p.path === configured)) {
    return configured;
  }
  return passages[0]?.path ?? '';
}

export function getGraphGroupLabel(groupId: string, lang: Lang, fallback?: string): string {
  return loadWorksDisplay().graphGroups?.[groupId]?.[lang] ?? fallback ?? groupId;
}

export function getKindConfig(kind: string): KindDisplayConfig | undefined {
  return loadWorksDisplay().kinds?.[kind];
}

export function formatKindBilingual(kind: string): string {
  const cfg = getKindConfig(kind);
  return cfg ? `${cfg.ja} / ${cfg.en}` : kind;
}

export function formatWorkNumbering(work: WorkSummary, lang: Lang): string | null {
  const localized = loadWorksDisplay().works?.[work.slug]?.numbering?.[lang];
  if (localized) return localized;
  return work.numbering;
}

export function splitUriSegments(uri: string): string[] {
  return uri.match(/[^/]+\/*|\/+/g) ?? [uri];
}

export function formatItemLabel(
  entry: IndexEntry,
  lang: Lang
): string {
  const display = loadWorksDisplay();
  const workOverride = display.works?.[entry.work]?.kinds?.[entry.kind]?.labels?.[entry.number]?.[lang];
  if (workOverride) return workOverride;
  const kindOverride = display.kinds?.[entry.kind]?.labels?.[entry.number]?.[lang];
  if (kindOverride) return kindOverride;
  return entry.label[lang] ?? entry.number;
}

export function formatPrefaceLabel(
  number: string,
  lang: Lang,
  fallback?: string,
  workSlug?: string
): string {
  const display = loadWorksDisplay();
  const workOverride = workSlug
    ? display.works?.[workSlug]?.kinds?.preface?.labels?.[number]?.[lang]
    : undefined;
  const kindOverride = display.kinds?.preface?.labels?.[number]?.[lang];
  return workOverride ?? kindOverride ?? fallback ?? number;
}

export function formatPassageLabel(
  entry: IndexEntry,
  workName: BilingualText,
  lang: Lang
): string {
  const display = loadWorksDisplay();
  const customItem =
    display.works?.[entry.work]?.kinds?.[entry.kind]?.labels?.[entry.number]?.[lang] ??
    display.kinds?.[entry.kind]?.labels?.[entry.number]?.[lang];
  if (customItem) {
    return lang === 'ja' ? `${workName.ja} ${customItem}` : `${workName.en} — ${customItem}`;
  }
  if (entry.label[lang]) {
    return entry.label[lang]!;
  }
  const kindCfg = display.kinds?.[entry.kind];
  if (lang === 'en' && kindCfg?.enShort) {
    return `${workName.en} — ${kindCfg.enShort} ${entry.number}`;
  }
  return `${workName[lang]} ${entry.number}`;
}

export function formatPassageShortLabel(entry: IndexEntry, lang: Lang): string {
  const display = loadWorksDisplay();
  const customItem =
    display.works?.[entry.work]?.kinds?.[entry.kind]?.labels?.[entry.number]?.[lang] ??
    display.kinds?.[entry.kind]?.labels?.[entry.number]?.[lang];
  if (customItem) return customItem;

  const kindCfg = display.kinds?.[entry.kind];
  if (kindCfg) {
    if (lang === 'ja') {
      return `${kindCfg.ja} ${entry.number}`;
    }
    return `${kindCfg.enShort ?? kindCfg.en} ${entry.number}`;
  }
  return entry.label[lang] ?? entry.number;
}

export function formatWorkCounts(work: WorkSummary, lang: Lang): string {
  const display = loadWorksDisplay();
  const parts: string[] = [];
  for (const { kind, items } of work.kinds) {
    if (items.length === 0) continue;
    const cfg = display.kinds?.[kind];
    if (cfg) {
      parts.push(
        lang === 'ja'
          ? `${cfg.ja} ${formatCount(items.length)}`
          : `${formatCount(items.length)} ${items.length === 1 ? cfg.en : cfg.enPlural}`
      );
    } else {
      parts.push(
        lang === 'ja'
          ? `${kind} ${formatCount(items.length)}`
          : `${formatCount(items.length)} ${kind}`
      );
    }
  }
  return parts.join(lang === 'ja' ? '・' : ', ');
}

export function defaultGroupSize(countOrWork: number | WorkSummary): number {
  const count = typeof countOrWork === 'number' ? countOrWork : countOrWork.poems.length;
  return count > 200 ? 100 : 20;
}

export function groupPassages(entries: IndexEntry[], groupSize: number): PassageGroup[] {
  if (entries.length === 0) return [];

  const buckets = new Map<number, IndexEntry[]>();
  const nonNumeric: IndexEntry[] = [];

  for (const entry of entries) {
    const n = Number.parseInt(entry.number, 10);
    if (Number.isFinite(n) && n > 0 && String(n) === entry.number) {
      const bucketIdx = Math.floor((n - 1) / groupSize);
      const list = buckets.get(bucketIdx);
      if (list) list.push(entry);
      else buckets.set(bucketIdx, [entry]);
    } else {
      nonNumeric.push(entry);
    }
  }

  const sortedKeys = [...buckets.keys()].sort((a, b) => a - b);
  const groups: PassageGroup[] = sortedKeys.map((bucketIdx) => {
    const items = buckets.get(bucketIdx) ?? [];
    const start = bucketIdx * groupSize + 1;
    const lastNum = Number.parseInt(items[items.length - 1]?.number ?? String(start), 10);
    const end = Math.min((bucketIdx + 1) * groupSize, lastNum);
    return {
      id: `p-${start}-${end}`,
      label: `${start}–${end}`,
      items,
    };
  });

  if (nonNumeric.length > 0) {
    groups.push({
      id: 'p-other',
      label: 'Other',
      items: nonNumeric,
    });
  }

  return groups;
}

function groupPassagesByParent(
  entries: IndexEntry[],
  allByPath: Map<string, IndexEntry>,
  workName: BilingualText,
  lang: Lang
): PassageGroup[] {
  const byParent = new Map<string, IndexEntry[]>();
  const orphan: IndexEntry[] = [];

  for (const entry of entries) {
    if (entry.parent) {
      const list = byParent.get(entry.parent);
      if (list) list.push(entry);
      else byParent.set(entry.parent, [entry]);
    } else {
      orphan.push(entry);
    }
  }

  // Order groups by the parent passage's position in the work index.
  // Include all passages of the parent kind so parent passages with 0 children stay reachable.
  const parentKinds = new Set<string>();
  for (const parentPath of byParent.keys()) {
    const parentEntry = allByPath.get(parentPath);
    if (parentEntry) parentKinds.add(parentEntry.kind);
  }

  const orderedParents: string[] = [];
  for (const [path, entry] of allByPath.entries()) {
    if (byParent.has(path) || parentKinds.has(entry.kind)) orderedParents.push(path);
  }
  for (const parentPath of byParent.keys()) {
    if (!allByPath.has(parentPath)) orderedParents.push(parentPath);
  }

  const groups: PassageGroup[] = orderedParents.map((parentPath) => {
    const parentEntry = allByPath.get(parentPath);
    const safeId = `parent-${parentPath.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const label = parentEntry
      ? parentEntry.label[lang] ?? formatPassageLabel(parentEntry, workName, lang)
      : parentPath;
    return {
      id: safeId,
      label,
      parentPath: parentEntry?.path,
      items: byParent.get(parentPath) ?? [],
    };
  });

  if (orphan.length > 0) {
    groups.push({
      id: 'parent-other',
      label: lang === 'ja' ? 'その他' : 'Other',
      items: orphan,
    });
  }

  return groups;
}

export function buildWorkSections(work: WorkSummary, lang: Lang): WorkSection[] {
  const display = loadWorksDisplay();
  const allItems = work.kinds.flatMap((k) => k.items);
  const allByPath = new Map<string, IndexEntry>(allItems.map((e) => [e.path, e]));
  const parentPaths = new Set<string>(
    allItems.map((e) => e.parent).filter((p): p is string => Boolean(p))
  );
  const sections: WorkSection[] = [];

  for (const { kind, items } of work.kinds) {
    if (items.length === 0) continue;
    // Skip emitting a standalone list section for a parent kind whose items already
    // form the per-parent jump nav and section headings below.
    if (items.some((e) => parentPaths.has(e.path))) continue;

    const cfg = display.kinds?.[kind];
    const hasParent = items.some((e) => Boolean(e.parent));

    if (hasParent) {
      const groups = groupPassagesByParent(items, allByPath, work.name, lang);
      for (const group of groups) {
        sections.push({
          id: group.id,
          label: group.label,
          jumpLabel: group.label,
          style: 'lines',
          ariaLabel:
            lang === 'ja'
              ? `${work.name.ja} ${group.label}`
              : `${work.name.en} passages ${group.label}`,
          parentPath: group.parentPath,
          items: group.items,
        });
      }
      continue;
    }

    const allNumeric = items.every((e) => {
      const n = Number.parseInt(e.number, 10);
      return Number.isFinite(n) && n > 0 && String(n) === e.number;
    });
    const style: 'list' | 'grid' = cfg?.style ?? (allNumeric ? 'grid' : 'list');

    if (style === 'list') {
      const sectionId = kind === 'preface' ? 'prefaces' : `kind-${kind}`;
      const label =
        lang === 'ja'
          ? cfg?.jaSection ?? cfg?.ja ?? kind
          : cfg?.enSection ?? cfg?.enPlural ?? kind;
      sections.push({
        id: sectionId,
        label,
        jumpLabel: label,
        style: 'list',
        ariaLabel: lang === 'ja' ? `${work.name.ja} ${label}` : `${work.name.en} ${label}`,
        items,
      });
    } else {
      const groups = groupPassages(items, defaultGroupSize(items.length));
      for (const group of groups) {
        sections.push({
          id: kind === 'poem' ? group.id : `${kind}-${group.id}`,
          label: group.label,
          jumpLabel: group.label,
          style: 'grid',
          ariaLabel:
            lang === 'ja'
              ? `${work.name.ja} ${group.label}`
              : `${work.name.en} passages ${group.label}`,
          items: group.items,
        });
      }
    }
  }

  return sections;
}

export function buildWorks(
  passages: IndexEntry[],
  graph: GraphData,
  readSnippet?: (path: string) => PassageSnippet | null
): WorkSummary[] {
  const display = loadWorksDisplay();
  const workNameBySlug = new Map<string, BilingualText>();
  for (const node of graph.nodes) {
    if (node.id.startsWith('japanese-texts:')) {
      const slug = node.id.slice('japanese-texts:'.length);
      workNameBySlug.set(slug, node.name);
    }
  }

  const grouped = new Map<string, IndexEntry[]>();
  for (const entry of passages) {
    const list = grouped.get(entry.work);
    if (list) list.push(entry);
    else grouped.set(entry.work, [entry]);
  }

  const slugs = [...grouped.keys()].sort((a, b) => a.localeCompare(b, 'en'));

  return slugs.map((slug) => {
    const items = grouped.get(slug) ?? [];
    const byKindMap = new Map<string, IndexEntry[]>();
    for (const item of items) {
      const list = byKindMap.get(item.kind);
      if (list) list.push(item);
      else byKindMap.set(item.kind, [item]);
    }

    const kinds: WorkKindSummary[] = [...byKindMap.entries()]
      .sort(([ka], [kb]) => {
        const oa = display.kinds?.[ka]?.order ?? 99;
        const ob = display.kinds?.[kb]?.order ?? 99;
        return oa !== ob ? oa - ob : ka.localeCompare(kb, 'en');
      })
      .map(([kind, kindItems]) => ({ kind, items: kindItems }));

    const prefaces = byKindMap.get('preface') ?? [];
    const poems = byKindMap.get('poem') ?? [];
    const others = items.filter((p) => p.kind !== 'preface' && p.kind !== 'poem');

    let linkCount = 0;
    let linkedPassageCount = 0;
    for (const p of items) {
      linkCount += p.linkCount;
      if (p.linkCount > 0) linkedPassageCount++;
    }

    const orderedItems = kinds.flatMap((k) => k.items);
    let sampleLines: string[] | null = null;
    let numbering: string | null = null;
    const firstWithText = orderedItems.find((p) => Boolean(p.firstLine));
    if (firstWithText) {
      const snippet = readSnippet ? readSnippet(firstWithText.path) : null;
      sampleLines = snippet?.text?.lines?.length ? snippet.text.lines : [firstWithText.firstLine!];
      numbering = snippet?.numbering ?? null;
    } else if (readSnippet) {
      for (const p of orderedItems) {
        const snippet = readSnippet(p.path);
        if (!numbering && snippet?.numbering) numbering = snippet.numbering;
        if (snippet?.text?.lines?.length) {
          sampleLines = snippet.text.lines;
          break;
        }
      }
    }
    if (!numbering && readSnippet && orderedItems[0]) {
      numbering = readSnippet(orderedItems[0].path)?.numbering ?? null;
    }

    const examplePassages: IndexEntry[] = [];
    if (prefaces.length > 0 || poems.length > 0) {
      examplePassages.push(...prefaces.slice(0, 2));
      examplePassages.push(...poems.slice(0, prefaces.length > 0 ? 2 : 3));
    }
    if (examplePassages.length === 0) {
      for (const k of kinds) {
        for (const item of k.items.slice(0, 3 - examplePassages.length)) {
          examplePassages.push(item);
        }
        if (examplePassages.length >= 3) break;
      }
    }

    return {
      slug,
      uri: `${BASE_URI}${slug}`,
      name: workNameBySlug.get(slug) ?? { ja: slug, en: slug },
      passageCount: items.length,
      prefaceCount: prefaces.length,
      poemCount: poems.length,
      otherCount: others.length,
      linkCount,
      linkedPassageCount,
      numbering,
      sampleLines,
      examplePassages,
      kinds,
      prefaces,
      poems,
      others,
    };
  });
}

export function loadWorksFromDisk(): {
  works: WorkSummary[];
  passages: IndexEntry[];
  graph: GraphData;
} {
  const buildDir = join(process.cwd(), 'data', 'build');
  const passages: IndexEntry[] = JSON.parse(readFileSync(join(buildDir, 'index.json'), 'utf8'));
  const graph: GraphData = JSON.parse(readFileSync(join(buildDir, 'graph.json'), 'utf8'));

  const readSnippet = (path: string): PassageSnippet | null => {
    const file = join(buildDir, 'passages', `${path}.json`);
    if (!existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as PassageSnippet;
    } catch {
      return null;
    }
  };

  return {
    works: buildWorks(passages, graph, readSnippet),
    passages,
    graph,
  };
}
