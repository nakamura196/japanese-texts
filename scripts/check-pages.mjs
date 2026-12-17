import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Parser } from 'n3';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const INDEX_PATH = join(ROOT, 'data', 'build', 'index.json');
const GRAPH_PATH = join(ROOT, 'data', 'build', 'graph.json');
const HTACCESS_PATH = join(ROOT, 'w3id', '.htaccess');
const DIST_DIR = join(ROOT, 'dist');

function expectedExternalSides(graph) {
  const isHub = (id) => id.startsWith('japanese-texts:');
  const connected = new Set();
  const intoHub = new Map();
  const fromHub = new Map();
  const extIn = new Map();
  const extOut = new Map();

  for (const e of graph.edges) {
    connected.add(e.from);
    connected.add(e.to);
    const fHub = isHub(e.from);
    const tHub = isHub(e.to);
    if (!fHub && tHub) {
      intoHub.set(e.from, (intoHub.get(e.from) ?? 0) + 1);
    } else if (fHub && !tHub) {
      fromHub.set(e.to, (fromHub.get(e.to) ?? 0) + 1);
    } else if (!fHub && !tHub) {
      extOut.set(e.from, (extOut.get(e.from) ?? 0) + 1);
      extIn.set(e.to, (extIn.get(e.to) ?? 0) + 1);
    }
  }

  const sides = new Map();
  for (const id of connected) {
    if (isHub(id)) continue;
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

function assertTopPageMapSvg(html, pageLabel, headings, graph) {
  const svgMatch = html.match(/<svg\b[^>]*\bclass="hub-map"[^>]*>[\s\S]*?<\/svg>/i);
  assert.ok(svgMatch, `${pageLabel} must contain an <svg class="hub-map"> diagram`);
  const svg = svgMatch[0];

  for (const heading of headings) {
    assert.ok(
      svg.includes(heading),
      `${pageLabel} map SVG must contain column heading "${heading}"`
    );
  }

  const rects = new Map();
  const rectRe = /<rect\b([^>]*)\/>/g;
  for (const m of svg.matchAll(rectRe)) {
    const attrs = m[1];
    const idMatch = attrs.match(/\bdata-node-id="([^"]+)"/);
    if (!idMatch) continue;
    const xMatch = attrs.match(/\bx="([0-9.]+)"/);
    const wMatch = attrs.match(/\bwidth="([0-9.]+)"/);
    const sideMatch = attrs.match(/\bdata-side="([^"]+)"/);
    assert.ok(xMatch && wMatch, `${pageLabel} map SVG rect for ${idMatch[1]} must have x and width`);
    rects.set(idMatch[1], {
      x: Number.parseFloat(xMatch[1]),
      w: Number.parseFloat(wMatch[1]),
      side: sideMatch ? sideMatch[1] : null,
    });
  }

  const hubRects = [...rects.entries()]
    .filter(([id]) => id.startsWith('japanese-texts:'))
    .map(([, r]) => r);
  assert.ok(hubRects.length > 0, `${pageLabel} map SVG must contain hub work boxes`);
  const hubMinX = Math.min(...hubRects.map((r) => r.x));
  const hubMaxX = Math.max(...hubRects.map((r) => r.x + r.w));

  const expectedSides = expectedExternalSides(graph);
  for (const [id, expectedSide] of expectedSides.entries()) {
    const rect = rects.get(id);
    assert.ok(rect, `${pageLabel} map SVG missing box for external source "${id}"`);
    assert.equal(
      rect.side,
      expectedSide,
      `${pageLabel} map SVG external source "${id}" data-side should be "${expectedSide}", got "${rect.side}"`
    );
    if (expectedSide === 'left') {
      assert.ok(
        rect.x + rect.w < hubMinX,
        `${pageLabel} map SVG external source "${id}" should be left of hub (${rect.x + rect.w} < ${hubMinX})`
      );
    } else {
      assert.ok(
        rect.x > hubMaxX,
        `${pageLabel} map SVG external source "${id}" should be right of hub (${rect.x} > ${hubMaxX})`
      );
    }
  }
}

function assertNoHtmlShadowingDir(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  const dirs = new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
  for (const entry of entries) {
    if (entry.isDirectory()) {
      assertNoHtmlShadowingDir(join(dir, entry.name));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      const stem = entry.name.slice(0, -'.html'.length);
      assert.ok(
        !dirs.has(stem),
        `HTML file shadows directory (breaks GitHub Pages): ${join(dir, entry.name)} next to ${join(dir, stem)}/`
      );
    }
  }
}

function assertW3idRulesCoverWorks(workSlugs) {
  assert.ok(existsSync(HTACCESS_PATH), `Missing w3id .htaccess: ${HTACCESS_PATH}`);
  const htaccess = readFileSync(HTACCESS_PATH, 'utf8');
  const workRules = [];
  let relationLine = -1;
  let passageLine = -1;
  const lines = htaccess.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('#')) continue;
    const m = trimmed.match(/^RewriteRule\s+(\S+)\s+https:\/\/jt\.ldas\.jp\/\$1\/\s+\[R=303,L\]$/);
    if (m) workRules.push(new RegExp(m[1]));
    if (relationLine === -1 && /^RewriteRule\s+\^relation\//.test(trimmed)) relationLine = i;
    if (passageLine === -1 && /https:\/\/jt\.ldas\.jp\/\$1\.ttl\s+\[R=303,L\]$/.test(trimmed)) passageLine = i;
  }
  assert.ok(workRules.length > 0, 'w3id/.htaccess must contain a work-level HTML RewriteRule');
  for (const slug of workSlugs) {
    assert.ok(
      workRules.some((re) => re.test(slug) && re.test(`${slug}/`)),
      `w3id/.htaccess work-level RewriteRule does not match work slug "${slug}"`
    );
  }
  assert.ok(relationLine >= 0, 'w3id/.htaccess must contain a relation/ RewriteRule');
  assert.ok(
    passageLine >= 0 && relationLine < passageLine,
    'w3id/.htaccess relation/ rule must precede the generic passage .ttl rule'
  );
}

function assertNoExternalFonts(html, label) {
  assert.ok(
    !/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(html),
    `${label} must not reference external web fonts (Endings principle 4.3)`
  );
}

function assertHasMusubiLink(html, label) {
  assert.ok(
    html.includes('https://musubi.ldas.jp/?u=https%3A%2F%2F'),
    `${label} must include a valid Musubi viewer link`
  );
}

function main() {
  const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8'));
  assert.ok(Array.isArray(index) && index.length > 0, 'data/build/index.json must be a non-empty array');

  let totalQuads = 0;
  for (const entry of index) {
    const htmlPath = join(DIST_DIR, `${entry.path}.html`);
    const ttlPath = join(DIST_DIR, `${entry.path}.ttl`);

    assert.ok(existsSync(htmlPath), `Missing HTML page: ${htmlPath}`);
    assert.ok(existsSync(ttlPath), `Missing Turtle file: ${ttlPath}`);

    const ttlText = readFileSync(ttlPath, 'utf8');
    const parser = new Parser({ blankNodePrefix: '' });
    const quads = parser.parse(ttlText);
    assert.ok(quads.length > 0, `Parsed 0 quads from ${ttlPath}`);
    totalQuads += quads.length;
  }

  const k406HtmlPath = join(DIST_DIR, 'kokin', 'poem', '406.html');
  const k406Html = readFileSync(k406HtmlPath, 'utf8');
  assert.ok(k406Html.includes('三笠'), 'dist/kokin/poem/406.html must contain 三笠');
  assert.ok(k406Html.includes('春日'), 'dist/kokin/poem/406.html must contain 春日');
  assert.ok(
    k406Html.includes('ogura-hyakunin/poem/7'),
    'dist/kokin/poem/406.html must contain ogura-hyakunin/poem/7'
  );
  assert.ok(k406Html.includes('候補'), 'dist/kokin/poem/406.html must contain 候補');
  const scriptTags = k406Html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  const bareScripts = k406Html.match(/<script[\s>]/gi) ?? [];
  assert.equal(
    bareScripts.length,
    scriptTags.length,
    'dist/kokin/poem/406.html must not contain unclosed <script> tags'
  );
  assert.ok(
    scriptTags.length === 1 && /^<script\s+src="[^"]*\/theme\.js"><\/script>$/i.test(scriptTags[0]),
    `dist/kokin/poem/406.html may only contain the theme.js script tag, found: ${scriptTags.join(', ')}`
  );
  assert.ok(
    k406Html.includes('endings_logo_badge_white.svg'),
    'dist/kokin/poem/406.html footer must contain endings_logo_badge_white.svg'
  );

  // Fixture spot-check: genji/chapter/12 (須磨)
  const gCh12Path = join(DIST_DIR, 'genji', 'chapter', '12.html');
  if (existsSync(gCh12Path)) {
    const gCh12Html = readFileSync(gCh12Path, 'utf8');
    assert.ok(gCh12Html.includes('須磨'), 'dist/genji/chapter/12.html must contain 須磨');
    assert.ok(
      gCh12Html.includes('parallel_text_viewer'),
      'dist/genji/chapter/12.html must link to Digital Genji viewer'
    );
    assert.ok(
      gCh12Html.includes('rdf1s10294i'),
      'dist/genji/chapter/12.html must link to textbook LOD'
    );
    assert.ok(
      gCh12Html.includes('digital-literary-map-of-japan.github.io/spots/'),
      'dist/genji/chapter/12.html must contain at least one dlm place link'
    );
    assert.ok(
      gCh12Html.includes('wikidata.org/wiki/Q6577774'),
      'dist/genji/chapter/12.html must link to Wikidata Q6577774 (Suma)'
    );
    const chScripts = gCh12Html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.ok(
      chScripts.length === 1 && /^<script\s+src="[^"]*\/theme\.js"><\/script>$/i.test(chScripts[0]),
      `dist/genji/chapter/12.html may only contain theme.js, found: ${chScripts.join(', ')}`
    );
  }

  // Fixture spot-check: genji/poem/1
  const gPoem1Path = join(DIST_DIR, 'genji', 'poem', '1.html');
  if (existsSync(gPoem1Path)) {
    const gPoem1Html = readFileSync(gPoem1Path, 'utf8');
    assert.ok(
      gPoem1Html.includes('かきりとて'),
      'dist/genji/poem/1.html must contain the verse text'
    );
    assert.ok(
      gPoem1Html.includes('genji/chapter/1'),
      'dist/genji/poem/1.html must link to genji/chapter/1'
    );
    assert.ok(
      gPoem1Html.includes('kouigenjimonogatari.github.io/html/01.html#waka-001'),
      'dist/genji/poem/1.html must link to kouigenjimonogatari HTML anchor'
    );
    const pScripts = gPoem1Html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.ok(
      pScripts.length === 1 && /^<script\s+src="[^"]*\/theme\.js"><\/script>$/i.test(pScripts[0]),
      `dist/genji/poem/1.html may only contain theme.js, found: ${pScripts.join(', ')}`
    );
  }

  // Japanese-first root and English /en/ pages
  const jaIndexPath = join(DIST_DIR, 'index.html');
  const enIndexPath = join(DIST_DIR, 'en', 'index.html');
  assert.ok(existsSync(jaIndexPath), `Missing Japanese top page: ${jaIndexPath}`);
  assert.ok(existsSync(enIndexPath), `Missing English top page: ${enIndexPath}`);
  const jaIndexHtml = readFileSync(jaIndexPath, 'utf8');
  const enIndexHtml = readFileSync(enIndexPath, 'utf8');
  assert.ok(/<html\b[^>]*\blang="ja"/i.test(jaIndexHtml), 'dist/index.html must have lang="ja"');
  assert.ok(/<html\b[^>]*\blang="en"/i.test(enIndexHtml), 'dist/en/index.html must have lang="en"');

  const graph = JSON.parse(readFileSync(GRAPH_PATH, 'utf8'));
  assertTopPageMapSvg(
    jaIndexHtml,
    'dist/index.html',
    ['この箇所を指すデータ', 'japanese-texts', 'この箇所から参照するデータ'],
    graph
  );
  assertTopPageMapSvg(
    enIndexHtml,
    'dist/en/index.html',
    ['Data that points to these passages', 'japanese-texts', 'Data these passages point to'],
    graph
  );

  const workSlugs = [...new Set(index.map((e) => e.work))].sort((a, b) => a.localeCompare(b, 'en'));
  for (const slug of workSlugs) {
    const jaWorkPath = join(DIST_DIR, slug, 'index.html');
    const enWorkPath = join(DIST_DIR, 'en', slug, 'index.html');
    assert.ok(existsSync(jaWorkPath), `Missing Japanese work index: ${jaWorkPath}`);
    assert.ok(existsSync(enWorkPath), `Missing English work index: ${enWorkPath}`);
  }

  // Legacy *.ja redirect pages
  const redirects = [
    ['index.ja.html', '/'],
    ['works.ja.html', '/works'],
    ['graph.ja.html', '/graph'],
    ['places.ja.html', '/places'],
    ...workSlugs.map((slug) => [`${slug}.ja.html`, `/${slug}/`]),
  ];
  for (const [file, target] of redirects) {
    const redirectPath = join(DIST_DIR, file);
    assert.ok(existsSync(redirectPath), `Missing redirect page: ${redirectPath}`);
    const html = readFileSync(redirectPath, 'utf8');
    assert.ok(
      html.includes('http-equiv="refresh"'),
      `${file} must contain http-equiv="refresh"`
    );
    assert.ok(
      html.includes(`url=${target}`),
      `${file} must redirect to ${target}`
    );
  }

  // No dist/X.html next to a folder dist/X/ (GitHub Pages 301-redirects /X to /X/)
  assertNoHtmlShadowingDir(DIST_DIR);

  // Top-level Turtle artifacts copied to dist/ must parse cleanly
  for (const ttlFile of ['japanese-texts.ttl', 'vocab.ttl', 'shapes.ttl']) {
    const full = join(DIST_DIR, ttlFile);
    assert.ok(existsSync(full), `Missing top-level Turtle file in dist/: ${full}`);
    const quads = new Parser({ blankNodePrefix: '' }).parse(readFileSync(full, 'utf8'));
    assert.ok(quads.length > 0, `Parsed 0 quads from ${full}`);
  }

  // No stale "w3id not registered" notices on top pages
  for (const [label, html] of [
    ['dist/index.html', jaIndexHtml],
    ['dist/en/index.html', enIndexHtml],
  ]) {
    for (const stale of ['まだ済んでおらず', 'まだ開けません', 'not registered yet', 'do not resolve']) {
      assert.ok(!html.includes(stale), `${label} still contains stale w3id status text: "${stale}"`);
    }
    assert.ok(
      html.includes('https://w3id.org/japanese-texts/'),
      `${label} must link to https://w3id.org/japanese-texts/`
    );
    assertHasMusubiLink(html, label);
    assertNoExternalFonts(html, label);
  }

  // Passage pages must link Musubi to their persistent w3id URI (not .ttl) and have no external fonts
  for (const [rel, w3idPath] of [
    [join('kokin', 'poem', '406.html'), 'kokin/poem/406'],
    [join('genji', 'chapter', '12.html'), 'genji/chapter/12'],
    [join('genji', 'poem', '1.html'), 'genji/poem/1'],
  ]) {
    const p = join(DIST_DIR, rel);
    if (!existsSync(p)) continue;
    const html = readFileSync(p, 'utf8');
    const expectedMusubi = `https://musubi.ldas.jp/?u=${encodeURIComponent(`https://w3id.org/japanese-texts/${w3idPath}`)}`;
    assert.ok(
      html.includes(expectedMusubi),
      `dist/${rel} must link Musubi to persistent w3id URI (${expectedMusubi})`
    );
    const expectedGraph = `/graph?focus=${encodeURIComponent(w3idPath)}`;
    assert.ok(
      html.includes(expectedGraph),
      `dist/${rel} must link to full graph focus URL (${expectedGraph})`
    );
    assertNoExternalFonts(html, `dist/${rel}`);
  }

  // Core navigation pages (ja + en) exist with correct lang and no external fonts
  for (const [rel, lang] of [
    ['works.html', 'ja'],
    ['graph.html', 'ja'],
    ['places.html', 'ja'],
    ['vocab.html', 'ja'],
    ['sparql.html', 'ja'],
    [join('use-cases', 'index.html'), 'ja'],
    [join('use-cases', 'cross-work.html'), 'ja'],
    [join('use-cases', 'hyakunin-places.html'), 'ja'],
    [join('use-cases', 'genji-suma.html'), 'ja'],
    [join('en', 'works.html'), 'en'],
    [join('en', 'graph.html'), 'en'],
    [join('en', 'places.html'), 'en'],
    [join('en', 'vocab.html'), 'en'],
    [join('en', 'sparql.html'), 'en'],
    [join('en', 'use-cases', 'index.html'), 'en'],
    [join('en', 'use-cases', 'cross-work.html'), 'en'],
    [join('en', 'use-cases', 'hyakunin-places.html'), 'en'],
    [join('en', 'use-cases', 'genji-suma.html'), 'en'],
  ]) {
    const p = join(DIST_DIR, rel);
    assert.ok(existsSync(p), `Missing core page: ${p}`);
    const html = readFileSync(p, 'utf8');
    assert.ok(new RegExp(`<html\\b[^>]*\\blang="${lang}"`, 'i').test(html), `dist/${rel} must have lang="${lang}"`);
    assertNoExternalFonts(html, `dist/${rel}`);
  }

  // Vocabulary / SHACL / SPARQL pages must list terms, shapes, and queries with only theme.js
  for (const rel of ['vocab.html', join('en', 'vocab.html')]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    for (const token of ['jtv:Passage', 'jtv:Assertion', 'jtv:samePoem', 'shapes.ttl', 'jts:PassageShape', 'SELECT ']) {
      assert.ok(html.includes(token), `dist/${rel} must include "${token}"`);
    }
    const vScripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.ok(
      vScripts.length === 1 && /^<script\s+src="[^"]*\/theme\.js"><\/script>$/i.test(vScripts[0]),
      `dist/${rel} may only contain theme.js, found: ${vScripts.join(', ')}`
    );
  }

  // Graph pages must include the right-side focus panel and zoomed local SVG
  for (const rel of ['graph.html', join('en', 'graph.html')]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    assert.ok(html.includes('id="graph-focus-panel"'), `dist/${rel} must include graph-focus-panel`);
    assert.ok(html.includes('id="graph-focus-svg"'), `dist/${rel} must include graph-focus-svg`);
  }

  // SPARQL UI pages must reference the Dydra endpoint and sparql.js (plus theme.js only)
  assert.ok(existsSync(join(DIST_DIR, 'sparql.js')), 'Missing dist/sparql.js');
  for (const rel of ['sparql.html', join('en', 'sparql.html')]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    assert.ok(
      html.includes('https://dydra.com/ut-digital-archives/japanese-texts/sparql'),
      `dist/${rel} must reference the Dydra SPARQL endpoint`
    );
    assert.ok(
      html.includes('data-sparql-highlight'),
      `dist/${rel} must include the syntax highlight overlay element`
    );
    assert.ok(
      html.includes('data-sparql-share'),
      `dist/${rel} must include the Copy query URL button`
    );
    const presetCount = (html.match(/data-sparql-preset/g) ?? []).length;
    assert.ok(presetCount >= 5, `dist/${rel} must have >= 5 SPARQL presets, found ${presetCount}`);
    const sScripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.equal(sScripts.length, 2, `dist/${rel} must contain only theme.js and sparql.js`);
    assert.ok(
      sScripts.some((s) => /\/theme\.js"><\/script>$/i.test(s)) &&
        sScripts.some((s) => /\/sparql\.js"><\/script>$/i.test(s)),
      `dist/${rel} scripts must be theme.js and sparql.js, found: ${sScripts.join(', ')}`
    );
  }

  // Search index JSON and search UI on works/work pages
  const searchIndexPath = join(DIST_DIR, 'search-index.json');
  assert.ok(existsSync(searchIndexPath), 'Missing dist/search-index.json');
  const searchRecords = JSON.parse(readFileSync(searchIndexPath, 'utf8'));
  assert.equal(
    searchRecords.length,
    index.length,
    `dist/search-index.json must contain all ${index.length} passages, got ${searchRecords.length}`
  );
  const k406Rec = searchRecords.find((r) => r.p === 'kokin/poem/406');
  assert.ok(k406Rec && k406Rec.t?.includes('あまの原'), 'search-index.json missing text for kokin/poem/406');
  assert.ok(k406Rec.pl?.includes('三笠'), 'search-index.json missing linked place 三笠 for kokin/poem/406');
  const g12Rec = searchRecords.find((r) => r.p === 'genji/chapter/12');
  assert.ok(g12Rec && g12Rec.ja?.includes('須磨'), 'search-index.json missing genji/chapter/12 (須磨)');

  assert.ok(existsSync(join(DIST_DIR, 'search.js')), 'Missing dist/search.js');
  for (const rel of [
    'works.html',
    join('en', 'works.html'),
    join('kokin', 'index.html'),
    join('en', 'kokin', 'index.html'),
    join('genji', 'index.html'),
    join('en', 'genji', 'index.html'),
  ]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    assert.ok(html.includes('data-passage-search'), `dist/${rel} must include data-passage-search`);
    assert.ok(html.includes('/search.js'), `dist/${rel} must load search.js`);
  }

  // Top pages (ja + en) must embed valid schema:Dataset JSON-LD and 3 Use Cases cards
  for (const rel of ['index.html', join('en', 'index.html')]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    assert.ok(html.includes('id="use-cases-heading"'), `dist/${rel} must include use-cases-heading`);
    const ucCount = (html.match(/data-use-case="/g) ?? []).length;
    assert.equal(ucCount, 3, `dist/${rel} must include 3 use case cards, found ${ucCount}`);
    assert.ok(html.includes('/sparql?query='), `dist/${rel} use cases must deep-link to /sparql?query=`);
    const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
    assert.ok(ldMatch, `dist/${rel} must embed schema:Dataset JSON-LD`);
    const ld = JSON.parse(ldMatch[1]);
    assert.equal(ld['@type'], 'Dataset', `dist/${rel} JSON-LD @type must be Dataset`);
    assert.equal(ld['@id'], 'https://w3id.org/japanese-texts/', `dist/${rel} JSON-LD @id mismatch`);
    assert.equal(ld.license, 'https://creativecommons.org/licenses/by/4.0/', `dist/${rel} JSON-LD license mismatch`);
    const distUrls = (ld.distribution ?? []).map((d) => d.contentUrl);
    for (const u of [
      'https://jt.ldas.jp/japanese-texts.ttl',
      'https://jt.ldas.jp/shapes.ttl',
      'https://dydra.com/ut-digital-archives/japanese-texts/sparql',
    ]) {
      assert.ok(distUrls.includes(u), `dist/${rel} JSON-LD distribution missing ${u}`);
    }
  }

  // Sitemap and robots.txt
  const sitemapPath = join(DIST_DIR, 'sitemap.xml');
  assert.ok(existsSync(sitemapPath), 'Missing dist/sitemap.xml');
  const sitemap = readFileSync(sitemapPath, 'utf8');
  assert.ok(sitemap.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), 'Invalid sitemap.xml header');
  assert.ok(sitemap.includes('<loc>https://jt.ldas.jp/kokin/poem/406</loc>'), 'sitemap.xml missing kokin/poem/406');
  assert.ok(sitemap.includes('<loc>https://jt.ldas.jp/genji/chapter/12</loc>'), 'sitemap.xml missing genji/chapter/12');
  assert.ok(sitemap.includes('<loc>https://jt.ldas.jp/sparql</loc>'), 'sitemap.xml missing /sparql');
  const urlCount = (sitemap.match(/<url>/g) ?? []).length;
  assert.ok(urlCount >= index.length + 15, `sitemap.xml expected >= ${index.length + 15} URLs, got ${urlCount}`);

  const robotsPath = join(DIST_DIR, 'robots.txt');
  assert.ok(existsSync(robotsPath), 'Missing dist/robots.txt');
  const robots = readFileSync(robotsPath, 'utf8');
  assert.ok(robots.includes('Sitemap: https://jt.ldas.jp/sitemap.xml'), 'robots.txt must reference sitemap.xml');

  // Favicon and OGP assets + metadata on core, work, and representative passage pages
  for (const asset of [
    'favicon.svg',
    'favicon.ico',
    'apple-touch-icon.png',
    join('img', 'og-ja.png'),
    join('img', 'og-en.png'),
  ]) {
    assert.ok(existsSync(join(DIST_DIR, asset)), `Missing dist/${asset}`);
  }
  for (const [rel, expectedOgImg] of [
    ['index.html', 'https://jt.ldas.jp/img/og-ja.png'],
    [join('en', 'index.html'), 'https://jt.ldas.jp/img/og-en.png'],
    ['works.html', 'https://jt.ldas.jp/img/og-ja.png'],
    [join('en', 'works.html'), 'https://jt.ldas.jp/img/og-en.png'],
    ['graph.html', 'https://jt.ldas.jp/img/og-ja.png'],
    [join('en', 'graph.html'), 'https://jt.ldas.jp/img/og-en.png'],
    ['vocab.html', 'https://jt.ldas.jp/img/og-ja.png'],
    [join('en', 'vocab.html'), 'https://jt.ldas.jp/img/og-en.png'],
    ['sparql.html', 'https://jt.ldas.jp/img/og-ja.png'],
    [join('en', 'sparql.html'), 'https://jt.ldas.jp/img/og-en.png'],
    [join('kokin', 'index.html'), 'https://jt.ldas.jp/img/og-ja.png'],
    [join('en', 'kokin', 'index.html'), 'https://jt.ldas.jp/img/og-en.png'],
    [join('kokin', 'poem', '406.html'), 'https://jt.ldas.jp/img/og-ja.png'],
    [join('genji', 'chapter', '12.html'), 'https://jt.ldas.jp/img/og-ja.png'],
  ]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    assert.ok(html.includes('rel="icon" href="/favicon.svg"'), `dist/${rel} missing favicon.svg link`);
    assert.ok(html.includes('rel="apple-touch-icon" href="/apple-touch-icon.png"'), `dist/${rel} missing apple-touch-icon link`);
    assert.ok(/<link\s+rel="canonical"\s+href="https:\/\/jt\.ldas\.jp\//.test(html), `dist/${rel} missing absolute canonical link`);
    assert.ok(/<meta\s+name="description"\s+content="[^"]{10,}"/.test(html), `dist/${rel} missing meta description`);
    assert.ok(html.includes(`<meta property="og:image" content="${expectedOgImg}"`), `dist/${rel} missing og:image ${expectedOgImg}`);
    assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image"'), `dist/${rel} missing twitter:card`);
  }

  // Dedicated Use Cases pages (ja + en): index + 3 standalone pages + bundled Wikidata thumbnails
  for (const prefix of ['', 'en']) {
    const pCross = readFileSync(join(DIST_DIR, prefix, 'use-cases', 'cross-work.html'), 'utf8');
    assert.ok(pCross.includes('id="cross-work"') && pCross.includes('/sparql?query='), `Missing cross-work content in ${prefix}/use-cases/cross-work.html`);
    const pHyak = readFileSync(join(DIST_DIR, prefix, 'use-cases', 'hyakunin-places.html'), 'utf8');
    assert.ok(pHyak.includes('id="hyakunin-map"') && pHyak.includes('/img/wikidata/Q2428328.jpg'), `Missing hyakunin-places content in ${prefix}/use-cases/hyakunin-places.html`);
    const pSuma = readFileSync(join(DIST_DIR, prefix, 'use-cases', 'genji-suma.html'), 'utf8');
    assert.ok(pSuma.includes('id="genji-suma"') && pSuma.includes('Q6577774'), `Missing genji-suma content in ${prefix}/use-cases/genji-suma.html`);
  }
  for (const qid of ['Q2428328', 'Q11513602', 'Q326956', 'Q6923612', 'Q11598373', 'Q1036938', 'Q869037']) {
    assert.ok(existsSync(join(DIST_DIR, 'img', 'wikidata', `${qid}.jpg`)), `Missing dist/img/wikidata/${qid}.jpg`);
  }

  // Interactive MapLibre places pages (ja + en) with rekichizu default + static SVG fallback
  for (const rel of ['places.html', join('en', 'places.html')]) {
    const html = readFileSync(join(DIST_DIR, rel), 'utf8');
    assert.ok(html.includes('data-places-map'), `dist/${rel} missing data-places-map`);
    assert.ok(html.includes('data-maplibre-canvas'), `dist/${rel} missing data-maplibre-canvas`);
    assert.ok(html.includes('data-static-svg-wrap') && html.includes('class="places-map__svg"'), `dist/${rel} missing static SVG fallback`);
    for (const layerId of ['rekichizu', 'gsi-pale', 'gsi-photo', 'osm', 'svg']) {
      assert.ok(html.includes(`data-map-layer="${layerId}"`), `dist/${rel} missing layer button ${layerId}`);
    }
    for (const viewId of ['japan', 'kinki']) {
      assert.ok(html.includes(`data-map-view="${viewId}"`), `dist/${rel} missing view button ${viewId}`);
    }
    assert.ok(html.includes('https://rekichizu.jp/'), `dist/${rel} missing Rekichizu attribution link`);
    const jsonMatch = html.match(/<script[^>]+id="places-map-data"[^>]*>([\s\S]*?)<\/script>/);
    assert.ok(jsonMatch, `dist/${rel} missing places-map-data JSON payload`);
    const payload = JSON.parse(jsonMatch[1]);
    assert.ok(Array.isArray(payload.places) && payload.places.length >= 50, `dist/${rel} expected >=50 places in payload`);
    for (const p of payload.places) {
      assert.ok(typeof p.lat === 'number' && typeof p.lon === 'number', `dist/${rel} invalid coords for ${p.id}`);
      assert.ok(p.count > 0 && Array.isArray(p.passages) && p.passages.length > 0, `dist/${rel} missing passages for ${p.id}`);
    }
  }

  // Walkthrough YouTube video embeds on top pages (ja + en)
  const jaTopHtml = readFileSync(join(DIST_DIR, 'index.html'), 'utf8');
  assert.ok(jaTopHtml.includes('https://www.youtube-nocookie.com/embed/xHPKP1c785M'), 'dist/index.html missing ja walkthrough YouTube embed');
  const enTopHtml = readFileSync(join(DIST_DIR, 'en', 'index.html'), 'utf8');
  assert.ok(enTopHtml.includes('https://www.youtube-nocookie.com/embed/0VEvXzJFu8I'), 'dist/en/index.html missing en walkthrough YouTube embed');

  // w3id/.htaccess work rules must cover every work slug in the dataset
  assertW3idRulesCoverWorks(workSlugs);

  console.log(
    `All page checks passed: ${index.length} HTML pages and ${index.length} Turtle files verified (${totalQuads} total quads, ${workSlugs.length} works covered by w3id/.htaccess).`
  );
}

main();
