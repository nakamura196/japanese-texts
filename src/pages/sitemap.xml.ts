import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadWorksFromDisk } from '../lib/works';

interface IndexEntry {
  path: string;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = ({ site }) => {
  const origin = (site ? site.toString() : 'https://jt.ldas.jp/').replace(/\/$/, '');
  const buildDir = join(process.cwd(), 'data', 'build');
  const index: IndexEntry[] = JSON.parse(readFileSync(join(buildDir, 'index.json'), 'utf8'));
  const { works } = loadWorksFromDisk();

  const paths: string[] = [
    '/',
    '/en/',
    '/works',
    '/en/works',
    '/graph',
    '/en/graph',
    '/places',
    '/en/places',
    '/vocab',
    '/en/vocab',
    '/sparql',
    '/en/sparql',
    '/use-cases/',
    '/use-cases/cross-work',
    '/use-cases/hyakunin-places',
    '/use-cases/genji-suma',
    '/en/use-cases/',
    '/en/use-cases/cross-work',
    '/en/use-cases/hyakunin-places',
    '/en/use-cases/genji-suma',
    '/japanese-texts.ttl',
    '/vocab.ttl',
    '/shapes.ttl',
  ];

  for (const w of works) {
    paths.push(`/${w.slug}/`, `/en/${w.slug}/`);
  }

  for (const entry of index) {
    paths.push(`/${entry.path}`);
  }

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...paths.map((p) => `  <url><loc>${escapeXml(origin + p)}</loc></url>`),
    '</urlset>',
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
