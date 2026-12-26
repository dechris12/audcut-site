(function () {
  'use strict';
  var OWNER = 'dechris12', REPO = 'audcut-site';
  var STORE = 'https://www.havenovax.name.ng/store';
  var DEMO = OWNER.indexOf('__') === 0;           // placeholders not filled yet (local preview)
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  // ------------------------------------------------------------ navigation
  var nav = $('.nav');
  function onScroll() { if (nav) nav.classList.toggle('solid', window.scrollY > 24); }
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  var burger = $('.burger'), links = $('.links');
  if (burger) burger.addEventListener('click', function () { links.classList.toggle('open'); });
  var here = (location.pathname.split('/').pop() || 'index').replace('.html', '') || 'index';
  $$('.links a').forEach(function (a) { var h = (a.getAttribute('href') || '').replace('.html', '').replace('./', ''); if (h === here || (here === 'index' && (h === '' || h === 'index'))) a.classList.add('on'); });

  // page transition (fade out, then navigate)
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a'); if (!a || e.defaultPrevented) return;
    var h = a.getAttribute('href') || '';
    if (a.target === '_blank' || a.hasAttribute('data-dl') || a.hasAttribute('download') || /^(#|mailto:|tel:|https?:|\/\/)/.test(h) || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (h.indexOf('app/') === 0) return;
    e.preventDefault(); document.body.classList.add('leaving');
    setTimeout(function () { location.href = h; }, REDUCED ? 0 : 230);
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) document.body.classList.remove('leaving'); });

  // ------------------------------------------------------------ reveal + counters + tilt
  var io = window.IntersectionObserver ? new IntersectionObserver(function (es) {
    es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
  }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }) : null;
  $$('.reveal').forEach(function (el, i) { if (!el.style.getPropertyValue('--d')) el.style.setProperty('--d', ((i % 6) * 0.07) + 's'); if (io) io.observe(el); else el.classList.add('in'); });

  function animateNumber(el, to, dur) {
    var from = parseFloat(el.getAttribute('data-cur') || '0') || 0; el.setAttribute('data-cur', to);
    if (REDUCED || from === to) { el.textContent = fmt(to); return; }
    var t0 = performance.now(); dur = dur || 1400;
    (function step(t) { var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 4); el.textContent = fmt(Math.round(from + (to - from) * e)); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  $$('[data-count]').forEach(function (el) {
    var to = parseInt(el.getAttribute('data-count'), 10) || 0;
    var go = function () { animateNumber(el, to, 1200); };
    if (io && window.IntersectionObserver) { var o = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { go(); o.disconnect(); } }); o.observe(el); } else go();
  });

  $$('.card, .dl, .step').forEach(function (c) {
    c.addEventListener('pointermove', function (e) { var r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px'); });
  });
  if (!REDUCED && matchMedia('(hover:hover)').matches) {
    $$('.tilt').forEach(function (c) {
      c.addEventListener('pointermove', function (e) { var r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; c.style.transform = 'perspective(900px) rotateX(' + (-y * 7) + 'deg) rotateY(' + (x * 9) + 'deg) translateZ(0)'; });
      c.addEventListener('pointerleave', function () { c.style.transform = ''; });
    });
    var glow = $('#glow');
    if (glow) { window.addEventListener('pointermove', function (e) { glow.style.opacity = 1; glow.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; }, { passive: true }); }
  }
  var yr = $('#year'); if (yr) yr.textContent = new Date().getFullYear();

  // ------------------------------------------------------------ animated background (sound waves + particles)
  (function bg() {
    var c = $('#bg'); if (!c || REDUCED) return;
    var g = c.getContext('2d'), W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), mx = .5, my = .5, parts = [], visible = true;
    function size() { W = innerWidth; H = innerHeight; c.width = W * dpr; c.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); var n = Math.round(Math.min(90, W * H / 18000)); parts = []; for (var i = 0; i < n; i++) parts.push({ x: Math.random() * W, y: Math.random() * H, v: .1 + Math.random() * .35, r: .6 + Math.random() * 1.6, p: Math.random() * 6.28 }); }
    size(); window.addEventListener('resize', size);
    window.addEventListener('pointermove', function (e) { mx = e.clientX / W; my = e.clientY / H; }, { passive: true });
    document.addEventListener('visibilitychange', function () { visible = !document.hidden; if (visible) requestAnimationFrame(frame); });
    var cols = ['34,211,238', '167,139,250', '244,114,182'];
    function frame(ts) {
      if (!visible) return; var t = ts / 1000; g.clearRect(0, 0, W, H);
      for (var k = 0; k < 3; k++) {
        g.beginPath();
        var base = H * (.72 + k * .07), amp = 26 + k * 12 + (my < .5 ? (1 - my) * 20 : 0);
        for (var x = 0; x <= W; x += 8) {
          var env = Math.sin(x / W * Math.PI);
          var y = base + Math.sin(x * .008 + t * (.9 + k * .35) + k * 2) * amp * env + Math.sin(x * .021 - t * 1.4) * amp * .35 * env * (0.4 + mx);
          if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.strokeStyle = 'rgba(' + cols[k] + ',' + (.22 - k * .05) + ')'; g.lineWidth = 1.6; g.stroke();
      }
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i]; p.y -= p.v; p.x += Math.sin(t * .6 + p.p) * .2 + (mx - .5) * .25; if (p.y < -5) { p.y = H + 5; p.x = Math.random() * W; }
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fillStyle = 'rgba(' + cols[i % 3] + ',' + (.25 + .35 * Math.abs(Math.sin(t + p.p))) + ')'; g.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  // ------------------------------------------------------------ live release stats
  var CACHE_KEY = 'audcut.stats.v1', stats = null;
  function summarize(rel) {
    var out = { ok: true, total: 0, version: '', date: '', android: { count: 0 }, windows: { count: 0 } }; if (!Array.isArray(rel)) return { ok: false };
    rel.forEach(function (r) {
      if (r.draft) return;
      if (!out.version) { out.version = r.tag_name; out.date = r.published_at || r.created_at || ''; }
      (r.assets || []).forEach(function (a) {
        var n = a.download_count || 0; out.total += n;
        var slot = a.name === 'AudCut.apk' ? out.android : a.name === 'AudCut-Setup.exe' ? out.windows : null;
        if (slot) { slot.count += n; if (!slot.url) { slot.url = a.browser_download_url; slot.size = a.size; slot.version = r.tag_name; slot.date = r.published_at || ''; slot.exists = true; } }
      });
    });
    out.updated = new Date().toISOString(); return out;
  }
  function getJson(url, ms) { var ctl = window.AbortController ? new AbortController() : null; var t = ctl ? setTimeout(function () { ctl.abort(); }, ms || 8000) : 0; return fetch(url, { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined }).then(function (r) { clearTimeout(t); if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function loadStats() {
    if (DEMO) { return Promise.resolve({ ok: false, demo: true }); }
    try { var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c && Date.now() - c.t < 10 * 60 * 1000 && c.d && c.d.ok) return Promise.resolve(c.d); } catch (e) { }
    return getJson('api/stats').then(function (d) { if (!d || !d.ok) throw new Error('api'); return d; })
      .catch(function () { return getJson('https://api.github.com/repos/' + OWNER + '/' + REPO + '/releases?per_page=100').then(summarize); })
      .then(function (d) { if (d && d.ok) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (e) { } } return d; })
      .catch(function () { try { var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c && c.d) return c.d; } catch (e) { } return { ok: false }; });
  }
  function mb(n) { return n ? (n / 1048576).toFixed(1) + ' MB' : '-'; }
  function when(s) { if (!s) return '-'; try { return new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return '-'; } }
  function paint(d) {
    stats = d || { ok: false };
    var a = stats.android || {}, w = stats.windows || {};
    function set(sel, val, num) { $$(sel).forEach(function (el) { if (num) animateNumber(el, val, 1500); else el.textContent = val; }); }
    set('[data-stat="total"]', stats.total || 0, true); set('[data-stat="android"]', a.count || 0, true); set('[data-stat="windows"]', w.count || 0, true);
    set('[data-stat="version"]', stats.version || (DEMO ? 'preview' : 'soon'));
    set('[data-size="android"]', mb(a.size)); set('[data-size="windows"]', mb(w.size));
    set('[data-date="android"]', when(a.date)); set('[data-date="windows"]', when(w.date));
    set('[data-ver="android"]', a.version || '-'); set('[data-ver="windows"]', w.version || '-');
    $$('[data-avail]').forEach(function (el) {
      var k = el.getAttribute('data-avail'), ok = k === 'web' ? true : !!(stats[k] && stats[k].exists);
      if (DEMO) ok = true;
      el.classList.toggle('off', !ok && !el.classList.contains('btn')); if (el.classList.contains('btn')) el.classList.toggle('off', !ok);
      if (el.classList.contains('badge')) el.textContent = ok ? (k === 'web' ? 'Always up to date' : 'Ready to download') : 'Not published yet';
    });
  }
  loadStats().then(paint);

  // ------------------------------------------------------------ download popup
  var FILES = {
    android: { name: 'AudCut.apk', url: 'get/android', title: 'AudCut for Android', steps: ['Open the downloaded <b>AudCut.apk</b> (swipe down for notifications, or open Downloads).', 'If Android asks, allow <b>Install unknown apps</b> for your browser or files app. One time only.', 'Open AudCut and allow the permissions it asks for. It then updates itself.'] },
    windows: { name: 'AudCut-Setup.exe', url: 'get/windows', title: 'AudCut for Windows', steps: ['Run the downloaded <b>AudCut-Setup.exe</b>.', 'If Windows says <b>Windows protected your PC</b>, click <b>More info</b> then <b>Run anyway</b>. The app is new and not yet widely downloaded.', 'Open AudCut from the Start menu or desktop shortcut. Double-click any .audcut file to open it.'] },
    web: { name: 'AudCut in your browser', url: 'app/', title: 'AudCut Web App', steps: ['AudCut opens in a new tab and works right away.', 'Use the browser menu and choose <b>Install app</b> to add it like a normal program.', 'Your projects stay in this browser on this device.'] }
  };
  var modal = $('#dlmodal');
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function directUrl(kind) { var s = stats && stats[kind]; if (s && s.url) return s.url; if (kind === 'web') return 'app/'; return DEMO ? '#' : 'https://github.com/' + OWNER + '/' + REPO + '/releases/latest/download/' + FILES[kind].name; }
  function startDownload(kind) {
    var f = FILES[kind]; if (!f || !modal) return;
    var info = stats && stats[kind] && stats[kind].exists ? (mb(stats[kind].size) + ' - ' + stats[kind].version) : '';
    if (kind !== 'web' && stats && stats.ok && !(stats[kind] && stats[kind].exists)) { toastMsg(f.title + ' is not published yet. Check back soon.'); return; }
    $('.dlbox h3', modal).textContent = kind === 'web' ? 'Opening AudCut...' : 'Your download is starting';
    $('.dlbox .file', modal).innerHTML = '<b>' + esc(f.title) + '</b>' + (info ? ' &middot; ' + esc(info) : '') + (kind !== 'web' ? '<br>' + esc(f.name) : '');
    $('.dlbox ol', modal).innerHTML = f.steps.map(function (s) { return '<li>' + s + '</li>'; }).join('');
    var u = directUrl(kind);
    $('.dlbox .retry', modal).innerHTML = kind === 'web' ? 'Nothing happened? <a href="app/" target="_blank" rel="noopener">Open the web app</a>.' : 'Download did not start? <a href="' + esc(u) + '">Click here</a>.';
    modal.hidden = false; requestAnimationFrame(function () { requestAnimationFrame(function () { modal.classList.add('show'); }); });
    // optimistic counter bump
    if (kind !== 'web') { $$('[data-stat="' + kind + '"],[data-stat="total"]').forEach(function (el) { var cur = parseInt(el.getAttribute('data-cur') || '0', 10) || 0; el.setAttribute('data-cur', cur + 1); el.textContent = fmt(cur + 1); }); }
    // trigger the file (never leaves the page)
    setTimeout(function () {
      if (DEMO && kind !== 'web') return;
      if (kind === 'web') { window.open('app/', '_blank', 'noopener'); return; }
      var a = document.createElement('a'); a.href = u; a.rel = 'noopener'; a.style.display = 'none'; a.setAttribute('download', f.name); document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); }, 1000);
    }, 650);
  }
  function closeModal() { if (!modal) return; modal.classList.remove('show'); setTimeout(function () { modal.hidden = true; }, 380); }
  if (modal) {
    modal.addEventListener('click', function (e) { if (e.target === modal || (e.target.closest && e.target.closest('.dlclose'))) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-dl]'); if (!a) return;
    e.preventDefault(); startDownload(a.getAttribute('data-dl'));
  });
  function toastMsg(m) { var t = document.createElement('div'); t.textContent = m; t.style.cssText = 'position:fixed;left:50%;bottom:30px;transform:translateX(-50%);background:#16203a;border:1px solid rgba(255,255,255,.14);padding:12px 20px;border-radius:14px;z-index:200;font-weight:600'; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200); }
  window.AudCutSite = { startDownload: startDownload, summarize: summarize, STORE: STORE };
})();
