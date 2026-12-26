'use strict';
/* AudCut PC edition: UI layer. Depends on engine.js and app.js. */
let tlView = null;
let inspTab = 'clip';
const openSecs = new Set(['Level', 'Time and pitch']);
const pref = { get: (k, d) => { const v = localStorage.getItem('wf.' + k); return v === null ? d : JSON.parse(v); }, set: (k, v) => localStorage.setItem('wf.' + k, JSON.stringify(v)) };

// ------------------------------------------------------------------ small UI kit
function showMenu(x, y, items) {
  const m = $('#menu'); m.innerHTML = '';
  items.forEach(it => {
    if (!it || it[0] === null) return;
    const d = document.createElement('div');
    if (it[0] === '-') { d.className = 'sep'; } else { d.textContent = it[0]; d.onclick = () => { hideMenu(); it[1](); }; }
    m.appendChild(d);
  });
  m.hidden = false; const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
}
function hideMenu() { $('#menu').hidden = true; }
document.addEventListener('mousedown', e => { if (!e.target.closest('#menu')) hideMenu(); });
function modal(title, body, buttons, onClose) {
  const mo = $('#modal'); mo.innerHTML = ''; mo.hidden = false;
  const d = document.createElement('div'); d.className = 'dlg';
  d.innerHTML = '<div class="hd"></div><div class="bd"></div><div class="ft"></div>'; $('.hd', d).textContent = title;
  const bd = $('.bd', d); if (typeof body === 'string') bd.innerHTML = body; else bd.appendChild(body);
  const close = () => { mo.hidden = true; mo.innerHTML = ''; if (onClose) onClose(); };
  (buttons || [['Close', close, '']]).forEach(b => { const el = document.createElement('button'); el.className = 'btn ' + (b[2] || ''); el.textContent = b[0]; el.onclick = () => b[1](close, el); $('.ft', d).appendChild(el); });
  mo.appendChild(d); mo.onmousedown = e => { if (e.target === mo) close(); };
  return { close, el: d };
}
function ask(title, label, initial, cb, num) {
  const w = document.createElement('div'); w.innerHTML = '<label class="field"><span></span><input></label>'; $('span', w).textContent = label; const inp = $('input', w); inp.value = initial; if (num) inp.type = 'number';
  const m = modal(title, w, [['Cancel', c => c(), ''], ['OK', c => { c(); cb(inp.value); }, 'primary']]); setTimeout(() => { inp.focus(); inp.select(); }, 30);
  inp.onkeydown = e => { if (e.key === 'Enter') { m.close(); cb(inp.value); } };
}
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
function pickFiles(accept, multiple) { return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple; i.onchange = () => res(Array.from(i.files)); i.click(); }); }
const safeName = s => (s || 'mix').replace(/[\\/:*?"<>|]/g, '_').trim() || 'mix';
function loadScript(urls) { return new Promise((res, rej) => { let i = 0; const next = () => { if (i >= urls.length) return rej(new Error('could not load')); const s = document.createElement('script'); s.src = urls[i++]; s.onload = () => res(); s.onerror = () => { s.remove(); next(); }; document.head.appendChild(s); }; next(); }); }
function colorPick(cb) {
  const w = document.createElement('div'); w.className = 'chips';
  TRACK_COLORS.forEach(c => { const b = document.createElement('button'); b.style.cssText = 'width:34px;height:34px;border-radius:9px;border:none;background:' + c; b.onclick = () => { m.close(); cb(c); }; w.appendChild(b); });
  const m = modal('Colour', w);
}

// ------------------------------------------------------------------ transport
const rafState = { last: 0 };
let recState = null;
function setPlayIcon() { $('#bPlay use').setAttribute('href', player.playing ? '#i-pause' : '#i-play'); $('#bRecT').classList.toggle('rec', !!recState); $('#bLoop').classList.toggle('on', loopOn); $('#bMetro').classList.toggle('on', metroOn); }
function seekTo(f) { playhead = Math.max(0, Math.round(f)); if (player.playing) player.pos = playhead; $('#time').textContent = fmtTime(playhead); tlView && tlView.draw(); }
function applyLoop() { player.loop = (loopOn && P.loop[0] >= 0 && P.loop[1] > P.loop[0]) ? P.loop.slice() : [-1, -1]; setPlayIcon(); }
function startPlay() {
  getCtx(); refreshSnap(); applyLoop(); player.mixer.metronome = metroOn;
  let from = playhead; const len = projLength(); if (!loopOn && len > 0 && from >= len - 200) from = 0; playhead = from;
  player.start(from, Math.max(len + SR / 2, from + SR)); setPlayIcon();
}
function stopPlay() { if (player.playing) { playhead = player.uiPos(); } player.stop(); player.playing = false; setPlayIcon(); $('#time').textContent = fmtTime(playhead); tlView.draw(); }
function playClip(c) {
  if (recState) return;
  if (player.playing) stopPlay();
  playhead = c.start; player.start(c.start, WF.clipEnd(c));
  player.mixer.only = c.id; player.loop = [-1, -1]; setPlayIcon();
}
function togglePlay() { if (recState) { stopRec(); return; } if (player.playing) stopPlay(); else startPlay(); }
player.onEnd = () => { setPlayIcon(); };
function toggleLoop() {
  if (P.loop[0] < 0 || P.loop[1] <= P.loop[0]) { const c = selClip(); if (c) P.loop = [c.start, WF.clipEnd(c)]; else P.loop = [playhead, playhead + Math.round(beatFrames() * P.bpb * 4)]; loopOn = true; scheduleSave(); } else loopOn = !loopOn;
  applyLoop(); tlView.draw();
}
function frameLoop(ts) {
  if (player.playing) {
    playhead = player.uiPos(); if (pref.get('follow', true)) tlView.ensureVisible(playhead);
    tlView.draw(); $('#time').textContent = fmtTime(playhead);
  } else if (recState) { $('#time').textContent = fmtTime(playhead); }
  drawViz(); requestAnimationFrame(frameLoop);
}
const vizBuf = new Uint8Array(1024), vizT = new Float32Array(2048);
function drawViz() {
  const c = $('#viz'), dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (!w) return; if (c.width !== Math.floor(w * dpr)) { c.width = Math.floor(w * dpr); c.height = Math.floor(h * dpr); }
  const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const an = player.analyser; if (!an) return; an.getByteFrequencyData(vizBuf); an.getFloatTimeDomainData(vizT);
  const bars = 56, bw = (w * 0.78) / bars; for (let i = 0; i < bars; i++) { const k = Math.floor(Math.pow(i / bars, 2.0) * 700) + 1; const v = vizBuf[k] / 255; g.fillStyle = 'hsl(' + (190 + i * 2.2) + ',85%,60%)'; g.fillRect(i * bw + 1, h - 2 - v * (h - 6), bw - 2, v * (h - 6) + 1); }
  let pk = 0; for (let i = 0; i < vizT.length; i++) pk = Math.max(pk, Math.abs(vizT[i]));
  const x0 = w * 0.8, mw = w * 0.19; g.fillStyle = '#342e78'; g.fillRect(x0, h * .3, mw, h * .4); g.fillStyle = pk > .97 ? '#f87171' : pk > .8 ? '#fbbf24' : '#34d399'; g.fillRect(x0, h * .3, mw * Math.min(1, pk), h * .4);
}

// ------------------------------------------------------------------ library
let libFilter = '', prevSrc = null, prevId = -1;
function stopPreview() { if (prevSrc) { try { prevSrc.stop(); } catch (e) { } prevSrc = null; } prevId = -1; }
async function previewMedia(m) {
  if (prevId === m.id) { stopPreview(); renderLib(); return; } stopPreview(); if (!(await ensurePcm(m))) { toast('Audio missing'); return; }
  const c = getCtx(), b = c.createBuffer(2, m.frames, SR); b.copyToChannel(m.L, 0); b.copyToChannel(m.R, 1);
  const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.onended = () => { if (prevSrc === s) { prevSrc = null; prevId = -1; renderLib(); } }; s.start(); prevSrc = s; prevId = m.id; renderLib();
}
function renderLib() {
  const list = $('#libList'); list.innerHTML = '';
  const items = Array.from(MEDIA.values()).filter(m => !libFilter || (m.title || m.name).toLowerCase().includes(libFilter) || (m.artist || '').toLowerCase().includes(libFilter)).reverse();
  if (!items.length) { list.innerHTML = '<div class="hint" style="border:none">' + (MEDIA.size ? 'No matches.' : 'Nothing here yet. Import songs or video soundtracks, record your voice, or open Sound Lab for built-in sounds.') + '</div>'; return; }
  for (const m of items) {
    const d = document.createElement('div'); d.className = 'li'; d.draggable = true; d.ondragstart = e => e.dataTransfer.setData('text/wf-media', String(m.id));
    d.innerHTML = '<div class="cv"><svg><use href="#i-library"/></svg></div><div class="meta"><div class="nm"></div><div class="sub"></div></div>';
    if (m.cover) { const cv = $('.cv', d); cv.style.backgroundImage = 'url(' + m.cover + ')'; cv.innerHTML = ''; }
    $('.nm', d).textContent = m.title || m.name; $('.sub', d).textContent = (m.artist ? m.artist + ' | ' : '') + fmtDur(m.frames) + ' | ' + m.kind + (m.bpm ? ' | ' + m.bpm + ' BPM' : '');
    const mk = (icon, tip, fn) => { const b = document.createElement('button'); b.className = 'ib'; b.title = tip; b.innerHTML = '<svg><use href="#i-' + icon + '"/></svg>'; b.onclick = e => { e.stopPropagation(); fn(); }; d.appendChild(b); };
    mk(prevId === m.id ? 'stop' : 'play', 'Preview', () => previewMedia(m)); mk('add', 'Add to timeline at playhead', () => addMediaClip(m, playhead)); mk('more', 'More', () => { const r = d.getBoundingClientRect(); showMenu(r.right - 10, r.bottom, mediaMenu(m)); });
    d.oncontextmenu = e => { e.preventDefault(); showMenu(e.clientX, e.clientY, mediaMenu(m)); };
    list.appendChild(d);
  }
}
function mediaMenu(m) {
  return [['Add to timeline at playhead', () => addMediaClip(m, playhead)], ['Edit title, artist, cover...', () => editMediaTags(m)], ['Rename', () => ask('Rename', 'Name', m.name, v => { m.name = v || m.name; saveMeta(m); renderLib(); })], ['Detect BPM', () => detectMediaBpm(m)],
    ['Delete from library', () => { if (confirm('Delete "' + (m.title || m.name) + '" from the library? Clips using it will go silent.')) { deleteMedia(m.id).then(() => { refreshSnap(); renderLib(); tlView.draw(); }); } }]];
}
async function detectMediaBpm(m) { toast('Analysing...'); await nextFrame(); if (!(await ensurePcm(m))) return; const r = WF.detectBpm(m.L, m.R, m.frames); if (!r) { toast('No steady beat found'); return; } m.bpm = r.bpm; m.beatOff = r.offset; saveMeta(m); renderLib(); toast('About ' + r.bpm + ' BPM'); return r; }
function editMediaTags(m) {
  const w = document.createElement('div');
  w.innerHTML = '<div class="crow"><div class="cover" id="mcv">no cover</div><div><button class="btn" id="mcPick">Choose cover</button> <button class="btn" id="mcDel">Remove</button></div></div><label class="field"><span>Title</span><input id="mt"></label><label class="field"><span>Artist</span><input id="ma"></label><label class="field"><span>Album</span><input id="mb"></label>';
  $('#mt', w).value = m.title || ''; $('#ma', w).value = m.artist || ''; $('#mb', w).value = m.album || '';
  const setCv = () => { const c = $('#mcv', w); c.style.backgroundImage = m.cover ? 'url(' + m.cover + ')' : ''; c.textContent = m.cover ? '' : 'no cover'; }; setCv();
  $('#mcPick', w).onclick = async () => { const f = (await pickFiles('image/*'))[0]; if (f) { m.cover = await scaleImage(f, 600); setCv(); } };
  $('#mcDel', w).onclick = () => { m.cover = null; setCv(); };
  modal('Tags and cover', w, [['Cancel', c => c(), ''], ['Save', c => { m.title = $('#mt', w).value; m.artist = $('#ma', w).value; m.album = $('#mb', w).value; saveMeta(m); renderLib(); c(); }, 'primary']]);
}
function scaleImage(file, max) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.9)); URL.revokeObjectURL(img.src); }; img.onerror = () => rej(new Error('bad image')); img.src = URL.createObjectURL(file); });
}
async function doImport(files) {
  files = Array.from(files); if (!files.length) return;
  const pk = files.filter(f => /\.audcut$/i.test(f.name)); if (pk.length) { await openAudcutFile(pk[0]); files = files.filter(f => !/\.audcut$/i.test(f.name)); if (!files.length) return; }
  let ok = 0; const errs = [];
  const prog = document.createElement('div'); prog.innerHTML = '<div id="ip">Starting...</div><div class="prog"><i id="ib"></i></div>'; const mo = modal('Importing audio', prog, [], null);
  for (let i = 0; i < files.length; i++) { $('#ip', prog).textContent = 'Decoding ' + (i + 1) + ' of ' + files.length + ': ' + files[i].name; $('#ib', prog).style.width = (i / files.length * 100) + '%'; await nextFrame(); try { await importFile(files[i]); ok++; } catch (e) { errs.push(files[i].name + ': ' + (e.message || 'cannot decode this file')); } }
  mo.close(); renderLib(); if (errs.length) toast('Could not import: ' + errs[0], 6000); else toast('Imported ' + ok + ' file' + (ok > 1 ? 's' : ''));
}
function addMediaClip(m, at, trackId) {
  ensurePcm(m).then(ok => {
    if (!ok) { toast('That audio is missing from the browser database'); return; }
    pushUndo(); let t = P.tracks.find(x => x.id === (trackId >= 0 ? trackId : sel.track)) || P.tracks[0]; if (!t) t = addTrack();
    const c = newClip(m, at); t.clips.push(c); sel.clip = c.id; sel.track = t.id; afterEdit(); tlView.ensureVisible(at);
  });
}
function openAddAudio() {
  const w = document.createElement('div'); const b = document.createElement('button'); b.className = 'btn primary'; b.textContent = 'Import audio or video files...'; b.onclick = async () => { m.close(); await doImport(await pickFiles('audio/*,video/*', true)); }; w.appendChild(b);
  Array.from(MEDIA.values()).reverse().forEach(x => { const r = document.createElement('div'); r.className = 'li'; r.style.cursor = 'pointer'; r.style.marginTop = '8px'; r.innerHTML = '<div class="meta"><div class="nm"></div><div class="sub"></div></div>'; $('.nm', r).textContent = x.title || x.name; $('.sub', r).textContent = fmtDur(x.frames) + ' | ' + x.kind; r.onclick = () => { m.close(); addMediaClip(x, playhead); }; w.appendChild(r); });
  const m = modal('Add audio at playhead', w);
}

// ------------------------------------------------------------------ menus and commands
const mediaOf = c => MEDIA.get(c.mid);
function clipMenu(t, c, f) {
  return [['Play this clip only', () => playClip(c)], ['Split here', () => edit(() => { const r = splitClip(t, c, f); if (r) sel.clip = r.id; else toast('Too close to the clip edge'); })], ['Duplicate', cmdDup], ['Copy', cmdCopy], ['Cut (copy + delete)', () => { cmdCopy(); cmdDelete(false); }], ['Delete', () => cmdDelete(false)], ['Delete and close the gap (ripple)', () => cmdDelete(true)], ['-'],
    ['Reverse', cmdReverse], ['Freeze frame here', () => cmdFreeze(t, c, f)], ['Rename', () => ask('Clip name', 'Name', c.name, v => edit(() => { c.name = v; }))], ['Colour', () => colorPick(col => edit(() => { c.color = col; }))], ['-'],
    ['Bounce with effects to library', async () => { toast('Rendering...'); const m = await bounceClip(c); renderLib(); toast('Added to Library: ' + m.name); }], ['Detect BPM and match to project', () => cmdMatchTempo()], ['Remove silence', () => cmdRemoveSilence()]];
}
function trackMenu(t) {
  return [['Rename', () => ask('Track name', 'Name', t.name, v => edit(() => { t.name = v || t.name; }))], ['Colour', () => colorPick(col => edit(() => { t.color = col; }))], ['Track volume, pan and effects', () => { inspTab = 'track'; sel.track = t.id; renderInsp(); }], ['Crossfade neighbouring clips', () => { edit(() => crossfadeAdjacent(t, 120)); toast('Crossfades added'); }],
    ['Move up', () => moveTrack(t, -1)], ['Move down', () => moveTrack(t, 1)], ['Clear all clips on track', () => { if (confirm('Remove every clip from "' + t.name + '"?')) edit(() => { t.clips = []; }); }], ['Delete track', () => { if (confirm('Delete "' + t.name + '" and its clips?')) edit(() => { P.tracks.splice(P.tracks.indexOf(t), 1); P.tracks.forEach(o => { if (o.duckBy === t.id) o.duckBy = -1; }); sel.clip = -1; sel.track = P.tracks[0] ? P.tracks[0].id : -1; }); }]];
}
function moveTrack(t, d) { const i = P.tracks.indexOf(t), j = i + d; if (j < 0 || j >= P.tracks.length) return; edit(() => { P.tracks.splice(i, 1); P.tracks.splice(j, 0, t); }); }
function addTrackCmd() { edit(() => { const t = addTrack(); sel.track = t.id; }); }
function addMarker(f) { ask('Marker name', 'Name', 'Marker ' + (P.markers.length + 1), v => edit(() => { P.markers.push({ frame: f, name: v || 'Marker' }); P.markers.sort((a, b) => a.frame - b.frame); })); }
function needClip() { const c = selClip(); if (!c) toast('Select a clip first'); return c; }
function cmdDelete(ripple) { const c = needClip(); if (!c) return; const t = trackOf(c.id); if (t.lock) { toast('Track is locked'); return; } edit(() => { deleteClip(t, c, ripple); sel.clip = -1; }); }
function cmdDup() { const c = needClip(); if (!c) return; const t = trackOf(c.id); edit(() => { sel.clip = duplicateClip(t, c).id; }); }
function cmdCopy() { const c = needClip(); if (!c) return; clipboard = JSON.stringify(c); toast('Copied'); }
function pasteAt(f, ti) { if (!clipboard) { toast('Nothing copied yet'); return; } const t = (ti !== undefined && P.tracks[ti]) || selTrack(); if (!t || t.lock) return; edit(() => { const c = JSON.parse(clipboard); c.id = nid(); c.start = Math.max(0, f); t.clips.push(c); sel.clip = c.id; sel.track = t.id; }); }
function cmdReverse() { const c = needClip(); if (!c) return; edit(() => WF.fxSet(c.fx, 'reverse', WF.clipRev(c) ? 0 : 1)); }
function cmdFreeze(t, c, at) { if (!c) { c = needClip(); if (!c) return; t = trackOf(c.id); at = playhead; } if (at <= c.start || at >= WF.clipEnd(c)) { toast('Place the playhead inside the clip'); return; } ask('Freeze length', 'Seconds', '2', v => edit(() => { const f = freezeClip(t, c, at, Math.round(clamp(parseFloat(v) || 2, 0.1, 120) * SR)); if (f) sel.clip = f.id; else toast('Too close to the clip edge'); }), true); }
function cmdSplit() {
  const c = selClip(); pushUndo(); let did = false;
  if (c) { const t = trackOf(c.id); if (!t.lock) { const r = splitClip(t, c, playhead); if (r) { sel.clip = r.id; did = true; } } }
  else for (const t of P.tracks) { if (t.lock || t.mute) continue; for (const k of t.clips.slice()) if (playhead > k.start && playhead < WF.clipEnd(k) && splitClip(t, k, playhead)) did = true; }
  if (!did) { undoS.pop(); toast('Put the playhead inside a clip first'); return; } afterEdit();
}
function cmdFades() { const c = needClip(); if (!c) return; edit(() => { const has = WF.fxGet(c.fx, 'fadeIn') > 0 || WF.fxGet(c.fx, 'fadeOut') > 0; WF.fxSet(c.fx, 'fadeIn', has ? 0 : 300); WF.fxSet(c.fx, 'fadeOut', has ? 0 : 600); }); }
function cmdSnap() { edit(() => { P.snapIdx = (P.snapIdx + 1) % SNAP_NAMES.length; }); toast('Snap: ' + SNAP_NAMES[P.snapIdx]); }
function cmdXfade() { const t = selTrack(); if (!t) return; edit(() => crossfadeAdjacent(t, 120)); toast('Crossfades added'); }
async function cmdMatchTempo() {
  const c = needClip(); if (!c) return; const m = mediaOf(c); if (!m) return; if (!(await ensurePcm(m))) return;
  if (!m.bpm) { toast('Detecting BPM...'); await nextFrame(); const r = WF.detectBpm(m.L, m.R, m.frames); if (!r) { toast('Could not detect a beat. Use Fit to N bars instead.'); return; } m.bpm = r.bpm; m.beatOff = r.offset; saveMeta(m); renderLib(); }
  let ratio = P.bpm / m.bpm; while (ratio > 1.45) ratio /= 2; while (ratio < 0.7) ratio *= 2; edit(() => WF.fxSet(c.fx, 'tempo', clamp(ratio, 0.25, 4))); toast('Speed ' + ratio.toFixed(2) + 'x so it follows ' + P.bpm + ' BPM');
}
function cmdFitBars() { const c = needClip(); if (!c) return; ask('Make this clip exactly N bars long', 'Bars', '4', v => { const bars = parseFloat(v); if (!(bars > 0)) return; const tempo = c.sl / (beatFrames() * P.bpb * bars * WF.fxGet(c.fx, 'vari')); if (tempo < 0.25 || tempo > 4) { toast('Needs speed ' + tempo.toFixed(2) + 'x (allowed 0.25 to 4)'); return; } edit(() => { WF.fxSet(c.fx, 'tempo', tempo); c.ld = 0; }); }, true); }
async function cmdAlignGrid() { const c = needClip(); if (!c) return; const m = mediaOf(c); if (!m || !(await ensurePcm(m))) return; if (!m.bpm) { const r = WF.detectBpm(m.L, m.R, m.frames); if (!r) { toast('No steady beat found'); return; } m.bpm = r.bpm; m.beatOff = r.offset; saveMeta(m); } const off = c.start + Math.round((m.beatOff - c.ss) / WF.clipRate(c)), bf = beatFrames(); edit(() => { P.gridOffset = Math.round(((off % bf) + bf) % bf); }); toast('Beat grid aligned to this clip'); }
function cmdRemoveSilence() { const c = needClip(); if (!c) return; const t = trackOf(c.id); let n = 0; edit(() => { n = removeSilence(t, c, -45, 350); }); toast(n ? 'Removed ' + n + ' silent gaps' : 'No silences longer than 0.35 s found'); }
function cmdTrim(start) { const c = needClip(); if (!c) return; if (playhead <= c.start || playhead >= WF.clipEnd(c)) { toast('Put the playhead inside the clip'); return; } edit(() => { if (start) trimLeft(c, playhead - c.start); else setDur(c, playhead - c.start); }); }
function cmdTap() {
  const taps = []; const w = document.createElement('div'); w.innerHTML = '<div id="tapv" style="text-align:center;font-size:20px;margin-bottom:10px;color:var(--dim)">Tap the button on the beat</div><button class="btn primary" style="width:100%;font-size:22px;padding:30px">TAP</button>';
  $('button', w).onclick = () => { const n = Date.now(); if (taps.length && n - taps[taps.length - 1] > 2500) taps.length = 0; taps.push(n); if (taps.length >= 3) { const iv = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); P.bpm = clamp(Math.round(60000 / iv * 10) / 10, 30, 300); $('#tapv', w).textContent = P.bpm + ' BPM'; $('#tapv', w).style.color = 'var(--accent)'; tlView.draw(); scheduleSave(); } };
  modal('Tap tempo', w);
}
function moreMenu(x, y) {
  showMenu(x, y, [['Detect BPM of selected clip, match speed to project', cmdMatchTempo], ['Fit selected clip to N bars', cmdFitBars], ['Align beat grid to selected clip', cmdAlignGrid], ['Tap tempo', cmdTap], ['-'],
    ['Trim clip start to playhead', () => cmdTrim(true)], ['Trim clip end to playhead', () => cmdTrim(false)], ['Move selected clip to playhead', () => { const c = needClip(); if (c) edit(() => { c.start = playhead; }); }], ['Nudge clip earlier 10 ms (Left)', () => nudge(-441)], ['Nudge clip later 10 ms (Right)', () => nudge(441)], ['-'],
    ['Normalize selected clip', () => { const c = needClip(); if (c) edit(() => WF.fxSet(c.fx, 'normalize', 1)); }], ['Remove silence from selected clip', cmdRemoveSilence], ['-'],
    ['Delete loop region from this track (ripple)', () => { const t = selTrack(); if (!t || P.loop[0] < 0) { toast('Set a loop region first'); return; } edit(() => cutRange(t, P.loop[0], P.loop[1], true)); }], ['Loop region = selected clip', () => { const c = needClip(); if (c) { edit(() => { P.loop = [c.start, WF.clipEnd(c)]; }); loopOn = true; applyLoop(); } }], ['Clear loop region', () => { edit(() => { P.loop = [-1, -1]; }); loopOn = false; applyLoop(); }],
    ['Bounce loop region / whole mix to library', async () => { toast('Rendering mix...'); const has = P.loop[0] >= 0 && P.loop[1] > P.loop[0]; const m = await bounceMix(has ? P.loop[0] : 0, has ? P.loop[1] : -1); renderLib(); toast('Added to Library: ' + m.name); }], ['-'],
    ['Track height: compact', () => { P.trackH = 60; tlView.draw(); scheduleSave(); }], ['Track height: normal', () => { P.trackH = 84; tlView.draw(); scheduleSave(); }], ['Track height: tall', () => { P.trackH = 120; tlView.draw(); scheduleSave(); }], ['Zoom to fit project', () => tlView.fit()]]);
}
function nudge(d) { const c = needClip(); if (c) edit(() => { c.start = Math.max(0, c.start + d); }); }

// ------------------------------------------------------------------ inspector
function fxPanel(fx, hide, keep, onTouch) {
  const root = document.createElement('div');
  const chips = document.createElement('div'); chips.className = 'chips';
  WF.PRESETS.forEach(p => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = p[0]; b.onclick = () => { pushUndo(); WF.applyPreset(fx, p[0], keep); afterEdit(); }; chips.appendChild(b); });
  const pt = document.createElement('div'); pt.className = 'st'; pt.style.cssText = 'color:var(--accent);font-size:11px;font-weight:700;letter-spacing:.06em'; pt.textContent = 'PRESETS'; root.appendChild(pt); root.appendChild(chips);
  let det = null, sec = '';
  WF.FX_SPECS.forEach(s => {
    if (hide.includes(s.key)) return;
    if (s.section !== sec) { sec = s.section; det = document.createElement('details'); det.className = 'fxsec'; det.open = openSecs.has(sec); const sm = document.createElement('summary'); sm.textContent = sec; det.appendChild(sm); const nm = sec; det.ontoggle = () => { if (det && det.open) openSecs.add(nm); else openSecs.delete(nm); }; root.appendChild(det); }
    const row = document.createElement('div'); row.className = 'fxrow'; const cur = WF.fxGet(fx, s.key);
    if (s.unit === 'on') {
      row.innerHTML = '<div class="top"><label></label><input type="checkbox"></div>'; $('label', row).textContent = s.label; const cb = $('input', row); cb.checked = cur >= 0.5; cb.onchange = () => { pushUndo(); WF.fxSet(fx, s.key, cb.checked ? 1 : 0); afterEdit(); };
    } else {
      row.innerHTML = '<div class="top"><span></span><span class="v"></span></div><input type="range">'; $('span', row).textContent = s.label; const vv = $('.v', row), r = $('input', row);
      r.min = s.min; r.max = s.max; r.step = s.step; r.value = cur; vv.textContent = fmtVal(cur, s.step) + s.unit; const heavy = WF.HEAVY_KEYS.includes(s.key); let began = false;
      r.onpointerdown = () => { began = false; };
      r.oninput = () => { if (!began) { pushUndo(); began = true; } const v = parseFloat(r.value); WF.fxSet(fx, s.key, v); vv.textContent = fmtVal(v, s.step) + s.unit; if (!heavy) { refreshSnap(); tlView.draw(); } };
      r.onchange = () => { afterEdit(); };
      r.ondblclick = () => { pushUndo(); WF.fxSet(fx, s.key, s.def); afterEdit(); };
    }
    det.appendChild(row);
  });
  const rb = document.createElement('button'); rb.className = 'btn small'; rb.style.marginTop = '12px'; rb.textContent = 'Reset all effects'; rb.onclick = () => { pushUndo(); WF.applyPreset(fx, 'Clean', keep); afterEdit(); }; root.appendChild(rb);
  const hint = document.createElement('div'); hint.className = 'hint'; hint.style.border = 'none'; hint.textContent = 'Double-click a slider to reset it.'; root.appendChild(hint);
  return root;
}
function field(label, value, onChange, type) {
  const w = document.createElement('label'); w.className = 'field'; w.innerHTML = '<span></span><input>'; $('span', w).textContent = label; const i = $('input', w); i.value = value; if (type) i.type = type; i.oninput = () => { onChange(i.value); }; i.onchange = () => { scheduleSave(); uiInfo(); }; return w;
}
function renderInsp() {
  const body = $('#inspBody'), st = body.scrollTop; body.innerHTML = ''; $$('.itabs button').forEach(b => b.classList.toggle('on', b.dataset.itab === inspTab));
  if (inspTab === 'clip') {
    const c = selClip(); if (!c) { body.innerHTML = '<div class="hint" style="border:none">Click a clip to edit it. Everything here (speed, pitch, EQ, reverb, echo, fades, reverse...) applies to the selected clip and plays back live.<br><br>Tip: drag the white dot on a selected clip to set fades, drag its edges to trim, drag past the end to loop.</div>'; return; }
    body.appendChild(field('Clip name', c.name, v => { c.name = v; tlView.draw(); }));
    const info = document.createElement('div'); info.className = 'hint'; info.style.border = 'none'; info.style.padding = '0 0 6px'; info.textContent = 'Starts ' + fmtTime(c.start) + '  |  length ' + fmtTime(WF.clipDur(c)); body.appendChild(info);
    const b = document.createElement('div'); b.className = 'chips'; [['Split', cmdSplit], ['Duplicate', cmdDup], ['Delete', () => cmdDelete(false)], ['Reverse', cmdReverse], ['Colour', () => colorPick(col => edit(() => { c.color = col; }))]].forEach(x => { const e = document.createElement('button'); e.className = 'chip'; e.textContent = x[0]; e.onclick = x[1]; b.appendChild(e); }); body.appendChild(b);
    body.appendChild(fxPanel(c.fx, [], ['gainDb', 'pan', 'fadeIn', 'fadeOut', 'fadeCurve']));
  } else if (inspTab === 'track') {
    const t = selTrack(); if (!t) { body.textContent = 'No tracks'; return; }
    body.appendChild(field('Track name', t.name, v => { t.name = v; tlView.draw(); }));
    const row = document.createElement('div'); row.className = 'chips';
    [['Mute', () => { t.mute = !t.mute; }, t.mute], ['Solo', () => { t.solo = !t.solo; }, t.solo], ['Lock', () => { t.lock = !t.lock; }, t.lock]].forEach(x => { const e = document.createElement('button'); e.className = 'chip' + (x[2] ? ' on' : ''); e.textContent = x[0]; e.onclick = () => { pushUndo(); x[1](); afterEdit(); }; row.appendChild(e); }); body.appendChild(row);
    const duck = document.createElement('label'); duck.className = 'field'; duck.innerHTML = '<span>Auto-duck: lower this track while another plays</span><select></select>'; const sl = $('select', duck); sl.innerHTML = '<option value="-1">Off</option>' + P.tracks.filter(o => o !== t).map(o => '<option value="' + o.id + '">' + esc(o.name) + '</option>').join(''); sl.value = String(t.duckBy);
    sl.onchange = () => { pushUndo(); t.duckBy = parseInt(sl.value, 10); afterEdit(); }; body.appendChild(duck);
    if (t.duckBy >= 0) { const r = document.createElement('div'); r.className = 'fxrow'; r.innerHTML = '<div class="top"><span>Duck amount</span><span class="v"></span></div><input type="range" min="0" max="1" step="0.05">'; const rr = $('input', r), vv = $('.v', r); rr.value = t.duckAmt; vv.textContent = Math.round(t.duckAmt * 100) + '%'; rr.oninput = () => { t.duckAmt = parseFloat(rr.value); vv.textContent = Math.round(t.duckAmt * 100) + '%'; refreshSnap(); }; rr.onchange = () => { pushUndo(); afterEdit(); }; body.appendChild(r); }
    body.appendChild(fxPanel(t.fx, WF.CLIP_ONLY, ['gainDb', 'pan']));
  } else {
    body.appendChild(field('Project name', P.name, v => { P.name = v; $('#projName').value = v; }));
    const cv = document.createElement('div'); cv.className = 'crow'; cv.innerHTML = '<div class="cover" id="pcv">no cover</div><div><button class="btn" id="pcPick">Choose cover</button> <button class="btn" id="pcDel">Remove</button><div class="hint" style="border:none;padding:6px 0">Cover and tags are written into exported MP3 files, tags into WAV.</div></div>'; body.appendChild(cv);
    const setCv = () => { const e = $('#pcv', cv); e.style.backgroundImage = coverData ? 'url(' + coverData + ')' : ''; e.textContent = coverData ? '' : 'no cover'; }; setCv();
    $('#pcPick', cv).onclick = async () => { const f = (await pickFiles('image/*'))[0]; if (f) { coverData = await scaleImage(f, 1000); P.hasCover = true; setCv(); scheduleSave(); } };
    $('#pcDel', cv).onclick = () => { coverData = null; P.hasCover = false; setCv(); scheduleSave(); };
    body.appendChild(field('Song title', P.title, v => { P.title = v; })); body.appendChild(field('Artist', P.artist, v => { P.artist = v; })); body.appendChild(field('Album', P.album, v => { P.album = v; })); body.appendChild(field('Year', P.year, v => { P.year = v; })); body.appendChild(field('Genre', P.genre, v => { P.genre = v; }));
    const tw = document.createElement('div'); tw.className = 'sec'; tw.innerHTML = '<div class="st">Tempo and grid</div>'; body.appendChild(tw);
    tw.appendChild(field('BPM', P.bpm, v => { const b = parseFloat(v); if (b >= 30 && b <= 300) { P.bpm = b; tlView.draw(); } }, 'number'));
    const bb = document.createElement('label'); bb.className = 'field'; bb.innerHTML = '<span>Beats per bar</span><select>' + [2, 3, 4, 5, 6, 7].map(n => '<option' + (n === P.bpb ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>'; $('select', bb).onchange = e => { P.bpb = parseInt(e.target.value, 10); scheduleSave(); tlView.draw(); }; tw.appendChild(bb);
    const sn = document.createElement('label'); sn.className = 'field'; sn.innerHTML = '<span>Snap</span><select>' + SNAP_NAMES.map((n, i) => '<option value="' + i + '"' + (i === P.snapIdx ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>'; $('select', sn).onchange = e => { P.snapIdx = parseInt(e.target.value, 10); scheduleSave(); uiInfo(); }; tw.appendChild(sn);
    const ms = document.createElement('div'); ms.className = 'sec'; ms.innerHTML = '<div class="st">Master output</div>'; body.appendChild(ms); ms.appendChild(fxPanel(P.master, WF.CLIP_ONLY, ['gainDb', 'pan']));
  }
  body.scrollTop = st;
}
function uiInfo() {
  const c = selClip(); let s = c ? (c.name || 'clip') + '  |  start ' + fmtTime(c.start) + '  |  length ' + fmtTime(WF.clipDur(c)) : 'Click a clip to select it. Right-click for more. Ctrl+wheel zooms, Shift+wheel scrolls. Double-click a clip to split.';
  s += '  |  ' + fmtVal(P.bpm, 0.1) + ' BPM  |  snap ' + SNAP_NAMES[P.snapIdx]; $('#info').textContent = s;
  $('#bUndo').style.opacity = undoS.length ? 1 : .4; $('#bRedo').style.opacity = redoS.length ? 1 : .4;
}
function uiRefresh() { $('#projName').value = P.name; renderLib(); renderInsp(); uiInfo(); const act = $('.tab.on'); if (act && act.id === 'tab-mixer') renderMixer(); }

// ------------------------------------------------------------------ recording
async function startRec(toTimeline) {
  if (recState) return; if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Microphone not available in this browser'); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); const c = getCtx(); const src = c.createMediaStreamSource(stream), node = c.createScriptProcessor(4096, 1, 1), mute = c.createGain(); mute.gain.value = 0;
    const chunks = []; node.onaudioprocess = e => { chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); }; src.connect(node); node.connect(mute); mute.connect(c.destination);
    recState = { stream, src, node, mute, chunks, start: playhead, toTimeline, rate: c.sampleRate }; if (toTimeline && projLength() > 0) startPlay(); setPlayIcon(); toast('Recording... press the record button again to stop');
    const tick = () => { if (!recState) return; if (!player.playing) { playhead = recState.start + Math.round(recState.chunks.length * 4096 * SR / recState.rate); } requestAnimationFrame(tick); }; tick();
  } catch (e) { toast('Microphone blocked or unavailable: ' + (e.message || e.name), 5000); }
}
async function stopRec() {
  const r = recState; if (!r) return; recState = null; r.node.disconnect(); r.src.disconnect(); r.mute.disconnect(); r.stream.getTracks().forEach(t => t.stop()); if (player.playing) stopPlay(); setPlayIcon();
  let n = 0; r.chunks.forEach(c => n += c.length); if (n < 100) { toast('Nothing was recorded'); return; }
  let L = new Float32Array(n), o = 0; r.chunks.forEach(c => { L.set(c, o); o += c.length; }); let frames = n;
  if (r.rate !== SR) { const rs = WF.resample(L, L, n, r.rate / SR); L = rs.L.subarray(0, rs.frames); frames = rs.frames; }
  const k = Array.from(MEDIA.values()).filter(m => m.kind === 'rec').length + 1; const m = await addPcmMedia('Recording ' + k, L, Float32Array.from(L), frames, 'rec'); renderLib();
  if (r.toTimeline) addMediaClip(m, Math.max(0, r.start - Math.round(pref.get('recOffset', 0) * SR / 1000))); toast('Recording added');
}

// ------------------------------------------------------------------ sound lab
function soundLab() {
  const w = document.createElement('div'); w.innerHTML = '<div class="hint" style="border:none;padding:0 0 8px">Built-in drums, effects and noises generated in your browser. No downloads, no licences.</div>';
  WF.SYNTH_NAMES.forEach(n => {
    const r = document.createElement('div'); r.className = 'li'; r.style.cursor = 'default'; r.innerHTML = '<div class="meta"><div class="nm"></div></div>'; $('.nm', r).textContent = n;
    const mk = (txt, fn) => { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = txt; b.onclick = fn; r.appendChild(b); };
    mk('Play', () => { const c = getCtx(), d = WF.synthMono(n), b = c.createBuffer(2, d.length, SR); b.copyToChannel(d, 0); b.copyToChannel(d, 1); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(); });
    mk('Library', async () => { await synthToLibrary(n); toast('Added: ' + n); });
    mk('Timeline', async () => { const m = await synthToLibrary(n); addMediaClip(m, playhead); });
    w.appendChild(r);
  });
  modal('Sound Lab', w);
}
async function synthToLibrary(n) { const ex = Array.from(MEDIA.values()).find(m => m.kind === 'synth' && m.name === n); if (ex) return ex; const d = WF.synthMono(n); const m = await addPcmMedia(n, Float32Array.from(d, v => v * 0.9), Float32Array.from(d, v => v * 0.9), d.length, 'synth'); renderLib(); return m; }

// ------------------------------------------------------------------ projects + export
async function projectsDialog() {
  await saveNow(); const list = await listProjects(); const w = document.createElement('div');
  const nb = document.createElement('button'); nb.className = 'btn primary'; nb.textContent = 'New project'; nb.onclick = () => { m.close(); newProj(); }; w.appendChild(nb);
  const eb = document.createElement('button'); eb.className = 'btn'; eb.style.marginLeft = '8px'; eb.textContent = 'Export .audcut file'; eb.title = 'One file with the project and its audio. Open it on your phone or another PC.'; eb.onclick = () => { m.close(); exportAudcutUi(); }; w.appendChild(eb);
  const ib2 = document.createElement('button'); ib2.className = 'btn'; ib2.style.marginLeft = '8px'; ib2.textContent = 'Import .audcut file'; ib2.onclick = async () => { m.close(); const f = (await pickFiles('.audcut', false))[0]; if (f) openAudcutFile(f); }; w.appendChild(ib2);
  list.forEach(p => {
    const r = document.createElement('div'); r.className = 'li'; r.style.cssText = 'cursor:pointer;margin-top:8px'; r.innerHTML = '<div class="meta"><div class="nm"></div><div class="sub"></div></div><button class="btn small danger">Delete</button>';
    $('.nm', r).textContent = p.name + (p.pid === P.pid ? '  (open)' : ''); $('.sub', r).textContent = p.clips + ' clips | ' + new Date(p.modified).toLocaleString();
    r.onclick = async e => { if (e.target.closest('button')) return; m.close(); if (await loadProject(p.pid)) { afterOpen(); } else toast('Could not open that project'); };
    $('button', r).onclick = async () => { if (p.pid === P.pid) { toast('Open another project first'); return; } if (confirm('Delete "' + p.name + '"? Library audio stays.')) { await idb('projects', 'readwrite', s => s.delete(p.pid)); m.close(); projectsDialog(); } };
    w.appendChild(r);
  });
  const m = modal('Projects', w);
}
function newProj() { saveNow(); P = newProject(); coverData = null; undoS = []; redoS = []; addTrack(); addTrack(); addTrack(); sel.clip = -1; sel.track = P.tracks[0].id; playhead = 0; afterOpen(); }
function afterOpen() { refreshSnap(); uiRefresh(); tlView.fit(); updateTime2(); }
const updateTime2 = () => { $('#time').textContent = fmtTime(playhead); };
async function exportDialog() {
  if (projLength() === 0) { toast('Add some audio to the timeline first'); return; }
  const w = document.createElement('div'); const hasLoop = P.loop[0] >= 0 && P.loop[1] > P.loop[0];
  w.innerHTML = '<label class="field"><span>Format</span><select id="xf"><option value="wav16">WAV 16-bit</option><option value="wav24">WAV 24-bit</option><option value="wav32">WAV 32-bit float</option><option value="mp3">MP3 (needs internet once, or lame.min.js next to index.html)</option></select></label><label class="field" id="xkw"><span>MP3 quality (kbps)</span><select id="xk"><option>128</option><option>192</option><option selected>256</option><option>320</option></select></label><label class="field"><span>Range</span><select id="xr"><option value="all">Whole project</option><option value="loop"' + (hasLoop ? '' : ' disabled') + '>Loop region</option><option value="ph">From playhead</option></select></label><div id="xs" class="hint" style="border:none;padding:8px 0"></div><div class="prog"><i id="xb"></i></div>';
  const fmt = $('#xf', w); fmt.value = pref.get('xfmt', 'wav16'); $('#xk', w).value = pref.get('xk', '256'); const kw = $('#xkw', w); const upd = () => { kw.style.display = fmt.value === 'mp3' ? '' : 'none'; }; fmt.onchange = upd; upd();
  const cancel = { flag: false };
  const m = modal('Export mix', w, [['Close', c => { cancel.flag = true; c(); }, ''], ['Export', async (c, btn) => {
    const f = fmt.value, rg = $('#xr', w).value, kb = parseInt($('#xk', w).value, 10); pref.set('xfmt', f); pref.set('xk', String(kb)); btn.disabled = true; cancel.flag = false; $('#xs', w).textContent = 'Rendering...';
    try {
      await saveNow(); const a = rg === 'loop' ? P.loop[0] : rg === 'ph' ? playhead : 0, b = rg === 'loop' ? P.loop[1] : -1;
      const { chunks, total } = await renderRange(P, a, b, p => { $('#xb', w).style.width = (p * (f === 'mp3' ? 60 : 100)) + '%'; }, cancel); const tags = { title: P.title || P.name, artist: P.artist, album: P.album, year: P.year, genre: P.genre };
      const base = safeName(P.title ? (P.artist ? P.artist + ' - ' + P.title : P.title) : P.name); let blob, name;
      if (f === 'mp3') {
        $('#xs', w).textContent = 'Loading MP3 encoder...'; if (!window.lamejs) await loadScript(['lame.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js', 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js']);
        $('#xs', w).textContent = 'Encoding MP3...'; const enc = new lamejs.Mp3Encoder(2, SR, kb), parts = []; const i16 = (x, n) => { const o = new Int16Array(n); for (let i = 0; i < n; i++) o[i] = Math.round(clamp(x[i], -1, 1) * 32767); return o; };
        let done = 0; for (const ch of chunks) { for (let i = 0; i < ch.n; i += 1152) { const n = Math.min(1152, ch.n - i); const out = enc.encodeBuffer(i16(ch.L.subarray(i, i + n), n), i16(ch.R.subarray(i, i + n), n)); if (out.length) parts.push(new Uint8Array(out)); } done += ch.n; $('#xb', w).style.width = (60 + 40 * done / total) + '%'; if (cancel.flag) throw new Error('cancelled'); await sleep(0); }
        const fin = enc.flush(); if (fin.length) parts.push(new Uint8Array(fin)); let cover = null; if (coverData) { const bin = atob(coverData.split(',')[1]); cover = Uint8Array.from(bin, ch => ch.charCodeAt(0)); }
        blob = new Blob([WF.id3Tag(tags, cover), ...parts], { type: 'audio/mpeg' }); name = base + '.mp3';
      } else { blob = WF.encodeWav(chunks, total, f === 'wav16' ? 16 : f === 'wav24' ? 24 : 32, f === 'wav32', tags); name = base + '.wav'; }
      $('#xb', w).style.width = '100%'; $('#xs', w).textContent = 'Done: ' + name + ' (' + (blob.size / 1048576).toFixed(1) + ' MB). Your browser is saving it to Downloads.'; $('#xs', w).style.color = 'var(--good)'; downloadBlob(blob, name);
    } catch (e) { $('#xs', w).textContent = e.message === 'cancelled' ? 'Cancelled' : 'Export failed: ' + e.message + (/load/.test(e.message) ? ' (connect to the internet once, or put lame.min.js next to index.html)' : ''); $('#xs', w).style.color = 'var(--bad)'; }
    btn.disabled = false;
  }, 'primary']], () => { cancel.flag = true; });
}

// ------------------------------------------------------------------ .audcut files + launcher link
async function exportAudcutUi() {
  if (!P.tracks.some(t => t.clips.length)) { toast('Add some audio first'); return; }
  const w = document.createElement('div'); w.innerHTML = '<div id="ap">Packing project and audio...</div><div class="prog"><i id="ab"></i></div>'; const mo = modal('Exporting .audcut', w, [], null);
  try { const blob = await exportAudcutBlob(p => { $('#ab', w).style.width = (p * 100) + '%'; }); mo.close(); downloadBlob(blob, safeName(P.name) + '.audcut'); toast('Saved ' + safeName(P.name) + '.audcut. Open it on your phone with AudCut.', 5000); }
  catch (e) { mo.close(); toast('Export failed: ' + e.message, 6000); }
}
async function openAudcutFile(file) { return openAudcutBuffer(await file.arrayBuffer()); }
async function openAudcutBuffer(buf) {
  const w = document.createElement('div'); w.innerHTML = '<div>Unpacking project and audio...</div><div class="prog"><i id="ab"></i></div>'; const mo = modal('Opening .audcut', w, [], null);
  try { const name = await importAudcutBuffer(buf, p => { $('#ab', w).style.width = (p * 100) + '%'; }); mo.close(); afterOpen(); renderLib(); toast('Opened "' + name + '"'); }
  catch (e) { mo.close(); toast('Could not open: ' + e.message, 6000); }
}
function startLauncherLink() {
  if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return;
  const ping = async () => { try { const r = await fetch('/__ping', { cache: 'no-store' }); const j = await r.json(); if (j && j.app === 'AudCut' && j.pending) { const pr = await fetch('/__pending', { cache: 'no-store' }); if (pr.ok) await openAudcutBuffer(await pr.arrayBuffer()); } } catch (e) { } };
  ping(); setInterval(ping, 4000);
}

// ------------------------------------------------------------------ beat maker
const beat = { pat: Array.from({ length: 8 }, () => Array(16).fill(false)), bpm: 120, swing: 0, bars: 1, src: null, timer: 0, t0: 0, len: 0 };
function setBeat(rows) { beat.pat.forEach((r, i) => { r.fill(false); const s = rows[i] || ''; for (let k = 0; k < 16 && k < s.length; k++) r[k] = s[k] === 'x'; }); }
setBeat(['x...x...x...x...', '....x.......x...', '', 'x.x.x.x.x.x.x.x.']);
function beatBuffer() { const r = WF.renderBeat(beat.pat, beat.bpm, beat.swing, beat.bars); const c = getCtx(), b = c.createBuffer(2, r.frames, SR); b.copyToChannel(r.L, 0); b.copyToChannel(r.R, 1); beat.len = r.frames; return { b, r }; }
function beatStop() { if (beat.src) { try { beat.src.stop(); } catch (e) { } beat.src = null; } clearInterval(beat.timer); $$('.cell.cur').forEach(e => e.classList.remove('cur')); const pb = $('#beatPlay'); if (pb) pb.textContent = 'Play loop'; }
function beatPlay() { beatStop(); const c = getCtx(), { b } = beatBuffer(); const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(c.destination); s.start(); beat.src = s; beat.t0 = c.currentTime; $('#beatPlay').textContent = 'Stop'; beat.timer = setInterval(() => { const step = Math.floor(((c.currentTime - beat.t0) * SR % beat.len) / (SR * 60 / beat.bpm / 4)) % 16; $$('.cell').forEach(e => e.classList.toggle('cur', parseInt(e.dataset.s, 10) === step)); }, 40); }
function beatRestart() { if (beat.src) beatPlay(); }
function renderBeats() {
  const root = $('#beatsBody'); root.innerHTML = '<h2>Beat Maker</h2><div class="sub">Click squares to place hits, drag to paint. Everything is generated on your computer.</div><div class="stepgrid" id="sg"></div><div class="card"><div class="crow"><label>Tempo <input id="bBpm" type="number" min="40" max="240" style="width:70px"></label><label>Swing <input id="bSw" type="range" min="0" max="100" style="width:160px"></label><label>Length <select id="bBars"><option value="1">1 bar</option><option value="2">2 bars</option><option value="4">4 bars</option></select></label></div><div class="chips" id="bPre"></div><div class="crow" style="margin-top:8px"><button class="btn primary" id="beatPlay">Play loop</button><button class="btn" id="bSave">Save to Library</button><button class="btn" id="bAdd">Add to timeline (looped x8)</button></div></div>';
  const sg = $('#sg', root), names = ['Kick', 'Snare', 'Clap', 'Hat', 'Open hat', 'Tom', 'Cowbell', '808']; let paint = null;
  for (let r = 0; r < 8; r++) { const l = document.createElement('div'); l.className = 'lab'; l.textContent = names[r]; sg.appendChild(l); for (let s = 0; s < 16; s++) { const b = document.createElement('button'); b.className = 'cell' + (beat.pat[r][s] ? ' on' : (Math.floor(s / 4) % 2 ? ' g' : '')); b.dataset.s = s; b.onmousedown = e => { e.preventDefault(); paint = !beat.pat[r][s]; beat.pat[r][s] = paint; b.classList.toggle('on', paint); beatRestart(); }; b.onmouseenter = () => { if (paint !== null && beat.pat[r][s] !== paint) { beat.pat[r][s] = paint; b.classList.toggle('on', paint); beatRestart(); } }; sg.appendChild(b); } }
  window.addEventListener('mouseup', () => { paint = null; });
  $('#bBpm', root).value = beat.bpm; $('#bBpm', root).onchange = e => { beat.bpm = clamp(parseFloat(e.target.value) || 120, 40, 240); beatRestart(); }; $('#bSw', root).value = beat.swing * 100; $('#bSw', root).oninput = e => { beat.swing = e.target.value / 100; beatRestart(); }; $('#bBars', root).value = beat.bars; $('#bBars', root).onchange = e => { beat.bars = parseInt(e.target.value, 10); beatRestart(); };
  const presets = { 'Four on floor': ['x...x...x...x...', '....x.......x...', '....x...........', '..x...x...x...x.', '......x.......x.'], 'Hip hop': ['x.....x...x.....', '....x.......x...', '', 'x.x.x.x.x.x.x.x.', '', '', '', 'x.......x.......'], 'Trap': ['x.....x.....x...', '........x.......', '........x.......', 'x.xxx.x.x.xxx.xx', '......x.........', '', '', 'x.....x.....x...'], 'Breakbeat': ['x.....x...x.....', '....x..x.x..x...', '', 'x.x.x.x.x.x.x.x.'], 'Random': null, 'Clear': [] };
  Object.entries({"Afrobeats": ["x.x.......x..x..", "........x.......", "...x..x....x..x.", "x.xxx.xxx.xxx.xx", "", "", "", "x.x.......x..x.."], "Afrobeats bounce": ["x..x..x.x..x..x.", "", "....x.......x...", "x..x.xx.x..x.xx.", "", "", "", "x..x..x...x.x..."], "Afro pop": ["x.....x...x.....", "....x.......x...", "..x..x..x..x..x.", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "", "x.....x...x....."], "Afro drill": ["x.....x.....x...", "", "........x.......", "x.xxx.x.x.xxx.xx", "", "..........x..x.x", "", "x..x..x...x.x..."], "Afro swing": ["x.....x...x.....", "....x.......x...", "", "x.xxx.xxx.xxx.xx", "......x.......x.", "", "", "x.x.......x..x.."], "Afro fusion": ["x.x.......x..x..", "....x.......x...", "..x..x..x..x..x.", "x..x.xx.x..x.xx.", "..x...x...x...x.", "", "...x..x....x.x..", "x..x..x...x.x..."], "Amapiano": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "", "", "...x..x....x.x..", "x..x..x...x.x..."], "Amapiano log drum": ["x...x...x...x...", "", "..x..x..x..x..x.", "x.x.x.x.x.x.x.x.", "", "", "..........x..x.x", "x..x..x...x.x..."], "Amapiano soft": ["x...x...x...x...", "", "..x..x..x..x..x.", "..x...x...x...x.", "", "", "", "...x..x....x.x.."], "Dancehall": ["x...x...x...x...", "...x..x....x..x.", "", "x.x.x.x.x.x.x.x.", "", "", "", "x..x..x.x..x..x."], "Dancehall bounce": ["x..x..x.x..x..x.", "...x..x....x..x.", "", "..x...x...x...x.", "......x.......x.", "", "", "x..x..x.x..x..x."], "Ragga": ["x...x...x...x...", "", "...x..x....x..x.", "..x...x...x...x.", "", "", "..x..x..x..x..x.", "x..x..x.x..x..x."], "Reggaeton": ["x...x...x...x...", "...x..x....x..x.", "", "x.x.x.x.x.x.x.x.", "", "", "", ""], "Dembow": ["x...x...x...x...", "...x..x....x..x.", "...x..x....x..x.", "x.x.x.x.x.x.x.x.", "", "", "x...x...x...x...", "x..x..x.x..x..x."], "Reggae one drop": ["........x.......", "", "........x.......", "x.x.x.x.x.x.x.x.", "", "", "", "x.......x......."], "Trap": ["x.....x.....x...", "........x.......", "........x.......", "x.xxx.x.x.xxx.xx", "", "..........x..x.x", "", "x.....x.....x..."], "Trap hard": ["x.x.......x..x..", "", "........x.......", "xxxxxxxxxxxxxxxx", "", "", "..........x..x.x", "x..x..x...x.x..."], "Trap slow": ["x.........x.....", "", "........x.......", "x.xxx.x.x.xxx.xx", "", "", "", "x.........x....."], "UK drill": ["x.....x.....x...", "........x.......", "", "x.xxx.xxx.xxx.xx", "", "..........x..x.x", "", "x..x..x...x.x..."], "NY drill": ["x.x.......x..x..", "", "........x.......", "x.xxx.xxx.xxx.xx", "", "...x..x....x.x..", "...x..x....x.x..", "x..x..x...x.x..."], "Hip hop": ["x.....x...x.....", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "", "", "", "x.......x......."], "Boom bap": ["x.x.......x..x..", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "", ""], "Old school": ["x.....x...x.....", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", ""], "Lo-fi hip hop": ["x.....x...x.....", "....x.......x...", "", "..x...x...x...x.", "", "", "", "x.......x......."], "West coast": ["x.....x...x.....", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "x...x...x...x...", "x.....x...x....."], "Phonk": ["x.x.......x..x..", "....x.......x...", "....x.......x...", "xxxxxxxxxxxxxxxx", "", "", "x.xxx.xxx.xxx.xx", "x.x.......x..x.."], "R&B": ["x.........x.....", "", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", "x.........x....."], "R&B slow jam": ["x.......x.......", "", "....x.......x...", "..x...x...x...x.", "", "", "", "x.......x......."], "Soul": ["x.....x...x.....", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "", ""], "Pop": ["x.......x.......", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "", "", "", "x.......x......."], "Pop dance": ["x...x...x...x...", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", ""], "House": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "", "", "", ""], "Deep house": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "x.x.x.x.x.x.x.x.", "", "", "..x...x...x...x."], "Techno": ["x...x...x...x...", "", "....x.......x...", "xxxxxxxxxxxxxxxx", "", "..x...x...x...x.", "", ""], "EDM drop": ["x...x...x...x...", "....x.......x...", "....x.......x...", "..x...x...x...x.", "xxxxxxxxxxxxxxxx", "", "", "x...x...x...x..."], "UK garage": ["x.....x...x.....", "....x.......x...", "", "..x...x...x...x.", "......x.......x.", "", "", "x..x..x...x.x..."], "Jersey club": ["x..x..x...x.x...", "", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", "x..x..x...x.x..."], "Drum and bass": ["x.x.......x..x..", "....x.......x...", "", "xxxxxxxxxxxxxxxx", "", "", "", ""], "Gqom": ["x..x..x...x.x...", "", "..x..x..x..x..x.", "", "", "", "x..x..x.x..x..x.", "x..x..x...x.x..."], "Highlife": ["x...x...x...x...", "", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "x..x.xx.x..x.xx.", "x.....x...x....."], "Azonto": ["x..x..x.x..x..x.", "....x.......x...", "..x..x..x..x..x.", "x.x.x.x.x.x.x.x.", "", "", "x..x.xx.x..x.xx.", "x...x...x...x..."], "Gospel praise": ["x...x...x...x...", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "..........x..x.x", ""], "Makossa": ["x...x...x...x...", "....x.......x...", "", "x.xxx.xxx.xxx.xx", "", "", "x.x.x.x.x.x.x.x.", "x.....x...x....."], "Funk": ["x.....x...x.....", "....x..x.x..x...", "", "xxxxxxxxxxxxxxxx", "", "..........x..x.x", "", ""], "Rock": ["x.......x.......", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "", "", "", ""], "Kids party": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "......x.......x.", "..........x..x.x", "x...x...x...x...", ""]}).forEach(([k, v]) => { if (!presets[k]) presets[k] = v; });
  Object.keys(presets).forEach(k => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = k; b.onclick = () => { if (presets[k]) setBeat(presets[k]); else beat.pat.forEach((r, i) => r.forEach((_, s) => { r[s] = Math.random() < (i === 3 ? 0.55 : i === 0 ? 0.3 : 0.15); })); renderBeats(); beatRestart(); }; $('#bPre', root).appendChild(b); });
  $('#beatPlay', root).onclick = () => { if (beat.src) beatStop(); else beatPlay(); };
  const save = async toTl => { const { r } = beatBuffer(); const n = Array.from(MEDIA.values()).filter(m => m.kind === 'beat').length + 1; const m = await addPcmMedia('Beat ' + n + ' (' + beat.bpm + ' BPM)', r.L, r.R, r.frames, 'beat'); m.bpm = beat.bpm; saveMeta(m); renderLib(); toast('Saved to Library'); if (toTl) { addMediaClip(m, playhead); setTimeout(() => { const c = selClip(); if (c) { c.ld = m.frames * 8; afterEdit(); } }, 80); showTab('studio'); } };
  $('#bSave', root).onclick = () => save(false); $('#bAdd', root).onclick = () => save(true);
}

// ------------------------------------------------------------------ mixer, doctor, settings
function renderMixer() {
  const root = $('#mixerBody'); root.innerHTML = '<h2>Mixer</h2><div class="sub">Volume, pan, mute and solo for every track, plus the master output.</div>';
  const slider = (label, mn, mx, step, cur, unit, set, tr) => { const d = document.createElement('div'); d.innerHTML = '<div class="top" style="display:flex;justify-content:space-between"><span></span><b style="color:var(--accent)"></b></div><input type="range">'; $('span', d).textContent = label; const v = $('b', d), r = $('input', d); r.min = mn; r.max = mx; r.step = step; r.value = cur; v.textContent = fmtVal(cur, step) + unit; r.oninput = () => { set(parseFloat(r.value)); v.textContent = fmtVal(parseFloat(r.value), step) + unit; refreshSnap(); }; r.onpointerdown = () => pushUndo(); r.onchange = () => { scheduleSave(); }; r.ondblclick = () => { r.value = 0; r.oninput(); scheduleSave(); }; return d; };
  P.tracks.forEach(t => {
    const c = document.createElement('div'); c.className = 'card strip'; c.innerHTML = '<div class="crow"><span class="dot"></span><b></b></div>'; $('.dot', c).style.background = t.color; $('b', c).textContent = t.name;
    c.appendChild(slider('Volume', -40, 12, 0.5, WF.fxGet(t.fx, 'gainDb'), ' dB', v => WF.fxSet(t.fx, 'gainDb', v))); c.appendChild(slider('Pan', -1, 1, 0.05, WF.fxGet(t.fx, 'pan'), '', v => WF.fxSet(t.fx, 'pan', v)));
    const bx = document.createElement('div'); bx.className = 'crow';
    [['M', 'm', 'mute'], ['S', 's', 'solo']].forEach(x => { const b = document.createElement('button'); b.className = 'sw ' + x[1] + (t[x[2]] ? ' on' : ''); b.textContent = x[0]; b.onclick = () => { pushUndo(); t[x[2]] = !t[x[2]]; afterEdit(); }; bx.appendChild(b); });
    const fb = document.createElement('button'); fb.className = 'btn small'; fb.textContent = 'FX'; fb.onclick = () => { sel.track = t.id; inspTab = 'track'; showTab('studio'); renderInsp(); }; bx.appendChild(fb); c.appendChild(bx); root.appendChild(c);
  });
  const m = document.createElement('div'); m.className = 'card'; m.innerHTML = '<div class="t">Master</div>'; m.appendChild(slider('Master volume', -40, 12, 0.5, WF.fxGet(P.master, 'gainDb'), ' dB', v => WF.fxSet(P.master, 'gainDb', v)));
  const fb = document.createElement('button'); fb.className = 'btn small'; fb.style.marginTop = '8px'; fb.textContent = 'Master effects (EQ, reverb, ...)'; fb.onclick = () => { inspTab = 'proj'; showTab('studio'); renderInsp(); }; m.appendChild(fb); root.appendChild(m);
}
async function renderDoctor() {
  const root = $('#doctorBody'); root.innerHTML = '<h2>Doctor</h2><div class="sub">Checks everything that can stop AudCut working.</div><div id="dl"></div>'; const out = [];
  const add = (t, lvl, d, fix) => out.push({ t, lvl, d, fix });
  add('Secure context', window.isSecureContext ? 2 : 1, window.isSecureContext ? 'Microphone and audio APIs are allowed.' : 'Not a secure context. Open AudCut from its desktop shortcut or an https page so the microphone works.');
  const AC = window.AudioContext || window.webkitAudioContext; add('Web Audio', AC ? 2 : 0, AC ? 'Supported.' : 'This browser has no Web Audio. Use Edge or Chrome.');
  if (AC) { const c = getCtx(); add('Audio engine', c.state === 'running' ? 2 : 1, 'State: ' + c.state + ', ' + c.sampleRate + ' Hz, latency ' + (((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000).toFixed(0) + ' ms.' + (c.sampleRate !== SR ? ' (Not 44100 Hz: audio is resampled automatically.)' : ''), () => { c.resume(); renderDoctor(); }); }
  add('Script processor', typeof (actx || {}).createScriptProcessor === 'function' || AC ? 2 : 0, 'Used for real-time playback.');
  try { const p = await navigator.permissions.query({ name: 'microphone' }); add('Microphone permission', p.state === 'granted' ? 2 : p.state === 'prompt' ? 1 : 0, p.state === 'granted' ? 'Allowed.' : p.state === 'prompt' ? 'Will be asked the first time you record.' : 'Blocked. Click the lock icon in the address bar and allow the microphone.'); } catch (e) { add('Microphone permission', 1, 'This browser cannot report it. You will be asked when recording.'); }
  add('Database (IndexedDB)', db ? 2 : 0, db ? 'Projects and library are saved automatically.' : 'Unavailable. Nothing can be saved. Private/incognito mode blocks it.');
  try { const e = await navigator.storage.estimate(); const free = (e.quota - e.usage) / 1048576; add('Storage space', free > 500 ? 2 : free > 100 ? 1 : 0, Math.round(e.usage / 1048576) + ' MB used, about ' + Math.round(free) + ' MB free.', () => { WF.prepCache.clear(); renderDoctor(); }); } catch (e) { add('Storage space', 1, 'Cannot be measured in this browser.'); }
  if (navigator.storage && navigator.storage.persist) { const per = await navigator.storage.persisted(); add('Persistent storage', per ? 2 : 1, per ? 'The browser will not clear your library.' : 'The browser may clear data when disk is low.', async () => { await navigator.storage.persist(); renderDoctor(); }); }
  const a = document.createElement('audio'); const can = t => a.canPlayType(t) ? 'yes' : 'no'; const fm = { MP3: can('audio/mpeg'), AAC: can('audio/mp4; codecs="mp4a.40.2"'), OGG: can('audio/ogg; codecs="vorbis"'), FLAC: can('audio/flac'), Opus: can('audio/ogg; codecs="opus"') }; const miss = Object.keys(fm).filter(k => fm[k] === 'no');
  add('Import formats', miss.length ? 1 : 2, miss.length ? 'This browser cannot decode: ' + miss.join(', ') : 'MP3, AAC, OGG, FLAC and Opus can be imported (video soundtracks too).');
  add('MP3 export', window.lamejs ? 2 : 1, window.lamejs ? 'Encoder loaded.' : 'The MP3 encoder loads on first export (needs internet once) or from lame.min.js next to index.html. WAV always works.');
  add('Internet', navigator.onLine ? 2 : 1, navigator.onLine ? 'Online. Update checks work.' : 'Offline. Editing works, update checks and MP3 encoder download do not.');
  add('Memory', (navigator.deviceMemory || 4) >= 4 ? 2 : 1, 'About ' + (navigator.deviceMemory || '?') + ' GB. Long projects with heavy effects need more.');
  const miss2 = []; P.tracks.forEach(t => t.clips.forEach(c => { if (!MEDIA.get(c.mid)) miss2.push(c.id); })); add('Project clips', miss2.length ? 0 : 2, miss2.length ? miss2.length + ' clips point to deleted audio and play silence.' : 'Every clip has its audio.', miss2.length ? () => { P.tracks.forEach(t => { t.clips = t.clips.filter(c => MEDIA.get(c.mid)); }); afterEdit(); renderDoctor(); } : null);
  add('Audio test', 2, 'Play a short beep to check your speakers.', () => { const c = getCtx(), o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.15; o.frequency.value = 660; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.5); }, 'Test sound');
  const dl = $('#dl', root); out.forEach(o => { const d = document.createElement('div'); d.className = 'card crow'; d.innerHTML = '<span class="dot ' + (o.lvl === 2 ? 'ok' : o.lvl === 1 ? 'wn' : 'bd') + '"></span><div style="flex:1"><div class="t"></div><div class="d"></div></div>'; $('.t', d).textContent = o.t; $('.d', d).textContent = o.d; if (o.fix) { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = o.lvl < 2 ? 'Fix' : 'Run'; b.onclick = o.fix; d.appendChild(b); } dl.appendChild(d); });
}
function renderSettings() {
  const root = $('#settingsBody'); root.innerHTML = '<h2>Settings</h2><div class="sub">AudCut PC edition. Everything runs on your computer.</div>';
  const card = (t, html) => { const c = document.createElement('div'); c.className = 'card'; c.innerHTML = '<div class="t">' + t + '</div>' + html; root.appendChild(c); return c; };
  const c1 = card('Editing', '<label class="row"><label>Follow playhead while playing</label><input type="checkbox" id="sFollow"></label><div class="row"><label>Recording latency offset (ms). Raise it if takes land late.</label><input type="number" id="sOff" min="0" max="500" style="width:80px"></div>');
  $('#sFollow', c1).checked = pref.get('follow', true); $('#sFollow', c1).onchange = e => pref.set('follow', e.target.checked); $('#sOff', c1).value = pref.get('recOffset', 0); $('#sOff', c1).onchange = e => pref.set('recOffset', parseInt(e.target.value, 10) || 0);
  const c2 = card('Updates', '<div class="d">Installed build: ' + BUILD + '</div><div class="d" id="sUpd">Checks GitHub when you open the app.</div><button class="btn small" id="sChk" style="margin-top:8px">Check now</button>'); $('#sChk', c2).onclick = () => checkUpdate(true);
  const c3 = card('Storage', '<div class="d" id="sSt">...</div><button class="btn small" id="sClr" style="margin-top:8px">Free effect cache</button>'); $('#sClr', c3).onclick = () => { WF.prepCache.clear(); refreshSnap(); toast('Cache cleared'); };
  navigator.storage && navigator.storage.estimate().then(e => { $('#sSt', c3).textContent = MEDIA.size + ' library items. Browser storage used: ' + Math.round(e.usage / 1048576) + ' MB.'; });
  card('About and credits', '<div class="d">AudCut for PC, build ' + BUILD + '</div><div class="d" style="margin-top:6px;color:var(--text)">Made by Havenova-X Enterprises, led by Christian Chidera (Dechrisdera on all socials).</div><a class="btn small" style="margin-top:10px;text-decoration:none" href="https://www.havenovax.name.ng/store" target="_blank" rel="noopener">More apps from Havenova-X</a>');
  card('Keyboard shortcuts', '<div class="d"><kbd>Space</kbd> play / pause &nbsp; <kbd>S</kbd> split &nbsp; <kbd>Del</kbd> delete &nbsp; <kbd>Shift+Del</kbd> ripple delete &nbsp; <kbd>Ctrl+Z</kbd>/<kbd>Ctrl+Y</kbd> undo / redo &nbsp; <kbd>Ctrl+D</kbd> duplicate &nbsp; <kbd>Ctrl+C</kbd>/<kbd>Ctrl+V</kbd> copy / paste &nbsp; <kbd>R</kbd> reverse &nbsp; <kbd>M</kbd> marker &nbsp; <kbd>L</kbd> loop &nbsp; <kbd>Home</kbd> start &nbsp; <kbd>+</kbd>/<kbd>-</kbd> zoom &nbsp; <kbd>F</kbd> fit &nbsp; <kbd>Left</kbd>/<kbd>Right</kbd> nudge clip &nbsp; <kbd>Ctrl+E</kbd> export &nbsp; Ctrl+wheel zoom, Shift+wheel scroll, double-click a clip to split, right-click for menus.</div>');
}
async function checkUpdate(manual) {
  const el = $('#sUpd');
  if (OWNER.startsWith('__')) { if (el) el.textContent = 'Update checks are available in the published build.'; if (manual) toast('Update checks are available in the published build'); return; }
  try {
    const r = await fetch('https://api.github.com/repos/' + OWNER + '/' + REPO + '/releases?per_page=30'); if (!r.ok) throw new Error('http ' + r.status); const rs = await r.json();
    const rel = rs.find(x => (x.assets || []).some(a => a.name === 'AudCut-Setup.exe')); const asset = rel ? rel.assets.find(a => a.name === 'AudCut-Setup.exe') : null; const n = asset ? (parseInt(String(asset.label || '').replace(/\D/g, ''), 10) || 0) : 0; const url = asset ? asset.browser_download_url : '';
    const installed = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    if (rel && n > BUILD && installed) { const b = $('#updbanner'); b.hidden = false; b.textContent = 'Update available: ' + rel.tag_name; b.onclick = () => window.open(url, '_blank'); if (el) el.textContent = 'Update available: ' + rel.tag_name + '. Click the banner to download AudCut-Setup.exe and run it over the old one.'; }
    else if (el) el.textContent = installed ? 'You are on the latest version.' : 'The browser version updates itself. Reload the page to get the newest.';
    if (manual) toast(rel && n > BUILD && installed ? 'Update available' : 'You are on the latest version');
  } catch (e) { if (el) el.textContent = 'Could not reach GitHub.'; if (manual) toast('Could not reach GitHub'); }
}

// ------------------------------------------------------------------ tabs, wiring, keyboard
function showTab(n) {
  beatStop(); $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === n)); $$('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + n));
  if (n === 'studio') { tlView.resize(); renderInsp(); } else if (n === 'beats') renderBeats(); else if (n === 'mixer') renderMixer(); else if (n === 'doctor') renderDoctor(); else renderSettings();
}
function wire() {
  $$('#tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab)); $$('.itabs button').forEach(b => b.onclick = () => { inspTab = b.dataset.itab; renderInsp(); });
  $('#projName').oninput = e => { P.name = e.target.value; scheduleSave(); }; $('#bUndo').onclick = undo; $('#bRedo').onclick = redo; $('#bProjects').onclick = projectsDialog; $('#bExport').onclick = exportDialog;
  $('#bPlay').onclick = togglePlay; $('#bStart').onclick = () => { seekTo(0); tlView.sx = 0; tlView.draw(); }; $('#bRecT').onclick = () => { if (recState) stopRec(); else startRec(true); }; $('#bLoop').onclick = toggleLoop; $('#bMetro').onclick = () => { metroOn = !metroOn; player.mixer.metronome = metroOn; setPlayIcon(); };
  $('#bZin').onclick = () => tlView.zoom(1.4); $('#bZout').onclick = () => tlView.zoom(0.7); $('#bFit').onclick = () => tlView.fit();
  $('#bImport').onclick = async () => doImport(await pickFiles('audio/*,video/*', true)); $('#bRec').onclick = () => { if (recState) stopRec(); else startRec(false); }; $('#bLab').onclick = soundLab; $('#libSearch').oninput = e => { libFilter = e.target.value.trim().toLowerCase(); renderLib(); };
  const acts = { addaudio: openAddAudio, split: cmdSplit, delete: () => cmdDelete(false), ripple: () => cmdDelete(true), dup: cmdDup, copy: cmdCopy, paste: () => pasteAt(playhead), reverse: cmdReverse, freeze: () => cmdFreeze(), fades: cmdFades, xfade: cmdXfade, snap: cmdSnap, addtrack: addTrackCmd, marker: () => addMarker(playhead) };
  $$('#tools .tb').forEach(b => b.onclick = e => { if (b.dataset.act === 'more') { const r = b.getBoundingClientRect(); moreMenu(r.left, r.top - 330 > 0 ? r.top - 330 : r.bottom); } else acts[b.dataset.act](); });
  let dragN = 0; window.addEventListener('dragenter', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) { dragN++; $('#drop').hidden = false; } }); window.addEventListener('dragleave', () => { dragN = Math.max(0, dragN - 1); if (!dragN) $('#drop').hidden = true; });
  window.addEventListener('dragover', e => e.preventDefault()); window.addEventListener('drop', e => { dragN = 0; $('#drop').hidden = true; if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { e.preventDefault(); doImport(e.dataTransfer.files); } });
  window.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'select' || tag === 'textarea') return; if (!$('#modal').hidden) return; const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === ' ') { e.preventDefault(); togglePlay(); } else if (ctrl && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (ctrl && k.toLowerCase() === 'y') { e.preventDefault(); redo(); } else if (ctrl && k.toLowerCase() === 'd') { e.preventDefault(); cmdDup(); } else if (ctrl && k.toLowerCase() === 'c') { cmdCopy(); } else if (ctrl && k.toLowerCase() === 'v') { pasteAt(playhead); } else if (ctrl && k.toLowerCase() === 'e') { e.preventDefault(); exportDialog(); } else if (ctrl && k.toLowerCase() === 's') { e.preventDefault(); saveNow(); toast('Saved'); }
    else if (k === 's' || k === 'S') cmdSplit(); else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); cmdDelete(e.shiftKey); } else if (k === 'r' || k === 'R') cmdReverse(); else if (k === 'm' || k === 'M') addMarker(playhead); else if (k === 'l' || k === 'L') toggleLoop(); else if (k === 'Home') { seekTo(0); tlView.sx = 0; tlView.draw(); } else if (k === '+' || k === '=') tlView.zoom(1.3); else if (k === '-') tlView.zoom(0.77); else if (k === 'f' || k === 'F') tlView.fit();
    else if (k === 'ArrowLeft') { if (selClip()) nudge(e.shiftKey ? -Math.round(beatFrames()) : -441); else seekTo(playhead - (e.shiftKey ? SR : SR / 10)); } else if (k === 'ArrowRight') { if (selClip()) nudge(e.shiftKey ? Math.round(beatFrames()) : 441); else seekTo(playhead + (e.shiftKey ? SR : SR / 10)); }
  });
  window.addEventListener('beforeunload', () => { saveNow(); });
}
async function init() {
  tlView = new TimelineView($('#tl')); wire();
  try { await openDb(); const metas = await new Promise(res => { const r = db.transaction('meta').objectStore('meta').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); }); metas.forEach(m => { m.L = null; m.R = null; MEDIA.set(m.id, m); nextMid = Math.max(nextMid, m.id + 1); }); } catch (e) { toast('Browser storage unavailable: projects will not be saved', 6000); }
  let opened = false; const last = localStorage.getItem('wf.last'); if (db && last) { try { opened = await loadProject(last); } catch (e) { opened = false; } }
  if (!opened) { P = newProject(); addTrack(); addTrack(); addTrack(); sel.track = P.tracks[0].id; }
  refreshSnap(); uiRefresh(); showTab('studio'); setPlayIcon(); setTimeout(() => tlView.fit(), 50); requestAnimationFrame(frameLoop);
  if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  startLauncherLink();
  if (navigator.onLine) setTimeout(() => checkUpdate(false), 2500);
}
window.addEventListener('load', init);
