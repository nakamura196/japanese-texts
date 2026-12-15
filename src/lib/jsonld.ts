export function buildDatasetJsonLd(lang: 'ja' | 'en') {
  const isJa = lang === 'ja';
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': 'https://w3id.org/japanese-texts/',
    name: isJa
      ? 'japanese-texts — 日本の作品の箇所の URI とリンクデータ'
      : 'japanese-texts — Persistent Passage URIs and Linked Data for Japanese Literary Works',
    alternateName: 'japanese-texts',
    description: isJa
      ? '古今和歌集・小倉百人一首・源氏物語などの日本古典文学作品について、歌・帖・序といった箇所ごとの永続的な URI（w3id.org/japanese-texts/）を付与し、TEI・IIIF・ジャパンサーチ・日本のデジタル文学地図・Wikidata 等の外部資源と結ぶ Linked Open Data データセット。'
      : 'A Linked Open Data hub assigning persistent passage-level URIs (w3id.org/japanese-texts/) to classical Japanese literary works (Kokin wakashū, Ogura Hyakunin Isshu, The Tale of Genji) and linking them across TEI editions, IIIF witnesses, Japan Search, Digital Literary Map of Japan, and Wikidata.',
    url: isJa ? 'https://jt.ldas.jp/' : 'https://jt.ldas.jp/en/',
    identifier: 'https://w3id.org/japanese-texts/',
    license: 'https://creativecommons.org/licenses/by/4.0/',
    isAccessibleForFree: true,
    inLanguage: ['ja', 'en'],
    keywords: [
      'Linked Open Data',
      'RDF',
      'SPARQL',
      'SHACL',
      'Japanese literature',
      'Waka',
      'Kokin wakashu',
      'Hyakunin Isshu',
      'Tale of Genji',
      'TEI',
      'IIIF',
    ],
    creator: {
      '@type': 'Person',
      name: 'Satoru Nakamura',
      alternateName: '中村 覚',
      affiliation: {
        '@type': 'Organization',
        name: 'The University of Tokyo',
      },
    },
    distribution: [
      {
        '@type': 'DataDownload',
        name: 'Full RDF dump (Turtle)',
        encodingFormat: 'text/turtle',
        contentUrl: 'https://jt.ldas.jp/japanese-texts.ttl',
      },
      {
        '@type': 'DataDownload',
        name: 'Vocabulary (Turtle)',
        encodingFormat: 'text/turtle',
        contentUrl: 'https://jt.ldas.jp/vocab.ttl',
      },
      {
        '@type': 'DataDownload',
        name: 'SHACL application profile (Turtle)',
        encodingFormat: 'text/turtle',
        contentUrl: 'https://jt.ldas.jp/shapes.ttl',
      },
      {
        '@type': 'DataDownload',
        name: 'Public SPARQL Endpoint (Dydra)',
        encodingFormat: 'application/sparql-results+json',
        contentUrl: 'https://dydra.com/ut-digital-archives/japanese-texts/sparql',
      },
    ],
  };
}
