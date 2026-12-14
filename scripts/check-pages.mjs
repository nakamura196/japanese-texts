import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Parser } from 'n3';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const INDEX_PATH = join(ROOT, 'data', 'build', 'index.json');
const DIST_DIR = join(ROOT, 'dist');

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

  console.log(
    `All page checks passed: ${index.length} HTML pages and ${index.length} Turtle files verified (${totalQuads} total quads).`
  );
}

main();
