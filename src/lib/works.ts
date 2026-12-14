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
  linkCount: number;
}

export interface PassageSnippet {
  numbering?: string | null;
  text?: {
    lines?: string[];
    author?: string | null;
  } | null;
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
  prefaces: IndexEntry[];
  poems: IndexEntry[];
  others: IndexEntry[];
}

export interface PassageGroup {
  id: string;
  label: string;
  items: IndexEntry[];
}

const BASE_URI = 'https://w3id.org/japanese-texts/';

const PREFACE_LABELS: Record<string, BilingualText> = {
  kana: { en: 'Kana preface', ja: '仮名序' },
  mana: { en: 'Mana preface', ja: '真名序' },
};

const NUMBERING_LABELS: Record<string, BilingualText> = {
  kokin: {
    ja: '新編国歌大観（第1巻）古今和歌集の歌番号',
    en: 'Shinpen Kokka Taikan (vol. 1) number of the Kokinshū',
  },
  'ogura-hyakunin': {
    ja: '小倉百人一首の歌順（1〜100）',
    en: 'Ogura hyakunin isshu, poem order 1–100 (as in the Wikisource yardstick)',
  },
};

export function formatWorkNumbering(work: WorkSummary, lang: Lang): string | null {
  const localized = NUMBERING_LABELS[work.slug]?.[lang];
  if (localized) return localized;
  return work.numbering;
}

export function splitUriSegments(uri: string): string[] {
  return uri.match(/[^/]+\/*|\/+/g) ?? [uri];
}

export function formatPrefaceLabel(number: string, lang: Lang, fallback?: string): string {
  return PREFACE_LABELS[number]?.[lang] ?? fallback ?? number;
}

export function formatPassageLabel(
  entry: IndexEntry,
  workName: BilingualText,
  lang: Lang
): string {
  if (entry.kind === 'preface') {
    const pref = formatPrefaceLabel(entry.number, lang, entry.label[lang]);
    return lang === 'ja' ? `${workName.ja} ${pref}` : `${workName.en} — ${pref}`;
  }
  if (entry.kind === 'poem') {
    if (lang === 'ja') {
      return entry.label.ja ?? `${workName.ja} ${entry.number}`;
    }
    return entry.label.en ?? `${workName.en} — Poem ${entry.number}`;
  }
  return entry.label[lang] ?? `${workName[lang]} ${entry.number}`;
}

export function formatPassageShortLabel(entry: IndexEntry, lang: Lang): string {
  if (entry.kind === 'preface') {
    return formatPrefaceLabel(entry.number, lang, entry.label[lang]);
  }
  if (entry.kind === 'poem') {
    return lang === 'ja' ? `歌 ${entry.number}` : `Poem ${entry.number}`;
  }
  return entry.number;
}

export function formatWorkCounts(work: WorkSummary, lang: Lang): string {
  const parts: string[] = [];
  if (work.prefaceCount > 0) {
    parts.push(
      lang === 'ja'
        ? `序 ${formatCount(work.prefaceCount)}`
        : `${formatCount(work.prefaceCount)} ${work.prefaceCount === 1 ? 'preface' : 'prefaces'}`
    );
  }
  if (work.poemCount > 0) {
    parts.push(
      lang === 'ja'
        ? `歌 ${formatCount(work.poemCount)}`
        : `${formatCount(work.poemCount)} ${work.poemCount === 1 ? 'poem' : 'poems'}`
    );
  }
  if (work.otherCount > 0) {
    parts.push(
      lang === 'ja'
        ? `その他 ${formatCount(work.otherCount)}`
        : `${formatCount(work.otherCount)} ${work.otherCount === 1 ? 'passage' : 'passages'}`
    );
  }
  return parts.join(lang === 'ja' ? '・' : ', ');
}

export function defaultGroupSize(work: WorkSummary): number {
  return work.poems.length > 200 ? 100 : 20;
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

export function buildWorks(
  passages: IndexEntry[],
  graph: GraphData,
  readSnippet?: (path: string) => PassageSnippet | null
): WorkSummary[] {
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
    const prefaces = items.filter((p) => p.kind === 'preface');
    const poems = items.filter((p) => p.kind === 'poem');
    const others = items.filter((p) => p.kind !== 'preface' && p.kind !== 'poem');

    let linkCount = 0;
    let linkedPassageCount = 0;
    for (const p of items) {
      linkCount += p.linkCount;
      if (p.linkCount > 0) linkedPassageCount++;
    }

    const firstForSnippet = poems[0] ?? prefaces[0] ?? others[0];
    const snippet = firstForSnippet && readSnippet ? readSnippet(firstForSnippet.path) : null;

    const examplePassages: IndexEntry[] = [
      ...prefaces.slice(0, 2),
      ...poems.slice(0, prefaces.length > 0 ? 2 : 3),
    ];
    if (examplePassages.length === 0) {
      examplePassages.push(...others.slice(0, 3));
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
      numbering: snippet?.numbering ?? null,
      sampleLines: snippet?.text?.lines ?? null,
      examplePassages,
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
