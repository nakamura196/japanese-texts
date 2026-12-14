import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const BUILD_DIR = join(ROOT, 'data', 'build');
const PASSAGES_DIR = join(BUILD_DIR, 'passages');

function walkJsonFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkJsonFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(full);
    }
  }
  return results;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function main() {
  // 1. Check passage file counts
  const passageFiles = walkJsonFiles(PASSAGES_DIR);
  assert.equal(passageFiles.length, 1213, `Expected 1,213 passage files, got ${passageFiles.length}`);

  const relPaths = passageFiles.map((f) => relative(PASSAGES_DIR, f).replace(/\\/g, '/'));
  const kokinPoems = relPaths.filter((p) => p.startsWith('kokin/poem/'));
  const kokinPrefaces = relPaths.filter((p) => p.startsWith('kokin/preface/'));
  const kokinAll = relPaths.filter((p) => p.startsWith('kokin/'));
  const hyakuninPoems = relPaths.filter((p) => p.startsWith('ogura-hyakunin/poem/'));

  assert.equal(kokinPoems.length, 1111, `Expected 1,111 kokin/poem files, got ${kokinPoems.length}`);
  assert.equal(kokinPrefaces.length, 2, `Expected 2 kokin/preface files, got ${kokinPrefaces.length}`);
  assert.equal(kokinAll.length, 1113, `Expected 1,113 kokin files, got ${kokinAll.length}`);
  assert.equal(hyakuninPoems.length, 100, `Expected 100 ogura-hyakunin/poem files, got ${hyakuninPoems.length}`);

  // 2. Check index.json & sources.json
  const index = readJson(join(BUILD_DIR, 'index.json'));
  assert.equal(index.length, 1213, `Expected 1,213 entries in index.json, got ${index.length}`);

  const sources = readJson(join(BUILD_DIR, 'sources.json'));
  assert.ok(Array.isArray(sources) && sources.length >= 8, 'Expected at least 8 sources in sources.json');

  // 3. Check graph.json edges and assertion stats
  const graph = readJson(join(BUILD_DIR, 'graph.json'));
  assert.equal(graph.stats?.assertions, 1673, `Expected 1,673 assertions, got ${graph.stats?.assertions}`);
  assert.equal(graph.stats?.proposed, 24, `Expected 24 proposed assertions, got ${graph.stats?.proposed}`);

  const edgeTotals = new Map();
  for (const e of graph.edges) {
    const key = `${e.from} ${e.relation} ${e.to}`;
    edgeTotals.set(key, (edgeTotals.get(key) ?? 0) + e.count);
  }

  const expectedEdges = new Map([
    ['wakatext textOf japanese-texts:kokin', 1111],
    ['jpsearch textOf japanese-texts:kokin', 1111],
    ['japanese-texts:kokin seeAlso jpsearch', 1111],
    ['japanese-texts:ogura-hyakunin sameAs linkdata', 100],
    ['dlm-poem identifies japanese-texts:kokin', 169],
    ['dlm-poem mentionsPlace dlm-spot', 169],
    ['kochu commentaryOn japanese-texts:ogura-hyakunin', 200],
    ['japanese-texts:ogura-hyakunin samePoem japanese-texts:kokin', 24],
  ]);

  assert.equal(
    edgeTotals.size,
    expectedEdges.size,
    `Expected ${expectedEdges.size} distinct edge types, got ${edgeTotals.size}`
  );
  for (const [key, expectedCount] of expectedEdges.entries()) {
    assert.equal(edgeTotals.get(key), expectedCount, `Edge "${key}" expected ${expectedCount}, got ${edgeTotals.get(key)}`);
  }

  // Ensure all samePoem edges are "proposed"
  const samePoemEdges = graph.edges.filter((e) => e.relation === 'samePoem');
  assert.equal(samePoemEdges.length, 1, `Expected 1 samePoem edge entry, got ${samePoemEdges.length}`);
  assert.equal(samePoemEdges[0].status, 'proposed', `Expected samePoem status "proposed", got ${samePoemEdges[0].status}`);
  assert.equal(samePoemEdges[0].count, 24, `Expected 24 proposed samePoem edges, got ${samePoemEdges[0].count}`);

  // 4. Spot-check kokin/poem/406.json
  const k406 = readJson(join(PASSAGES_DIR, 'kokin', 'poem', '406.json'));
  const samePoemOn406 = k406.links.filter(
    (l) =>
      l.relation === 'samePoem' &&
      l.target === 'https://w3id.org/japanese-texts/ogura-hyakunin/poem/7' &&
      l.status === 'proposed'
  );
  assert.equal(samePoemOn406.length, 1, 'kokin/poem/406.json must have proposed samePoem link to ogura-hyakunin/poem/7');

  const dlmIdentifiesOn406 = k406.links.filter((l) => l.relation === 'identifies' && l.source === 'dlm-poem');
  assert.equal(
    dlmIdentifiesOn406.length,
    2,
    `kokin/poem/406.json expected 2 identifies links from dlm-poem, got ${dlmIdentifiesOn406.length}`
  );

  const derivedPlacesOn406 = k406.links.filter(
    (l) => l.relation === 'mentionsPlace' && l.source === 'dlm-spot' && typeof l.via === 'string'
  );
  const placeJaLabels = derivedPlacesOn406.map((l) => l.label?.ja ?? '');
  assert.ok(
    placeJaLabels.some((s) => s.includes('三笠')),
    `kokin/poem/406.json derived mentionsPlace labels must include 三笠 (got ${JSON.stringify(placeJaLabels)})`
  );
  assert.ok(
    placeJaLabels.some((s) => s.includes('春日')),
    `kokin/poem/406.json derived mentionsPlace labels must include 春日 (got ${JSON.stringify(placeJaLabels)})`
  );

  // 5. Spot-check ogura-hyakunin/poem/7.json
  const h7 = readJson(join(PASSAGES_DIR, 'ogura-hyakunin', 'poem', '7.json'));
  const samePoemOn7 = h7.links.filter(
    (l) =>
      l.relation === 'samePoem' &&
      l.target === 'https://w3id.org/japanese-texts/kokin/poem/406' &&
      l.status === 'proposed'
  );
  assert.equal(samePoemOn7.length, 1, 'ogura-hyakunin/poem/7.json must have samePoem link back to kokin/poem/406');

  // 6. Check every `open` URL across all passage files
  let totalLinksChecked = 0;
  for (const file of passageFiles) {
    const passage = readJson(file);
    for (const link of passage.links) {
      totalLinksChecked++;
      if (link.open !== null) {
        assert.ok(
          typeof link.open === 'string' &&
            (link.open.startsWith('https://') || link.open.startsWith('http://')),
          `Invalid open URL in ${file}: ${JSON.stringify(link.open)}`
        );
      }
    }
  }

  console.log(
    `All checks passed: ${passageFiles.length} passages, ${graph.stats.assertions} assertions (${graph.stats.proposed} proposed), ${totalLinksChecked} passage links verified.`
  );
}

main();
