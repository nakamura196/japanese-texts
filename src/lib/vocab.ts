import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Parser, Store } from 'n3';

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  jtv: 'https://w3id.org/japanese-texts/vocab#',
};

export interface VocabTerm {
  localName: string;
  uri: string;
  types: string[];
  labelJa: string | null;
  labelEn: string | null;
  comment: string | null;
  domain: string | null;
  range: string | null;
  symmetric: boolean;
}

export interface VocabData {
  classes: VocabTerm[];
  objectProperties: VocabTerm[];
  datatypeProperties: VocabTerm[];
}

function compactUri(uri: string): string {
  if (uri.startsWith(NS.jtv)) return `jtv:${uri.slice(NS.jtv.length)}`;
  if (uri.startsWith(NS.owl)) return `owl:${uri.slice(NS.owl.length)}`;
  if (uri.startsWith(NS.rdfs)) return `rdfs:${uri.slice(NS.rdfs.length)}`;
  if (uri.startsWith(NS.rdf)) return `rdf:${uri.slice(NS.rdf.length)}`;
  return uri;
}

export function loadVocabFromDisk(): VocabData {
  const vocabPath = join(resolve(process.cwd()), 'public', 'vocab.ttl');
  const ttl = readFileSync(vocabPath, 'utf8');
  const store = new Store(new Parser({ blankNodePrefix: '' }).parse(ttl));

  const termUris = [
    ...new Set(
      store
        .getQuads(null, NS.rdf + 'type', null, null)
        .map((q) => q.subject.value)
        .filter((u) => u.startsWith(NS.jtv))
    ),
  ];

  const classes: VocabTerm[] = [];
  const objectProperties: VocabTerm[] = [];
  const datatypeProperties: VocabTerm[] = [];

  for (const uri of termUris) {
    const localName = uri.slice(NS.jtv.length);
    const typeUris = store.getQuads(uri, NS.rdf + 'type', null, null).map((q) => q.object.value);
    const labels = store.getQuads(uri, NS.rdfs + 'label', null, null).map((q) => q.object);
    const labelJa = labels.find((l) => l.termType === 'Literal' && l.language === 'ja')?.value ?? null;
    const labelEn = labels.find((l) => l.termType === 'Literal' && l.language === 'en')?.value ?? null;
    const comment = store.getQuads(uri, NS.rdfs + 'comment', null, null)[0]?.object.value ?? null;
    const domainUri = store.getQuads(uri, NS.rdfs + 'domain', null, null)[0]?.object.value ?? null;
    const rangeUri = store.getQuads(uri, NS.rdfs + 'range', null, null)[0]?.object.value ?? null;

    const term: VocabTerm = {
      localName,
      uri,
      types: typeUris.map(compactUri),
      labelJa,
      labelEn,
      comment,
      domain: domainUri ? compactUri(domainUri) : null,
      range: rangeUri ? compactUri(rangeUri) : null,
      symmetric: typeUris.includes(NS.owl + 'SymmetricProperty'),
    };

    if (typeUris.includes(NS.rdfs + 'Class')) {
      classes.push(term);
    } else if (typeUris.includes(NS.owl + 'ObjectProperty')) {
      objectProperties.push(term);
    } else if (typeUris.includes(NS.owl + 'DatatypeProperty')) {
      datatypeProperties.push(term);
    }
  }

  return { classes, objectProperties, datatypeProperties };
}

export interface SparqlExample {
  id: string;
  title: { ja: string; en: string };
  summary: { ja: string; en: string };
  query: string;
  sampleOutput: string;
}

export const SPARQL_EXAMPLES: SparqlExample[] = [
  {
    id: 'same-poem',
    title: {
      ja: '1. 百人一首と古今和歌集の共通歌（候補）をスコア順に一覧する',
      en: '1. List proposed same-poem links between Ogura Hyakunin Isshu and Kokinshū',
    },
    summary: {
      ja: '未検証の候補（proposed）は通常のトリプルには出さず jtv:Assertion として公開しています。類似度スコアと検証状態を合わせて取得できます。',
      en: 'Proposed links are published only as jtv:Assertion nodes (never as plain triples), so queries can filter by score and verification status.',
    },
    query: `PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX jtv: <https://w3id.org/japanese-texts/vocab#>

SELECT ?oguraLabel ?kokinLabel ?score ?status WHERE {
  ?a a jtv:Assertion ;
     rdf:subject ?ogura ;
     rdf:predicate jtv:samePoem ;
     rdf:object ?kokin ;
     jtv:score ?score ;
     jtv:status ?status .
  ?ogura rdfs:label ?oguraLabel . FILTER(lang(?oguraLabel) = "ja")
  ?kokin rdfs:label ?kokinLabel . FILTER(lang(?kokinLabel) = "ja")
}
ORDER BY DESC(?score)
LIMIT 5`,
    sampleOutput: `小倉百人一首 35 | 古今和歌集 42  | 0.92 | proposed
小倉百人一首 32 | 古今和歌集 303 | 0.92 | proposed
小倉百人一首 23 | 古今和歌集 193 | 0.91 | proposed
小倉百人一首 12 | 古今和歌集 872 | 0.87 | proposed
小倉百人一首 11 | 古今和歌集 407 | 0.85 | proposed`,
  },
  {
    id: 'genji-suma',
    title: {
      ja: '2. 源氏物語「須磨」巻に結ばれた外部資源と場所を横断して引く',
      en: '2. Retrieve external links and Literary Map places for Genji chapter 12 (Suma)',
    },
    summary: {
      ja: '1 つの巻 URI（genji/chapter/12）から、デジタル源氏物語（並列ビューア・IIIF Curation・与謝野晶子訳 TEI）・教科書の中の源氏物語 LOD・Wikidata・日本のデジタル文学地図の 7 地点（計 12 件）を一度に辿れます。',
      en: 'From one chapter URI (genji/chapter/12), traverse Digital Genji (parallel viewer, IIIF Curation, Yosano TEI), The Tale of Genji in Textbooks LOD, Wikidata, and 7 spots in the Digital Literary Map of Japan (12 rows total).',
    },
    query: `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>
PREFIX jtv: <https://w3id.org/japanese-texts/vocab#>

SELECT ?predicate ?target WHERE {
  VALUES ?predicate { rdfs:seeAlso schema:sameAs jtv:mentionsPlace }
  <https://w3id.org/japanese-texts/genji/chapter/12> ?predicate ?target .
}
ORDER BY ?predicate ?target`,
    sampleOutput: `schema:sameAs     | http://linkdata.org/resource/rdf1s10294i#genji_12
schema:sameAs     | http://www.wikidata.org/entity/Q6577774
rdfs:seeAlso      | https://genji.lib.u-tokyo.ac.jp/data/tei/yosano/12.xml
jtv:mentionsPlace | https://digital-literary-map-of-japan.github.io/spots/567554d2f61afaaed2aaef01
... (12 rows total)`,
  },
  {
    id: 'kokin-406',
    title: {
      ja: '3. 古今和歌集 406 番（あまの原）に関する全関係と来歴を引く',
      en: '3. Inspect all assertions, methods, and statuses for Kokinshū poem 406',
    },
    summary: {
      ja: '百人一首 7 番との対応（proposed）、wakatext TEI（verified）、デジタル文学地図の 2 歌（verified）を、それぞれの抽出手法とともに取得できます。',
      en: 'Retrieve the proposed link to Ogura Hyakunin Isshu 7 alongside verified links from wakatext TEI and the Digital Literary Map, each with its extraction method.',
    },
    query: `PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX jtv: <https://w3id.org/japanese-texts/vocab#>

SELECT ?subject ?predicate ?status ?method WHERE {
  ?a a jtv:Assertion ;
     rdf:subject ?subject ;
     rdf:predicate ?predicate ;
     rdf:object <https://w3id.org/japanese-texts/kokin/poem/406> ;
     jtv:status ?status ;
     jtv:method ?method .
}
ORDER BY ?status ?predicate`,
    sampleOutput: `w3id:ogura-hyakunin/poem/7 | jtv:samePoem   | proposed | text-match
dlm:poems/5bfc17e1a737...  | jtv:identifies | verified | dlm-numbering+text-match
dlm:poems/6150528eb518...  | jtv:identifies | verified | dlm-numbering+text-match
wakatext:...xml#n406       | jtv:textOf     | verified | tei-l-n`,
  },
  {
    id: 'cross-work-places',
    title: {
      ja: '4. 古今和歌集と源氏物語に共通する歌枕（＋Wikidata）を横断集計する',
      en: '4. Find shared literary places (utamakura) across Kokinshū and Tale of Genji with Wikidata',
    },
    summary: {
      ja: '単体の作品データベースでは出せない「複数作品に共通して現れる歌枕」の出現数と Wikidata 項目を 1 クエリで集計します。',
      en: 'Aggregate literary places appearing in both Kokin wakashū and The Tale of Genji together with their Wikidata URIs in a single query.',
    },
    query: `PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX schema: <http://schema.org/>
PREFIX jtv: <https://w3id.org/japanese-texts/vocab#>

SELECT ?place ?wikidata (COUNT(DISTINCT ?kokin) AS ?kokinCount) (COUNT(DISTINCT ?genji) AS ?genjiCount) WHERE {
  ?dlmPoem jtv:identifies ?kokin ;
           jtv:mentionsPlace ?place .
  ?kokin schema:isPartOf <https://w3id.org/japanese-texts/kokin> .
  ?genji jtv:mentionsPlace ?place ;
         schema:isPartOf/schema:isPartOf* <https://w3id.org/japanese-texts/genji> .
  OPTIONAL { ?place rdfs:seeAlso ?wikidata . }
}
GROUP BY ?place ?wikidata
ORDER BY DESC(?kokinCount) DESC(?genjiCount)
LIMIT 15`,
    sampleOutput: `dlm:spots/...ef20 (吉野) | wd:Q1036938  | 21 | 3
dlm:spots/...ef34 (竜田) | wd:Q11598373 | 12 | 1
dlm:spots/...ef36 (難波) | wd:Q1075406  |  9 | 5
dlm:spots/...ef02 (逢坂) | wd:Q10551417 |  9 | 4`,
  },
  {
    id: 'ogura-to-wikidata-places',
    title: {
      ja: '5. 百人一首 → 古今集 → 文学地図 → Wikidata を 3 段階で連鎖検索する',
      en: '5. Traverse 3 datasets: Ogura Hyakunin Isshu -> Kokinshū -> Literary Map -> Wikidata',
    },
    summary: {
      ja: '文学地図と直接リンクを持たない小倉百人一首から、samePoem 経由で古今集・歌枕・Wikidata 項目までデータを複製せずに連鎖取得します。',
      en: 'Reach Digital Literary Map places and Wikidata entities from Ogura Hyakunin Isshu via samePoem links to Kokinshū without copying data.',
    },
    query: `PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX jtv: <https://w3id.org/japanese-texts/vocab#>

SELECT ?ogura ?oguraLabel ?kokin ?place ?wikidata WHERE {
  ?a a jtv:Assertion ;
     rdf:subject ?ogura ;
     rdf:predicate jtv:samePoem ;
     rdf:object ?kokin .
  ?ogura rdfs:label ?oguraLabel . FILTER(lang(?oguraLabel) = "ja")
  ?dlmPoem jtv:identifies ?kokin ;
           jtv:mentionsPlace ?place .
  OPTIONAL { ?place rdfs:seeAlso ?wikidata . }
}
ORDER BY ?oguraLabel
LIMIT 15`,
    sampleOutput: `jt:ogura-hyakunin/poem/7  | 小倉百人一首 7  | jt:kokin/poem/406 | dlm:spots/...ef16 (三笠) | wd:Q2428328
jt:ogura-hyakunin/poem/17 | 小倉百人一首 17 | jt:kokin/poem/294 | dlm:spots/...ef34 (竜田) | wd:Q11598373
jt:ogura-hyakunin/poem/31 | 小倉百人一首 31 | jt:kokin/poem/332 | dlm:spots/...ef20 (吉野) | wd:Q1036938`,
  },
];
