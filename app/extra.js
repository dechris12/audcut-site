// Auto-tune, instruments, auto beat and one-tap master for AudCut PC.
(function () {
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const STYLES = {"Afrobeats": ["x.x.......x..x..", "........x.......", "...x..x....x..x.", "x.xxx.xxx.xxx.xx", "", "", "", "x.x.......x..x.."], "Afrobeats bounce": ["x..x..x.x..x..x.", "", "....x.......x...", "x..x.xx.x..x.xx.", "", "", "", "x..x..x...x.x..."], "Afro pop": ["x.....x...x.....", "....x.......x...", "..x..x..x..x..x.", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "", "x.....x...x....."], "Afro drill": ["x.....x.....x...", "", "........x.......", "x.xxx.x.x.xxx.xx", "", "..........x..x.x", "", "x..x..x...x.x..."], "Afro swing": ["x.....x...x.....", "....x.......x...", "", "x.xxx.xxx.xxx.xx", "......x.......x.", "", "", "x.x.......x..x.."], "Afro fusion": ["x.x.......x..x..", "....x.......x...", "..x..x..x..x..x.", "x..x.xx.x..x.xx.", "..x...x...x...x.", "", "...x..x....x.x..", "x..x..x...x.x..."], "Amapiano": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "", "", "...x..x....x.x..", "x..x..x...x.x..."], "Amapiano log drum": ["x...x...x...x...", "", "..x..x..x..x..x.", "x.x.x.x.x.x.x.x.", "", "", "..........x..x.x", "x..x..x...x.x..."], "Amapiano soft": ["x...x...x...x...", "", "..x..x..x..x..x.", "..x...x...x...x.", "", "", "", "...x..x....x.x.."], "Dancehall": ["x...x...x...x...", "...x..x....x..x.", "", "x.x.x.x.x.x.x.x.", "", "", "", "x..x..x.x..x..x."], "Dancehall bounce": ["x..x..x.x..x..x.", "...x..x....x..x.", "", "..x...x...x...x.", "......x.......x.", "", "", "x..x..x.x..x..x."], "Ragga": ["x...x...x...x...", "", "...x..x....x..x.", "..x...x...x...x.", "", "", "..x..x..x..x..x.", "x..x..x.x..x..x."], "Reggaeton": ["x...x...x...x...", "...x..x....x..x.", "", "x.x.x.x.x.x.x.x.", "", "", "", ""], "Dembow": ["x...x...x...x...", "...x..x....x..x.", "...x..x....x..x.", "x.x.x.x.x.x.x.x.", "", "", "x...x...x...x...", "x..x..x.x..x..x."], "Reggae one drop": ["........x.......", "", "........x.......", "x.x.x.x.x.x.x.x.", "", "", "", "x.......x......."], "Trap": ["x.....x.....x...", "........x.......", "........x.......", "x.xxx.x.x.xxx.xx", "", "..........x..x.x", "", "x.....x.....x..."], "Trap hard": ["x.x.......x..x..", "", "........x.......", "xxxxxxxxxxxxxxxx", "", "", "..........x..x.x", "x..x..x...x.x..."], "Trap slow": ["x.........x.....", "", "........x.......", "x.xxx.x.x.xxx.xx", "", "", "", "x.........x....."], "UK drill": ["x.....x.....x...", "........x.......", "", "x.xxx.xxx.xxx.xx", "", "..........x..x.x", "", "x..x..x...x.x..."], "NY drill": ["x.x.......x..x..", "", "........x.......", "x.xxx.xxx.xxx.xx", "", "...x..x....x.x..", "...x..x....x.x..", "x..x..x...x.x..."], "Hip hop": ["x.....x...x.....", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "", "", "", "x.......x......."], "Boom bap": ["x.x.......x..x..", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "", ""], "Old school": ["x.....x...x.....", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", ""], "Lo-fi hip hop": ["x.....x...x.....", "....x.......x...", "", "..x...x...x...x.", "", "", "", "x.......x......."], "West coast": ["x.....x...x.....", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "x...x...x...x...", "x.....x...x....."], "Phonk": ["x.x.......x..x..", "....x.......x...", "....x.......x...", "xxxxxxxxxxxxxxxx", "", "", "x.xxx.xxx.xxx.xx", "x.x.......x..x.."], "R&B": ["x.........x.....", "", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", "x.........x....."], "R&B slow jam": ["x.......x.......", "", "....x.......x...", "..x...x...x...x.", "", "", "", "x.......x......."], "Soul": ["x.....x...x.....", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "", ""], "Pop": ["x.......x.......", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "", "", "", "x.......x......."], "Pop dance": ["x...x...x...x...", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", ""], "House": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "", "", "", ""], "Deep house": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "x.x.x.x.x.x.x.x.", "", "", "..x...x...x...x."], "Techno": ["x...x...x...x...", "", "....x.......x...", "xxxxxxxxxxxxxxxx", "", "..x...x...x...x.", "", ""], "EDM drop": ["x...x...x...x...", "....x.......x...", "....x.......x...", "..x...x...x...x.", "xxxxxxxxxxxxxxxx", "", "", "x...x...x...x..."], "UK garage": ["x.....x...x.....", "....x.......x...", "", "..x...x...x...x.", "......x.......x.", "", "", "x..x..x...x.x..."], "Jersey club": ["x..x..x...x.x...", "", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "", "x..x..x...x.x..."], "Drum and bass": ["x.x.......x..x..", "....x.......x...", "", "xxxxxxxxxxxxxxxx", "", "", "", ""], "Gqom": ["x..x..x...x.x...", "", "..x..x..x..x..x.", "", "", "", "x..x..x.x..x..x.", "x..x..x...x.x..."], "Highlife": ["x...x...x...x...", "", "....x.......x...", "x.x.x.x.x.x.x.x.", "", "", "x..x.xx.x..x.xx.", "x.....x...x....."], "Azonto": ["x..x..x.x..x..x.", "....x.......x...", "..x..x..x..x..x.", "x.x.x.x.x.x.x.x.", "", "", "x..x.xx.x..x.xx.", "x...x...x...x..."], "Gospel praise": ["x...x...x...x...", "....x.......x...", "....x.......x...", "x.x.x.x.x.x.x.x.", "......x.......x.", "", "..........x..x.x", ""], "Makossa": ["x...x...x...x...", "....x.......x...", "", "x.xxx.xxx.xxx.xx", "", "", "x.x.x.x.x.x.x.x.", "x.....x...x....."], "Funk": ["x.....x...x.....", "....x..x.x..x...", "", "xxxxxxxxxxxxxxxx", "", "..........x..x.x", "", ""], "Rock": ["x.......x.......", "....x.......x...", "", "x.x.x.x.x.x.x.x.", "", "", "", ""], "Kids party": ["x...x...x...x...", "", "....x.......x...", "..x...x...x...x.", "......x.......x.", "..........x..x.x", "x...x...x...x...", ""]};

  function instrument(kind, key, minor, bpm) {
    const beat = Math.round(SR * 60 / bpm), out = new Float32Array(beat * 16);
    const chords = minor ? [[0, 1], [8, 0], [3, 0], [10, 0]] : [[0, 0], [7, 0], [9, 1], [5, 0]];
    const tone = (at, len, note, vol, attack, decay, bright) => {
      const f = 440 * Math.pow(2, (note - 69) / 12);
      for (let i = 0; i < len && at + i < out.length; i++) {
        const t = i / SR, p = 2 * Math.PI * f * t;
        const env = Math.min(1, t / attack) * Math.exp(-decay * t) * Math.min(1, (len - i) / 1500);
        out[at + i] += (Math.sin(p) + bright * Math.sin(2 * p) + bright * 0.5 * Math.sin(3 * p)) * env * vol;
      }
    };
    chords.forEach(([step, isMinor], bar) => {
      const root = 48 + key + step, notes = [root, root + (isMinor ? 3 : 4), root + 7], at = bar * 4 * beat;
      if (kind === 0) notes.forEach(n => tone(at, beat * 4, n, 0.12, 0.4, 0, 0.25));
      else if (kind === 1) for (let b = 0; b < 4; b++) notes.forEach(n => tone(at + b * beat, beat, n + 12, 0.11, 0.005, 3, 0.45));
      else if (kind === 2) for (let i = 0; i < 8; i++) tone(at + Math.floor(i * beat / 2), Math.floor(beat / 2), notes[i % 3] + 12 + (i % 6 >= 3 ? 12 : 0), 0.2, 0.003, 9, 0.5);
      else for (let b = 0; b < 4; b++) tone(at + b * beat, Math.floor(beat * 3 / 4), root - 12, 0.4, 0.01, 2, 0.3);
    });
    return out.map(v => Math.tanh(v) * 0.92);
  }

  // Puts a looping clip on its own new track, long enough to reach the end of the song.
  function addLoop(name, media, start, end, gainDb) {
    edit(() => {
      const t = addTrack(name) || P.tracks[P.tracks.length - 1];
      const c = newClip(media, start);
      c.ld = Math.max(media.frames, end - c.start);
      c.fx.gainDb = gainDb;
      t.clips.push(c);
    });
  }

  async function addInstrument(kind, name, key, minor) {
    const bpm = P.bpm, data = instrument(kind, key, minor, bpm);
    const media = await addPcmMedia(name + ' (' + fmtVal(bpm, 0.1) + ' BPM)', data, data.slice(), data.length, 'beat');
    media.bpm = bpm;
    const step = beatFrames(), grid = P.gridOffset;
    addLoop(name, media, Math.max(0, grid + Math.round((playhead - grid) / step) * step), projLength(), -6);
    renderLib();
  }

  async function autoBeat(name, rows) {
    const clips = P.tracks.flatMap(t => t.clips);
    const song = clips.find(c => c.id === sel.clip) ||
      clips.filter(c => (MEDIA.get(c.mid) || {}).kind !== 'beat').sort((a, b) => WF.clipEnd(b) - b.start - (WF.clipEnd(a) - a.start))[0];
    if (!song) { toast('Add or record a song first'); return; }
    const m = MEDIA.get(song.mid);
    if (!m || !(await ensurePcm(m))) return;
    toast('Making your beat...'); await nextFrame();
    const found = m.bpm ? { bpm: m.bpm, offset: m.beatOff } : WF.detectBpm(m.L, m.R, m.frames);
    let bpm = found ? found.bpm * WF.clipRate(song) : P.bpm;
    while (bpm > 175) bpm /= 2;
    while (bpm < 70) bpm *= 2;
    const pat = [];
    for (let r = 0; r < 8; r++) pat.push(Array.from({ length: 16 }, (_, s) => (rows[r] || '')[s] === 'x'));
    const out = WF.renderBeat(pat, bpm, 0, 2);
    const media = await addPcmMedia('Beat ' + name, out.L, out.R, out.frames, 'beat');
    media.bpm = bpm;
    const step = Math.round(SR * 60 / bpm);
    const first = found ? song.start + Math.round((found.offset - song.ss) / WF.clipRate(song)) : song.start;
    const start = song.start + (((first - song.start) % step) + step) % step;
    P.bpm = bpm; P.gridOffset = start % step;
    addLoop('Auto beat', media, start, WF.clipEnd(song), -4);
    renderLib(); toast(name + ' beat added. Undo to remove it.');
  }

  function setTune(values) {
    const c = P.tracks.flatMap(t => t.clips).find(x => x.id === sel.clip);
    if (!c) { toast('Select your vocal clip first'); return; }
    edit(() => Object.entries(values).forEach(([k, v]) => WF.fxSet(c.fx, k, v)));
  }

  function master() {
    edit(() => [['comp', 0.45], ['eqLow', 2], ['eqHigh', 2.5], ['width', 1.15]].forEach(([k, v]) => WF.fxSet(P.master, k, v)));
    toast('Master polish applied. Undo to remove it.');
  }

  let at = [0, 0];
  const menu = items => setTimeout(() => showMenu(at[0], at[1], items), 0);
  const keys = fn => NOTES.flatMap((n, k) => [[n + ' major', () => fn(k, false)], [n + ' minor', () => fn(k, true)]]);
  const selected = () => P.tracks.flatMap(t => t.clips).find(x => x.id === sel.clip);
  const quick = (key, options) => {
    if (!selected()) { toast('Select a clip first'); return []; }
    return options.map(([name, v]) => [name, () => { const c = selected(); if (c) edit(() => WF.fxSet(c.fx, key, v)); }]);
  };
  function livePreview() {
    const c = selected();
    if (!c) { toast('Select a clip first'); return; }
    if (player.playing) { stopPlay(); return; }
    playClip(c); player.loop = [c.start, WF.clipEnd(c)];
  }
  const cells = Array.from({ length: 13 }, () => Array(32).fill(false));
  function noteAudio(kind, bpm) {
    const step = Math.round(SR * 30 / bpm), out = new Float32Array(step * 32);
    const [vol, attack, decay, bright] = [[0.2, 0.05, 0, 0.25], [0.25, 0.005, 3, 0.45], [0.3, 0.003, 9, 0.5], [0.45, 0.01, 2, 0.3]][kind];
    cells.forEach((row, r) => row.forEach((on, s) => {
      if (!on) return;
      const f = 440 * Math.pow(2, (72 - r - (kind === 3 ? 24 : 0) - 69) / 12);
      for (let i = 0; i < step; i++) {
        const t = i / SR, p = 2 * Math.PI * f * t, env = Math.min(1, t / attack) * Math.exp(-decay * t) * Math.min(1, (step - i) / 1500);
        out[s * step + i] += (Math.sin(p) + bright * Math.sin(2 * p) + bright * 0.5 * Math.sin(3 * p)) * env * vol;
      }
    }));
    return out.map(v => Math.tanh(v) * 0.92);
  }
  function noteEditor() {
    const make = (tag, css, text) => { const el = document.createElement(tag); el.style.cssText = css; if (text) el.textContent = text; return el; };
    const back = make('div', 'position:fixed;inset:0;z-index:999;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center');
    const box = make('div', 'background:#100e2c;color:#eef0ff;padding:16px;border-radius:14px;max-width:96vw;max-height:92vh;overflow:auto');
    const grid = make('div', 'display:grid;grid-template-columns:32px repeat(32,24px);gap:2px;margin-bottom:10px');
    ['C', 'B', 'A#', 'A', 'G#', 'G', 'F#', 'F', 'E', 'D#', 'D', 'C#', 'C'].forEach((name, r) => {
      grid.appendChild(make('span', 'font-size:12px', name));
      for (let s = 0; s < 32; s++) {
        const off = Math.floor(s / 8) % 2 ? '#342e78' : '#1b1745';
        const b = make('button', 'height:24px;border:0;border-radius:4px;background:' + (cells[r][s] ? '#5ce1ff' : off));
        b.onclick = () => { cells[r][s] = !cells[r][s]; b.style.background = cells[r][s] ? '#5ce1ff' : off; };
        grid.appendChild(b);
      }
    });
    box.appendChild(grid);
    const button = (text, fn) => { const b = make('button', 'margin:4px;padding:8px 12px;border:0;border-radius:8px;background:#342e78;color:#eef0ff', text); b.onclick = fn; box.appendChild(b); };
    ['Soft pad', 'Electric keys', 'Pluck', 'Bass'].forEach((name, kind) => button('Add as ' + name, async () => {
      if (!cells.some(row => row.includes(true))) { toast('Click the grid to place some notes first'); return; }
      back.remove();
      const bpm = P.bpm, data = noteAudio(kind, bpm), step = beatFrames(), grid0 = P.gridOffset;
      const media = await addPcmMedia('My notes (' + fmtVal(bpm, 0.1) + ' BPM)', data, data.slice(), data.length, 'beat');
      media.bpm = bpm;
      addLoop('Notes', media, Math.max(0, grid0 + Math.round((playhead - grid0) / step) * step), 0, 0);
      renderLib();
    }));
    button('Clear', () => { cells.forEach(row => row.fill(false)); back.remove(); noteEditor(); });
    button('Close', () => back.remove());
    back.appendChild(box); document.body.appendChild(back);
  }
  const ICONS = { 'Notes': 'edit', 'Live preview': 'play', 'Clip volume': 'volume', 'Clip speed': 'stretch', 'Auto beat': 'beats', 'Instruments': 'wave', 'Auto-tune': 'mic', 'One-tap master': 'mixer' };

  const buttons = {
    'Notes': noteEditor,
    'Live preview': livePreview,
    'Clip volume': () => quick('gainDb', [['Very quiet (-24 dB)', -24], ['Quieter (-9 dB)', -9], ['Soft (-4 dB)', -4], ['Normal', 0], ['Louder (+4 dB)', 4], ['Much louder (+9 dB)', 9]]),
    'Clip speed': () => quick('tempo', [['0.5x', 0.5], ['0.75x', 0.75], ['0.9x', 0.9], ['Normal (1x)', 1], ['1.1x', 1.1], ['1.25x', 1.25], ['1.5x', 1.5], ['2x', 2]]),
    'Auto beat': () => Object.entries(STYLES).map(([n, rows]) => [n, () => autoBeat(n, rows)]),
    'Instruments': () => ['Soft pad', 'Electric keys', 'Pluck arpeggio', 'Bass line'].map((n, i) => [n, () => menu(keys((k, mi) => addInstrument(i, n, k, mi)))]),
    'Auto-tune': () => [
      ['Natural', () => setTune({ autotune: 0.6 })], ['Hard', () => setTune({ autotune: 1 })], ['Off', () => setTune({ autotune: 0 })],
      ['Any note (chromatic)', () => setTune({ autotune: 1, tuneScale: 0 })],
      ['Choose song key...', () => menu(keys((k, mi) => setTune({ autotune: 1, tuneKey: k, tuneScale: mi ? 2 : 1 })))]],
    'One-tap master': master
  };
  Object.entries(buttons).forEach(([label, items]) => {
    const b = document.createElement('button');
    b.className = 'tb'; b.title = label;
    b.innerHTML = '<svg><use href="#i-' + ICONS[label] + '"/></svg><span>' + label + '</span>';
    b.onclick = e => { at = [e.clientX, e.clientY - 300]; if (items === master || items === livePreview || items === noteEditor) items(); else menu(items()); };
    document.querySelector('#tools').appendChild(b);
  });
})();
