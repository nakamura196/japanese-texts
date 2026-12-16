import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Parser, Store } from 'n3';
import { buildJapanMiniMap, type GeoJsonMultiPolygon, type GeoPlaceInput, type JapanMiniMap } from './geo';

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  schema: 'http://schema.org/',
  jtv: 'https://w3id.org/japanese-texts/vocab#',
};
const BASE_URI = 'https://w3id.org/japanese-texts/';
const DLM_SPOT_PREFIX = 'https://digital-literary-map-of-japan.github.io/spots/';

export interface WikidataThumb {
  qid: string;
  ja: string;
  en: string;
  file: string;
  artist: string;
  licence: string;
  licenceUrl: string;
  commonsUrl: string;
}

export interface SharedPlaceRow {
  spotId: string;
  spotUri: string;
  ja: string;
  en: string;
  kokinCount: number;
  genjiCount: number;
  wikidataUri: string | null;
  wikidataQid: string | null;
  thumb: WikidataThumb | null;
}

export interface HyakuninChainItem {
  oguraPath: string;
  oguraNumber: number;
  oguraLabelJa: string;
  oguraText: string;
  oguraAuthor: string | null;
  kokinPath: string;
  kokinLabelJa: string;
  places: Array<{
    spotId: string;
    spotUri: string;
    ja: string;
    en: string;
    wikidataUri: string | null;
    wikidataQid: string | null;
    thumb: WikidataThumb | null;
  }>;
}

export interface SumaHubGroup {
  orgJa: string;
  orgEn: string;
  roleJa: string;
  roleEn: string;
  items: Array<{ labelJa: string; labelEn: string; href: string }>;
}

export interface UseCasesData {
  sharedPlaces: SharedPlaceRow[];
  sharedMap: JapanMiniMap;
  hyakuninChains: HyakuninChainItem[];
  hyakuninMap: JapanMiniMap;
  sumaGroups: SumaHubGroup[];
  sumaMap: JapanMiniMap;
  sumaPlaceCount: number;
}

export function loadUseCasesData(): UseCasesData {
  const root = process.cwd();
  const ttl = readFileSync(join(root, 'public', 'japanese-texts.ttl'), 'utf8');
  const placesJson = JSON.parse(readFileSync(join(root, 'data', 'places.json'), 'utf8')).places as Record<
    string,
    { lat: number; lon: number; iri: string }
  >;
  const placeLabels = JSON.parse(readFileSync(join(root, 'data', 'place-labels.json'), 'utf8')) as Record<
    string,
    { ja: string; en: string }
  >;
  const thumbsPath = join(root, 'data', 'wikidata-thumbs.json');
  const thumbs: Record<string, WikidataThumb> = existsSync(thumbsPath)
    ? JSON.parse(readFileSync(thumbsPath, 'utf8'))
    : {};
  const japanOutline = JSON.parse(
    readFileSync(join(root, 'data', 'japan-outline.json'), 'utf8')
  ) as GeoJsonMultiPolygon;

  const store = new Store(new Parser({ blankNodePrefix: '' }).parse(ttl));

  const spotIdOf = (uri: string) =>
    uri.startsWith(DLM_SPOT_PREFIX) ? uri.slice(DLM_SPOT_PREFIX.length).replace(/\/$/, '') : null;

  const wikidataForSpot = new Map<string, string>();
  for (const q of store.getQuads(null, NS.rdfs + 'seeAlso', null, null)) {
    const sid = spotIdOf(q.subject.value);
    if (sid && q.object.value.startsWith('http://www.wikidata.org/entity/')) {
      wikidataForSpot.set(sid, q.object.value);
    }
  }

  // Map dlmPoem -> kokinUri and dlmPoem -> spotId
  const kokinBySpot = new Map<string, Set<string>>();
  const spotsByKokin = new Map<string, Set<string>>();
  for (const q of store.getQuads(null, NS.jtv + 'identifies', null, null)) {
    const kokinUri = q.object.value;
    if (!kokinUri.startsWith(BASE_URI + 'kokin/')) continue;
    for (const mq of store.getQuads(q.subject, NS.jtv + 'mentionsPlace', null, null)) {
      const sid = spotIdOf(mq.object.value);
      if (!sid) continue;
      if (!kokinBySpot.has(sid)) kokinBySpot.set(sid, new Set());
      kokinBySpot.get(sid)!.add(kokinUri);
      if (!spotsByKokin.has(kokinUri)) spotsByKokin.set(kokinUri, new Set());
      spotsByKokin.get(kokinUri)!.add(sid);
    }
  }

  // Map genji passages -> spotId
  const genjiBySpot = new Map<string, Set<string>>();
  const sumaSpotIds = new Set<string>();
  for (const q of store.getQuads(null, NS.jtv + 'mentionsPlace', null, null)) {
    const subj = q.subject.value;
    const sid = spotIdOf(q.object.value);
    if (!sid) continue;
    if (subj.startsWith(BASE_URI + 'genji/')) {
      if (!genjiBySpot.has(sid)) genjiBySpot.set(sid, new Set());
      genjiBySpot.get(sid)!.add(subj);
      if (subj === BASE_URI + 'genji/chapter/12') sumaSpotIds.add(sid);
    }
  }

  // 1. Shared places across Kokinshū and Tale of Genji
  const sharedPlaces: SharedPlaceRow[] = [];
  for (const [sid, kokins] of kokinBySpot.entries()) {
    const genjis = genjiBySpot.get(sid);
    if (!genjis || genjis.size === 0) continue;
    const key = `dlm-spot:${sid}`;
    const lab = placeLabels[key] ?? { ja: sid, en: sid };
    const wdUri = wikidataForSpot.get(sid) ?? null;
    const wdQid = wdUri ? wdUri.split('/').pop() ?? null : null;
    sharedPlaces.push({
      spotId: sid,
      spotUri: `${DLM_SPOT_PREFIX}${sid}`,
      ja: lab.ja,
      en: lab.en,
      kokinCount: kokins.size,
      genjiCount: genjis.size,
      wikidataUri: wdUri,
      wikidataQid: wdQid,
      thumb: wdQid && thumbs[wdQid] ? thumbs[wdQid] : null,
    });
  }
  sharedPlaces.sort((a, b) => b.kokinCount - a.kokinCount || b.genjiCount - a.genjiCount);

  const toGeoInputs = (spotIds: Iterable<string>, lang: 'ja' | 'en' = 'ja'): GeoPlaceInput[] => {
    const out: GeoPlaceInput[] = [];
    for (const sid of spotIds) {
      const key = `dlm-spot:${sid}`;
      const p = placesJson[key];
      if (!p) continue;
      const lab = placeLabels[key] ?? { ja: sid, en: sid };
      out.push({
        id: key,
        label: lang === 'en' ? lab.en : lab.ja,
        fullLabel: `${lab.ja} (${lab.en})`,
        lat: p.lat,
        lon: p.lon,
        href: p.iri,
      });
    }
    return out;
  };

  const sharedMap = buildJapanMiniMap(
    toGeoInputs(sharedPlaces.slice(0, 12).map((r) => r.spotId)),
    japanOutline,
    { width: 580, height: 390, minLatSpan: 3.0, minLonSpan: 3.5 }
  );

  // 2. Hyakunin Isshu -> Kokinshū (samePoem Assertion) -> dlm places -> Wikidata
  const hyakuninChains: HyakuninChainItem[] = [];
  const hyakuninSpotIds = new Set<string>();
  for (const a of store.getQuads(null, NS.rdf + 'predicate', NS.jtv + 'samePoem', null)) {
    const subj = store.getQuads(a.subject, NS.rdf + 'subject', null, null)[0]?.object.value;
    const obj = store.getQuads(a.subject, NS.rdf + 'object', null, null)[0]?.object.value;
    if (!subj || !obj) continue;
    const oguraUri = subj.startsWith(BASE_URI + 'ogura-hyakunin/')
      ? subj
      : obj.startsWith(BASE_URI + 'ogura-hyakunin/')
        ? obj
        : null;
    const kokinUri = subj.startsWith(BASE_URI + 'kokin/')
      ? subj
      : obj.startsWith(BASE_URI + 'kokin/')
        ? obj
        : null;
    if (!oguraUri || !kokinUri) continue;
    const sids = spotsByKokin.get(kokinUri);
    if (!sids || sids.size === 0) continue;

    const oguraPath = oguraUri.slice(BASE_URI.length);
    const kokinPath = kokinUri.slice(BASE_URI.length);
    const oguraNum = Number(oguraPath.split('/').pop() ?? '0');
    const detailPath = join(root, 'data', 'build', 'passages', `${oguraPath}.json`);
    const detail = existsSync(detailPath) ? JSON.parse(readFileSync(detailPath, 'utf8')) : null;
    const kokinDetailPath = join(root, 'data', 'build', 'passages', `${kokinPath}.json`);
    const kokinDetail = existsSync(kokinDetailPath) ? JSON.parse(readFileSync(kokinDetailPath, 'utf8')) : null;

    const places = [...sids].map((sid) => {
      hyakuninSpotIds.add(sid);
      const key = `dlm-spot:${sid}`;
      const lab = placeLabels[key] ?? { ja: sid, en: sid };
      const wdUri = wikidataForSpot.get(sid) ?? null;
      const wdQid = wdUri ? wdUri.split('/').pop() ?? null : null;
      return {
        spotId: sid,
        spotUri: `${DLM_SPOT_PREFIX}${sid}`,
        ja: lab.ja,
        en: lab.en,
        wikidataUri: wdUri,
        wikidataQid: wdQid,
        thumb: wdQid && thumbs[wdQid] ? thumbs[wdQid] : null,
      };
    });

    hyakuninChains.push({
      oguraPath,
      oguraNumber: oguraNum,
      oguraLabelJa: detail?.label?.ja ?? `小倉百人一首 ${oguraNum}`,
      oguraText: detail?.text?.lines ? detail.text.lines.join(' ') : '',
      oguraAuthor: detail?.text?.author ?? null,
      kokinPath,
      kokinLabelJa: kokinDetail?.label?.ja ?? kokinPath,
      places,
    });
  }
  hyakuninChains.sort((a, b) => a.oguraNumber - b.oguraNumber);

  const hyakuninMap = buildJapanMiniMap(toGeoInputs(hyakuninSpotIds), japanOutline, {
    width: 580,
    height: 390,
    minLatSpan: 3.0,
    minLonSpan: 3.5,
  });

  // 3. Genji Chapter 12 (Suma) multi-institution hub
  const sumaGroups: SumaHubGroup[] = [
    {
      orgJa: '校異源氏物語テキストデータベース',
      orgEn: 'Kōi Genji Monogatari Text Database',
      roleJa: '本文翻刻（TEI / CC BY 4.0）',
      roleEn: 'Critical text transcription (TEI / CC BY 4.0)',
      items: [
        {
          labelJa: '校異源氏物語 巻 12 須磨（HTML / TEI）',
          labelEn: 'Kōi Genji ch. 12 Suma (HTML / TEI)',
          href: 'https://kouigenjimonogatari.github.io/html/12.html',
        },
      ],
    },
    {
      orgJa: 'デジタル源氏物語（東京大学附属図書館）',
      orgEn: 'Digital Genji (UTokyo Library)',
      roleJa: '並列ビューア・IIIF Curation・与謝野晶子訳 TEI',
      roleEn: 'Parallel viewer, IIIF Curation & Yosano TEI',
      items: [
        {
          labelJa: '巻 12 並列テキストビューア',
          labelEn: 'Ch. 12 Parallel Text Viewer',
          href: 'https://tei-eaj.github.io/parallel_text_viewer/app/#/v2?u=https://genji.lib.u-tokyo.ac.jp/data/vol/12/config.json',
        },
        {
          labelJa: '巻 12 IIIF Curation',
          labelEn: 'Ch. 12 IIIF Curation',
          href: 'https://genji.lib.u-tokyo.ac.jp/data/vol/12/curation.json',
        },
        {
          labelJa: '巻 12 与謝野晶子訳 TEI',
          labelEn: 'Ch. 12 Yosano Akiko TEI',
          href: 'https://genji.lib.u-tokyo.ac.jp/data/tei/yosano/12.xml',
        },
      ],
    },
    {
      orgJa: '東京学芸大学附属図書館（LinkData）',
      orgEn: 'Tokyo Gakugei Univ. Library (LinkData)',
      roleJa: '教科書の中の源氏物語 LOD（教材メタデータ）',
      roleEn: 'The Tale of Genji in Textbooks LOD',
      items: [
        {
          labelJa: '教科書の中の源氏物語 #genji_12',
          labelEn: 'Genji in Textbooks #genji_12',
          href: 'http://linkdata.org/resource/rdf1s10294i#genji_12',
        },
      ],
    },
    {
      orgJa: '日本のデジタル文学地図（国文学研究資料館ほか）',
      orgEn: 'Digital Literary Map of Japan',
      roleJa: `須磨巻に結ばれた場所（${sumaSpotIds.size} か所）`,
      roleEn: `Linked literary places (${sumaSpotIds.size} spots)`,
      items: [...sumaSpotIds].slice(0, 4).map((sid) => {
        const key = `dlm-spot:${sid}`;
        const lab = placeLabels[key] ?? { ja: sid, en: sid };
        return {
          labelJa: `${lab.ja}（文学地図）`,
          labelEn: `${lab.en} (Literary Map)`,
          href: `${DLM_SPOT_PREFIX}${sid}/`,
        };
      }),
    },
    {
      orgJa: 'Wikidata',
      orgEn: 'Wikidata',
      roleJa: '多言語知識グラフ（CC0）',
      roleEn: 'Multilingual knowledge graph (CC0)',
      items: [
        {
          labelJa: 'Wikidata Q6577774（須磨）',
          labelEn: 'Wikidata Q6577774 (Suma)',
          href: 'http://www.wikidata.org/entity/Q6577774',
        },
      ],
    },
  ];

  const sumaMap = buildJapanMiniMap(toGeoInputs(sumaSpotIds), japanOutline, {
    width: 580,
    height: 360,
    minLatSpan: 2.6,
    minLonSpan: 3.0,
  });

  return {
    sharedPlaces,
    sharedMap,
    hyakuninChains,
    hyakuninMap,
    sumaGroups,
    sumaMap,
    sumaPlaceCount: sumaSpotIds.size,
  };
}
