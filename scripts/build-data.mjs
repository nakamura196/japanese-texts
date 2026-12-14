import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Parser, Store } from 'n3';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const TTL_PATH = join(ROOT, 'public', 'japanese-texts.ttl');
const PLACE_LABELS_PATH = join(ROOT, 'data', 'place-labels.json');
const PLACES_PATH = join(ROOT, 'data', 'places.json');
const TEXTS_DIR = join(ROOT, 'data', 'texts');
const OUT_DIR = join(ROOT, 'data', 'build');

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  schema: 'http://schema.org/',
  dcterms: 'http://purl.org/dc/terms/',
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

const SOURCES = [
  {
    id: 'japanese-texts',
    name: {
      ja: 'japanese-texts（箇所 URI）',
      en: 'japanese-texts (passage URIs)',
    },
    home: 'https://w3id.org/japanese-texts/',
    licence: 'CC BY 4.0',
  },
  {
    id: 'wakatext',
    name: {
      ja: '和歌文学テキストデータ (wakatext) 古今和歌集 嘉禄二年本 TEI',
      en: 'wakatext — Kokin wakashū (Karoku 2 TEI)',
    },
    home: 'https://wakatext.org/',
    licence: 'CC BY 4.0',
  },
  {
    id: 'jpsearch',
    name: {
      ja: 'ジャパンサーチ（国文学研究資料館 二十一代集・正保版本）',
      en: 'Japan Search (NIJL Nijūichidaishū, Shōhō edition)',
    },
    home: 'https://jpsearch.go.jp/',
    licence: null,
  },
  {
    id: 'dlm-poem',
    name: {
      ja: '日本のデジタル文学地図（歌）',
      en: 'Digital Literary Map of Japan (poems)',
    },
    home: 'https://digital-literary-map-of-japan.github.io/',
    licence: 'CC BY 4.0',
  },
  {
    id: 'dlm-spot',
    name: {
      ja: '日本のデジタル文学地図（場所）',
      en: 'Digital Literary Map of Japan (places)',
    },
    home: 'https://digital-literary-map-of-japan.github.io/',
    licence: 'CC BY 4.0',
  },
  {
    id: 'linkdata',
    name: {
      ja: 'LinkData 小倉百人一首かるたデータ',
      en: 'LinkData Ogura hyakunin isshu karuta data',
    },
    home: 'https://linkdata.org/work/rdf1s6834i',
    licence: null,
  },
  {
    id: 'kochu',
    name: {
      ja: '百人一首 古注釈 TEI（未公開）',
      en: 'Hyakunin isshu premodern commentaries TEI (unpublished)',
    },
    home: null,
    licence: null,
  },
  {
    id: 'shohon',
    name: {
      ja: 'くらべて読む古典籍',
      en: 'Kurabete yomu kotenseki (shohon)',
    },
    home: 'https://ab.ldas.jp/na-kamura-1263/shohon',
    licence: null,
  },
];

const SOURCE_MAP = new Map(SOURCES.map((s) => [s.id, s]));

function termId(term) {
  return term.termType === 'BlankNode' ? `_:${term.value}` : term.value;
}

function classifyTerm(term) {
  if (term.termType === 'BlankNode') {
    if (term.value.startsWith('kochu_')) {
      return 'kochu';
    }
    throw new Error(`Unrecognized blank node: _:${term.value}`);
  }
  const uri = term.value;
  if (uri.startsWith(BASE_URI)) return 'japanese-texts';
  if (uri.startsWith('https://wakatext.org/')) return 'wakatext';
  if (uri.startsWith('https://jpsearch.go.jp/data/')) return 'jpsearch';
  if (uri.startsWith('https://digital-literary-map-of-japan.github.io/poems/')) return 'dlm-poem';
  if (uri.startsWith('https://digital-literary-map-of-japan.github.io/spots/')) return 'dlm-spot';
  if (uri.startsWith('http://linkdata.org/resource/rdf1s6834i')) return 'linkdata';
  if (uri.startsWith('https://ab.ldas.jp/na-kamura-1263/shohon/')) return 'shohon';
  throw new Error(`Unrecognized URI: ${uri}`);
}

function openUrlFor(sourceId, target) {
  switch (sourceId) {
    case 'wakatext': {
      const hashIdx = target.indexOf('#');
      if (hashIdx === -1) return target;
      const xmlid = target.slice(hashIdx + 1);
      return `https://wakatext.org/waka_viewer/?file=Kokinwakashu_200003050_20250610.xml&xmlid=${xmlid}`;
    }
    case 'jpsearch':
    case 'dlm-poem':
    case 'dlm-spot':
    case 'linkdata':
    case 'shohon':
    case 'japanese-texts':
      return target;
    case 'kochu':
      return null;
    default:
      throw new Error(`Unknown source id for openUrl: ${sourceId}`);
  }
}

function compareNumbers(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) {
    return na - nb;
  }
  return String(a).localeCompare(String(b), 'en');
}

function main() {
  const ttl = readFileSync(TTL_PATH, 'utf8');
  const placeLabels = JSON.parse(readFileSync(PLACE_LABELS_PATH, 'utf8'));
  const placesData = existsSync(PLACES_PATH)
    ? JSON.parse(readFileSync(PLACES_PATH, 'utf8')).places ?? {}
    : {};

  const parser = new Parser({ blankNodePrefix: '' });
  const store = new Store(parser.parse(ttl));

  // 1. Works (schema:CreativeWork that are NOT jtv:Passage)
  const passageSubjects = new Set(
    store.getQuads(null, NS.rdf + 'type', NS.jtv + 'Passage', null).map((q) => q.subject.value)
  );

  const works = new Map();
  for (const q of store.getQuads(null, NS.rdf + 'type', NS.schema + 'CreativeWork', null)) {
    const uri = q.subject.value;
    if (passageSubjects.has(uri)) continue;
    if (!uri.startsWith(BASE_URI)) {
      throw new Error(`Unrecognized work URI: ${uri}`);
    }
    const slug = uri.slice(BASE_URI.length);
    const name = {};
    for (const nq of store.getQuads(q.subject, NS.schema + 'name', null, null)) {
      const lang = nq.object.language || 'und';
      name[lang] = nq.object.value;
    }
    if (!name.ja) name.ja = name.en ?? name.und ?? slug;
    if (!name.en) name.en = name.ja ?? name.und ?? slug;
    works.set(uri, { uri, slug, name });
  }

  const workTexts = new Map();
  for (const work of works.values()) {
    const textPath = join(TEXTS_DIR, `${work.slug}.json`);
    if (existsSync(textPath)) {
      workTexts.set(work.slug, JSON.parse(readFileSync(textPath, 'utf8')));
    }
  }

  // Helper to resolve the owning work and optional parent passage from schema:isPartOf
  function resolveMembership(uri) {
    const directTargets = store
      .getQuads(uri, NS.schema + 'isPartOf', null, null)
      .map((q) => q.object.value);
    if (directTargets.length === 0) {
      throw new Error(`Expected at least 1 schema:isPartOf for ${uri}, got 0`);
    }

    let parentUri = null;
    let work = null;
    for (const target of directTargets) {
      if (works.has(target)) {
        work = works.get(target);
      } else if (passageSubjects.has(target)) {
        parentUri = target;
      }
    }

    if (!work && parentUri) {
      const visited = new Set([uri]);
      let cursor = parentUri;
      while (cursor && !work) {
        if (visited.has(cursor)) {
          throw new Error(`Cycle in schema:isPartOf starting at ${uri}`);
        }
        visited.add(cursor);
        const nextTargets = store
          .getQuads(cursor, NS.schema + 'isPartOf', null, null)
          .map((q) => q.object.value);
        let nextParent = null;
        for (const t of nextTargets) {
          if (works.has(t)) {
            work = works.get(t);
            break;
          }
          if (passageSubjects.has(t)) {
            nextParent = t;
          }
        }
        cursor = nextParent;
      }
    }

    return { work, parentUri };
  }

  // 2. Passages
  const passages = new Map();
  const shohonUris = new Set();

  for (const uri of passageSubjects) {
    if (!uri.startsWith(BASE_URI)) {
      throw new Error(`Unrecognized passage URI: ${uri}`);
    }
    const path = uri.slice(BASE_URI.length);
    const parts = path.split('/');
    if (parts.length !== 3) {
      throw new Error(`Unexpected passage path format: ${path}`);
    }
    const [workSlug, kind, number] = parts;

    const { work, parentUri } = resolveMembership(uri);
    if (!work || work.slug !== workSlug) {
      throw new Error(`Work mismatch for ${uri}: ${work?.uri ?? 'none'}`);
    }
    const parent =
      parentUri && parentUri.startsWith(BASE_URI) ? parentUri.slice(BASE_URI.length) : null;

    const label = {};
    for (const lq of store.getQuads(uri, NS.rdfs + 'label', null, null)) {
      const lang = lq.object.language || 'und';
      label[lang] = lq.object.value;
    }

    const numberingQuads = store.getQuads(uri, NS.jtv + 'numbering', null, null);
    const numbering = numberingQuads.length > 0 ? numberingQuads[0].object.value : null;

    const urlQuads = store.getQuads(uri, NS.schema + 'url', null, null);
    let url = null;
    if (urlQuads.length > 0) {
      const urlTerm = urlQuads[0].object;
      const src = classifyTerm(urlTerm);
      if (src === 'shohon') shohonUris.add(urlTerm.value);
      url = urlTerm.value;
    }

    let text = null;
    const textFile = workTexts.get(workSlug);
    if (textFile) {
      const textEntry =
        textFile.passages?.[`${kind}/${number}`] ?? textFile[`${kind}s`]?.[number] ?? null;
      if (textEntry) {
        text = {
          lines: textEntry.lines,
          author: textEntry.author ?? null,
          source: textFile.source,
        };
      }
    }

    passages.set(uri, {
      uri,
      path,
      work,
      kind,
      number,
      ...(parent ? { parent } : {}),
      label,
      numbering,
      url,
      text,
      prev: null,
      next: null,
      links: [],
    });
  }

  // Compute prev / next inside same work and kind (prefaces: no prev/next)
  const groups = new Map();
  for (const p of passages.values()) {
    if (p.kind === 'preface') continue;
    const key = `${p.work.slug}/${p.kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => compareNumbers(a.number, b.number));
    for (let i = 0; i < list.length; i++) {
      list[i].prev = i > 0 ? list[i - 1].path : null;
      list[i].next = i < list.length - 1 ? list[i + 1].path : null;
    }
  }

  // 3. Read Assertions and plain-only relation triples
  const assertionNodes = store
    .getQuads(null, NS.rdf + 'type', NS.jtv + 'Assertion', null)
    .map((q) => q.subject);

  const relations = [];
  const seenKeys = new Set();
  let assertionCount = 0;
  let proposedCount = 0;

  for (const node of assertionNodes) {
    const subj = store.getQuads(node, NS.rdf + 'subject', null, null)[0]?.object;
    const pred = store.getQuads(node, NS.rdf + 'predicate', null, null)[0]?.object;
    const obj = store.getQuads(node, NS.rdf + 'object', null, null)[0]?.object;
    if (!subj || !pred || !obj) {
      throw new Error(`Incomplete Assertion node: ${termId(node)}`);
    }
    const relation = RELATION_PREDICATES.get(pred.value);
    if (!relation) {
      throw new Error(`Unrecognized relation predicate in Assertion ${termId(node)}: ${pred.value}`);
    }
    const status = store.getQuads(node, NS.jtv + 'status', null, null)[0]?.object.value ?? 'verified';
    const method = store.getQuads(node, NS.jtv + 'method', null, null)[0]?.object.value ?? null;
    const scoreQuad = store.getQuads(node, NS.jtv + 'score', null, null)[0];
    const score = scoreQuad ? Number(scoreQuad.object.value) : null;

    const subjectSource = classifyTerm(subj);
    const objectSource = classifyTerm(obj);

    const key = `${termId(subj)}|${pred.value}|${termId(obj)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    assertionCount++;
    if (status === 'proposed') proposedCount++;

    relations.push({
      subject: subj,
      subjectId: termId(subj),
      subjectSource,
      predicate: pred.value,
      relation,
      object: obj,
      objectId: termId(obj),
      objectSource,
      status,
      method,
      score,
      fromAssertion: true,
    });
  }

  let plainOnlyCount = 0;
  for (const [predUri, relation] of RELATION_PREDICATES.entries()) {
    for (const q of store.getQuads(null, predUri, null, null)) {
      const key = `${termId(q.subject)}|${predUri}|${termId(q.object)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const subjectSource = classifyTerm(q.subject);
      const objectSource = classifyTerm(q.object);

      plainOnlyCount++;
      relations.push({
        subject: q.subject,
        subjectId: termId(q.subject),
        subjectSource,
        predicate: predUri,
        relation,
        object: q.object,
        objectId: termId(q.object),
        objectSource,
        status: 'verified',
        method: null,
        score: null,
        fromAssertion: false,
      });
    }
  }

  // 4. Index dlm-poem -> mentionsPlace relations for labels and two-step links
  const dlmPoemPlaces = new Map();
  for (const rel of relations) {
    if (rel.relation === 'mentionsPlace' && rel.subjectSource === 'dlm-poem' && rel.objectSource === 'dlm-spot') {
      if (!dlmPoemPlaces.has(rel.subjectId)) dlmPoemPlaces.set(rel.subjectId, []);
      dlmPoemPlaces.get(rel.subjectId).push(rel);
    }
  }

  function spotKey(spotUri) {
    const id = spotUri.replace('https://digital-literary-map-of-japan.github.io/spots/', '').replace(/\/$/, '');
    return `dlm-spot:${id}`;
  }

  function spotLabel(spotUri) {
    const lbl = placeLabels[spotKey(spotUri)];
    if (!lbl) {
      throw new Error(`Missing place label in data/place-labels.json for ${spotUri}`);
    }
    return { ja: lbl.ja, en: lbl.en };
  }

  function spotCoords(spotUri) {
    const entry = placesData[spotKey(spotUri)];
    if (!entry || typeof entry.lat !== 'number' || typeof entry.lon !== 'number') {
      return null;
    }
    return { lat: entry.lat, lon: entry.lon };
  }

  function labelFor(sourceId, targetId) {
    switch (sourceId) {
      case 'japanese-texts': {
        const p = passages.get(targetId);
        if (!p) throw new Error(`Unknown passage target: ${targetId}`);
        return {
          ja: p.label.ja ?? `${p.work.name.ja} ${p.number}`,
          en: `${p.work.name.en} ${p.number}`,
        };
      }
      case 'wakatext': {
        const frag = targetId.includes('#') ? targetId.slice(targetId.indexOf('#') + 1) : targetId;
        return {
          ja: `wakatext 嘉禄二年本 #${frag}`,
          en: `wakatext Karoku 2 TEI #${frag}`,
        };
      }
      case 'jpsearch': {
        const tail = targetId.split('/').pop() ?? targetId;
        const m = tail.match(/(\d+)$/);
        const num = m ? String(Number(m[1])) : tail;
        return {
          ja: `ジャパンサーチ 二十一代集 (正保版本) ${num}`,
          en: `Japan Search Nijūichidaishū (Shōhō) ${num}`,
        };
      }
      case 'linkdata': {
        const frag = targetId.includes('#') ? targetId.slice(targetId.indexOf('#') + 1) : targetId;
        return {
          ja: `LinkData 小倉百人一首 #${frag}`,
          en: `LinkData Ogura hyakunin isshu #${frag}`,
        };
      }
      case 'kochu': {
        const raw = targetId.startsWith('_:') ? targetId.slice(2) : targetId;
        const m = raw.match(/^kochu_(\d+)_k\d+_p(\d+)$/);
        if (!m) {
          throw new Error(`Unexpected kochu blank node name: ${targetId}`);
        }
        const bookId = m[1];
        const page = Number(m[2]);
        return {
          ja: `古注釈 ${bookId} p.${page}`,
          en: `Commentary ${bookId} p.${page}`,
        };
      }
      case 'dlm-spot':
        return spotLabel(targetId);
      case 'dlm-poem': {
        const places = dlmPoemPlaces.get(targetId) ?? [];
        if (places.length === 0) {
          return {
            ja: 'デジタル文学地図の歌',
            en: 'Digital Literary Map poem',
          };
        }
        const placeLabelsList = places.map((pl) => spotLabel(pl.objectId));
        return {
          ja: `${placeLabelsList.map((l) => l.ja).join('・')}の歌`,
          en: `Poem on ${placeLabelsList.map((l) => l.en).join(', ')}`,
        };
      }
      default:
        throw new Error(`Cannot build label for source ${sourceId}: ${targetId}`);
    }
  }

  // 5. Attach links to passages
  for (const rel of relations) {
    const subjPassage = passages.get(rel.subjectId);
    const objPassage = passages.get(rel.objectId);

    if (subjPassage) {
      const coords = rel.objectSource === 'dlm-spot' ? spotCoords(rel.objectId) : null;
      subjPassage.links.push({
        source: rel.objectSource,
        direction: 'out',
        relation: rel.relation,
        target: rel.objectId,
        open: openUrlFor(rel.objectSource, rel.objectId),
        label: labelFor(rel.objectSource, rel.objectId),
        ...(coords ? { lat: coords.lat, lon: coords.lon } : {}),
        status: rel.status,
        method: rel.method,
        score: rel.score,
        via: null,
      });
    }

    if (objPassage) {
      const coords = rel.subjectSource === 'dlm-spot' ? spotCoords(rel.subjectId) : null;
      objPassage.links.push({
        source: rel.subjectSource,
        direction: 'in',
        relation: rel.relation,
        target: rel.subjectId,
        open: openUrlFor(rel.subjectSource, rel.subjectId),
        label: labelFor(rel.subjectSource, rel.subjectId),
        ...(coords ? { lat: coords.lat, lon: coords.lon } : {}),
        status: rel.status,
        method: rel.method,
        score: rel.score,
        via: null,
      });

      // Two-step place links: for each identifies link from a dlm-poem, add its mentionsPlace spots
      if (rel.relation === 'identifies' && rel.subjectSource === 'dlm-poem') {
        const placeRels = dlmPoemPlaces.get(rel.subjectId) ?? [];
        for (const pl of placeRels) {
          const placeCoords = spotCoords(pl.objectId);
          objPassage.links.push({
            source: 'dlm-spot',
            direction: 'out',
            relation: 'mentionsPlace',
            target: pl.objectId,
            open: openUrlFor('dlm-spot', pl.objectId),
            label: spotLabel(pl.objectId),
            ...(placeCoords ? { lat: placeCoords.lat, lon: placeCoords.lon } : {}),
            status: pl.status,
            method: pl.method,
            score: pl.score,
            via: rel.subjectId,
          });
        }
      }
    }
  }

  // 6. Build graph.json
  function graphNodeId(sourceId, id) {
    if (sourceId === 'japanese-texts') {
      const p = passages.get(id);
      if (!p) throw new Error(`Graph node passage not found: ${id}`);
      return `japanese-texts:${p.work.slug}`;
    }
    return sourceId;
  }

  const nodeEntities = new Map();
  function addNodeEntity(nodeId, entityId) {
    if (!nodeEntities.has(nodeId)) nodeEntities.set(nodeId, new Set());
    nodeEntities.get(nodeId).add(entityId);
  }

  for (const p of passages.values()) {
    addNodeEntity(`japanese-texts:${p.work.slug}`, p.uri);
  }
  for (const u of shohonUris) {
    addNodeEntity('shohon', u);
  }

  const edgeCounts = new Map();
  for (const rel of relations) {
    const from = graphNodeId(rel.subjectSource, rel.subjectId);
    const to = graphNodeId(rel.objectSource, rel.objectId);
    addNodeEntity(from, rel.subjectId);
    addNodeEntity(to, rel.objectId);

    const edgeKey = `${from}|${rel.relation}|${to}|${rel.status}`;
    if (!edgeCounts.has(edgeKey)) {
      edgeCounts.set(edgeKey, {
        from,
        to,
        relation: rel.relation,
        count: 0,
        status: rel.status,
      });
    }
    edgeCounts.get(edgeKey).count++;
  }

  const graphNodes = [];
  for (const [nodeId, set] of nodeEntities.entries()) {
    let name;
    if (nodeId.startsWith('japanese-texts:')) {
      const slug = nodeId.slice('japanese-texts:'.length);
      const work = [...works.values()].find((w) => w.slug === slug);
      name = work ? work.name : { ja: slug, en: slug };
    } else {
      const src = SOURCE_MAP.get(nodeId);
      name = src ? src.name : { ja: nodeId, en: nodeId };
    }
    graphNodes.push({ id: nodeId, name, count: set.size });
  }
  graphNodes.sort((a, b) => a.id.localeCompare(b.id, 'en'));

  const graphEdges = [...edgeCounts.values()].sort((a, b) =>
    `${a.from}|${a.relation}|${a.to}|${a.status}`.localeCompare(
      `${b.from}|${b.relation}|${b.to}|${b.status}`,
      'en'
    )
  );

  const graph = {
    nodes: graphNodes,
    edges: graphEdges,
    stats: {
      assertions: assertionCount,
      proposed: proposedCount,
      plainOnly: plainOnlyCount,
    },
  };

  // 7. Build index.json
  const index = [...passages.values()]
    .sort((a, b) => {
      if (a.work.slug !== b.work.slug) return a.work.slug.localeCompare(b.work.slug, 'en');
      if (a.kind !== b.kind) return a.kind.localeCompare(b.kind, 'en');
      return compareNumbers(a.number, b.number);
    })
    .map((p) => ({
      path: p.path,
      label: p.label,
      work: p.work.slug,
      kind: p.kind,
      number: p.number,
      ...(p.parent ? { parent: p.parent } : {}),
      linkCount: p.links.length,
    }));

  // 8. Write outputs
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(join(OUT_DIR, 'passages'), { recursive: true });

  for (const p of passages.values()) {
    const outFile = join(OUT_DIR, 'passages', `${p.path}.json`);
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, JSON.stringify(p, null, 2) + '\n', 'utf8');
  }

  writeFileSync(join(OUT_DIR, 'sources.json'), JSON.stringify(SOURCES, null, 2) + '\n', 'utf8');
  writeFileSync(join(OUT_DIR, 'graph.json'), JSON.stringify(graph, null, 2) + '\n', 'utf8');
  writeFileSync(join(OUT_DIR, 'index.json'), JSON.stringify(index, null, 2) + '\n', 'utf8');

  console.log(
    `Built ${passages.size} passages, ${assertionCount} assertions (${proposedCount} proposed), ${plainOnlyCount} plain-only triples.`
  );
}

main();
