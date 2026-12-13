# japanese-texts

Persistent URIs for citable passages of Japanese works: one URI per poem, preface or 段 (section), numbered by a
published scheme, whatever copy it is read in.

```
https://w3id.org/japanese-texts/kokin/poem/406          Kokin wakashū 406 (新編国歌大観 numbering)
https://w3id.org/japanese-texts/ogura-hyakunin/poem/7   Ogura hyakunin isshu 7
https://w3id.org/japanese-texts/vocab#samePoem          a relation in the vocabulary
```

**Status: trial (December 2026).** The w3id.org redirects are not registered yet; the URIs above do not resolve.

## Why

Independently built projects describe the same poem: transcriptions in TEI, literary maps, image databases,
commentaries. With one URI per passage they can point at the same poem and be joined. The URIs name the passages,
not the site that first published them.

## What is here

| File | Content |
|---|---|
| `japanese-texts.ttl` | 1,213 passages (Kokin wakashū 1,111 poems and 2 prefaces, Ogura hyakunin isshu 100 poems) and 1,673 relations |
| `vocab.ttl` | The vocabulary (`jtv:`): `Passage`, `samePoem`, `textOf`, `identifies`, `commentaryOn`, `mentionsPlace`, `Assertion` |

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
- Digital Literary Map of Japan (https://digital-literary-map-of-japan.github.io/dataset), CC BY 4.0 — `identifies`, `mentionsPlace`
- Japan Search (https://jpsearch.go.jp/), 国文学研究資料館 二十一代集 — linked by URI only
- LinkData 小倉百人一首かるたデータ (https://linkdata.org/work/rdf1s6834i) — linked by URI only
- The same-poem and commentary relations: くらべて読む古典籍 (https://ab.ldas.jp/na-kamura-1263/shohon)

## Licence

The data in this repository: CC BY 4.0.

## Contact

Satoru Nakamura (The University of Tokyo) — nakamura.satoru@mail.u-tokyo.ac.jp
