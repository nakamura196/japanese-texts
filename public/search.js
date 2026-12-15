(() => {
  const root = document.querySelector('[data-passage-search]');
  if (!root) return;

  const basePath = (root.getAttribute('data-base') || '').replace(/\/$/, '');
  const workFilter = (root.getAttribute('data-work') || '').trim();
  const lang = document.documentElement.lang === 'en' ? 'en' : 'ja';
  const input = root.querySelector('[data-search-input]');
  const clearBtn = root.querySelector('[data-search-clear]');
  const statusEl = root.querySelector('[data-search-status]');
  const resultsEl = root.querySelector('[data-search-results]');
  if (!input || !resultsEl || !statusEl) return;

  const msg = (ja, en) => (lang === 'en' ? en : ja);
  const MAX_RESULTS = 30;
  let records = null;
  let loadPromise = null;

  function norm(s) {
    return String(s || '').normalize('NFKC').toLowerCase();
  }

  async function ensureIndex() {
    if (records) return records;
    if (!loadPromise) {
      statusEl.textContent = msg('検索データを読み込み中…', 'Loading search index…');
      loadPromise = fetch(`${basePath}/search-index.json`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          const filtered = workFilter ? data.filter((r) => r.w === workFilter) : data;
          records = filtered.map((r) => ({
            ...r,
            _hay: norm(
              [r.ja, r.en, r.t, r.a, (r.pl || []).join(' '), (r.ple || []).join(' '), r.n, r.p]
                .filter(Boolean)
                .join(' ')
            ),
          }));
          return records;
        });
    }
    return loadPromise;
  }

  function syncUrl(q) {
    if (!window.history || typeof window.history.replaceState !== 'function') return;
    const url = new URL(window.location.href);
    if (q) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  function render(query) {
    const trimmed = query.trim();
    if (clearBtn) clearBtn.hidden = trimmed.length === 0;
    resultsEl.innerHTML = '';

    if (!trimmed) {
      statusEl.textContent = '';
      syncUrl('');
      return;
    }

    syncUrl(trimmed);
    const terms = norm(trimmed).split(/\s+/).filter(Boolean);
    const matches = [];
    for (const r of records) {
      let ok = true;
      for (const term of terms) {
        if (!r._hay.includes(term)) {
          ok = false;
          break;
        }
      }
      if (ok) matches.push(r);
    }

    if (matches.length === 0) {
      statusEl.textContent = msg(
        `「${trimmed}」に一致する箇所はありません。`,
        `No passages matching "${trimmed}".`
      );
      return;
    }

    const shown = matches.slice(0, MAX_RESULTS);
    statusEl.textContent =
      matches.length > MAX_RESULTS
        ? msg(
            `${matches.length} 件一致（先頭 ${MAX_RESULTS} 件を表示）`,
            `${matches.length} matches (showing first ${MAX_RESULTS})`
          )
        : msg(`${matches.length} 件一致`, `${matches.length} match(es)`);

    const graphPrefix = lang === 'en' ? `${basePath}/en/graph` : `${basePath}/graph`;
    for (const r of shown) {
      const li = document.createElement('li');
      li.className = 'jt-search-item';

      const mainRow = document.createElement('div');
      mainRow.className = 'jt-search-item__head';

      const link = document.createElement('a');
      link.className = 'jt-search-item__title';
      link.href = `${basePath}/${r.p}`;
      link.textContent = lang === 'en' && r.en ? `${r.en} (${r.ja})` : r.ja;
      mainRow.appendChild(link);

      const actions = document.createElement('span');
      actions.className = 'jt-search-item__actions';

      if (r.lc > 0) {
        const count = document.createElement('span');
        count.className = 'jt-search-badge';
        count.textContent = msg(`関係 ${r.lc}`, `${r.lc} links`);
        actions.appendChild(count);
      }

      const gLink = document.createElement('a');
      gLink.className = 'jt-search-graph-link';
      gLink.href = `${graphPrefix}?focus=${encodeURIComponent(r.p)}`;
      gLink.textContent = msg('グラフ', 'Graph');
      actions.appendChild(gLink);

      mainRow.appendChild(actions);
      li.appendChild(mainRow);

      if (r.t) {
        const snippet = document.createElement('p');
        snippet.className = 'jt-search-item__text';
        snippet.textContent = r.t;
        li.appendChild(snippet);
      }

      const metaParts = [];
      if (r.a) metaParts.push(r.a);
      const displayPlaces = lang === 'en' && r.ple && r.ple.length > 0 ? r.ple : r.pl;
      if (displayPlaces && displayPlaces.length > 0) {
        metaParts.push(
          msg(`場所: ${displayPlaces.join('・')}`, `Places: ${displayPlaces.join(', ')}`)
        );
      }
      if (metaParts.length > 0) {
        const meta = document.createElement('p');
        meta.className = 'jt-search-item__meta';
        meta.textContent = metaParts.join(' · ');
        li.appendChild(meta);
      }

      resultsEl.appendChild(li);
    }
  }

  let debounceTimer = null;
  async function handleInput() {
    const q = input.value;
    if (!q.trim()) {
      render('');
      return;
    }
    try {
      await ensureIndex();
      render(q);
    } catch (err) {
      statusEl.textContent = msg(
        `検索データの読み込みに失敗しました: ${err.message}`,
        `Failed to load search index: ${err.message}`
      );
    }
  }

  // Reveal search UI (progressive enhancement)
  root.hidden = false;

  input.addEventListener('focus', () => {
    ensureIndex().catch(() => {});
  }, { once: true });

  input.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(handleInput, 120);
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      input.value = '';
      render('');
      input.focus();
    });
  }

  const initialQ = new URLSearchParams(window.location.search).get('q');
  if (initialQ) {
    input.value = initialQ;
    handleInput();
  }
})();
