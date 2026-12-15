/**
 * Interactive pan/zoom, passage search, and neighbour highlighting
 * for /graph and /en/graph. Vanilla JS, no external dependencies.
 */
(() => {
  const svg = document.getElementById('whole-graph-svg');
  if (!svg) return;

  const controls = document.getElementById('graph-controls');
  const searchInput = document.getElementById('graph-search-input');
  const searchClear = document.getElementById('graph-search-clear');
  const searchStatus = document.getElementById('graph-search-status');
  const hoverInfo = document.getElementById('graph-hover-info');
  const zoomInBtn = document.getElementById('graph-zoom-in');
  const zoomOutBtn = document.getElementById('graph-zoom-out');
  const zoomResetBtn = document.getElementById('graph-zoom-reset');
  const focusPanel = document.getElementById('graph-focus-panel');
  const focusGroupEl = document.getElementById('graph-focus-group');
  const focusTitleEl = document.getElementById('graph-focus-title');
  const focusClearBtn = document.getElementById('graph-focus-clear');
  const focusSvg = document.getElementById('graph-focus-svg');
  const focusNoteEl = document.getElementById('graph-focus-note');
  const focusActionsEl = document.getElementById('graph-focus-actions');
  const focusListHeadingEl = document.getElementById('graph-focus-list-heading');
  const focusListEl = document.getElementById('graph-focus-list');

  const baseW = Number(svg.dataset.width) || 1600;
  const baseH = Number(svg.dataset.height) || 1100;
  const lang = svg.dataset.lang === 'ja' ? 'ja' : 'en';
  const defaultHoverText = hoverInfo ? hoverInfo.textContent || '' : '';

  let groupLabels = {};
  try {
    groupLabels = JSON.parse(svg.dataset.groupLabels || '{}');
  } catch {
    groupLabels = {};
  }

  if (controls) controls.hidden = false;
  if (focusPanel) focusPanel.hidden = false;
  svg.classList.add('is-interactive');

  // Index nodes and adjacency lists once on load
  const nodeById = new Map();
  const passages = [];
  const nodeEls = svg.querySelectorAll('.jt-graph-nodes a.n');

  for (let i = 0; i < nodeEls.length; i++) {
    const el = nodeEls[i];
    const id = el.getAttribute('data-i');
    if (id === null) continue;
    nodeById.set(id, el);

    const num = el.getAttribute('data-p');
    if (num !== null) {
      const titleEl = el.querySelector('title');
      const circleEl = el.querySelector('circle');
      passages.push({
        el,
        id,
        num,
        numLower: num.toLowerCase(),
        labelLower: (titleEl ? titleEl.textContent || '' : '').toLowerCase(),
        cx: circleEl ? Number(circleEl.getAttribute('cx')) : 0,
        cy: circleEl ? Number(circleEl.getAttribute('cy')) : 0,
      });
    }
  }

  const adjNodes = new Map();
  const adjEdges = new Map();
  const edgeEls = svg.querySelectorAll('.jt-graph-edges line');

  for (let i = 0; i < edgeEls.length; i++) {
    const line = edgeEls[i];
    const a = line.getAttribute('data-a');
    const b = line.getAttribute('data-b');
    if (a === null || b === null) continue;

    if (!adjNodes.has(a)) adjNodes.set(a, new Set());
    if (!adjNodes.has(b)) adjNodes.set(b, new Set());
    adjNodes.get(a).add(b);
    adjNodes.get(b).add(a);

    if (!adjEdges.has(a)) adjEdges.set(a, []);
    if (!adjEdges.has(b)) adjEdges.set(b, []);
    adjEdges.get(a).push(line);
    adjEdges.get(b).push(line);
  }

  // --- ViewBox pan & zoom ---
  const MIN_SCALE = 0.6;
  const MAX_SCALE = 16;
  const view = { x: 0, y: 0, w: baseW, h: baseH };

  function applyViewBox() {
    svg.setAttribute(
      'viewBox',
      `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`
    );
  }

  function resetView() {
    view.x = 0;
    view.y = 0;
    view.w = baseW;
    view.h = baseH;
    applyViewBox();
  }

  function zoomAt(factor, clientX, clientY) {
    const currentScale = baseW / view.w;
    const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, currentScale * factor));
    const nextW = baseW / nextScale;
    const nextH = baseH / nextScale;

    let anchorX = view.x + view.w / 2;
    let anchorY = view.y + view.h / 2;
    let rx = 0.5;
    let ry = 0.5;

    if (typeof clientX === 'number' && typeof clientY === 'number') {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        rx = (clientX - rect.left) / rect.width;
        ry = (clientY - rect.top) / rect.height;
        anchorX = view.x + rx * view.w;
        anchorY = view.y + ry * view.h;
      }
    }

    view.x = anchorX - rx * nextW;
    view.y = anchorY - ry * nextH;
    view.w = nextW;
    view.h = nextH;
    applyViewBox();
  }

  function fitPoints(points) {
    if (points.length === 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      if (p.cx < minX) minX = p.cx;
      if (p.cx > maxX) maxX = p.cx;
      if (p.cy < minY) minY = p.cy;
      if (p.cy > maxY) maxY = p.cy;
    }
    const pad = 90;
    const targetW = Math.max(baseW / 6, maxX - minX + pad * 2);
    const targetH = Math.max(baseH / 6, maxY - minY + pad * 2);
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(baseW / targetW, baseH / targetH)));
    const nextW = baseW / scale;
    const nextH = baseH / scale;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    view.x = midX - nextW / 2;
    view.y = midY - nextH / 2;
    view.w = nextW;
    view.h = nextH;
    applyViewBox();
  }

  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomAt(factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  // Pointer drag pan (distinguishes drag from node link click)
  const DRAG_THRESHOLD = 4;
  let dragging = false;
  let moved = false;
  let suppressClick = false;
  let activePointerId = null;
  let startClientX = 0;
  let startClientY = 0;
  let startViewX = 0;
  let startViewY = 0;

  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    moved = false;
    activePointerId = e.pointerId;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startViewX = view.x;
    startViewY = view.y;
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startClientX;
    const dy = e.clientY - startClientY;
    if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      moved = true;
      svg.classList.add('is-panning');
    }
    if (!moved) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    view.x = startViewX - (dx / rect.width) * view.w;
    view.y = startViewY - (dy / rect.height) * view.h;
    applyViewBox();
  });

  function endDrag(e) {
    if (!dragging || (e && e.pointerId !== activePointerId)) return;
    dragging = false;
    activePointerId = null;
    svg.classList.remove('is-panning');
    if (moved) {
      suppressClick = true;
      window.setTimeout(() => {
        suppressClick = false;
      }, 0);
    }
  }

  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  svg.addEventListener(
    'click',
    (e) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    },
    true
  );

  if (zoomInBtn) zoomInBtn.addEventListener('click', () => zoomAt(1.35));
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => zoomAt(1 / 1.35));
  if (zoomResetBtn) zoomResetBtn.addEventListener('click', resetView);

  // --- Hover / focus neighbour highlight ---
  let activeId = null;
  let highlightedNodes = [];
  let highlightedEdges = [];

  function clearHover() {
    if (activeId === null) return;
    for (let i = 0; i < highlightedNodes.length; i++) {
      highlightedNodes[i].classList.remove('is-active', 'is-neighbour');
    }
    for (let i = 0; i < highlightedEdges.length; i++) {
      highlightedEdges[i].classList.remove('is-active-edge');
    }
    highlightedNodes = [];
    highlightedEdges = [];
    activeId = null;
    svg.classList.remove('has-hover');
    if (hoverInfo) hoverInfo.textContent = defaultHoverText;
  }

  function groupIdOf(el) {
    for (const cls of el.classList) {
      if (cls.startsWith('g-')) return cls.slice(2);
    }
    return '';
  }

  function highlightNode(el) {
    const id = el.getAttribute('data-i');
    if (id === null || id === activeId) return;
    clearHover();

    activeId = id;
    svg.classList.add('has-hover');
    el.classList.add('is-active');
    highlightedNodes.push(el);

    const neighbours = adjNodes.get(id);
    if (neighbours) {
      for (const nid of neighbours) {
        const nel = nodeById.get(nid);
        if (nel) {
          nel.classList.add('is-neighbour');
          highlightedNodes.push(nel);
        }
      }
    }

    const edges = adjEdges.get(id);
    if (edges) {
      for (let i = 0; i < edges.length; i++) {
        edges[i].classList.add('is-active-edge');
        highlightedEdges.push(edges[i]);
      }
    }

    if (hoverInfo) {
      const titleEl = el.querySelector('title');
      const name = titleEl ? titleEl.textContent || '' : '';
      const groupName = groupLabels[groupIdOf(el)] || '';
      const count = neighbours ? neighbours.size : 0;
      hoverInfo.textContent =
        lang === 'ja'
          ? `${name}${groupName ? ` [${groupName}]` : ''} — 隣接 ${count} 件`
          : `${name}${groupName ? ` [${groupName}]` : ''} — ${count} ${count === 1 ? 'neighbour' : 'neighbours'}`;
    }
  }

  let selectedId = null;

  const REL_LABELS = {
    samePoem: { ja: '同じ歌', en: 'samePoem' },
    textOf: { ja: '翻刻', en: 'textOf' },
    identifies: { ja: '同じ箇所', en: 'identifies' },
    commentaryOn: { ja: '注釈', en: 'commentaryOn' },
    mentionsPlace: { ja: '場所', en: 'mentionsPlace' },
    sameAs: { ja: '同一', en: 'sameAs' },
    seeAlso: { ja: '参照', en: 'seeAlso' },
  };

  function nodeName(el) {
    const titleEl = el.querySelector('title');
    return titleEl ? titleEl.textContent || '' : '';
  }

  function shortLabel(text, maxLen) {
    const clean = text.replace(/\s*\([^)]*\)\s*$/, '').trim() || text.trim();
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
  }

  function nodeFill(el) {
    const c = el.querySelector('circle');
    return c ? window.getComputedStyle(c).fill || '#2563eb' : '#2563eb';
  }

  function edgeBetween(idA, idB) {
    const list = adjEdges.get(idA) || [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i].getAttribute('data-a');
      const b = list[i].getAttribute('data-b');
      if ((a === idA && b === idB) || (a === idB && b === idA)) return list[i];
    }
    return null;
  }

  function renderFocusPanel(id) {
    if (!focusPanel || !focusSvg) return;
    const el = nodeById.get(id);
    if (!el) return;

    const name = nodeName(el);
    const groupName = groupLabels[groupIdOf(el)] || '';
    const href = el.getAttribute('href') || '';
    const path = el.getAttribute('data-path') || '';
    const neighbours = [...(adjNodes.get(id) || [])]
      .map((nid) => {
        const nel = nodeById.get(nid);
        if (!nel) return null;
        const edge = edgeBetween(id, nid);
        const rel = edge ? edge.getAttribute('data-rel') || '' : '';
        const proposed = edge ? edge.classList.contains('p') : false;
        return { id: nid, el: nel, name: nodeName(nel), group: groupLabels[groupIdOf(nel)] || '', rel, proposed };
      })
      .filter(Boolean);

    if (focusGroupEl) focusGroupEl.textContent = groupName;
    if (focusTitleEl) focusTitleEl.textContent = name;
    if (focusClearBtn) focusClearBtn.hidden = false;

    // Build zoomed 1-hop ego SVG
    const SVG_NS = 'http://www.w3.org/2000/svg';
    focusSvg.innerHTML = '';
    const W = 420;
    const H = 300;
    const cx = W / 2;
    const cy = H / 2;
    const MAX_RING = 14;
    const shown = neighbours.slice(0, MAX_RING);
    const radius = shown.length <= 6 ? 95 : 108;

    const gEdges = document.createElementNS(SVG_NS, 'g');
    const gNodes = document.createElementNS(SVG_NS, 'g');
    focusSvg.appendChild(gEdges);
    focusSvg.appendChild(gNodes);

    shown.forEach((nb, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(shown.length, 1) - Math.PI / 2;
      const nx = cx + radius * Math.cos(angle);
      const ny = cy + radius * Math.sin(angle);

      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', cx.toFixed(1));
      line.setAttribute('y1', cy.toFixed(1));
      line.setAttribute('x2', nx.toFixed(1));
      line.setAttribute('y2', ny.toFixed(1));
      line.setAttribute('class', nb.proposed ? 'jt-focus-edge p' : 'jt-focus-edge');
      gEdges.appendChild(line);

      const grp = document.createElementNS(SVG_NS, 'g');
      grp.setAttribute('class', 'jt-focus-node');
      grp.setAttribute('tabindex', '0');
      grp.setAttribute('role', 'button');
      grp.setAttribute('aria-label', nb.name);
      grp.addEventListener('click', () => selectNode(nb.id, true));
      grp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectNode(nb.id, true);
        }
      });

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('cx', nx.toFixed(1));
      circle.setAttribute('cy', ny.toFixed(1));
      circle.setAttribute('r', '8');
      circle.setAttribute('fill', nodeFill(nb.el));
      circle.setAttribute('stroke', '#fff');
      circle.setAttribute('stroke-width', '1.5');
      grp.appendChild(circle);

      const label = document.createElementNS(SVG_NS, 'text');
      const onRight = Math.cos(angle) >= 0.25;
      const onLeft = Math.cos(angle) <= -0.25;
      const lx = nx + (onRight ? 12 : onLeft ? -12 : 0);
      const ly = ny + (onRight || onLeft ? 3.5 : Math.sin(angle) < 0 ? -12 : 18);
      label.setAttribute('x', lx.toFixed(1));
      label.setAttribute('y', ly.toFixed(1));
      label.setAttribute('text-anchor', onRight ? 'start' : onLeft ? 'end' : 'middle');
      label.setAttribute('class', 'jt-focus-label');
      label.textContent = shortLabel(nb.name, 14);
      grp.appendChild(label);

      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = nb.name;
      grp.appendChild(title);
      gNodes.appendChild(grp);
    });

    // Center node
    const centerCircle = document.createElementNS(SVG_NS, 'circle');
    centerCircle.setAttribute('cx', String(cx));
    centerCircle.setAttribute('cy', String(cy));
    centerCircle.setAttribute('r', '13');
    centerCircle.setAttribute('fill', nodeFill(el));
    centerCircle.setAttribute('stroke', '#fff');
    centerCircle.setAttribute('stroke-width', '2.5');
    gNodes.appendChild(centerCircle);

    const centerText = document.createElementNS(SVG_NS, 'text');
    centerText.setAttribute('x', String(cx));
    centerText.setAttribute('y', String(cy + 28));
    centerText.setAttribute('text-anchor', 'middle');
    centerText.setAttribute('class', 'jt-focus-label jt-focus-label--center');
    centerText.textContent = shortLabel(name, 20);
    gNodes.appendChild(centerText);

    if (focusNoteEl) {
      if (neighbours.length > MAX_RING) {
        focusNoteEl.textContent =
          lang === 'ja'
            ? `図には先頭 ${MAX_RING} 件を表示しています（全 ${neighbours.length} 件は下の一覧から辿れます）。`
            : `Showing first ${MAX_RING} of ${neighbours.length} neighbours in the diagram (all listed below).`;
      } else {
        focusNoteEl.textContent =
          lang === 'ja'
            ? '図または一覧のノードを押すと、そのノードを中心に拡大表示します。'
            : 'Click any neighbour in the diagram or list below to refocus.';
      }
    }

    if (focusActionsEl) {
      focusActionsEl.innerHTML = '';
      if (href) {
        const a = document.createElement('a');
        a.href = href;
        a.className = 'ds-btn ds-btn--primary ds-btn--sm';
        a.textContent = lang === 'ja' ? '詳細ページを開く →' : 'Open page →';
        if (href.startsWith('http')) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        focusActionsEl.appendChild(a);
      }
      if (path) {
        const m = document.createElement('a');
        const w3id = `https://w3id.org/japanese-texts/${path}`;
        m.href = `https://musubi.ldas.jp/?u=${encodeURIComponent(w3id)}`;
        m.className = 'ds-btn ds-btn--secondary ds-btn--sm';
        m.textContent = lang === 'ja' ? 'Musubi で開く' : 'Open in Musubi';
        m.target = '_blank';
        m.rel = 'noopener noreferrer';
        focusActionsEl.appendChild(m);
      }
    }

    if (focusListHeadingEl) {
      focusListHeadingEl.textContent =
        lang === 'ja'
          ? `つながるノード（${neighbours.length} 件）`
          : `Connected nodes (${neighbours.length})`;
    }

    if (focusListEl) {
      focusListEl.innerHTML = '';
      for (const nb of neighbours) {
        const li = document.createElement('li');
        li.className = 'jt-focus-item';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'jt-focus-item-btn';
        btn.addEventListener('click', () => selectNode(nb.id, true));

        const dot = document.createElement('span');
        dot.className = 'jt-focus-dot';
        dot.style.background = nodeFill(nb.el);
        btn.appendChild(dot);

        const labelSpan = document.createElement('span');
        labelSpan.textContent = shortLabel(nb.name, 30);
        btn.appendChild(labelSpan);

        if (nb.rel) {
          const relSpan = document.createElement('span');
          relSpan.className = 'jt-focus-rel';
          const rl = REL_LABELS[nb.rel];
          const text = rl ? rl[lang] : nb.rel;
          relSpan.textContent = nb.proposed ? `${text} (${lang === 'ja' ? '候補' : 'proposed'})` : text;
          btn.appendChild(relSpan);
        }

        li.appendChild(btn);
        focusListEl.appendChild(li);
      }
    }
  }

  function updateFocusUrl(el) {
    if (!window.history || typeof window.history.replaceState !== 'function') return;
    const url = new URL(window.location.href);
    if (!el) {
      url.searchParams.delete('focus');
    } else {
      const path = el.getAttribute('data-path');
      const id = el.getAttribute('data-i');
      if (path) url.searchParams.set('focus', path);
      else if (id !== null) url.searchParams.set('focus', id);
    }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  function findNodeByFocusParam(raw) {
    if (!raw) return null;
    const q = raw.trim().replace(/^\/+|\/+$/g, '');
    if (!q) return null;
    if (nodeById.has(q)) return nodeById.get(q);
    for (const el of nodeById.values()) {
      if (el.getAttribute('data-path') === q) return el;
    }
    return null;
  }

  function selectNode(id, centerOnMain = false, syncUrl = true) {
    const el = nodeById.get(id);
    if (!el) return;
    selectedId = id;
    highlightNode(el);
    renderFocusPanel(id);
    if (syncUrl) updateFocusUrl(el);
    if (centerOnMain) {
      const c = el.querySelector('circle');
      if (c) {
        const cx = Number(c.getAttribute('cx'));
        const cy = Number(c.getAttribute('cy'));
        fitPoints([{ cx, cy }]);
      }
    }
  }

  function clearSelection() {
    selectedId = null;
    clearHover();
    updateFocusUrl(null);
    if (focusGroupEl) focusGroupEl.textContent = '';
    if (focusTitleEl) focusTitleEl.textContent = lang === 'ja' ? 'ノードを選択してください' : 'Select a node';
    if (focusClearBtn) focusClearBtn.hidden = true;
    if (focusSvg) focusSvg.innerHTML = '';
    if (focusNoteEl) {
      focusNoteEl.textContent =
        lang === 'ja'
          ? '左のネットワーク図から節点をクリックすると、ここに 1 ホップの拡大図が表示されます。'
          : 'Click any node in the graph on the left to inspect its local network here.';
    }
    if (focusActionsEl) focusActionsEl.innerHTML = '';
    if (focusListHeadingEl) focusListHeadingEl.textContent = lang === 'ja' ? 'つながるノード' : 'Connected nodes';
    if (focusListEl) focusListEl.innerHTML = '';
  }

  if (focusClearBtn) {
    focusClearBtn.addEventListener('click', clearSelection);
  }

  const nodesGroup = svg.querySelector('.jt-graph-nodes');
  if (nodesGroup) {
    nodesGroup.addEventListener('click', (e) => {
      if (suppressClick || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (!target) return;
      const id = target.getAttribute('data-i');
      if (id === null) return;
      e.preventDefault();
      selectNode(id, false);
    });
    nodesGroup.addEventListener('pointerover', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (target) highlightNode(target);
    });
    nodesGroup.addEventListener('pointerout', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (!target) return;
      const next = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('a.n') : null;
      if (next !== target) {
        if (selectedId !== null && nodeById.has(selectedId)) {
          highlightNode(nodeById.get(selectedId));
        } else {
          clearHover();
        }
      }
    });
    nodesGroup.addEventListener('focusin', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (target) highlightNode(target);
    });
    nodesGroup.addEventListener('focusout', (e) => {
      const next = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('a.n') : null;
      if (!next) {
        if (selectedId !== null && nodeById.has(selectedId)) {
          highlightNode(nodeById.get(selectedId));
        } else {
          clearHover();
        }
      }
    });
  }

  // --- Passage search ---
  let matchedPassages = [];

  function runSearch(raw) {
    for (let i = 0; i < matchedPassages.length; i++) {
      matchedPassages[i].el.classList.remove('is-match');
    }
    matchedPassages = [];

    const query = raw.trim().toLowerCase();
    if (!query) {
      svg.classList.remove('has-search');
      if (searchClear) searchClear.hidden = true;
      if (searchStatus) searchStatus.textContent = '';
      return;
    }

    if (searchClear) searchClear.hidden = false;

    const isNumeric = /^\d+$/.test(query);
    let hits = [];

    if (isNumeric) {
      hits = passages.filter((p) => p.numLower === query);
      if (hits.length === 0) {
        hits = passages.filter((p) => p.numLower.includes(query) || p.labelLower.includes(query));
      }
    } else {
      const tokens = query.split(/\s+/).filter(Boolean);
      hits = passages.filter((p) =>
        tokens.every((tok) => p.numLower.includes(tok) || p.labelLower.includes(tok))
      );
    }

    matchedPassages = hits;
    svg.classList.add('has-search');
    for (let i = 0; i < hits.length; i++) {
      hits[i].el.classList.add('is-match');
    }

    if (searchStatus) {
      if (hits.length === 0) {
        searchStatus.textContent =
          lang === 'ja' ? '一致する箇所がありません。' : 'No matching passages.';
      } else {
        searchStatus.textContent =
          lang === 'ja'
            ? `${hits.length} 件の箇所が一致（Enter で拡大表示）`
            : `${hits.length} ${hits.length === 1 ? 'passage' : 'passages'} matched (press Enter to zoom)`;
      }
    }
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => runSearch(searchInput.value));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && matchedPassages.length > 0) {
        e.preventDefault();
        fitPoints(matchedPassages);
        selectNode(matchedPassages[0].id, false);
      } else if (e.key === 'Escape') {
        searchInput.value = '';
        runSearch('');
      }
    });
  }

  // Initial selection: honour ?focus=<path|nodeId>, otherwise showcase Kokin 406
  const focusParam = new URLSearchParams(window.location.search).get('focus');
  const paramEl = findNodeByFocusParam(focusParam);
  if (paramEl) {
    const pid = paramEl.getAttribute('data-i');
    if (pid !== null) selectNode(pid, true, false);
  } else {
    const defaultEl =
      svg.querySelector('.jt-graph-nodes a.n[data-path="kokin/poem/406"]') ||
      (passages.length > 0 ? passages[0].el : null);
    if (defaultEl) {
      const defId = defaultEl.getAttribute('data-i');
      if (defId !== null) selectNode(defId, false, false);
    } else {
      clearSelection();
    }
  }

  if (searchClear) {
    searchClear.addEventListener('click', () => {
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      runSearch('');
    });
  }

})();
