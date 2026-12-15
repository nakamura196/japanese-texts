(() => {
  const root = document.querySelector('[data-sparql-app]');
  if (!root) return;

  const endpoint = root.getAttribute('data-endpoint');
  const lang = document.documentElement.lang === 'en' ? 'en' : 'ja';
  const textarea = root.querySelector('[data-sparql-input]');
  const runBtn = root.querySelector('[data-sparql-run]');
  const clearBtn = root.querySelector('[data-sparql-clear]');
  const csvBtn = root.querySelector('[data-sparql-csv]');
  const jsonBtn = root.querySelector('[data-sparql-json]');
  const statusEl = root.querySelector('[data-sparql-status]');
  const tableWrap = root.querySelector('[data-sparql-results]');
  const presetBtns = root.querySelectorAll('[data-sparql-preset]');

  const W3ID_PREFIX = 'https://w3id.org/japanese-texts/';
  const MUSUBI_BASE = 'https://musubi.ldas.jp/?u=';
  const PREFIX_MAP = [
    ['https://w3id.org/japanese-texts/vocab#', 'jtv:'],
    ['https://w3id.org/japanese-texts/', 'jt:'],
    ['http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'rdf:'],
    ['http://www.w3.org/2000/01/rdf-schema#', 'rdfs:'],
    ['http://schema.org/', 'schema:'],
    ['http://purl.org/dc/terms/', 'dcterms:'],
    ['http://www.w3.org/2001/XMLSchema#', 'xsd:'],
  ];

  let lastData = null;

  const msg = (ja, en) => (lang === 'en' ? en : ja);

  function compactUri(uri) {
    for (const [ns, prefix] of PREFIX_MAP) {
      if (uri.startsWith(ns)) return prefix + uri.slice(ns.length);
    }
    return uri;
  }

  function setStatus(text, isError = false) {
    statusEl.textContent = text;
    statusEl.classList.toggle('jt-sparql-status--error', isError);
  }

  function renderCell(binding) {
    const td = document.createElement('td');
    if (!binding) {
      td.textContent = '';
      return td;
    }
    if (binding.type === 'uri') {
      const a = document.createElement('a');
      a.href = binding.value;
      a.textContent = compactUri(binding.value);
      a.title = binding.value;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      td.appendChild(a);

      if (binding.value.startsWith(W3ID_PREFIX)) {
        const sep = document.createTextNode(' ');
        const m = document.createElement('a');
        m.href = `${MUSUBI_BASE}${encodeURIComponent(binding.value)}`;
        m.textContent = '[Musubi]';
        m.className = 'jt-sparql-musubi';
        m.target = '_blank';
        m.rel = 'noopener noreferrer';
        td.appendChild(sep);
        td.appendChild(m);
      }
      return td;
    }
    if (binding.type === 'literal') {
      td.textContent = binding.value;
      if (binding['xml:lang']) {
        const tag = document.createElement('span');
        tag.className = 'ds-muted';
        tag.textContent = ` @${binding['xml:lang']}`;
        td.appendChild(tag);
      }
      return td;
    }
    td.textContent = binding.type === 'bnode' ? `_:${binding.value}` : String(binding.value ?? '');
    return td;
  }

  function renderResults(data, elapsedMs) {
    tableWrap.innerHTML = '';
    if (typeof data.boolean === 'boolean') {
      setStatus(
        msg(
          `結果: ${data.boolean ? 'true' : 'false'}（${elapsedMs} ms）`,
          `Result: ${data.boolean ? 'true' : 'false'} (${elapsedMs} ms)`
        )
      );
      return;
    }
    const vars = data.head?.vars ?? [];
    const bindings = data.results?.bindings ?? [];
    setStatus(
      msg(
        `${bindings.length} 件取得しました（${elapsedMs} ms）`,
        `${bindings.length} row(s) returned (${elapsedMs} ms)`
      )
    );
    if (bindings.length === 0) return;

    const table = document.createElement('table');
    table.className = 'jt-vocab-table';
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    for (const v of vars) {
      const th = document.createElement('th');
      th.textContent = `?${v}`;
      trHead.appendChild(th);
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of bindings) {
      const tr = document.createElement('tr');
      for (const v of vars) {
        tr.appendChild(renderCell(row[v]));
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    tableWrap.appendChild(table);
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function toCsv(data) {
    const vars = data.head?.vars ?? [];
    const rows = data.results?.bindings ?? [];
    const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const lines = [vars.map(esc).join(',')];
    for (const row of rows) {
      lines.push(vars.map((v) => esc(row[v]?.value ?? '')).join(','));
    }
    return lines.join('\n') + '\n';
  }

  async function runQuery() {
    const q = textarea.value.trim();
    if (!q) {
      setStatus(msg('クエリを入力してください。', 'Please enter a SPARQL query.'), true);
      return;
    }
    runBtn.disabled = true;
    csvBtn.disabled = true;
    jsonBtn.disabled = true;
    setStatus(msg('実行中…', 'Running query…'));
    const t0 = performance.now();
    try {
      const url = `${endpoint}?query=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/sparql-results+json' },
      });
      const elapsedMs = Math.round(performance.now() - t0);
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
      }
      const data = await res.json();
      lastData = data;
      renderResults(data, elapsedMs);
      const hasRows = Array.isArray(data.results?.bindings) && data.results.bindings.length > 0;
      csvBtn.disabled = !hasRows;
      jsonBtn.disabled = false;
    } catch (err) {
      lastData = null;
      tableWrap.innerHTML = '';
      setStatus(
        msg(`エラー: ${err.message}`, `Error: ${err.message}`),
        true
      );
    } finally {
      runBtn.disabled = false;
    }
  }

  runBtn.addEventListener('click', runQuery);
  clearBtn.addEventListener('click', () => {
    textarea.value = '';
    tableWrap.innerHTML = '';
    lastData = null;
    csvBtn.disabled = true;
    jsonBtn.disabled = true;
    setStatus('');
    textarea.focus();
  });
  csvBtn.addEventListener('click', () => {
    if (lastData) downloadFile(toCsv(lastData), 'japanese-texts-sparql.csv', 'text/csv;charset=utf-8');
  });
  jsonBtn.addEventListener('click', () => {
    if (lastData) downloadFile(JSON.stringify(lastData, null, 2), 'japanese-texts-sparql.json', 'application/json');
  });
  textarea.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuery();
    }
  });

  for (const btn of presetBtns) {
    btn.addEventListener('click', () => {
      const q = btn.getAttribute('data-query') || '';
      textarea.value = q;
      runQuery();
    });
  }

  // If ?query=... is in the URL, load and run it immediately
  const params = new URLSearchParams(window.location.search);
  const initialQuery = params.get('query');
  if (initialQuery) {
    textarea.value = initialQuery;
    runQuery();
  }
})();
