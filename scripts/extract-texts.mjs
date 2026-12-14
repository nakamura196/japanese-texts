import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Parser, Store } from 'n3';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const PLACE_LABELS_PATH = join(ROOT, 'data', 'place-labels.json');
const TEXTS_DIR = join(ROOT, 'data', 'texts');
const PLACES_OUT = join(ROOT, 'data', 'places.json');

function workTextOutPath(workSlug) {
  return join(TEXTS_DIR, `${workSlug}.json`);
}

function writeWorkTexts(workSlug, payload) {
  const outPath = workTextOutPath(workSlug);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return outPath;
}

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  schema: 'http://schema.org/',
  geo: 'http://www.w3.org/2003/01/geo/wgs84_pos#',
  dlmv: 'https://digital-literary-map-of-japan.github.io/downloads/dlm-dataset.ttl#',
};

function decodeXmlEntities(str) {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function cleanTeiSegment(raw) {
  const withoutNotesAndVariants = raw
    .replace(/<note\b[^>]*>[\s\S]*?<\/note>/g, '')
    .replace(/<rdg\b[^>]*>[\s\S]*?<\/rdg>/g, '')
    .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/g, '');
  const stripped = withoutNotesAndVariants.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped).replace(/\s+/g, '');
}

function extractKokin(xmlPath) {
  const xml = readFileSync(xmlPath, 'utf8');

  // Read licence URL from teiHeader if present, falling back to CC BY 4.0
  const licenceMatch = xml.match(/<licence\b[^>]*target="([^"]+)"/);
  const licenceUrl = licenceMatch ? licenceMatch[1].trim() : 'https://creativecommons.org/licenses/by/4.0/';

  const poems = {};
  const lRegex = /<l\b([^>]*)>([\s\S]*?)<\/l>/g;
  for (const match of xml.matchAll(lRegex)) {
    const attrs = match[1];
    const body = match[2];

    const nMatch = attrs.match(/\bn="([^"]+)"/);
    if (!nMatch) continue;
    const n = nMatch[1].trim();

    const respMatch = attrs.match(/\bresp="([^"]+)"/);
    const author = respMatch ? decodeXmlEntities(respMatch[1].trim().replace(/^#/, '')) : null;

    const segMatches = [...body.matchAll(/<seg\b[^>]*>([\s\S]*?)<\/seg>/g)];
    let lines;
    if (segMatches.length > 0) {
      lines = segMatches.map((s) => cleanTeiSegment(s[1])).filter(Boolean);
    } else {
      const text = cleanTeiSegment(body);
      lines = text ? [text] : [];
    }

    poems[n] = { lines, author };
  }

  return {
    source: {
      name: {
        ja: '古今和歌集 嘉禄二年本 TEI（人間文化研究機構国文学研究資料館、wakatext.org）',
        en: 'Kokin wakashū (Karoku 2 TEI, NIJL / wakatext.org)',
      },
      url: 'https://wakatext.org/waka_viewer/Kokinwakashu_200003050_20250610.xml',
      licence: 'CC BY 4.0',
      licenceUrl,
    },
    poems,
  };
}

function extractHyakunin(tsvPath) {
  const raw = readFileSync(tsvPath, 'utf8');
  const lines = raw.split(/\r?\n/);

  let sourceUrl =
    'https://ja.wikisource.org/w/index.php?title=%E5%B0%8F%E5%80%89%E7%99%BE%E4%BA%BA%E4%B8%80%E9%A6%96&oldid=240235';
  for (const line of lines) {
    if (line.startsWith('#')) {
      const urlMatch = line.match(/https?:\/\/\S+/);
      if (urlMatch) {
        sourceUrl = urlMatch[0].replace(/[.,;)]+$/, '');
        break;
      }
    }
  }

  const dataLines = lines.filter((l) => l.trim().length > 0 && !l.startsWith('#'));
  if (dataLines.length < 2) {
    throw new Error(`No data rows found in ${tsvPath}`);
  }

  const headers = dataLines[0].split('\t').map((h) => h.trim());
  const idxN = headers.indexOf('n');
  const idxPoem = headers.indexOf('poem');
  const idxAuthor = headers.indexOf('author_as');
  if (idxN === -1 || idxPoem === -1 || idxAuthor === -1) {
    throw new Error(`Missing required columns (n, poem, author_as) in ${tsvPath}`);
  }

  const poems = {};
  for (const rowLine of dataLines.slice(1)) {
    const cols = rowLine.split('\t');
    const n = (cols[idxN] ?? '').trim();
    const poemRaw = (cols[idxPoem] ?? '').trim();
    const authorRaw = (cols[idxAuthor] ?? '').trim();
    if (!n || !poemRaw) continue;

    const ku = poemRaw.split(/[ \u3000]+/).filter(Boolean);
    poems[n] = {
      lines: ku.length > 0 ? ku : [poemRaw],
      author: authorRaw || null,
    };
  }

  return {
    source: {
      name: {
        ja: '日本語版ウィキソース「小倉百人一首」（oldid 240235）',
        en: 'Japanese Wikisource, Ogura hyakunin isshu (oldid 240235)',
      },
      url: sourceUrl,
      licence: 'CC BY-SA 3.0 (poems public domain)',
      licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
    },
    poems,
  };
}

function extractPlaces(ttlPath) {
  const ttl = readFileSync(ttlPath, 'utf8');
  const placeLabels = JSON.parse(readFileSync(PLACE_LABELS_PATH, 'utf8'));
  const wantedKeys = new Set(Object.keys(placeLabels));

  const parser = new Parser({ blankNodePrefix: '' });
  const store = new Store(parser.parse(ttl));

  const spotSubjects = store
    .getQuads(null, NS.rdf + 'type', NS.dlmv + 'Spot', null)
    .map((q) => q.subject);

  const byKey = new Map();
  for (const subj of spotSubjects) {
    const iri = subj.value;
    const m = iri.match(/\/spots\/([^/]+)\/?$/);
    if (!m) continue;
    const key = `dlm-spot:${m[1]}`;
    if (!wantedKeys.has(key)) continue;

    let latStr = store.getQuads(subj, NS.geo + 'lat', null, null)[0]?.object.value;
    let lonStr = store.getQuads(subj, NS.geo + 'long', null, null)[0]?.object.value;

    if (latStr == null || lonStr == null) {
      const geoNode = store.getQuads(subj, NS.schema + 'geo', null, null)[0]?.object;
      if (geoNode) {
        latStr = latStr ?? store.getQuads(geoNode, NS.schema + 'latitude', null, null)[0]?.object.value;
        lonStr = lonStr ?? store.getQuads(geoNode, NS.schema + 'longitude', null, null)[0]?.object.value;
      }
    }

    if (latStr == null || lonStr == null) {
      throw new Error(`Missing coordinates for spot ${key} (${iri})`);
    }

    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      throw new Error(`Invalid coordinates for spot ${key}: lat=${latStr}, lon=${lonStr}`);
    }

    byKey.set(key, { lat, lon, iri });
  }

  // Output keys in stable sorted order matching place-labels.json
  const places = {};
  for (const key of Object.keys(placeLabels).sort((a, b) => a.localeCompare(b, 'en'))) {
    const entry = byKey.get(key);
    if (entry) {
      places[key] = entry;
    }
  }

  return {
    data: {
      source: {
        name: {
          ja: '日本のデジタル文学地図',
          en: 'Digital Literary Map of Japan',
        },
        url: 'https://digital-literary-map-of-japan.github.io/',
        licence: 'CC BY 4.0',
        licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
      },
      places,
    },
    totalSpotsInDataset: spotSubjects.length,
  };
}

const WORK_EXTRACTORS = [
  { slug: 'kokin', flag: '--kokin', extract: extractKokin },
  { slug: 'ogura-hyakunin', flag: '--hyakunin', extract: extractHyakunin },
];

function parseArgs(argv) {
  const args = argv.slice(2);
  const workInputs = new Map();
  let dlmPath = null;
  const positional = [];

  const flagToSlug = new Map(WORK_EXTRACTORS.map((w) => [w.flag, w.slug]));

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (flagToSlug.has(arg)) {
      workInputs.set(flagToSlug.get(arg), args[++i]);
    } else if (arg === '--dlm') {
      dlmPath = args[++i];
    } else {
      positional.push(arg);
    }
  }

  let posIdx = 0;
  for (const { slug } of WORK_EXTRACTORS) {
    if (!workInputs.has(slug) && positional[posIdx]) {
      workInputs.set(slug, positional[posIdx++]);
    }
  }
  dlmPath = dlmPath ?? positional[posIdx];

  const missingWork = WORK_EXTRACTORS.some(({ slug }) => !workInputs.get(slug));
  if (missingWork || !dlmPath) {
    console.error(
      'Usage: node scripts/extract-texts.mjs <kokin-tei.xml> <hyakunin-poems.tsv> <dlm-dataset.ttl>'
    );
    process.exit(1);
  }

  return { workInputs, dlmPath };
}

function main() {
  const { workInputs, dlmPath } = parseArgs(process.argv);

  const summaryParts = [];
  for (const { slug, extract } of WORK_EXTRACTORS) {
    const result = extract(workInputs.get(slug));
    writeWorkTexts(slug, result);
    const count = Object.keys(result.poems ?? result.passages ?? {}).length;
    summaryParts.push(`${count} ${slug} passages`);
  }

  const { data: placesData, totalSpotsInDataset } = extractPlaces(dlmPath);
  mkdirSync(dirname(PLACES_OUT), { recursive: true });
  writeFileSync(PLACES_OUT, JSON.stringify(placesData, null, 2) + '\n', 'utf8');

  const placesCount = Object.keys(placesData.places).length;
  console.log(
    `Extracted ${summaryParts.join(', ')}, ${placesCount} places (from ${totalSpotsInDataset} spots in dataset).`
  );
}

main();
