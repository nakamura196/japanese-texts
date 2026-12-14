/* Theme toggle (auto / light / dark) for japanese-texts. */
(function () {
  var K = 'jt-theme', O = ['auto', 'light', 'dark'], r = document.documentElement;
  function read() {
    try { var v = localStorage.getItem(K); return v === 'light' || v === 'dark' ? v : 'auto'; }
    catch (e) { return 'auto'; }
  }
  function apply(m) {
    r.classList.remove('light', 'dark');
    if (m === 'light' || m === 'dark') r.classList.add(m);
  }
  function save(m) {
    try { if (m === 'auto') localStorage.removeItem(K); else localStorage.setItem(K, m); }
    catch (e) {}
  }
  var m = read();
  apply(m);
  var L = {
    ja: {
      auto: ['自動', '配色: 自動（OS設定）。クリックでライトに切替'],
      light: ['ライト', '配色: ライト。クリックでダークに切替'],
      dark: ['ダーク', '配色: ダーク。クリックで自動に切替'],
    },
    en: {
      auto: ['Auto', 'Theme: Auto (OS setting). Click for light'],
      light: ['Light', 'Theme: Light. Click for dark'],
      dark: ['Dark', 'Theme: Dark. Click for auto'],
    },
  };
  function sync(b) {
    var i = L[r.lang === 'ja' ? 'ja' : 'en'][m];
    b.textContent = i[0];
    b.setAttribute('aria-label', i[1]);
    b.setAttribute('data-theme-state', m);
  }
  function init() {
    var b = document.querySelector('[data-theme-toggle]');
    if (!b) return;
    b.hidden = false;
    sync(b);
    b.addEventListener('click', function () {
      m = O[(O.indexOf(m) + 1) % 3];
      apply(m); save(m); sync(b);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
