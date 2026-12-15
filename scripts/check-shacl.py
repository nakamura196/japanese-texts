#!/usr/bin/env python3
"""Validate public/japanese-texts.ttl against public/shapes.ttl (W3C SHACL)
and verify that every SPARQL example in src/lib/vocab.ts executes and returns rows."""
from pathlib import Path
import re
import sys
import rdflib
from pyshacl import validate

ROOT = Path(__file__).resolve().parent.parent
DATA_TTL = ROOT / "public" / "japanese-texts.ttl"
SHAPES_TTL = ROOT / "public" / "shapes.ttl"
VOCAB_TS = ROOT / "src" / "lib" / "vocab.ts"

conforms, _, report_text = validate(
    str(DATA_TTL),
    shacl_graph=str(SHAPES_TTL),
    data_graph_format="turtle",
    shacl_graph_format="turtle",
)
if not conforms:
    print("SHACL validation FAILED:", file=sys.stderr)
    print(report_text, file=sys.stderr)
    sys.exit(1)

g = rdflib.Graph()
g.parse(str(DATA_TTL), format="turtle")

# Negative sanity check: confirm the SHACL shape actually rejects an invalid status
bad = rdflib.Graph()
bad.parse(
    data="""
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix jtv: <https://w3id.org/japanese-texts/vocab#> .
<https://w3id.org/japanese-texts/relation/rdeadbeef> a jtv:Assertion ;
  rdf:subject <https://example.org/a> ;
  rdf:predicate jtv:samePoem ;
  rdf:object <https://example.org/b> ;
  jtv:method "test" ;
  jtv:status "invalid-status" ;
  dcterms:source "test" .
""",
    format="turtle",
)
bad_conforms, _, _ = validate(bad, shacl_graph=str(SHAPES_TTL), shacl_graph_format="turtle")
if bad_conforms:
    print("SHACL negative test FAILED: invalid status was accepted", file=sys.stderr)
    sys.exit(1)

# Execute every SPARQL example query in src/lib/vocab.ts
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
    f"SHACL + SPARQL checks passed: conforms=True, negative test rejected invalid status, "
    f"{len(queries)} SPARQL examples returned rows {row_counts}."
)
