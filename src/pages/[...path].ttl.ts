import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Parser, Store, Writer } from 'n3';
import type { Quad_Subject, Term } from 'n3';

const BASE_URI = 'https://w3id.org/japanese-texts/';

const PREFIXES: Record<string, string> = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  schema: 'http://schema.org/',
  dcterms: 'http://purl.org/dc/terms/',
  jtv: 'https://w3id.org/japanese-texts/vocab#',
};

interface DumpIndex {
  store: Store;
  assertionsByPassage: Map<string, Quad_Subject[]>;
}

let cachedDump: DumpIndex | null = null;

function getDump(): DumpIndex {
  if (cachedDump) return cachedDump;

  const ttlPath = join(process.cwd(), 'public', 'japanese-texts.ttl');
  const ttl = readFileSync(ttlPath, 'utf8');
  const parser = new Parser({ blankNodePrefix: '' });
  const store = new Store(parser.parse(ttl));

  const assertionsByPassage = new Map<string, Quad_Subject[]>();
  const addAssertion = (uri: string, node: Quad_Subject) => {
    let list = assertionsByPassage.get(uri);
    if (!list) {
      list = [];
      assertionsByPassage.set(uri, list);
    }
    list.push(node);
  };

  for (const q of store.getQuads(null, PREFIXES.rdf + 'type', PREFIXES.jtv + 'Assertion', null)) {
    const node = q.subject;
    const subj = store.getQuads(node, PREFIXES.rdf + 'subject', null, null)[0]?.object;
    const obj = store.getQuads(node, PREFIXES.rdf + 'object', null, null)[0]?.object;
    if (subj?.termType === 'NamedNode' && subj.value.startsWith(BASE_URI)) {
      addAssertion(subj.value, node);
    }
    if (obj?.termType === 'NamedNode' && obj.value.startsWith(BASE_URI)) {
      if (!subj || subj.value !== obj.value) {
        addAssertion(obj.value, node);
      }
    }
  }

  cachedDump = { store, assertionsByPassage };
  return cachedDump;
}

function serializePassageTurtle(path: string): Promise<string> {
  const { store, assertionsByPassage } = getDump();
  const passageUri = `${BASE_URI}${path}`;

  const subset = new Store();
  const blankNodes = new Map<string, Term>();
  const collectBlank = (term: Term) => {
    if (term.termType === 'BlankNode' && !blankNodes.has(term.value)) {
      blankNodes.set(term.value, term);
    }
  };

  for (const q of store.getQuads(passageUri, null, null, null)) {
    subset.addQuad(q);
    collectBlank(q.subject);
    collectBlank(q.object);
  }
  for (const q of store.getQuads(null, null, passageUri, null)) {
    subset.addQuad(q);
    collectBlank(q.subject);
    collectBlank(q.object);
  }
  for (const node of assertionsByPassage.get(passageUri) ?? []) {
    for (const q of store.getQuads(node, null, null, null)) {
      subset.addQuad(q);
      collectBlank(q.subject);
      collectBlank(q.object);
    }
  }
  for (const bnode of blankNodes.values()) {
    for (const q of store.getQuads(bnode, null, null, null)) {
      subset.addQuad(q);
    }
  }

  return new Promise((resolve, reject) => {
    const writer = new Writer({ prefixes: PREFIXES });
    writer.addQuads(subset.getQuads(null, null, null, null));
    writer.end((err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
}

export function getStaticPaths() {
  const indexPath = join(process.cwd(), 'data', 'build', 'index.json');
  const index: Array<{ path: string }> = JSON.parse(readFileSync(indexPath, 'utf8'));
  return index.map((entry) => ({
    params: { path: entry.path },
  }));
}

export const GET: APIRoute = async ({ params }) => {
  const path = params.path as string;
  const ttl = await serializePassageTurtle(path);
  return new Response(ttl, {
    headers: {
      'Content-Type': 'text/turtle; charset=utf-8',
    },
  });
};
