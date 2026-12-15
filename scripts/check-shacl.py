#!/usr/bin/env python3
"""Comprehensive SHACL + SPARQL verification for japanese-texts:
1. Validate public/shapes.ttl itself against W3C SHACL-SHACL (meta_shacl=True).
2. Validate public/japanese-texts.ttl (full dump) against public/shapes.ttl.
3. Validate per-passage dist/**/*.ttl files (all kinds/works sampled or full).
4. Run 13 negative test cases proving every major constraint actually catches violations.
5. Execute every SPARQL example query in src/lib/vocab.ts and check non-empty results.
"""
from pathlib import Path
import re
import sys
import rdflib
from pyshacl import validate

ROOT = Path(__file__).resolve().parent.parent
DATA_TTL = ROOT / "public" / "japanese-texts.ttl"
SHAPES_TTL = ROOT / "public" / "shapes.ttl"
DIST_DIR = ROOT / "dist"
VOCAB_TS = ROOT / "src" / "lib" / "vocab.ts"

PREFIXES = """
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix schema: <http://schema.org/> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix void: <http://rdfs.org/ns/void#> .
@prefix jtv: <https://w3id.org/japanese-texts/vocab#> .
"""

# 1 & 2. Meta-SHACL + full dump validation (advanced=True enables SPARQLTarget)
conforms, _, report_text = validate(
    str(DATA_TTL),
    shacl_graph=str(SHAPES_TTL),
    data_graph_format="turtle",
    shacl_graph_format="turtle",
    advanced=True,
    meta_shacl=True,
)
if not conforms:
    print("SHACL full-dump or meta-SHACL validation FAILED:", file=sys.stderr)
    print(report_text, file=sys.stderr)
    sys.exit(1)

# 3. Validate representative per-passage dist/*.ttl files across all works & kinds
per_passage_samples = [
    DIST_DIR / "kokin" / "poem" / "406.ttl",
    DIST_DIR / "kokin" / "preface" / "kana.ttl",
    DIST_DIR / "kokin" / "preface" / "mana.ttl",
    DIST_DIR / "ogura-hyakunin" / "poem" / "7.ttl",
    DIST_DIR / "genji" / "chapter" / "12.ttl",
    DIST_DIR / "genji" / "poem" / "1.ttl",
    DIST_DIR / "genji" / "poem" / "189.ttl",
]
checked_dist = 0
for sample in per_passage_samples:
    if not sample.exists():
        continue
    ok, _, rep = validate(
        str(sample),
        shacl_graph=str(SHAPES_TTL),
        data_graph_format="turtle",
        shacl_graph_format="turtle",
        advanced=True,
    )
    if not ok:
        print(f"SHACL per-passage validation FAILED for {sample}:", file=sys.stderr)
        print(rep, file=sys.stderr)
        sys.exit(1)
    checked_dist += 1

# 4. Negative tests: every major shape & invariant must reject invalid data
NEGATIVE_CASES = [
    (
        "dataset-missing-license",
        """<https://w3id.org/japanese-texts/> a schema:Dataset ; schema:name "Test"@en .""",
    ),
    (
        "dataset-missing-sparql-endpoint",
        """<https://w3id.org/japanese-texts/> a schema:Dataset ; schema:name "Test"@en ;
          schema:license <https://creativecommons.org/licenses/by/4.0/> ;
          void:dataDump <https://jt.ldas.jp/japanese-texts.ttl> ;
          void:triples 10 ; void:entities 5 .""",
    ),
    (
        "linkset-missing-objects-target",
        """<https://w3id.org/japanese-texts/#linkset-bad> a void:Linkset ;
          void:subjectsTarget <https://w3id.org/japanese-texts/> ;
          void:linkPredicate rdfs:seeAlso ; void:triples 10 .""",
    ),
    (
        "work-bad-uri-pattern",
        """<https://w3id.org/japanese-texts/extra/nested> a schema:CreativeWork ; schema:name "Test"@ja .""",
    ),
    (
        "work-missing-name",
        """<https://w3id.org/japanese-texts/ise> a schema:CreativeWork .""",
    ),
    (
        "passage-bad-uri-pattern",
        """<https://w3id.org/japanese-texts/kokin/406> a jtv:Passage ;
          rdfs:label "古今 406"@ja ; schema:isPartOf <https://w3id.org/japanese-texts/kokin> ;
          jtv:numbering "新編国歌大観" ; schema:url <https://jt.ldas.jp/kokin/poem/406> .""",
    ),
    (
        "passage-label-without-lang",
        """<https://w3id.org/japanese-texts/kokin/poem/406> a jtv:Passage ;
          rdfs:label "古今 406" ; schema:isPartOf <https://w3id.org/japanese-texts/kokin> ;
          jtv:numbering "新編国歌大観" ; schema:url <https://jt.ldas.jp/kokin/poem/406> .""",
    ),
    (
        "passage-missing-numbering",
        """<https://w3id.org/japanese-texts/kokin/poem/406> a jtv:Passage ;
          rdfs:label "古今 406"@ja ; schema:isPartOf <https://w3id.org/japanese-texts/kokin> ;
          schema:url <https://jt.ldas.jp/kokin/poem/406> .""",
    ),
    (
        "passage-position-zero",
        """<https://w3id.org/japanese-texts/kokin/poem/406> a jtv:Passage ;
          rdfs:label "古今 406"@ja ; schema:isPartOf <https://w3id.org/japanese-texts/kokin> ;
          jtv:numbering "新編国歌大観" ; schema:url <https://jt.ldas.jp/kokin/poem/406> ;
          schema:position 0 .""",
    ),
    (
        "assertion-invalid-status",
        """<https://w3id.org/japanese-texts/relation/rdeadbeef> a jtv:Assertion ;
          rdf:subject <https://example.org/a> ; rdf:predicate jtv:samePoem ;
          rdf:object <https://example.org/b> ; jtv:method "test" ;
          jtv:status "unknown" ; dcterms:source "test" .""",
    ),
    (
        "assertion-invalid-predicate",
        """<https://w3id.org/japanese-texts/relation/rdeadbeef> a jtv:Assertion ;
          rdf:subject <https://example.org/a> ; rdf:predicate <https://example.org/other> ;
          rdf:object <https://example.org/b> ; jtv:method "test" ;
          jtv:status "proposed" ; dcterms:source "test" .""",
    ),
    (
        "assertion-score-out-of-range",
        """<https://w3id.org/japanese-texts/relation/rdeadbeef> a jtv:Assertion ;
          rdf:subject <https://example.org/a> ; rdf:predicate jtv:samePoem ;
          rdf:object <https://example.org/b> ; jtv:method "test" ;
          jtv:status "proposed" ; jtv:score 1.5 ; dcterms:source "test" .""",
    ),
    (
        "assertion-bad-uri-pattern",
        """<https://w3id.org/japanese-texts/rel/123> a jtv:Assertion ;
          rdf:subject <https://example.org/a> ; rdf:predicate jtv:samePoem ;
          rdf:object <https://example.org/b> ; jtv:method "test" ;
          jtv:status "proposed" ; dcterms:source "test" .""",
    ),
    (
        "assertion-proposed-leaked-as-plain-triple",
        """<https://w3id.org/japanese-texts/relation/rdeadbeef> a jtv:Assertion ;
          rdf:subject <https://example.org/a> ; rdf:predicate jtv:samePoem ;
          rdf:object <https://example.org/b> ; jtv:method "test" ;
          jtv:status "proposed" ; dcterms:source "test" .
        <https://example.org/a> jtv:samePoem <https://example.org/b> .""",
    ),
    (
        "assertion-verified-missing-plain-triple",
        """<https://w3id.org/japanese-texts/relation/rdeadbeef> a jtv:Assertion ;
          rdf:subject <https://example.org/a> ; rdf:predicate jtv:textOf ;
          rdf:object <https://example.org/b> ; jtv:method "test" ;
          jtv:status "verified" ; dcterms:source "test" .""",
    ),
]

for name, snippet in NEGATIVE_CASES:
    bad = rdflib.Graph()
    bad.parse(data=PREFIXES + snippet, format="turtle")
    bad_conforms, _, _ = validate(
        bad,
        shacl_graph=str(SHAPES_TTL),
        shacl_graph_format="turtle",
        advanced=True,
    )
    if bad_conforms:
        print(f"SHACL negative test FAILED ({name}): invalid data was accepted", file=sys.stderr)
        sys.exit(1)

# 5. Execute every SPARQL example query in src/lib/vocab.ts + verify exact VoID triple count
g = rdflib.Graph()
g.parse(str(DATA_TTL), format="turtle")
VOID = rdflib.Namespace("http://rdfs.org/ns/void#")
dataset_uri = rdflib.URIRef("https://w3id.org/japanese-texts/")
void_triples_vals = list(g.objects(dataset_uri, VOID.triples))
if len(void_triples_vals) != 1 or int(void_triples_vals[0]) != len(g):
    print(
        f"VoID triple count mismatch: declared={void_triples_vals}, actual={len(g)}",
        file=sys.stderr,
    )
    sys.exit(1)
linkset_count = len(list(g.subjects(rdflib.RDF.type, VOID.Linkset)))
if linkset_count < 8:
    print(f"Expected >= 8 void:Linkset resources, found {linkset_count}", file=sys.stderr)
    sys.exit(1)
vocab_src = VOCAB_TS.read_text(encoding="utf-8")
queries = re.findall(r"query:\s*`([\s\S]*?)`", vocab_src)
if len(queries) < 3:
    print(f"Expected at least 3 SPARQL queries in src/lib/vocab.ts, found {len(queries)}", file=sys.stderr)
    sys.exit(1)

row_counts = []
for idx, q in enumerate(queries, 1):
    rows = list(g.query(q))
    if not rows:
        print(f"SPARQL example #{idx} returned 0 rows", file=sys.stderr)
        sys.exit(1)
    row_counts.append(len(rows))

print(
    f"SHACL + SPARQL + VoID checks passed: meta_shacl=True, full dump conforms=True, "
    f"void:triples={len(g)}, {linkset_count} linksets, "
    f"{checked_dist} per-passage .ttl files conform, "
    f"{len(NEGATIVE_CASES)}/{len(NEGATIVE_CASES)} negative cases rejected, "
    f"{len(queries)} SPARQL examples returned rows {row_counts}."
)
