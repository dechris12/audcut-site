(function () {
  'use strict';
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var C = { bg: '#0a0e17', panel: '#111827', panel2: '#1a2236', line: '#263248', text: '#e5ecf6', dim: '#8a97ad', c1: '#22d3ee', c2: '#a78bfa', c3: '#f472b6', c4: '#34d399', c5: '#fbbf24', c6: '#60a5fa' };
  var TRACKS = [C.c1, C.c2, C.c3, C.c4];

  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  var envCache = {};
  function env(seed, n) { var k = seed + ':' + n; if (envCache[k]) return envCache[k]; var r = rng(seed * 7919 + 13), a = [], v = .5; for (var i = 0; i < n; i++) { v += (r() - .5) * .5; v = Math.max(.12, Math.min(1, v)); var beat = (i % 16 < 2) ? 1 : (i % 8 === 4 ? .85 : .6 + r() * .4); a.push(v * beat); } return envCache[k] = a; }
  function rr(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function txt(g, s, x, y, size, col, bold, align) { g.font = (bold ? '700 ' : '500 ') + size + 'px system-ui,Segoe UI,sans-serif'; g.fillStyle = col; g.textAlign = align || 'left'; g.fillText(s, x, y); }
  function mix(a, b, t) { var pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); function ch(s) { return Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); } return 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')'; }

  // ----------------------------------------------------------- STUDIO
  var CLIPS = [[0, .22, 0, 1, 'Vocal take'], [.26, .3, 0, 2, 'Chorus'], [.62, .3, 0, 3, 'Outro'], [0, .5, 1, 4, 'Beat loop'], [.5, .45, 1, 5, 'Beat loop'], [.08, .34, 2, 6, '808 bass'], [.46, .46, 2, 7, 'Bass drop'], [.18, .12, 3, 8, 'Riser'], [.58, .2, 3, 9, 'Impact']];
  function studio(g, w, h, t, phone) {
    g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
    var u = h / (phone ? 560 : 400), top = 30 * u, x0 = (phone ? 42 : 70) * u, rulerH = 20 * u, tools = 56 * u, vizH = 22 * u;
    // top bar
    g.fillStyle = C.panel; g.fillRect(0, 0, w, top);
    txt(g, 'Midnight Mix', 12 * u, top * .66, 13 * u, C.text, true);
    var bx = w - 10 * u; ['#', '#', '#'].forEach(function (_, i) { rr(g, bx - (i + 1) * 24 * u, top * .22, 20 * u, top * .56, 5 * u); g.fillStyle = i === 0 ? C.c1 : C.panel2; g.fill(); });
    // visualizer strip
    var vy = top; g.fillStyle = C.panel; g.fillRect(0, vy, w, vizH);
    var bars = phone ? 26 : 48; for (var i = 0; i < bars; i++) { var v = .25 + .75 * Math.abs(Math.sin(t * 2.1 + i * .55) * Math.sin(t * .7 + i * .21)); var bh = v * (vizH - 6 * u); g.fillStyle = mix(C.c1, C.c2, i / bars); g.fillRect(8 * u + i * ((w * .72 - 8 * u) / bars), vy + vizH - 3 * u - bh, ((w * .72 - 8 * u) / bars) - 2 * u, bh); }
    g.fillStyle = C.line; rr(g, w * .78, vy + 5 * u, w * .2, 5 * u, 2 * u); g.fill(); g.fillStyle = C.c4; rr(g, w * .78, vy + 5 * u, w * .2 * (.55 + .35 * Math.sin(t * 3)), 5 * u, 2 * u); g.fill();
    g.fillStyle = C.line; rr(g, w * .78, vy + 13 * u, w * .2, 5 * u, 2 * u); g.fill(); g.fillStyle = C.c4; rr(g, w * .78, vy + 13 * u, w * .2 * (.5 + .35 * Math.sin(t * 3.4 + 1)), 5 * u, 2 * u); g.fill();
    // ruler
    var ry = top + vizH, ay = ry + rulerH, areaH = h - tools - ay, laneH = areaH / 4, tw = w - x0;
    g.fillStyle = C.panel2; g.fillRect(0, ry, w, rulerH); g.fillStyle = C.dim; g.font = '500 ' + 9 * u + 'px system-ui'; g.textAlign = 'left';
    for (var s = 0; s <= 8; s++) { var xx = x0 + tw * s / 8; g.fillRect(xx, ry + 8 * u, 1, rulerH - 8 * u); g.fillText('0:' + (s * 4 < 10 ? '0' : '') + s * 4, xx + 3 * u, ry + 8 * u); }
    // lanes
    for (var l = 0; l < 4; l++) { var ly = ay + l * laneH; g.fillStyle = l % 2 ? '#0f1524' : C.panel; g.fillRect(0, ly, w, laneH); g.fillStyle = C.panel2; g.fillRect(0, ly, x0, laneH); g.fillStyle = TRACKS[l]; g.fillRect(0, ly, 3 * u, laneH); txt(g, ['Vocals', 'Beats', 'Bass', 'FX'][l], 8 * u, ly + 14 * u, 9.5 * u, C.text, true); [['M', l === 2 ? C.c5 : null], ['S', null]].forEach(function (b, k) { rr(g, 8 * u + k * 17 * u, ly + laneH - 17 * u, 14 * u, 13 * u, 3 * u); g.fillStyle = b[1] || '#0f1524'; g.fill(); txt(g, b[0], 11 * u + k * 17 * u, ly + laneH - 7 * u, 8 * u, b[1] ? C.bg : C.dim, true); }); }
    // beat grid
    g.fillStyle = 'rgba(160,180,220,.1)'; for (var q = 0; q <= 32; q++) { g.fillRect(x0 + tw * q / 32, ay, 1, areaH); }
    // clips
    CLIPS.forEach(function (c, ci) {
      var lx = x0 + tw * c[0], cw = tw * c[1], ly2 = ay + c[2] * laneH + 3 * u, ch = laneH - 6 * u, col = TRACKS[c[2]], sel = ci === 1;
      rr(g, lx, ly2, cw, ch, 6 * u); g.fillStyle = mix(col, C.bg, .74); g.fill();
      g.save(); rr(g, lx, ly2, cw, ch, 6 * u); g.clip();
      var n = Math.max(8, Math.floor(cw / (2 * u))), e = env(c[3], n); g.strokeStyle = mix(col, '#ffffff', .35); g.lineWidth = 1.2 * u; g.beginPath();
      for (var k = 0; k < n; k++) { var a = e[k] * (ch * .4) * (.85 + .15 * Math.sin(t * 3 + k * .3)), xx2 = lx + k * (cw / n); g.moveTo(xx2, ly2 + ch / 2 + 2 * u - a); g.lineTo(xx2, ly2 + ch / 2 + 2 * u + a); } g.stroke();
      txt(g, c[4], lx + 5 * u, ly2 + 11 * u, 8.5 * u, '#fff', true); g.restore();
      if (sel) { g.strokeStyle = '#fff'; g.lineWidth = 1.6 * u; rr(g, lx, ly2, cw, ch, 6 * u); g.stroke(); g.fillStyle = C.c1; g.beginPath(); g.arc(lx + 10 * u, ly2 + 8 * u, 4 * u, 0, 6.3); g.fill(); g.beginPath(); g.arc(lx + cw - 10 * u, ly2 + 8 * u, 4 * u, 0, 6.3); g.fill(); }
    });
    // loop region + playhead
    var ph = ((REDUCED ? .4 : (t * .055)) % 1), px = x0 + tw * ph;
    g.fillStyle = 'rgba(34,211,238,.09)'; g.fillRect(x0 + tw * .26, ay, tw * .3, areaH);
    g.fillStyle = '#fff'; g.fillRect(px - 1, ry, 2 * u, h - tools - ry); g.beginPath(); g.moveTo(px - 5 * u, ry); g.lineTo(px + 5 * u, ry); g.lineTo(px, ry + 8 * u); g.fill();
    // transport + tools
    var ty = h - tools; g.fillStyle = C.panel; g.fillRect(0, ty, w, tools);
    g.beginPath(); g.arc(w / 2, ty + 18 * u, 13 * u, 0, 6.3); g.fillStyle = C.c1; g.fill(); g.fillStyle = C.bg; g.beginPath(); g.moveTo(w / 2 - 4 * u, ty + 11 * u); g.lineTo(w / 2 - 4 * u, ty + 25 * u); g.lineTo(w / 2 + 8 * u, ty + 18 * u); g.fill();
    txt(g, '0:' + ('0' + Math.floor(ph * 32)).slice(-2) + '.' + ('0' + Math.floor((ph * 3200) % 100)).slice(-2), 12 * u, ty + 23 * u, 15 * u, C.text, true);
    var names = phone ? ['Add', 'Split', 'Del', 'FX', 'Snap'] : ['Add audio', 'Split', 'Delete', 'Duplicate', 'Effects', 'Reverse', 'Freeze', 'Snap'], bw = (w - 16 * u) / names.length;
    names.forEach(function (n, i) { rr(g, 8 * u + i * bw + 2 * u, ty + 33 * u, bw - 4 * u, 18 * u, 5 * u); g.fillStyle = i === 4 || (phone && i === 3) ? mix(C.c2, C.bg, .6) : C.panel2; g.fill(); txt(g, n, 8 * u + i * bw + bw / 2, ty + 45 * u, 8 * u, C.dim, true, 'center'); });
  }

  // ----------------------------------------------------------- MIXER
  function mixer(g, w, h, t, phone) {
    g.fillStyle = C.bg; g.fillRect(0, 0, w, h); var u = h / (phone ? 560 : 400);
    txt(g, 'Mixer', 14 * u, 26 * u, 18 * u, C.text, true); txt(g, 'Volume, pan, mute and solo for every track', 14 * u, 42 * u, 9.5 * u, C.dim);
    var names = ['Vocals', 'Beats', 'Bass', 'FX', 'Master'], n = phone ? 4 : 5, cw = (w - 28 * u) / n, i;
    for (i = 0; i < n; i++) {
      var x = 14 * u + i * cw, y = 56 * u, ch = h - y - 14 * u, col = i === 4 ? C.c5 : TRACKS[i];
      rr(g, x + 3 * u, y, cw - 6 * u, ch, 12 * u); g.fillStyle = C.panel; g.fill(); g.strokeStyle = C.line; g.lineWidth = 1; g.stroke();
      txt(g, names[i], x + cw / 2, y + 18 * u, 10.5 * u, C.text, true, 'center'); g.fillStyle = col; g.fillRect(x + cw / 2 - 14 * u, y + 24 * u, 28 * u, 2.5 * u);
      var fy = y + 40 * u, fh = ch - 100 * u; rr(g, x + cw / 2 - 2.5 * u, fy, 5 * u, fh, 3 * u); g.fillStyle = C.line; g.fill();
      var kn = .35 + .3 * (.5 + .5 * Math.sin(t * .8 + i * 1.7)); rr(g, x + cw / 2 - 2.5 * u, fy + fh * (1 - kn), 5 * u, fh * kn, 3 * u); g.fillStyle = mix(col, C.bg, .3); g.fill();
      rr(g, x + cw / 2 - 11 * u, fy + fh * (1 - kn) - 6 * u, 22 * u, 12 * u, 4 * u); g.fillStyle = '#e9f2ff'; g.fill();
      for (var s = 0; s < 14; s++) { var lv = Math.max(0, Math.abs(Math.sin(t * 3 + i * 2 + s * .12)) * Math.abs(Math.sin(t * 1.3 + i)) * 14 - 0.2), on = s < lv; g.fillStyle = on ? (s > 11 ? C.bad || '#f87171' : s > 8 ? C.c5 : C.c4) : '#182036'; g.fillRect(x + cw - 18 * u, fy + fh - (s + 1) * (fh / 14) + 1, 6 * u, fh / 14 - 2); }
      [['M', i === 2], ['S', i === 0]].forEach(function (b, k) { rr(g, x + cw / 2 - 24 * u + k * 26 * u, y + ch - 36 * u, 22 * u, 20 * u, 6 * u); g.fillStyle = b[1] ? (k ? C.c4 : C.c5) : C.panel2; g.fill(); txt(g, b[0], x + cw / 2 - 13 * u + k * 26 * u, y + ch - 22 * u, 10 * u, b[1] ? C.bg : C.dim, true, 'center'); });
    }
  }

  // ----------------------------------------------------------- BEAT MAKER
  var PAT = ['x...x...x...x...', '....x.......x...', '....x.......x.x.', 'x.x.x.x.x.x.x.x.', '..............x.', '', '', 'x.....x.....x...'];
  function beats(g, w, h, t, phone) {
    g.fillStyle = C.bg; g.fillRect(0, 0, w, h); var u = h / (phone ? 560 : 400);
    txt(g, 'Beat Maker', 14 * u, 26 * u, 18 * u, C.text, true); txt(g, '120 BPM  |  swing 20%  |  1 bar', 14 * u, 42 * u, 9.5 * u, C.dim);
    var names = ['Kick', 'Snare', 'Clap', 'Hat', 'Open', 'Tom', 'Bell', '808'], lab = 44 * u, cols = 16, cw = (w - lab - 14 * u) / cols, gh = Math.min(26 * u, (h - 130 * u) / 8), y0 = 58 * u, step = REDUCED ? 3 : Math.floor(t * 8) % 16;
    names.forEach(function (n, r) { var y = y0 + r * (gh + 4 * u); txt(g, n, 14 * u, y + gh * .68, 9 * u, C.dim, true);
      for (var s = 0; s < cols; s++) { var on = PAT[r][s] === 'x', x = lab + s * cw; rr(g, x + 1.5 * u, y, cw - 3 * u, gh, 4 * u); g.fillStyle = on ? mix(C.c1, C.c2, r / 7) : (Math.floor(s / 4) % 2 ? '#141c30' : C.panel2); g.fill(); if (s === step) { g.fillStyle = 'rgba(255,255,255,' + (on ? .45 : .14) + ')'; rr(g, x + 1.5 * u, y, cw - 3 * u, gh, 4 * u); g.fill(); } } });
    var by = y0 + 8 * (gh + 4 * u) + 8 * u; ['Four on floor', 'Hip hop', 'Trap', 'Random'].forEach(function (c, i) { var cw2 = (w - 28 * u) / 4; rr(g, 14 * u + i * cw2 + 2 * u, by, cw2 - 4 * u, 20 * u, 10 * u); g.fillStyle = i === 2 ? mix(C.c2, C.bg, .55) : C.panel2; g.fill(); txt(g, c, 14 * u + i * cw2 + cw2 / 2, by + 13.5 * u, 8.5 * u, C.text, true, 'center'); });
    rr(g, 14 * u, by + 30 * u, w - 28 * u, 26 * u, 10 * u); g.fillStyle = C.c1; g.fill(); txt(g, 'Add to timeline (looped)', w / 2, by + 47 * u, 11 * u, C.bg, true, 'center');
  }

  // ----------------------------------------------------------- EFFECTS
  function fx(g, w, h, t, phone) {
    g.fillStyle = C.bg; g.fillRect(0, 0, w, h); var u = h / (phone ? 560 : 400);
    txt(g, 'Effects: Chorus', 14 * u, 26 * u, 16 * u, C.text, true);
    var chips = ['Clean', 'Bass boost', 'Nightcore', 'Slowed + reverb', 'Telephone', '8D audio', 'Lo-fi'], cx = 14 * u, cy = 40 * u;
    chips.forEach(function (c, i) { g.font = '700 ' + 9 * u + 'px system-ui'; var cw = g.measureText(c).width + 16 * u; if (cx + cw > w - 8 * u) { cx = 14 * u; cy += 22 * u; } rr(g, cx, cy, cw, 18 * u, 9 * u); g.fillStyle = i === 3 ? C.c1 : C.panel2; g.fill(); txt(g, c, cx + cw / 2, cy + 12.5 * u, 9 * u, i === 3 ? C.bg : C.text, true, 'center'); cx += cw + 6 * u; });
    var sl = [['Speed (keeps pitch)', .5, '1.00x', C.c1], ['Pitch', .62, '+2.0 st', C.c2], ['Bass', .7, '+6.0 dB', C.c3], ['Reverb mix', .45, '0.45', C.c4], ['Echo mix', .3, '0.30', C.c5], ['Stereo width', .68, '1.35', C.c6]];
    var y = cy + 34 * u, gap = Math.min(40 * u, (h - y - 10 * u) / sl.length);
    sl.forEach(function (s, i) { var v = s[1] + (REDUCED ? 0 : .22 * Math.sin(t * (.6 + i * .17) + i)), yy = y + i * gap; txt(g, s[0], 14 * u, yy + 2 * u, 10 * u, C.text); txt(g, s[2], w - 14 * u, yy + 2 * u, 10 * u, s[3], true, 'right');
      rr(g, 14 * u, yy + 12 * u, w - 28 * u, 5 * u, 3 * u); g.fillStyle = C.line; g.fill(); rr(g, 14 * u, yy + 12 * u, (w - 28 * u) * v, 5 * u, 3 * u); g.fillStyle = s[3]; g.fill(); g.beginPath(); g.arc(14 * u + (w - 28 * u) * v, yy + 14.5 * u, 6 * u, 0, 6.3); g.fillStyle = '#fff'; g.fill(); });
  }

  // ----------------------------------------------------------- DOCTOR
  function doctor(g, w, h, t, phone) {
    g.fillStyle = C.bg; g.fillRect(0, 0, w, h); var u = h / (phone ? 560 : 400);
    txt(g, 'Doctor', 14 * u, 26 * u, 18 * u, C.text, true); txt(g, 'Checks everything that can stop AudCut working', 14 * u, 42 * u, 9.5 * u, C.dim);
    var rows = [['Microphone permission', 'Granted. Recording works.', 2], ['Music and audio access', 'Granted. Device music can be browsed.', 2], ['Media volume', 'Volume is 0, you will hear nothing.', 0, 'Raise'], ['Free storage', '5,214 MB free.', 2], ['AAC (M4A) export', 'Encoder available.', 2], ['Install updates', 'Allow unknown apps so updates can install.', 1, 'Open'], ['Library files', 'All 18 items are intact.', 2]];
    var y = 54 * u, rh = Math.min(48 * u, (h - y - 8 * u) / rows.length), fixed = REDUCED ? 0 : (Math.floor(t / 2.2) % 3);
    rows.forEach(function (r, i) { var yy = y + i * rh, lvl = r[2]; if (i === 2 && fixed >= 1) lvl = 2; if (i === 5 && fixed >= 2) lvl = 2; var col = lvl === 2 ? C.c4 : lvl === 1 ? C.c5 : '#f87171';
      rr(g, 12 * u, yy, w - 24 * u, rh - 6 * u, 10 * u); g.fillStyle = C.panel; g.fill(); g.strokeStyle = C.line; g.stroke();
      g.beginPath(); g.arc(28 * u, yy + (rh - 6 * u) / 2, 7 * u, 0, 6.3); g.fillStyle = col; g.fill();
      if (lvl === 2) { g.strokeStyle = C.bg; g.lineWidth = 1.8 * u; g.beginPath(); g.moveTo(24.5 * u, yy + (rh - 6 * u) / 2); g.lineTo(27 * u, yy + (rh - 6 * u) / 2 + 3 * u); g.lineTo(32 * u, yy + (rh - 6 * u) / 2 - 3 * u); g.stroke(); }
      txt(g, r[0], 44 * u, yy + 17 * u, 10.5 * u, C.text, true); var d = (i === 2 && fixed >= 1) ? 'Volume 8 of 15.' : (i === 5 && fixed >= 2) ? 'This app may install its own updates.' : r[1]; txt(g, d, 44 * u, yy + 30 * u, 8.5 * u, C.dim);
      if (lvl < 2 && r[3]) { rr(g, w - 58 * u, yy + 8 * u, 40 * u, 20 * u, 7 * u); g.fillStyle = C.panel2; g.fill(); txt(g, r[3], w - 38 * u, yy + 21.5 * u, 9 * u, C.text, true, 'center'); } });
  }

  var PAINT = { studio: studio, mixer: mixer, beats: beats, fx: fx, doctor: doctor };

  // ----------------------------------------------------------- mounting
  function mount(el) {
    var kind = el.getAttribute('data-mock'), phone = el.hasAttribute('data-phone'), paint = PAINT[kind]; if (!paint) return;
    var cv = document.createElement('canvas'); el.innerHTML = ''; el.appendChild(cv); var g = cv.getContext('2d'), vis = true, t0 = performance.now(), dpr = Math.min(window.devicePixelRatio || 1, 2), w = 0, h = 0;
    function size() { var r = el.getBoundingClientRect(); w = Math.max(100, r.width); h = Math.max(100, r.height); cv.width = w * dpr; cv.height = h * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); draw(performance.now()); }
    function draw(now) { try { paint(g, w, h, REDUCED ? 3 : (now - t0) / 1000 + 1.2, phone); } catch (e) { } }
    if (window.ResizeObserver) new ResizeObserver(size).observe(el); else window.addEventListener('resize', size);
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; if (vis) loop(); }).observe(el);
    var running = false; function loop() { if (running || REDUCED) return; running = true; (function f(now) { if (!vis || document.hidden) { running = false; return; } draw(now); requestAnimationFrame(f); })(performance.now()); }
    size(); loop();
    document.addEventListener('visibilitychange', function () { if (!document.hidden && vis) loop(); });
  }
  Array.prototype.forEach.call(document.querySelectorAll('[data-mock]'), mount);

  // ----------------------------------------------------------- tabbed showcase (screens page)
  var tabs = document.querySelectorAll('.tab[data-show]');
  if (tabs.length) {
    var INFO = {
      studio: ['Studio', 'Drag clips, trim edges, drag fades, snap to the beat grid. Split, ripple delete, freeze a moment, reverse, loop by dragging past the end. Pinch or Ctrl+wheel to zoom.'],
      mixer: ['Mixer', 'Faders, pan, mute and solo for every track, plus a master with a limiter. Auto-duck lowers music under a voice track automatically.'],
      beats: ['Beat Maker', 'Tap a 16-step grid with 8 built-in drum sounds, set tempo and swing, then drop the loop straight onto the timeline.'],
      fx: ['Effects', 'Speed without changing pitch, pitch shift, EQ, reverb, echo, compressor, noise reduction and 20 one-tap presets like Nightcore and Slowed + Reverb.'],
      doctor: ['Doctor', 'One tab that checks permissions, volume, storage, codecs and updates, and fixes problems with a tap.']
    };
    var desk = document.getElementById('stage-desk'), ph = document.getElementById('stage-phone'), cap = document.getElementById('stage-cap');
    function show(k) {
      Array.prototype.forEach.call(tabs, function (b) { b.classList.toggle('on', b.getAttribute('data-show') === k); });
      desk.setAttribute('data-mock', k); ph.setAttribute('data-mock', k); mount(desk); mount(ph);
      cap.innerHTML = '<h3>' + INFO[k][0] + '</h3><p>' + INFO[k][1] + '</p>'; cap.classList.remove('fade-swap'); void cap.offsetWidth; cap.classList.add('fade-swap');
      desk.parentNode.classList.remove('fade-swap'); void desk.offsetWidth; desk.parentNode.classList.add('fade-swap');
    }
    Array.prototype.forEach.call(tabs, function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-show')); }); });
    var order = ['studio', 'mixer', 'beats', 'fx', 'doctor'], idx = 0, auto = setInterval(function () { idx = (idx + 1) % order.length; show(order[idx]); }, 7000);
    Array.prototype.forEach.call(tabs, function (b) { b.addEventListener('click', function () { clearInterval(auto); }); });
    show('studio');
  }
})();
