'use strict';
/* AudCut PC edition: core (state, storage, editing, playback, timeline). UI panels live in ui.js. */
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const { SR } = WF;
const BUILD = 0;                 // replaced with the build number by the GitHub workflow
const OWNER = 'dechris12', REPO = 'audcut-site';
const TRACK_COLORS = ['#5ce1ff', '#b06cff', '#F472B6', '#34D399', '#FBBF24', '#60A5FA', '#FB923C', '#E879F9'];
const SNAP_NAMES = ['Off', 'Beat', '1/2 beat', '1/4 beat', 'Bar'];
const SNAP_DIV = [0, 1, 0.5, 0.25, 0];

// ------------------------------------------------------------------ helpers
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function fmtTime(fr) { const ms = Math.floor(fr * 1000 / SR); const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, cs = Math.floor((ms % 1000) / 10); return m + ':' + String(s).padStart(2, '0') + '.' + String(cs).padStart(2, '0'); }
function fmtDur(fr) { const s = Math.floor(fr / SR); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function fmtVal(v, step) { return step >= 1 ? String(Math.round(v)) : step >= 0.1 ? v.toFixed(1) : v.toFixed(2); }
function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms || 2400); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

let actx = null;
function getCtx() {
  if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; try { actx = new AC({ sampleRate: SR, latencyHint: 'interactive' }); } catch (e) { actx = new AC(); } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}

// ------------------------------------------------------------------ state
let P = newProject();
let coverData = null;                       // project cover as data URL
const MEDIA = new Map();
let nextMid = 1;
const sel = { clip: -1, track: -1 };
let playhead = 0, loopOn = false, metroOn = false;
let undoS = [], redoS = [];
let clipboard = null;

function newProject() {
  return { pid: Date.now().toString(36), name: 'Untitled mix', title: '', artist: '', album: '', year: '', genre: '', hasCover: false, bpm: 120, bpb: 4, snapIdx: 1, gridOffset: 0, loop: [-1, -1], trackH: 84, master: {}, tracks: [], markers: [], nextId: 1 };
}
const nid = () => P.nextId++;
function addTrack(name) {
  const n = P.tracks.length;
  const t = { id: nid(), name: name || 'Track ' + (n + 1), color: TRACK_COLORS[n % TRACK_COLORS.length], mute: false, solo: false, lock: false, fx: {}, duckBy: -1, duckAmt: 0.6, clips: [] };
  P.tracks.push(t); return t;
}
const findClip = id => { for (const t of P.tracks) for (const c of t.clips) if (c.id === id) return c; return null; };
const trackOf = id => P.tracks.find(t => t.clips.some(c => c.id === id)) || null;
const selClip = () => findClip(sel.clip);
const selTrack = () => P.tracks.find(t => t.id === sel.track) || P.tracks[0] || null;
const beatFrames = () => SR * 60 / P.bpm;
function projLength() { let e = 0; for (const t of P.tracks) for (const c of t.clips) e = Math.max(e, WF.clipEnd(c)); return e; }

// ------------------------------------------------------------------ persistence (IndexedDB)
let db = null;
function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('audcut', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('meta', { keyPath: 'id' }); d.createObjectStore('pcm', { keyPath: 'id' }); d.createObjectStore('projects', { keyPath: 'pid' }); };
    r.onsuccess = () => { db = r.result; res(db); };
    r.onerror = () => rej(r.error);
  });
}
function idb(store, mode, fn) {
  return new Promise((res, rej) => {
    if (!db) return res(null);
    const tx = db.transaction(store, mode), st = tx.objectStore(store); let out;
    try { out = fn(st); } catch (e) { return rej(e); }
    tx.oncomplete = () => res(out && out.result !== undefined ? out.result : null);
    tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
}
const toI16 = a => { const o = new Int16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = Math.round(clamp(a[i], -1, 1) * 32767); return o; };
const fromI16 = a => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] / 32767; return o; };
function metaOf(m) { return { id: m.id, name: m.name, kind: m.kind, frames: m.frames, artist: m.artist, title: m.title, album: m.album, bpm: m.bpm, beatOff: m.beatOff, cover: m.cover }; }
async function saveMedia(m) {
  try {
    await idb('pcm', 'readwrite', s => s.put({ id: m.id, L: toI16(m.L), R: toI16(m.R) }));
    await idb('meta', 'readwrite', s => s.put(metaOf(m)));
  } catch (e) { toast('Could not store audio in the browser database: ' + e.message, 5000); }
}
const saveMeta = m => idb('meta', 'readwrite', s => s.put(metaOf(m))).catch(() => {});
async function ensurePcm(m) {
  if (m.L) return true;
  try {
    const rec = await new Promise((res, rej) => { const r = db.transaction('pcm').objectStore('pcm').get(m.id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    if (!rec) return false;
    m.L = fromI16(rec.L); m.R = fromI16(rec.R); return true;
  } catch (e) { return false; }
}
async function deleteMedia(id) { MEDIA.delete(id); await idb('pcm', 'readwrite', s => s.delete(id)); await idb('meta', 'readwrite', s => s.delete(id)); }
let saveTimer = 0;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 1200); }
async function saveNow() {
  clearTimeout(saveTimer);
  try { await idb('projects', 'readwrite', s => s.put({ pid: P.pid, name: P.name, json: JSON.stringify(P), cover: coverData, modified: Date.now(), clips: P.tracks.reduce((a, t) => a + t.clips.length, 0) })); localStorage.setItem('wf.last', P.pid); } catch (e) { }
}
async function listProjects() {
  return new Promise(res => { if (!db) return res([]); const r = db.transaction('projects').objectStore('projects').getAll(); r.onsuccess = () => res((r.result || []).sort((a, b) => b.modified - a.modified)); r.onerror = () => res([]); });
}
async function loadProject(pid) {
  const rec = await new Promise(res => { const r = db.transaction('projects').objectStore('projects').get(pid); r.onsuccess = () => res(r.result); r.onerror = () => res(null); });
  if (!rec) return false;
  P = Object.assign(newProject(), JSON.parse(rec.json)); coverData = rec.cover || null;
  if (!P.markers) P.markers = [];
  undoS = []; redoS = []; sel.clip = -1; sel.track = P.tracks[0] ? P.tracks[0].id : -1; playhead = 0;
  const ids = new Set(); P.tracks.forEach(t => t.clips.forEach(c => ids.add(c.mid)));
  for (const id of ids) { const m = MEDIA.get(id); if (m) await ensurePcm(m); }
  localStorage.setItem('wf.last', P.pid);
  return true;
}

// ------------------------------------------------------------------ import / decode
function parseId3(buf) {
  const out = {}; try {
    const u = new Uint8Array(buf, 0, Math.min(buf.byteLength, 2 << 20)); if (u[0] !== 0x49 || u[1] !== 0x44 || u[2] !== 0x33) return out;
    const ver = u[3], size = (u[6] << 21) | (u[7] << 14) | (u[8] << 7) | u[9]; let p = 10; const end = Math.min(10 + size, u.length);
    const dec = (b, enc) => new TextDecoder(enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'iso-8859-1').decode(b).replace(/\0/g, '');
    while (p + 10 < end) {
      const id = String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]); if (!/^[A-Z0-9]{4}$/.test(id)) break;
      let fs = ver === 4 ? ((u[p + 4] << 21) | (u[p + 5] << 14) | (u[p + 6] << 7) | u[p + 7]) : ((u[p + 4] << 24) | (u[p + 5] << 16) | (u[p + 6] << 8) | u[p + 7]);
      const body = u.subarray(p + 10, p + 10 + fs); p += 10 + fs; if (fs <= 0) break;
      if (id === 'TIT2') out.title = dec(body.subarray(1), body[0]); else if (id === 'TPE1') out.artist = dec(body.subarray(1), body[0]); else if (id === 'TALB') out.album = dec(body.subarray(1), body[0]);
      else if (id === 'APIC') { let i = 1; while (body[i] !== 0 && i < body.length) i++; i++; i++; if (body[0] === 1 || body[0] === 2) { while (i < body.length - 1 && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2; } else { while (body[i] !== 0 && i < body.length) i++; i++; } const img = body.subarray(i); if (img.length > 200) { let bin = ''; for (let k = 0; k < img.length; k += 8192) bin += String.fromCharCode.apply(null, img.subarray(k, k + 8192)); out.cover = 'data:' + (img[0] === 0x89 ? 'image/png' : 'image/jpeg') + ';base64,' + btoa(bin); } }
    }
  } catch (e) { } return out;
}
async function importFile(file, onProg) {
  const buf = await file.arrayBuffer(); const tags = parseId3(buf);
  const ab = await getCtx().decodeAudioData(buf.slice(0));
  const n = ab.length, L = new Float32Array(n), R = new Float32Array(n);
  L.set(ab.getChannelData(0)); R.set(ab.numberOfChannels > 1 ? ab.getChannelData(1) : ab.getChannelData(0));
  let rs = ab.sampleRate;
  const m = { id: nextMid++, name: file.name.replace(/\.[^.]+$/, ''), kind: 'file', frames: n, L, R, artist: tags.artist || '', title: tags.title || '', album: tags.album || '', bpm: 0, beatOff: 0, cover: tags.cover || null };
  if (rs !== SR) { const r = WF.resample(L, R, n, rs / SR); m.L = r.L.subarray(0, r.frames); m.R = r.R.subarray(0, r.frames); m.frames = r.frames; }
  MEDIA.set(m.id, m); await saveMedia(m); return m;
}
async function addPcmMedia(name, L, R, frames, kind) {
  const m = { id: nextMid++, name, kind, frames, L, R, artist: '', title: '', album: '', bpm: 0, beatOff: 0, cover: null };
  MEDIA.set(m.id, m); await saveMedia(m); return m;
}

// ------------------------------------------------------------------ undo
function pushUndo() { undoS.push(JSON.stringify(P)); if (undoS.length > 80) undoS.shift(); redoS = []; }
function applyJson(js) { const keep = P.pid; P = Object.assign(newProject(), JSON.parse(js)); P.pid = keep; if (!findClip(sel.clip)) sel.clip = -1; }
function undo() { if (!undoS.length) return; redoS.push(JSON.stringify(P)); applyJson(undoS.pop()); afterEdit(); }
function redo() { if (!redoS.length) return; undoS.push(JSON.stringify(P)); applyJson(redoS.pop()); afterEdit(); }

// ------------------------------------------------------------------ edit operations
const minDur = () => Math.floor(SR / 50);
const mediaFrames = c => { const m = MEDIA.get(c.mid); return m ? m.frames : c.ss + c.sl; };
function newClip(m, start) { return { id: nid(), mid: m.id, start: Math.max(0, Math.round(start)), ss: 0, sl: m.frames, ld: 0, ph: 0, fx: {}, name: m.title || m.name, color: '' }; }
function gridStep() { if (P.snapIdx === 0) return 0; if (P.snapIdx === 4) return beatFrames() * P.bpb; return beatFrames() * SNAP_DIV[P.snapIdx]; }
function splitClip(t, c, at) {
  const o = at - c.start, dur = WF.clipDur(c);
  if (o < 441 || o > dur - 441) return null;
  const r = JSON.parse(JSON.stringify(c)); r.id = nid(); r.start = at;
  const rate = WF.clipRate(c);
  if (c.ld > 0) { const nat = WF.clipNat(c); r.ld = dur - o; r.ph = (c.ph + o) % nat; c.ld = o; }
  else {
    const ss = clamp(Math.round(o * rate), 1, Math.max(1, c.sl - 1));
    if (!WF.clipRev(c)) { r.ss = c.ss + ss; r.sl = c.sl - ss; c.sl = ss; }
    else { r.ss = c.ss; r.sl = c.sl - ss; c.ss = c.ss + (c.sl - ss); c.sl = ss; }
  }
  WF.fxSet(r.fx, 'fadeIn', 0); WF.fxSet(c.fx, 'fadeOut', 0);
  t.clips.splice(t.clips.indexOf(c) + 1, 0, r); return r;
}
function trimLeft(c, d) {
  const dur = WF.clipDur(c); d = Math.max(d, -c.start); d = Math.min(d, dur - minDur());
  if (c.ld > 0) { c.start += d; c.ld -= d; const nat = WF.clipNat(c); c.ph = (((c.ph + d) % nat) + nat) % nat; return d; }
  const rate = WF.clipRate(c), media = mediaFrames(c); let ds = Math.round(d * rate);
  if (!WF.clipRev(c)) { ds = Math.max(ds, -c.ss); ds = Math.min(ds, c.sl - 1); c.ss += ds; c.sl -= ds; }
  else { ds = Math.max(ds, -(media - (c.ss + c.sl))); ds = Math.min(ds, c.sl - 1); c.sl -= ds; }
  const applied = Math.round(ds / rate); c.start += applied; return applied;
}
function shrinkTo(c, nd) { const nl = Math.max(1, Math.round(nd * WF.clipRate(c))); if (!WF.clipRev(c)) c.sl = nl; else { c.ss += c.sl - nl; c.sl = nl; } }
function setDur(c, newDur) {
  const nd = Math.max(minDur(), newDur), nat = WF.clipNat(c), media = mediaFrames(c);
  if (c.ld > 0) { if (nd <= nat) { c.ld = 0; c.ph = 0; shrinkTo(c, nd); } else c.ld = nd; return; }
  if (nd <= nat) { shrinkTo(c, nd); return; }
  const extra = Math.round((nd - nat) * WF.clipRate(c)), avail = !WF.clipRev(c) ? media - (c.ss + c.sl) : c.ss;
  if (extra <= avail) { if (!WF.clipRev(c)) c.sl += extra; else { c.ss -= extra; c.sl += extra; } } else { c.ld = nd; c.ph = 0; }
}
function deleteClip(t, c, ripple) { const s = c.start, d = WF.clipDur(c); t.clips.splice(t.clips.indexOf(c), 1); if (ripple) for (const o of t.clips) if (o.start >= s + d - 5) o.start = Math.max(0, o.start - d); }
function duplicateClip(t, c) { const d = JSON.parse(JSON.stringify(c)); d.id = nid(); d.start = WF.clipEnd(c); t.clips.splice(t.clips.indexOf(c) + 1, 0, d); return d; }
function freezeClip(t, c, at, len) {
  const right = splitClip(t, c, at); if (!right) return null;
  const f = JSON.parse(JSON.stringify(right)); f.id = nid(); f.start = at; f.ld = len; f.ph = 0;
  ['fadeIn', 'fadeOut', 'tempo', 'vari', 'pitch'].forEach(k => WF.fxSet(f.fx, k, WF.FX_DEF[k]));
  const rate = WF.clipRate(right), slice = Math.max(441, Math.floor(SR * 0.12)), span = Math.round(slice * rate);
  const s0 = !WF.clipRev(right) ? right.ss : Math.max(0, right.ss + right.sl - span);
  f.ss = s0; f.sl = Math.max(441, Math.min(span, mediaFrames(f) - s0)); f.name = 'Freeze';
  for (const o of t.clips) if (o.start >= at) o.start += len;
  t.clips.splice(t.clips.indexOf(right), 0, f); return f;
}
function cutRange(t, a, b, ripple) {
  if (b - a < 100) return;
  for (const c of t.clips.slice()) if (c.start < a && WF.clipEnd(c) > a) splitClip(t, c, a);
  for (const c of t.clips.slice()) if (c.start < b && WF.clipEnd(c) > b) splitClip(t, c, b);
  t.clips = t.clips.filter(c => !(c.start >= a && WF.clipEnd(c) <= b + 2));
  if (ripple) for (const c of t.clips) if (c.start >= b - 2) c.start = Math.max(0, c.start - (b - a));
}
function crossfadeAdjacent(t, ms) {
  const s = t.clips.slice().sort((x, y) => x.start - y.start);
  for (let i = 0; i < s.length - 1; i++) { const a = s[i], b = s[i + 1]; if (b.start - WF.clipEnd(a) > SR / 4) continue; const ov = Math.max(0, WF.clipEnd(a) - b.start); const f = Math.max(ms, ov * 1000 / SR); WF.fxSet(a.fx, 'fadeOut', f); WF.fxSet(b.fx, 'fadeIn', f); }
}
function snapFrame(f, exclude, pps) {
  if (P.snapIdx === 0) return f;
  const thr = 10 * SR / pps; let best = f, bd = thr + 1;
  const consider = v => { const d = Math.abs(v - f); if (d < bd) { bd = d; best = v; } };
  const st = gridStep(); if (st > 0) consider(Math.round((f - P.gridOffset) / st) * st + P.gridOffset);
  for (const t of P.tracks) for (const c of t.clips) { if (c === exclude) continue; consider(c.start); consider(WF.clipEnd(c)); }
  consider(playhead); consider(0); P.markers.forEach(m => consider(m.frame));
  return Math.round(best);
}
function silences(m, from, len, db, minMs) {
  const thr = Math.pow(10, db / 20), win = Math.floor(SR / 100), runs = []; let rs = -1; const end = Math.min(from + len, m.frames);
  for (let f = from; f < end; f += win) {
    let pk = 0; const e = Math.min(end, f + win); for (let i = f; i < e; i++) { const a = Math.max(Math.abs(m.L[i]), Math.abs(m.R[i])); if (a > pk) pk = a; }
    if (pk <= thr) { if (rs < 0) rs = f; } else if (rs >= 0) { if ((f - rs) * 1000 / SR >= minMs) runs.push([rs, f]); rs = -1; }
  }
  if (rs >= 0 && (end - rs) * 1000 / SR >= minMs) runs.push([rs, end]); return runs;
}
function removeSilence(t, c, db, minMs) {
  const m = MEDIA.get(c.mid); if (!m || !m.L || WF.clipRev(c) || c.ld > 0) return 0;
  const runs = silences(m, c.ss, c.sl, db, minMs), rate = WF.clipRate(c), base = c.start, s0 = c.ss; let n = 0;
  for (let i = runs.length - 1; i >= 0; i--) { const a = base + Math.round((runs[i][0] - s0) / rate) + 200, b = base + Math.round((runs[i][1] - s0) / rate) - 200; if (b - a < 400) continue; cutRange(t, a, b, true); n++; }
  return n;
}

// ------------------------------------------------------------------ rendering helpers (bounce / export)
const getMediaReady = id => { const m = MEDIA.get(id); return m && m.L ? m : null; };
async function renderRange(proj, a, b, onProg, cancel) {
  const snap = WF.buildSnap(proj, getMediaReady, true), mixer = new WF.Mixer(); mixer.snap = snap;
  const end = b > a ? b : snap.length + SR; const total = Math.max(1, end - a), chunks = []; const BL = 4096; let pos = 0, tick = 0;
  while (pos < total) {
    if (cancel && cancel.flag) throw new Error('cancelled');
    const n = Math.min(BL, total - pos), L = new Float32Array(n), R = new Float32Array(n);
    mixer.render(a + pos, n, L, R); chunks.push({ L, R, n }); pos += n;
    if (++tick % 24 === 0) { if (onProg) onProg(pos / total); await sleep(0); }
  }
  if (onProg) onProg(1);
  return { chunks, total };
}
async function bounceMix(a, b) {
  const { chunks, total } = await renderRange(P, a, b);
  const L = new Float32Array(total), R = new Float32Array(total); let o = 0;
  for (const c of chunks) { L.set(c.L.subarray(0, c.n), o); R.set(c.R.subarray(0, c.n), o); o += c.n; }
  return addPcmMedia(P.name + ' (mixdown)', L, R, total, 'bounce');
}
async function bounceClip(c) {
  const one = { bpm: P.bpm, master: {}, tracks: [{ id: 1, name: 't', mute: false, solo: false, fx: {}, duckBy: -1, clips: [Object.assign(JSON.parse(JSON.stringify(c)), { start: 0 })] }] };
  const { chunks, total } = await renderRange(one, 0, -1);
  const L = new Float32Array(total), R = new Float32Array(total); let o = 0;
  for (const k of chunks) { L.set(k.L.subarray(0, k.n), o); R.set(k.R.subarray(0, k.n), o); o += k.n; }
  return addPcmMedia((c.name || 'Clip') + ' (bounced)', L, R, total, 'bounce');
}

// ------------------------------------------------------------------ engine glue + player
class Player {
  constructor() { this.mixer = new WF.Mixer(); this.playing = false; this.pos = 0; this.end = 0; this.loop = [-1, -1]; this.node = null; this.analyser = null; this.onEnd = null; }
  ensureGraph() {
    const c = getCtx();
    if (!this.analyser) { this.analyser = c.createAnalyser(); this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0.7; this.analyser.connect(c.destination); }
    return c;
  }
  start(from, end) {
    this.stop(); const c = this.ensureGraph(); this.pos = Math.max(0, from); this.end = end; this.mixer.reset();
    const node = c.createScriptProcessor(2048, 0, 2); node.onaudioprocess = e => this.fill(e); node.connect(this.analyser); this.node = node; this.playing = true;
  }
  fill(e) {
    const oL = e.outputBuffer.getChannelData(0), oR = e.outputBuffer.getChannelData(1), N = oL.length;
    if (!this.playing) { oL.fill(0); oR.fill(0); return; }
    let off = 0;
    while (off < N) {
      let n = N - off; const ls = this.loop[0], le = this.loop[1], lo = ls >= 0 && le > ls + 1000;
      if (lo) { if (this.pos >= le) this.pos = ls; if (this.pos < le) n = Math.min(n, le - this.pos); }
      else { if (this.pos >= this.end) { oL.fill(0, off); oR.fill(0, off); this.playing = false; setTimeout(() => { this.stop(); if (this.onEnd) this.onEnd(); }, 0); return; } n = Math.min(n, this.end - this.pos); }
      this.mixer.render(this.pos, n, oL.subarray(off, off + n), oR.subarray(off, off + n)); this.pos += n; off += n;
    }
  }
  stop() { this.mixer.only = null; this.playing = false; if (this.node) { try { this.node.disconnect(); } catch (e) { } this.node.onaudioprocess = null; this.node = null; } }
  uiPos() { if (!this.playing) return this.pos; const c = actx; const lat = c ? ((c.baseLatency || 0) + (c.outputLatency || 0)) * SR : 0; return Math.max(0, Math.floor(this.pos - lat - 2048)); }
}
const player = new Player();
let busyCount = 0, refreshTimer = 0;
function refreshSnap() {
  const quick = WF.buildSnap(P, getMediaReady, false); player.mixer.snap = quick;
  if (quick.missing === 0) { $('#busy').hidden = true; return; }
  const hasMissingMedia = P.tracks.some(t => t.clips.some(c => !getMediaReady(c.mid)));
  clearTimeout(refreshTimer); $('#busy').hidden = false;
  const my = ++busyCount;
  refreshTimer = setTimeout(async () => { await nextFrame(); if (my !== busyCount) return; try { const full = WF.buildSnap(P, getMediaReady, true); if (my === busyCount) { player.mixer.snap = full; $('#busy').hidden = true; } } catch (e) { $('#busy').hidden = true; toast('Effect preparation failed: ' + e.message, 5000); } }, 120);
  if (hasMissingMedia && quick.missing > 0) { /* clips whose audio is gone stay silent */ }
}
function afterEdit() { scheduleSave(); refreshSnap(); WF.trimPrepCache(P); if (window.uiRefresh) uiRefresh(); tlView.draw(); }
function edit(fn) { pushUndo(); fn(); afterEdit(); }

// ------------------------------------------------------------------ timeline canvas
class TimelineView {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.pps = 70; this.sx = 0; this.sy = 0; this.headerW = 120; this.rulerH = 34;
    this.mode = null; this.drag = null; this.dpr = window.devicePixelRatio || 1; this.rows = new Map();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    canvas.addEventListener('mousedown', e => this.down(e)); window.addEventListener('mousemove', e => this.move(e)); window.addEventListener('mouseup', e => this.up(e));
    canvas.addEventListener('wheel', e => this.wheel(e), { passive: false }); canvas.addEventListener('contextmenu', e => { e.preventDefault(); this.ctxMenu(e); });
    canvas.addEventListener('dblclick', e => this.dbl(e));
    canvas.addEventListener('dragover', e => { e.preventDefault(); }); canvas.addEventListener('drop', e => this.dropMedia(e));
    this.resize();
  }
  get th() { return P.trackH; }
  resize() { const r = this.cv.parentElement.getBoundingClientRect(); this.w = r.width; this.h = r.height; this.cv.width = Math.floor(r.width * this.dpr); this.cv.height = Math.floor(r.height * this.dpr); this.draw(); }
  xOf(f) { return this.headerW + f * this.pps / SR - this.sx; }
  frameAt(x) { return Math.floor((x - this.headerW + this.sx) * SR / this.pps); }
  trackAt(y) { return Math.floor((y - this.rulerH + this.sy) / this.th); }
  top(i) { return this.rulerH + i * this.th - this.sy; }
  clamp() { const maxY = Math.max(0, P.tracks.length * this.th - (this.h - this.rulerH)); this.sy = clamp(this.sy, 0, maxY); if (this.sx < 0) this.sx = 0; }
  zoom(f, fx) { const x = fx === undefined ? this.headerW + (this.w - this.headerW) / 2 : fx; const tf = (x - this.headerW + this.sx) / this.pps; this.pps = clamp(this.pps * f, 2, 4000); this.sx = Math.max(0, this.headerW + tf * this.pps - x); this.draw(); }
  fit() { const len = Math.max(projLength(), SR * 5); this.pps = clamp((this.w - this.headerW) * 0.92 * SR / len, 2, 4000); this.sx = 0; this.draw(); }
  ensureVisible(f) { const x = this.xOf(f); if (x > this.w - 40 || x < this.headerW) this.sx = Math.max(0, f * this.pps / SR - (this.w - this.headerW) * 0.15); }
  clipAt(x, y) {
    const ti = this.trackAt(y); if (ti < 0 || ti >= P.tracks.length) return null; const t = P.tracks[ti], f = this.frameAt(x);
    for (let i = t.clips.length - 1; i >= 0; i--) { const c = t.clips[i]; if (f >= c.start && f < WF.clipEnd(c)) return { t, c, ti }; } return null;
  }
  btnRect(ti, k) { const y = this.top(ti) + this.th - 26; return [10 + k * 26, y, 22, 22]; }
  // ---- drawing
  draw() {
    const g = this.g, dpr = this.dpr, w = this.w, h = this.h; if (!w) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#07061a'; g.fillRect(0, 0, w, h); this.clamp();
    const th = this.th, hw = this.headerW;
    g.save(); g.beginPath(); g.rect(hw, this.rulerH, w - hw, h - this.rulerH); g.clip();
    P.tracks.forEach((t, i) => { const y = this.top(i); if (y + th < this.rulerH || y > h) return; g.fillStyle = i % 2 ? '#0f1524' : '#100e2c'; g.fillRect(hw, y, w - hw, th - 1); });
    this.drawGrid(g);
    P.tracks.forEach((t, i) => { const y = this.top(i); if (y + th < this.rulerH || y > h) return; t.clips.forEach(c => this.drawClip(g, t, i, c)); if (t.mute) { g.fillStyle = 'rgba(10,14,23,.45)'; g.fillRect(hw, y, w - hw, th - 1); } });
    if (P.loop[0] >= 0 && P.loop[1] > P.loop[0]) { g.fillStyle = 'rgba(92,225,255,.1)'; g.fillRect(this.xOf(P.loop[0]), this.rulerH, this.xOf(P.loop[1]) - this.xOf(P.loop[0]), h); }
    g.strokeStyle = 'rgba(167,139,250,.5)'; P.markers.forEach(m => { const x = this.xOf(m.frame); if (x > hw && x < w) { g.beginPath(); g.moveTo(x, this.rulerH); g.lineTo(x, h); g.stroke(); } });
    g.restore();
    this.drawRuler(g);
    const px = this.xOf(playhead);
    if (px >= hw - 1 && px <= w) { g.fillStyle = '#fff'; g.fillRect(px - 1, 0, 2, h); g.beginPath(); g.moveTo(px - 6, 0); g.lineTo(px + 6, 0); g.lineTo(px, 10); g.fill(); g.beginPath(); g.arc(px, h - 16, 9, 0, 7); g.fill(); }
    this.drawHeaders(g);
  }
  drawGrid(g) {
    const bf = beatFrames(), bp = bf * this.pps / SR; if (bp < 3) return;
    const f0 = this.frameAt(this.headerW), f1 = this.frameAt(this.w); let k = Math.floor((f0 - P.gridOffset) / bf) - 1, guard = 0;
    while (guard++ < 1200) { const fr = P.gridOffset + k * bf; if (fr > f1) break; const bar = ((k % P.bpb) + P.bpb) % P.bpb === 0; if (bar || bp >= 9) { const x = Math.round(this.xOf(fr)) + 0.5; g.strokeStyle = bar ? 'rgba(160,180,220,.28)' : 'rgba(160,180,220,.1)'; g.beginPath(); g.moveTo(x, this.rulerH); g.lineTo(x, this.h); g.stroke(); } k++; }
  }
  drawRuler(g) {
    const hw = this.headerW, w = this.w, rh = this.rulerH;
    g.fillStyle = '#1b1745'; g.fillRect(0, 0, w, rh);
    if (P.loop[0] >= 0 && P.loop[1] > P.loop[0]) { g.fillStyle = 'rgba(92,225,255,.6)'; const a = Math.max(hw, this.xOf(P.loop[0])), b = Math.min(w, this.xOf(P.loop[1])); g.fillRect(a, rh * 0.55, Math.max(0, b - a), rh * 0.45); }
    g.save(); g.beginPath(); g.rect(hw, 0, w - hw, rh); g.clip(); g.font = '10px Segoe UI, sans-serif';
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]; let iv = 600; for (const s of steps) if (s * this.pps >= 70) { iv = s; break; }
    let t = Math.max(0, Math.floor(this.frameAt(hw) / SR / iv) * iv), guard = 0; g.fillStyle = '#9d9bd1'; g.strokeStyle = '#342e78';
    while (guard++ < 500) { const x = this.xOf(Math.round(t * SR)); if (x > w) break; g.beginPath(); g.moveTo(x + .5, rh * .28); g.lineTo(x + .5, rh * .55); g.stroke(); const m = Math.floor(t / 60), s = t - m * 60; g.fillText(iv < 1 ? m + ':' + s.toFixed(1).padStart(4, '0') : m + ':' + String(Math.floor(s)).padStart(2, '0'), x + 3, rh * .45); t += iv; }
    const bf = beatFrames(), barPx = bf * P.bpb * this.pps / SR;
    if (barPx > 30) { g.fillStyle = '#b06cff'; let k = Math.max(0, Math.floor((this.frameAt(hw) - P.gridOffset) / bf) - P.bpb); k -= k % P.bpb; guard = 0; while (guard++ < 500) { const x = this.xOf(Math.round(P.gridOffset + k * bf)); if (x > w) break; if (k >= 0) { g.strokeStyle = 'rgba(167,139,250,.6)'; g.beginPath(); g.moveTo(x + .5, rh * .62); g.lineTo(x + .5, rh); g.stroke(); g.fillText(String(k / P.bpb + 1), x + 3, rh * .92); } k += P.bpb; } }
    P.markers.forEach(m => { const x = this.xOf(m.frame); if (x < hw - 20 || x > w) return; g.fillStyle = '#b06cff'; g.beginPath(); g.moveTo(x, rh * .5); g.lineTo(x + 7, rh * .62); g.lineTo(x, rh * .75); g.fill(); g.fillRect(x - 1, rh * .5, 2, rh * .5); g.fillText(m.name, x + 9, rh * .66); });
    g.restore(); g.fillStyle = '#100e2c'; g.fillRect(0, 0, hw, rh); g.fillStyle = '#9d9bd1'; g.font = '11px Segoe UI, sans-serif'; g.fillText(fmtVal(P.bpm, 0.1) + ' BPM  ' + P.bpb + '/4', 10, rh * .62);
    g.strokeStyle = '#342e78'; g.beginPath(); g.moveTo(0, rh + .5); g.lineTo(w, rh + .5); g.stroke();
  }
  drawHeaders(g) {
    const hw = this.headerW, th = this.th; g.save(); g.beginPath(); g.rect(0, this.rulerH, hw, this.h - this.rulerH); g.clip();
    P.tracks.forEach((t, i) => {
      const y = this.top(i); if (y + th < this.rulerH || y > this.h) return; const s = t.id === sel.track;
      g.fillStyle = s ? '#1c2a44' : '#1b1745'; g.fillRect(0, y, hw, th - 1); g.fillStyle = t.color; g.fillRect(0, y, 4, th - 1);
      g.fillStyle = '#eef0ff'; g.font = 'bold 12px Segoe UI, sans-serif'; let nm = t.name; while (nm.length > 2 && g.measureText(nm).width > hw - 20) nm = nm.slice(0, -2); g.fillText(nm === t.name ? nm : nm + '..', 10, y + 18);
      const labs = ['M', 'S', 'L'], acts = [t.mute, t.solo, t.lock], cols = ['#fbbf24', '#34d399', '#f87171'];
      for (let k = 0; k < 3; k++) { const [bx, by, bw, bh] = this.btnRect(i, k); g.fillStyle = acts[k] ? cols[k] : '#0f1524'; g.beginPath(); g.roundRect ? g.roundRect(bx, by, bw, bh, 5) : g.rect(bx, by, bw, bh); g.fill(); g.fillStyle = acts[k] ? '#07061a' : '#9d9bd1'; g.font = 'bold 11px Segoe UI, sans-serif'; g.fillText(labs[k], bx + 7, by + 15); }
      g.strokeStyle = '#342e78'; g.beginPath(); g.moveTo(0, y + th - .5); g.lineTo(hw, y + th - .5); g.stroke();
    });
    g.restore(); g.strokeStyle = '#342e78'; g.beginPath(); g.moveTo(hw + .5, this.rulerH); g.lineTo(hw + .5, this.h); g.stroke();
  }
  mixc(a, b, t) { const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16); const r = (x, s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t); return 'rgb(' + r(0, 16) + ',' + r(0, 8) + ',' + r(0, 0) + ')'; }
  drawClip(g, t, ti, c) {
    const hw = this.headerW, l = this.xOf(c.start), r = this.xOf(WF.clipEnd(c)); if (r < hw || l > this.w) return;
    const top = this.top(ti) + 3, bot = this.top(ti) + this.th - 4, base = c.color || t.color, rad = 7, sx = c.id === sel.clip;
    g.fillStyle = this.mixc(base, '#07061a', 0.74); g.beginPath(); g.roundRect ? g.roundRect(l, top, Math.max(2, r - l), bot - top, rad) : g.rect(l, top, r - l, bot - top); g.fill();
    g.save(); g.beginPath(); g.rect(Math.max(l, hw), top, Math.min(r, this.w) - Math.max(l, hw), bot - top); g.clip();
    const m = MEDIA.get(c.mid);
    if (m && m.L && r - l > 2) this.drawWave(g, c, m, l, r, top, bot, this.mixc(base, '#ffffff', 0.35));
    else if (m && !m.L) { g.fillStyle = '#9d9bd1'; g.font = '10px Segoe UI'; g.fillText('loading...', l + 6, (top + bot) / 2); }
    if (c.ld > 0) { const natPx = WF.clipNat(c) * this.pps / SR; if (natPx > 8) { g.strokeStyle = 'rgba(255,255,255,.55)'; let x = l - c.ph * this.pps / SR + natPx; for (let k = 0; k < 400 && x < r; k++, x += natPx) if (x > l + 2) { g.beginPath(); g.moveTo(x + .5, top + 2); g.lineTo(x + .5, bot - 2); g.stroke(); } } }
    const fi = WF.fxGet(c.fx, 'fadeIn') * this.pps / 1000, fo = WF.fxGet(c.fx, 'fadeOut') * this.pps / 1000;
    g.fillStyle = 'rgba(10,14,23,.5)'; if (fi > 1) { g.beginPath(); g.moveTo(l, top); g.lineTo(l + fi, top); g.lineTo(l, bot); g.fill(); } if (fo > 1) { g.beginPath(); g.moveTo(r, top); g.lineTo(r - fo, top); g.lineTo(r, bot); g.fill(); }
    g.fillStyle = '#fff'; g.font = 'bold 10.5px Segoe UI, sans-serif'; g.fillText(c.name || 'clip', Math.max(l, hw) + 6, top + 13);
    const b = []; const fx = c.fx; if (WF.fxGet(fx, 'tempo') !== 1) b.push(WF.fxGet(fx, 'tempo').toFixed(2) + 'x'); if (WF.fxGet(fx, 'vari') !== 1) b.push('vari ' + WF.fxGet(fx, 'vari').toFixed(2)); if (WF.fxGet(fx, 'pitch') !== 0) b.push((WF.fxGet(fx, 'pitch') > 0 ? '+' : '') + WF.fxGet(fx, 'pitch').toFixed(1) + 'st'); if (WF.clipRev(c)) b.push('REV'); if (c.ld > 0) b.push('LOOP'); if (Object.keys(fx).length) b.push('FX');
    if (b.length) { g.fillStyle = '#5ce1ff'; g.font = '9px Segoe UI'; g.fillText(b.join(' '), Math.max(l, hw) + 6, bot - 5); }
    g.restore();
    g.strokeStyle = sx ? '#fff' : this.mixc(base, '#07061a', 0.3); g.lineWidth = sx ? 2 : 1; g.beginPath(); g.roundRect ? g.roundRect(l, top, Math.max(2, r - l), bot - top, rad) : g.rect(l, top, r - l, bot - top); g.stroke(); g.lineWidth = 1;
    if (sx) { g.fillStyle = '#fff'; const hh = (bot - top) * 0.22, mid = (top + bot) / 2; g.fillRect(l - 1, mid - hh, 5, hh * 2); g.fillRect(r - 4, mid - hh, 5, hh * 2); g.fillStyle = '#5ce1ff'; g.beginPath(); g.arc(l + Math.max(fi, 8), top + 9, 6, 0, 7); g.fill(); g.beginPath(); g.arc(r - Math.max(fo, 8), top + 9, 6, 0, 7); g.fill(); }
  }
  drawWave(g, c, m, l, r, top, bot, color) {
    const hw = this.headerW, x0 = Math.max(l, hw), x1 = Math.min(r, this.w), mid = (top + bot) / 2 + 3, gv = Math.min(3, Math.pow(10, WF.fxGet(c.fx, 'gainDb') / 20)), amp = (bot - top) * 0.42 * gv;
    const rate = WF.clipRate(c), nat = WF.clipNat(c), fpp = SR / this.pps, span = Math.max(1, Math.floor(fpp * 2 * rate)), rev = WF.clipRev(c), L = m.L, R = m.R;
    g.strokeStyle = color; g.lineWidth = 1.2; g.beginPath();
    for (let x = x0; x < x1; x += 2) {
      let tf = (x - l) * fpp; if (c.ld > 0) tf = (tf + c.ph) % nat; const so = Math.floor(tf * rate); let a, b; if (!rev) { a = c.ss + so; b = a + span; } else { b = c.ss + c.sl - so; a = b - span; }
      a = Math.max(0, a); b = Math.min(m.frames, Math.max(b, a + 1)); let mn = 0, mx = 0; const stp = Math.max(1, Math.floor((b - a) / 48));
      for (let i = a; i < b; i += stp) { const v1 = L[i], v2 = R[i]; if (v1 < mn) mn = v1; if (v1 > mx) mx = v1; if (v2 < mn) mn = v2; if (v2 > mx) mx = v2; }
      g.moveTo(x + .5, mid - mx * amp - .5); g.lineTo(x + .5, mid - mn * amp + .5);
    }
    g.stroke(); g.lineWidth = 1;
  }
  // ---- interaction
  pos(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  down(e) {
    if (e.button !== 0) return; const [x, y] = this.pos(e); getCtx(); this.drag = { x, y, lx: x, ly: y, moved: false, began: false };
    const onHandle = x >= this.headerW && y > this.h - 36 && Math.abs(x - this.xOf(playhead)) < 22;
    if (onHandle || (y >= this.rulerH && x >= this.headerW && Math.abs(x - this.xOf(playhead)) < 8 && !this.clipAt(x, y))) { if (player.playing && !recState) stopPlay(); this.mode = 'ruler'; return; }
    if (y < this.rulerH && x >= this.headerW) { if (player.playing && !recState) stopPlay(); this.mode = 'ruler'; seekTo(Math.max(0, this.frameAt(x))); return; }
    if (x < this.headerW && y >= this.rulerH) { this.mode = 'header'; return; }
    if (x < this.headerW) { this.mode = null; return; }
    const hit = this.clipAt(x, y);
    if (!hit) { this.mode = 'empty'; this.drag.t = P.tracks[this.trackAt(y)] || null; return; }
    this.drag.t = hit.t; this.drag.c = hit.c; this.drag.o = { start: hit.c.start, ss: hit.c.ss, sl: hit.c.sl, ld: hit.c.ld, ph: hit.c.ph }; this.mode = 'clip';
    const c = hit.c;
    if (c.id === sel.clip && !hit.t.lock) {
      const l = this.xOf(c.start), r = this.xOf(WF.clipEnd(c)), top = this.top(hit.ti) + 3, fi = WF.fxGet(c.fx, 'fadeIn') * this.pps / 1000, fo = WF.fxGet(c.fx, 'fadeOut') * this.pps / 1000;
      if (Math.hypot(x - (l + Math.max(fi, 8)), y - (top + 9)) < 11) { this.mode = 'fadein'; return; }
      if (Math.hypot(x - (r - Math.max(fo, 8)), y - (top + 9)) < 11) { this.mode = 'fadeout'; return; }
      const edge = Math.min(10, (r - l) / 3); if (x - l < edge) { this.mode = 'trimL'; return; } if (r - x < edge) { this.mode = 'trimR'; return; }
    }
  }
  begin() { if (!this.drag.began) { pushUndo(); this.drag.began = true; } }
  move(e) {
    if (!this.mode) { this.hover(e); return; } const [x, y] = this.pos(e), d = this.drag, dx = x - d.x, dy = y - d.y; if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
    const c = d.c;
    if (this.mode === 'ruler') { seekTo(Math.max(0, this.frameAt(x))); return; }
    if ((this.mode === 'empty' || this.mode === 'header') && d.moved) { this.mode = 'scroll'; }
    if (this.mode === 'clip' && d.moved) { if (d.t.lock) { this.mode = 'scroll'; } else { sel.clip = c.id; sel.track = d.t.id; this.mode = 'move'; } }
    if (this.mode === 'scroll') { this.sx -= x - d.lx; this.sy -= y - d.ly; this.clamp(); this.draw(); }
    else if (this.mode === 'move') {
      this.begin(); const raw = Math.max(0, d.o.start + Math.round(dx * SR / this.pps)), dur = WF.clipDur(c), s1 = snapFrame(raw, c, this.pps), e1 = snapFrame(raw + dur, c, this.pps) - dur;
      c.start = Math.max(0, Math.abs(s1 - raw) <= Math.abs(e1 - raw) ? s1 : e1);
      const ti = this.trackAt(y), owner = trackOf(c.id); if (ti >= 0 && ti < P.tracks.length && owner && P.tracks[ti] !== owner && !P.tracks[ti].lock) { owner.clips.splice(owner.clips.indexOf(c), 1); P.tracks[ti].clips.push(c); sel.track = P.tracks[ti].id; d.t = P.tracks[ti]; }
      this.draw();
    } else if (this.mode === 'trimL' && d.moved) { this.begin(); Object.assign(c, d.o); const target = snapFrame(Math.max(0, d.o.start + Math.round(dx * SR / this.pps)), c, this.pps); trimLeft(c, target - d.o.start); this.draw(); }
    else if (this.mode === 'trimR' && d.moved) { this.begin(); Object.assign(c, d.o); const target = snapFrame(WF.clipEnd(c) + Math.round(dx * SR / this.pps), c, this.pps); setDur(c, target - c.start); this.draw(); }
    else if (this.mode === 'fadein') { this.begin(); const ms = clamp((x - this.xOf(c.start)) * 1000 / this.pps, 0, Math.min(10000, WF.clipDur(c) * 1000 / SR)); WF.fxSet(c.fx, 'fadeIn', Math.round(ms / 10) * 10); this.draw(); }
    else if (this.mode === 'fadeout') { this.begin(); const ms = clamp((this.xOf(WF.clipEnd(c)) - x) * 1000 / this.pps, 0, Math.min(10000, WF.clipDur(c) * 1000 / SR)); WF.fxSet(c.fx, 'fadeOut', Math.round(ms / 10) * 10); this.draw(); }
    d.lx = x; d.ly = y;
  }
  hover(e) { const [x, y] = this.pos(e); let cur = 'default'; if (x > this.headerW && y > this.rulerH) { const h = this.clipAt(x, y); cur = h ? (h.c.id === sel.clip ? 'grab' : 'pointer') : 'default'; if (h && h.c.id === sel.clip) { const l = this.xOf(h.c.start), r = this.xOf(WF.clipEnd(h.c)); if (x - l < 8 || r - x < 8) cur = 'ew-resize'; } } this.cv.style.cursor = cur; }
  up(e) {
    if (this.mode && this.mode !== 'header' && player.playing && !recState) stopPlay();
    if (!this.mode) return; const d = this.drag, m = this.mode, c = d.c, [x, y] = this.pos(e); this.mode = null;
    if (m === 'clip' && !d.moved) { sel.clip = c.id; sel.track = d.t.id; if (window.uiRefresh) uiRefresh(); this.draw(); }
    else if (m === 'empty' && !d.moved) { sel.clip = -1; if (d.t) sel.track = d.t.id; seekTo(Math.max(0, this.frameAt(x))); if (window.uiRefresh) uiRefresh(); this.draw(); }
    else if (m === 'header' && !d.moved) {
      const ti = this.trackAt(d.y), t = P.tracks[ti]; if (t) { let hit = -1; for (let k = 0; k < 3; k++) { const [bx, by, bw, bh] = this.btnRect(ti, k); if (d.x >= bx && d.x <= bx + bw && d.y >= by && d.y <= by + bh) hit = k; } if (hit >= 0) { pushUndo(); if (hit === 0) t.mute = !t.mute; else if (hit === 1) t.solo = !t.solo; else t.lock = !t.lock; afterEdit(); } else { sel.track = t.id; if (window.uiRefresh) uiRefresh(); this.draw(); } }
    } else if (['move', 'trimL', 'trimR', 'fadein', 'fadeout'].includes(m) && d.began) afterEdit();
  }
  wheel(e) {
    e.preventDefault(); const [x] = this.pos(e);
    if (e.ctrlKey || e.metaKey) this.zoom(e.deltaY < 0 ? 1.15 : 0.87, x);
    else if (e.shiftKey) { this.sx = Math.max(0, this.sx + e.deltaY + e.deltaX); this.draw(); }
    else { this.sy += e.deltaY; this.sx = Math.max(0, this.sx + e.deltaX); this.draw(); }
  }
  dbl(e) { const [x, y] = this.pos(e); const h = this.clipAt(x, y); if (h) { sel.clip = h.c.id; sel.track = h.t.id; const f = this.frameAt(x); edit(() => { const r = splitClip(h.t, h.c, f); if (r) sel.clip = r.id; }); } }
  ctxMenu(e) {
    const [x, y] = this.pos(e), f = Math.max(0, this.frameAt(x));
    if (x < this.headerW && y > this.rulerH) { const t = P.tracks[this.trackAt(y)]; if (t) { sel.track = t.id; this.draw(); showMenu(e.clientX, e.clientY, trackMenu(t)); } return; }
    if (y < this.rulerH) { showMenu(e.clientX, e.clientY, [['Add marker here', () => addMarker(f)], ['Set loop start here', () => edit(() => { P.loop[0] = f; if (P.loop[1] <= f) P.loop[1] = f + Math.round(beatFrames() * 4); loopOn = true; applyLoop(); })], ['Set loop end here', () => edit(() => { P.loop[1] = f; if (P.loop[0] < 0 || P.loop[0] >= f) P.loop[0] = Math.max(0, f - Math.round(beatFrames() * 4)); loopOn = true; applyLoop(); })], ['Clear loop region', () => edit(() => { P.loop = [-1, -1]; loopOn = false; applyLoop(); })], ['Clear markers', () => edit(() => { P.markers = []; })]]); return; }
    const h = this.clipAt(x, y);
    if (h) { sel.clip = h.c.id; sel.track = h.t.id; if (window.uiRefresh) uiRefresh(); this.draw(); showMenu(e.clientX, e.clientY, clipMenu(h.t, h.c, f)); }
    else { const ti = this.trackAt(y); showMenu(e.clientX, e.clientY, [[clipboard ? 'Paste here' : null, () => pasteAt(f, ti)], ['Add marker here', () => addMarker(f)], ['Add audio here', () => { seekTo(f); openAddAudio(); }], ['Add track', addTrackCmd]]); }
  }
  dropMedia(e) {
    e.preventDefault(); const id = parseInt(e.dataTransfer.getData('text/wf-media'), 10); if (!id) return; const m = MEDIA.get(id); if (!m) return;
    const [x, y] = this.pos(e); const f = Math.max(0, this.frameAt(x)), ti = clamp(this.trackAt(y), 0, P.tracks.length - 1);
    addMediaClip(m, f, P.tracks[ti] ? P.tracks[ti].id : -1);
  }
}


// ------------------------------------------------------------------ .audcut project files (shared with the Android app)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function buildZip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0, csize = 0;
  for (const f of files) {
    const nameB = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nameB.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nameB, f.data);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, nameB.length, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, nameB); csize += 46 + nameB.length; offset += 30 + nameB.length + size;
  }
  const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/octet-stream' });
}
function readZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This is not an AudCut project file (not a zip)');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = new Map(), dec = new TextDecoder();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Project file is damaged');
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true); files.set(name, { method, csize, start });
  }
  return {
    files, async get(name) {
      const f = files.get(name); if (!f) return null; const raw = u8.subarray(f.start, f.start + f.csize); if (f.method === 0) return raw;
      if (f.method === 8) { const ds = new DecompressionStream('deflate-raw'); return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer()); }
      throw new Error('Unsupported compression in project file');
    }
  };
}
function dataUrlToBytes(u) { const bin = atob(u.split(',')[1]); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; }
function bytesToDataUrl(u8, mime) { let bin = ''; for (let k = 0; k < u8.length; k += 8192) bin += String.fromCharCode.apply(null, u8.subarray(k, k + 8192)); return 'data:' + mime + ';base64,' + btoa(bin); }
function toInterchange(proj, mediaIds) {
  return {
    format: 'audcut-project', version: 1, app: 'AudCut PC', name: proj.name, title: proj.title, artist: proj.artist, album: proj.album, year: proj.year, genre: proj.genre,
    bpm: proj.bpm, beatsPerBar: proj.bpb, snapIdx: proj.snapIdx, gridOffset: proj.gridOffset, loopStart: proj.loop[0], loopEnd: proj.loop[1], hasCover: !!(proj.hasCover && coverData), master: proj.master,
    tracks: proj.tracks.map(t => ({ id: t.id, name: t.name, color: t.color, mute: t.mute, solo: t.solo, lock: t.lock, duckBy: t.duckBy, duckAmt: t.duckAmt, fx: t.fx, clips: t.clips.map(c => ({ id: c.id, media: c.mid, start: c.start, srcStart: c.ss, srcLen: c.sl, loopDur: c.ld, phase: c.ph || 0, name: c.name || '', color: c.color || '', fx: c.fx })) })),
    markers: proj.markers.map(m => ({ frame: m.frame, name: m.name })),
    media: mediaIds.map(id => { const m = MEDIA.get(id); return { id: m.id, name: m.name, title: m.title || '', artist: m.artist || '', album: m.album || '', bpm: m.bpm || 0, beatOff: m.beatOff || 0, kind: m.kind || 'file', frames: m.frames, file: 'media/' + m.id + '.wav', cover: m.cover ? 'media/' + m.id + '.jpg' : null }; })
  };
}
async function exportAudcutBlob(onProg) {
  await saveNow(); const used = []; P.tracks.forEach(t => t.clips.forEach(c => { if (MEDIA.has(c.mid) && !used.includes(c.mid)) used.push(c.mid); }));
  const files = [{ name: 'project.json', data: new TextEncoder().encode(JSON.stringify(toInterchange(P, used))) }];
  if (P.hasCover && coverData) files.push({ name: 'cover.jpg', data: dataUrlToBytes(coverData) });
  let i = 0;
  for (const id of used) {
    const m = MEDIA.get(id); if (!(await ensurePcm(m))) continue;
    const wav = WF.encodeWav([{ L: m.L, R: m.R, n: m.frames }], m.frames, 16, false, {}, true);
    files.push({ name: 'media/' + id + '.wav', data: new Uint8Array(await wav.arrayBuffer()) });
    if (m.cover) files.push({ name: 'media/' + id + '.jpg', data: dataUrlToBytes(m.cover) });
    if (onProg) onProg(++i / used.length); await sleep(0);
  }
  return buildZip(files);
}
async function importAudcutBuffer(buf, onProg) {
  const z = readZip(buf), pj = await z.get('project.json'); if (!pj) throw new Error('This is not an AudCut project file');
  const o = JSON.parse(new TextDecoder().decode(pj)); if (o.format !== 'audcut-project') throw new Error('This is not an AudCut project file');
  const idMap = new Map(), list = o.media || []; let k = 0;
  for (const mo of list) {
    const wb = await z.get(mo.file || ('media/' + mo.id + '.wav')); if (!wb) continue;
    const ab = await getCtx().decodeAudioData(wb.buffer.slice(wb.byteOffset, wb.byteOffset + wb.byteLength)); const n = ab.length, L = new Float32Array(n), R = new Float32Array(n);
    L.set(ab.getChannelData(0)); R.set(ab.numberOfChannels > 1 ? ab.getChannelData(1) : ab.getChannelData(0));
    const m = { id: nextMid++, name: mo.name || 'Audio', kind: mo.kind || 'file', frames: n, L, R, artist: mo.artist || '', title: mo.title || '', album: mo.album || '', bpm: mo.bpm || 0, beatOff: mo.beatOff || 0, cover: null };
    if (mo.cover) { const cb = await z.get(mo.cover); if (cb) m.cover = bytesToDataUrl(cb, 'image/jpeg'); }
    MEDIA.set(m.id, m); await saveMedia(m); idMap.set(mo.id, m.id); if (onProg) onProg(++k / Math.max(1, list.length));
  }
  await saveNow();
  const np = newProject(); np.name = o.name || 'Imported project'; ['title', 'artist', 'album', 'year', 'genre'].forEach(f => { np[f] = o[f] || ''; });
  np.bpm = o.bpm || 120; np.bpb = o.beatsPerBar || 4; np.snapIdx = o.snapIdx === undefined ? 1 : o.snapIdx; np.gridOffset = o.gridOffset || 0; np.loop = [o.loopStart === undefined ? -1 : o.loopStart, o.loopEnd === undefined ? -1 : o.loopEnd]; np.master = o.master || {};
  let maxId = 0;
  (o.tracks || []).forEach((t, i) => {
    maxId = Math.max(maxId, t.id);
    const clips = (t.clips || []).filter(c => idMap.has(c.media)).map(c => { maxId = Math.max(maxId, c.id); return { id: c.id, mid: idMap.get(c.media), start: c.start, ss: c.srcStart, sl: c.srcLen, ld: c.loopDur || 0, ph: c.phase || 0, fx: c.fx || {}, name: c.name || '', color: c.color || '' }; });
    np.tracks.push({ id: t.id, name: t.name || 'Track', color: t.color || TRACK_COLORS[i % TRACK_COLORS.length], mute: !!t.mute, solo: !!t.solo, lock: !!t.lock, fx: t.fx || {}, duckBy: t.duckBy == null ? -1 : t.duckBy, duckAmt: t.duckAmt == null ? 0.6 : t.duckAmt, clips });
  });
  np.markers = (o.markers || []).map(m => ({ frame: m.frame, name: m.name })); np.nextId = maxId + 1;
  const cv = await z.get('cover.jpg'); coverData = cv ? bytesToDataUrl(cv, 'image/jpeg') : null; np.hasCover = !!cv;
  P = np; if (!P.tracks.length) addTrack(); undoS = []; redoS = []; sel.clip = -1; sel.track = P.tracks[0].id; playhead = 0; await saveNow(); return P.name;
}
