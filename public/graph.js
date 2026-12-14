/**
 * Interactive pan/zoom, passage search, and neighbour highlighting
 * for /graph and /graph.ja. Vanilla JS, no external dependencies.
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

  const nodesGroup = svg.querySelector('.jt-graph-nodes');
  if (nodesGroup) {
    nodesGroup.addEventListener('pointerover', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (target) highlightNode(target);
    });
    nodesGroup.addEventListener('pointerout', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (!target) return;
      const next = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('a.n') : null;
      if (next !== target) clearHover();
    });
    nodesGroup.addEventListener('focusin', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('a.n') : null;
      if (target) highlightNode(target);
    });
    nodesGroup.addEventListener('focusout', (e) => {
      const next = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('a.n') : null;
      if (!next) clearHover();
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
      } else if (e.key === 'Escape') {
        searchInput.value = '';
        runSearch('');
      }
    });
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
