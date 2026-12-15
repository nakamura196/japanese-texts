import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface IndexEntry {
  path: string;
  work: string;
  kind: string;
  number: string;
  label: { ja?: string; en?: string };
  firstLine?: string;
  linkCount: number;
}

interface PassageLink {
  relation: string;
  label?: { ja?: string; en?: string };
}

interface PassageFile {
  text?: {
    lines?: string[];
    author?: string | null;
  } | null;
  links?: PassageLink[];
}

export interface SearchRecord {
  p: string;
  w: string;
  k: string;
  n: string;
  ja: string;
  en?: string;
  t?: string;
  a?: string;
  pl?: string[];
  ple?: string[];
  lc: number;
}

export const GET: APIRoute = () => {
  const buildDir = join(process.cwd(), 'data', 'build');
  const index: IndexEntry[] = JSON.parse(readFileSync(join(buildDir, 'index.json'), 'utf8'));

  const records: SearchRecord[] = index.map((entry) => {
    const detail: PassageFile = JSON.parse(
      readFileSync(join(buildDir, 'passages', `${entry.path}.json`), 'utf8')
    );
    const lines = detail.text?.lines ?? [];
    const text = lines.length > 0 ? lines.join(' ') : entry.firstLine ?? '';
    const author = detail.text?.author ?? '';
    const placeJaSet = new Set<string>();
    const placeEnSet = new Set<string>();
    for (const link of detail.links ?? []) {
      if (link.relation === 'mentionsPlace') {
        if (link.label?.ja) placeJaSet.add(link.label.ja);
        if (link.label?.en) placeEnSet.add(link.label.en);
      }
    }

    const rec: SearchRecord = {
      p: entry.path,
      w: entry.work,
      k: entry.kind,
      n: entry.number,
      ja: entry.label.ja ?? entry.path,
      lc: entry.linkCount ?? 0,
    };
    if (entry.label.en && entry.label.en !== rec.ja) rec.en = entry.label.en;
    if (text) rec.t = text;
    if (author) rec.a = author;
    if (placeJaSet.size > 0) rec.pl = [...placeJaSet];
    if (placeEnSet.size > 0) rec.ple = [...placeEnSet];
    return rec;
  });

  return new Response(JSON.stringify(records), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
