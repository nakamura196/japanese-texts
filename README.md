# japanese-texts

Persistent URIs for citable passages of Japanese works: one URI per poem, preface or 段 (section), numbered by a
published scheme, whatever copy it is read in.

```
https://w3id.org/japanese-texts/kokin/poem/406          Kokin wakashū 406 (新編国歌大観 numbering)
https://w3id.org/japanese-texts/ogura-hyakunin/poem/7   Ogura hyakunin isshu 7
https://w3id.org/japanese-texts/genji/chapter/12        The Tale of Genji, chapter 12 (Suma)
https://w3id.org/japanese-texts/genji/poem/1            The Tale of Genji, poem 1
https://w3id.org/japanese-texts/vocab#samePoem          a relation in the vocabulary
```

**Status: live (December 2026).** The `https://w3id.org/japanese-texts/` namespace is registered at [perma-id/w3id.org](https://github.com/perma-id/w3id.org) and resolves to [https://jt.ldas.jp/](https://jt.ldas.jp/) with content negotiation (HTML by default, Turtle with `Accept: text/turtle`).

## Why

Independently built projects describe the same poem: transcriptions in TEI, literary maps, image databases,
commentaries. With one URI per passage they can point at the same poem and be joined. The URIs name the passages,
not the site that first published them.

## What is here

| File | Content |
|---|---|
| `japanese-texts.ttl` | 2,062 passages (Kokin wakashū 1,111 poems and 2 prefaces, Ogura hyakunin isshu 100 poems, The Tale of Genji 54 chapters and 795 poems), 2,638 relations, and VoID / DCAT dataset & linkset metadata (38,725 triples, 8 `void:Linkset`s) |
| `vocab.ttl` | The vocabulary (`jtv:`): `Passage`, `samePoem`, `textOf`, `identifies`, `commentaryOn`, `mentionsPlace`, `Assertion` |
| `shapes.ttl` | W3C SHACL application profile (`DatasetShape`, `LinksetShape`, `WorkShape`, `PassageShape`, `AssertionShape` + SHACL-SPARQL invariants), validated against `japanese-texts.ttl` with `pyshacl` (`meta_shacl=True`, 15 negative tests) |
| SPARQL endpoint | `https://dydra.com/ut-digital-archives/japanese-texts/sparql` (browser UI at `/sparql`, synced via `scripts/sync-dydra.zsh`) |

- A passage is not described again where others already describe it. Kokinshū poems point to Japan Search's
  per-poem records of the 二十一代集 data of the National Institute of Japanese Literature (正保版本), whose numbers
  equal 新編国歌大観 for all 1,111 poems. Ogura hyakunin isshu poems point to LinkData 小倉百人一首かるたデータ.
- Each relation is one `jtv:Assertion` with its method, score and status. Only relations a person has verified
  are also stated as plain triples, so a proposed relation is never published as a fact. No property is transitive.
- The Digital Literary Map of Japan has one page per poem, and the page URL is also the poem's URI in its own
  RDF (https://digital-literary-map-of-japan.github.io/downloads/dlm-dataset.ttl). So the 169 `identifies` relations
  point at those URIs, e.g. `<…/poems/5bfc17e5a7372ae5b2244287/> jtv:identifies <…/kokin/poem/3>`, and the two
  datasets join without a mapping table: kokin/poem/406 → the map's poem → `schema:contentLocation` → its place.

## Sources and credit

- 古今和歌集 嘉禄二年本 TEI, 和歌文学テキストデータ構築計画 (wakatext.org), CC BY 4.0 — `textOf` anchors
- Digital Literary Map of Japan (https://digital-literary-map-of-japan.github.io/dataset), CC BY 4.0 — `identifies`, `mentionsPlace`, and place coordinates (`data/places.json`)
- Japan Search (https://jpsearch.go.jp/), 国文学研究資料館 二十一代集 — linked by URI only
- LinkData 小倉百人一首かるたデータ (https://linkdata.org/work/rdf1s6834i) — linked by URI only
- 校異源氏物語テキストデータベース TEI (https://kouigenjimonogatari.github.io/), CC BY 4.0 — `textOf` anchors for Tale of Genji chapters and poems
- デジタル源氏物語 / Digital Genji (https://genji.lib.u-tokyo.ac.jp/) — `seeAlso` links for all 54 chapters (parallel text viewer, IIIF Curation, and Yosano Akiko translation TEI)
- 教科書の中の源氏物語 LOD (Tokyo Gakugei University Library, https://linkdata.org/work/rdf1s10294i), CC BY 3.0 — `sameAs` chapter links
- Wikidata (https://www.wikidata.org/), CC0 1.0 — `sameAs` links for the 3 works and 52 Genji chapters (`seeAlso` to Q11616716 for chapters 34–35 Wakana), plus `seeAlso` links for 49 verified utamakura places (`dlm-spot`)
- The same-poem and commentary relations: くらべて読む古典籍 (https://ab.ldas.jp/na-kamura-1263/shohon)

## Text sources

Poem texts bundled in `data/texts/` and merged into `data/build/passages/` at build time come from:

- **Kokin wakashū** (`data/texts/kokin.json`, 1,111 poems): 古今和歌集 嘉禄二年本 TEI, National Institute of Japanese Literature (人間文化研究機構国文学研究資料館) / 和歌文学テキストデータ構築計画 (https://wakatext.org/, DOI https://doi.org/10.20730/200003050). Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Ogura hyakunin isshu** (`data/texts/ogura-hyakunin.json`, 100 poems): Japanese Wikisource「小倉百人一首」 (https://ja.wikisource.org/w/index.php?title=%E5%B0%8F%E5%80%89%E7%99%BE%E4%BA%BA%E4%B8%80%E9%A6%96&oldid=240235, oldid 240235). Licence: [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) (the classical poems themselves are public domain).
- **The Tale of Genji** (`data/texts/genji.json`, 54 chapters, 795 poems): 校異源氏物語テキストデータベース (https://kouigenjimonogatari.github.io/). Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

These JSON files and `data/places.json` are regenerated manually with `node scripts/extract-texts.mjs <kokin-tei.xml> <hyakunin-poems.tsv> <dlm-dataset.ttl> [--genji <kouigenji-xml-dir>]`.

## Building the site

The static site is built with Astro from the RDF dump in `public/japanese-texts.ttl`:

```sh
npm ci
npm run build
npm run check
```

`npm run build` first runs `scripts/build-data.mjs` to parse `public/japanese-texts.ttl` and generate `data/build/` (not committed):

- `data/build/passages/<work>/<kind>/<id>.json` — one JSON file per passage with its metadata, neighbours, and links (including proposed relations and derived place links)
- `data/build/sources.json` — metadata for all external and internal sources
- `data/build/graph.json` — source-level node and edge counts (excluding derived two-step place links)
- `data/build/index.json` — sorted summary index of all passages

Astro then builds the static site into `dist/`, copying `public/japanese-texts.ttl`, `public/vocab.ttl`, and `public/.nojekyll` verbatim. `npm run check` verifies the generated files and relation counts in `data/build/`.

## Design

The site uses the LDAS design system (`tokens.css` and `static.css`) vendored in `src/styles/ds/` from [nakamura196/ldas-design-system](https://github.com/nakamura196/ldas-design-system) at commit `f1b1a04` (v0.8.0, MIT), with a small site layer in `src/styles/site.css`.

To update the vendored stylesheets, re-copy `src/styles/tokens.css` and `src/styles/static.css` from `ldas-design-system` into `src/styles/ds/`, keep the vendoring header comment, and remove the Google Fonts `@import` line from `static.css` (Endings principle: no view-time external resources).

## Licence

The data in this repository: CC BY 4.0.

## Contact

Satoru Nakamura (The University of Tokyo) — nakamura.satoru@mail.u-tokyo.ac.jp
