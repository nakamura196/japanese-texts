import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Parser, Store } from 'n3';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const TTL_PATH = join(ROOT, 'public', 'japanese-texts.ttl');
const VOCAB_PATH = join(ROOT, 'public', 'vocab.ttl');
const SOURCES_PATH = join(ROOT, 'data', 'sources.json');
const BUILD_DIR = join(ROOT, 'data', 'build');
const PASSAGES_DIR = join(BUILD_DIR, 'passages');
const PLACE_LABELS_PATH = join(ROOT, 'data', 'place-labels.json');
const PLACES_PATH = join(ROOT, 'data', 'places.json');

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  schema: 'http://schema.org/',
  jtv: 'https://w3id.org/japanese-texts/vocab#',
};

const BASE_URI = 'https://w3id.org/japanese-texts/';

const RELATION_PREDICATES = new Map([
  [NS.jtv + 'samePoem', 'samePoem'],
  [NS.jtv + 'textOf', 'textOf'],
  [NS.jtv + 'identifies', 'identifies'],
  [NS.jtv + 'commentaryOn', 'commentaryOn'],
  [NS.jtv + 'mentionsPlace', 'mentionsPlace'],
  [NS.schema + 'sameAs', 'sameAs'],
  [NS.rdfs + 'seeAlso', 'seeAlso'],
]);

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

function termId(term) {
  return term.termType === 'BlankNode' ? `_:${term.value}` : term.value;
}

const SOURCES_CONFIG = readJson(SOURCES_PATH);
const URI_PREFIX_MATCHERS = SOURCES_CONFIG.flatMap((s) =>
  (s.prefixes ?? []).map((prefix) => ({ prefix, id: s.id, self: Boolean(s.self) }))
).sort((a, b) => b.prefix.length - a.prefix.length);
const BLANK_NODE_MATCHERS = SOURCES_CONFIG.flatMap((s) =>
  (s.blankNodePrefixes ?? []).map((prefix) => ({ prefix, id: s.id }))
).sort((a, b) => b.prefix.length - a.prefix.length);

function classifyGraphNode(term) {
  if (term.termType === 'BlankNode') {
    for (const { prefix, id } of BLANK_NODE_MATCHERS) {
      if (term.value.startsWith(prefix)) return id;
    }
    throw new Error(`Unrecognized blank node in Turtle: _:${term.value}`);
  }
  const uri = term.value;
  if (uri.startsWith(BASE_URI)) {
    const workSlug = uri.slice(BASE_URI.length).split('/')[0];
    return `japanese-texts:${workSlug}`;
  }
  for (const { prefix, id } of URI_PREFIX_MATCHERS) {
    if (uri.startsWith(prefix)) return id;
  }
  throw new Error(`Unrecognized URI in Turtle: ${uri}`);
}

function computeExpectationsFromTurtle() {
  const ttl = readFileSync(TTL_PATH, 'utf8');
  const parser = new Parser({ blankNodePrefix: '' });
  const store = new Store(parser.parse(ttl));

  const passageUris = new Set(
    store.getQuads(null, NS.rdf + 'type', NS.jtv + 'Passage', null).map((q) => q.subject.value)
  );

  const byWork = new Map();
  const byWorkKind = new Map();
  const passagePaths = new Set();

  for (const uri of passageUris) {
    assert.ok(uri.startsWith(BASE_URI), `Unexpected passage URI in Turtle: ${uri}`);
    const path = uri.slice(BASE_URI.length);
    const parts = path.split('/');
    assert.equal(parts.length, 3, `Unexpected passage path in Turtle: ${path}`);
    const [workSlug, kind] = parts;
    passagePaths.add(path);
    byWork.set(workSlug, (byWork.get(workSlug) ?? 0) + 1);
    const wk = `${workSlug}/${kind}`;
    byWorkKind.set(wk, (byWorkKind.get(wk) ?? 0) + 1);
  }

  const seenKeys = new Set();
  const expectedEdges = new Map();
  const expectedProposedByRelation = new Map();
  let assertionCount = 0;
  let proposedCount = 0;

  const assertionNodes = store
    .getQuads(null, NS.rdf + 'type', NS.jtv + 'Assertion', null)
    .map((q) => q.subject);

  for (const node of assertionNodes) {
    const subj = store.getQuads(node, NS.rdf + 'subject', null, null)[0]?.object;
    const pred = store.getQuads(node, NS.rdf + 'predicate', null, null)[0]?.object;
    const obj = store.getQuads(node, NS.rdf + 'object', null, null)[0]?.object;
    if (!subj || !pred || !obj) continue;
    const relation = RELATION_PREDICATES.get(pred.value);
    if (!relation) continue;

    const key = `${termId(subj)}|${pred.value}|${termId(obj)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const status = store.getQuads(node, NS.jtv + 'status', null, null)[0]?.object.value ?? 'verified';
    assertionCount++;
    if (status === 'proposed') {
      proposedCount++;
      expectedProposedByRelation.set(
        relation,
        (expectedProposedByRelation.get(relation) ?? 0) + 1
      );
    }

    const edgeKey = `${classifyGraphNode(subj)} ${relation} ${classifyGraphNode(obj)}`;
    expectedEdges.set(edgeKey, (expectedEdges.get(edgeKey) ?? 0) + 1);
  }

  for (const [predUri, relation] of RELATION_PREDICATES.entries()) {
    for (const q of store.getQuads(null, predUri, null, null)) {
      const key = `${termId(q.subject)}|${predUri}|${termId(q.object)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const edgeKey = `${classifyGraphNode(q.subject)} ${relation} ${classifyGraphNode(q.object)}`;
      expectedEdges.set(edgeKey, (expectedEdges.get(edgeKey) ?? 0) + 1);
    }
  }

  return {
    totalPassages: passageUris.size,
    passagePaths,
    byWork,
    byWorkKind,
    assertionCount,
    proposedCount,
    expectedEdges,
    expectedProposedByRelation,
  };
}

function checkVocabularyConsistency() {
  assert.ok(existsSync(VOCAB_PATH), `Missing vocabulary file: ${VOCAB_PATH}`);
  const vocabTtl = readFileSync(VOCAB_PATH, 'utf8');
  const vocabQuads = new Parser({ blankNodePrefix: '' }).parse(vocabTtl);
  assert.ok(vocabQuads.length > 0, 'public/vocab.ttl parsed 0 quads');
  const vocabStore = new Store(vocabQuads);

  const OWL_TRANSITIVE = 'http://www.w3.org/2002/07/owl#TransitiveProperty';
  const transitiveQuads = vocabStore.getQuads(null, NS.rdf + 'type', OWL_TRANSITIVE, null);
  assert.equal(
    transitiveQuads.length,
    0,
    `No jtv: property may be owl:TransitiveProperty, found: ${transitiveQuads.map((q) => q.subject.value).join(', ')}`
  );

  const definedTerms = new Set(
    vocabStore
      .getQuads(null, NS.rdf + 'type', null, null)
      .map((q) => q.subject.value)
      .filter((uri) => uri.startsWith(NS.jtv))
  );
  assert.ok(definedTerms.size > 0, 'public/vocab.ttl must define at least one jtv: term');

  for (const term of definedTerms) {
    const labels = vocabStore.getQuads(term, NS.rdfs + 'label', null, null);
    assert.ok(labels.length > 0, `Vocabulary term ${term} in public/vocab.ttl is missing rdfs:label`);
  }

  const dumpTtl = readFileSync(TTL_PATH, 'utf8');
  const dumpQuads = new Parser({ blankNodePrefix: '' }).parse(dumpTtl);
  const usedTerms = new Set();
  for (const q of dumpQuads) {
    for (const part of [q.subject, q.predicate, q.object]) {
      if (part.termType === 'NamedNode' && part.value.startsWith(NS.jtv)) {
        usedTerms.add(part.value);
      }
    }
  }

  const undefinedTerms = [...usedTerms].filter((t) => !definedTerms.has(t));
  assert.equal(
    undefinedTerms.length,
    0,
    `Terms used in public/japanese-texts.ttl but not defined in public/vocab.ttl: ${undefinedTerms.join(', ')}`
  );

  return { definedCount: definedTerms.size, usedCount: usedTerms.size };
}

function main() {
  const vocabStats = checkVocabularyConsistency();
  const expected = computeExpectationsFromTurtle();

  // 1. Check passage file counts against Turtle
  const passageFiles = walkJsonFiles(PASSAGES_DIR);
  assert.equal(
    passageFiles.length,
    expected.totalPassages,
    `Expected ${expected.totalPassages} passage files (from Turtle), got ${passageFiles.length}`
  );

  const relPaths = passageFiles.map((f) => relative(PASSAGES_DIR, f).replace(/\\/g, '/'));
  for (const [workKind, count] of expected.byWorkKind.entries()) {
    const matched = relPaths.filter((p) => p.startsWith(`${workKind}/`));
    assert.equal(
      matched.length,
      count,
      `Expected ${count} ${workKind} files (from Turtle), got ${matched.length}`
    );
  }
  for (const [workSlug, count] of expected.byWork.entries()) {
    const matched = relPaths.filter((p) => p.startsWith(`${workSlug}/`));
    assert.equal(
      matched.length,
      count,
      `Expected ${count} ${workSlug} files (from Turtle), got ${matched.length}`
    );
  }

  // 2. Check index.json & sources.json
  const index = readJson(join(BUILD_DIR, 'index.json'));
  assert.equal(
    index.length,
    expected.totalPassages,
    `Expected ${expected.totalPassages} entries in index.json, got ${index.length}`
  );

  const sources = readJson(join(BUILD_DIR, 'sources.json'));
  assert.ok(Array.isArray(sources) && sources.length >= 8, 'Expected at least 8 sources in sources.json');

  // 3. Check graph.json edges and assertion stats against Turtle
  const graph = readJson(join(BUILD_DIR, 'graph.json'));
  assert.equal(
    graph.stats?.assertions,
    expected.assertionCount,
    `Expected ${expected.assertionCount} assertions (from Turtle), got ${graph.stats?.assertions}`
  );
  assert.equal(
    graph.stats?.proposed,
    expected.proposedCount,
    `Expected ${expected.proposedCount} proposed assertions (from Turtle), got ${graph.stats?.proposed}`
  );

  const edgeTotals = new Map();
  for (const e of graph.edges) {
    const key = `${e.from} ${e.relation} ${e.to}`;
    edgeTotals.set(key, (edgeTotals.get(key) ?? 0) + e.count);
  }

  assert.equal(
    edgeTotals.size,
    expected.expectedEdges.size,
    `Expected ${expected.expectedEdges.size} distinct edge types (from Turtle), got ${edgeTotals.size}`
  );
  for (const [key, expectedCount] of expected.expectedEdges.entries()) {
    assert.equal(
      edgeTotals.get(key),
      expectedCount,
      `Edge "${key}" expected ${expectedCount}, got ${edgeTotals.get(key)}`
    );
  }

  // Ensure proposed counts by relation match Turtle
  const expectedSamePoemProposed = expected.expectedProposedByRelation.get('samePoem') ?? 0;
  if (expectedSamePoemProposed > 0) {
    const samePoemProposedEdges = graph.edges.filter(
      (e) => e.relation === 'samePoem' && e.status === 'proposed'
    );
    const samePoemProposedSum = samePoemProposedEdges.reduce((sum, e) => sum + e.count, 0);
    assert.equal(
      samePoemProposedSum,
      expectedSamePoemProposed,
      `Expected ${expectedSamePoemProposed} proposed samePoem edges, got ${samePoemProposedSum}`
    );
  }

  // 4. Fixture spot-check: kokin/poem/406.json (when present in dataset)
  if (expected.passagePaths.has('kokin/poem/406')) {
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
  }

  // 5. Fixture spot-check: ogura-hyakunin/poem/7.json
  if (expected.passagePaths.has('ogura-hyakunin/poem/7')) {
    const h7 = readJson(join(PASSAGES_DIR, 'ogura-hyakunin', 'poem', '7.json'));
    const samePoemOn7 = h7.links.filter(
      (l) =>
        l.relation === 'samePoem' &&
        l.target === 'https://w3id.org/japanese-texts/kokin/poem/406' &&
        l.status === 'proposed'
    );
    assert.equal(samePoemOn7.length, 1, 'ogura-hyakunin/poem/7.json must have samePoem link back to kokin/poem/406');
  }

  // 6. Fixture spot-checks: poem texts and place coordinates
  if (expected.passagePaths.has('kokin/poem/3')) {
    const k3 = readJson(join(PASSAGES_DIR, 'kokin', 'poem', '3.json'));
    assert.ok(k3.text && typeof k3.text === 'object', 'kokin/poem/3.json must have text');
    assert.ok(Array.isArray(k3.text.lines), 'kokin/poem/3.json text.lines must be an array');
    assert.equal(k3.text.lines.length, 5, `kokin/poem/3.json text.lines expected 5 lines, got ${k3.text.lines.length}`);
    assert.ok(
      k3.text.lines[0].startsWith('春霞'),
      `kokin/poem/3.json first line must start with 春霞 (got ${JSON.stringify(k3.text.lines[0])})`
    );
    assert.ok(k3.text.source?.licence, 'kokin/poem/3.json text.source must include licence');
  }

  if (expected.passagePaths.has('ogura-hyakunin/poem/1')) {
    const h1 = readJson(join(PASSAGES_DIR, 'ogura-hyakunin', 'poem', '1.json'));
    assert.ok(h1.text && typeof h1.text === 'object', 'ogura-hyakunin/poem/1.json must have text');
    assert.ok(
      Array.isArray(h1.text.lines) && h1.text.lines.length > 0,
      'ogura-hyakunin/poem/1.json text.lines must be a non-empty array'
    );
    assert.ok(h1.text.source?.licence, 'ogura-hyakunin/poem/1.json text.source must include licence');
  }

  // Fixture spot-check: genji/chapter/12 (須磨)
  if (expected.passagePaths.has('genji/chapter/12')) {
    const gCh12 = readJson(join(PASSAGES_DIR, 'genji', 'chapter', '12.json'));
    assert.ok(
      gCh12.label?.ja?.includes('須磨'),
      `genji/chapter/12.json label.ja must include 須磨 (got ${JSON.stringify(gCh12.label?.ja)})`
    );
    assert.ok(
      gCh12.links.some((l) => l.source === 'digital-genji'),
      'genji/chapter/12.json must have a digital-genji link'
    );
    assert.ok(
      gCh12.links.some((l) => l.source === 'genji-textbook'),
      'genji/chapter/12.json must have a genji-textbook link'
    );
    assert.ok(
      gCh12.links.some((l) => l.source === 'dlm-spot' && l.relation === 'mentionsPlace'),
      'genji/chapter/12.json must have at least one dlm-spot mentionsPlace link'
    );
    assert.ok(
      Array.isArray(gCh12.children) && gCh12.children.length > 0,
      'genji/chapter/12.json must list its child poems'
    );
  }

  // Fixture spot-check: genji/poem/1
  if (expected.passagePaths.has('genji/poem/1')) {
    const gPoem1 = readJson(join(PASSAGES_DIR, 'genji', 'poem', '1.json'));
    assert.ok(gPoem1.text && typeof gPoem1.text === 'object', 'genji/poem/1.json must have text');
    assert.ok(
      Array.isArray(gPoem1.text.lines) && gPoem1.text.lines.length > 0,
      'genji/poem/1.json text.lines must be a non-empty array'
    );
    assert.ok(gPoem1.text.source?.licence, 'genji/poem/1.json text.source must include licence');
    assert.equal(
      gPoem1.parent,
      'genji/chapter/1',
      `genji/poem/1.json parent must be genji/chapter/1 (got ${JSON.stringify(gPoem1.parent)})`
    );
    assert.ok(
      gPoem1.links.some((l) => l.source === 'kouigenji'),
      'genji/poem/1.json must have a kouigenji link'
    );
  }

  const placeLabels = readJson(PLACE_LABELS_PATH);
  const placesFile = existsSync(PLACES_PATH) ? readJson(PLACES_PATH) : { places: {} };
  const placesMap = placesFile.places ?? {};
  const labelKeys = Object.keys(placeLabels);
  const missingCoords = labelKeys.filter((key) => {
    const entry = placesMap[key];
    return !entry || !Number.isFinite(entry.lat) || !Number.isFinite(entry.lon);
  });
  assert.equal(
    missingCoords.length,
    0,
    `Places in data/place-labels.json missing coordinates in data/places.json: ${missingCoords.join(', ')}`
  );

  // 7. Check every `open` URL, text coverage, and place link coordinates across all passage files
  let totalLinksChecked = 0;
  let passagesWithText = 0;
  let placeLinksWithCoords = 0;
  for (const file of passageFiles) {
    const passage = readJson(file);
    if (passage.text !== null && passage.text !== undefined) {
      assert.ok(
        Array.isArray(passage.text.lines) && passage.text.lines.length > 0,
        `Non-null text in ${file} must have non-empty lines`
      );
      passagesWithText++;
    }
    for (const link of passage.links) {
      totalLinksChecked++;
      if (link.open !== null) {
        assert.ok(
          typeof link.open === 'string' &&
            (link.open.startsWith('https://') || link.open.startsWith('http://')),
          `Invalid open URL in ${file}: ${JSON.stringify(link.open)}`
        );
      }
      if (link.source === 'dlm-spot') {
        assert.ok(
          Number.isFinite(link.lat) && Number.isFinite(link.lon),
          `Place link ${link.target} in ${file} is missing finite lat/lon coordinates`
        );
        placeLinksWithCoords++;
      }
    }
  }

  console.log(
    `All checks passed: ${passageFiles.length} passages (${passagesWithText} with text), ${graph.stats.assertions} assertions (${graph.stats.proposed} proposed), ${labelKeys.length}/${labelKeys.length} places with coordinates, ${totalLinksChecked} passage links verified (${placeLinksWithCoords} place links with coordinates), vocab ${vocabStats.usedCount}/${vocabStats.definedCount} terms verified.`
  );
}

main();
