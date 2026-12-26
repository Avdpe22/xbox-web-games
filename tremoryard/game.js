/* Game flow, controls and screens. */
(async function () {
  const $ = id => document.getElementById(id), { Sim, PIECES, ORDER, JOBS, DT } = TY, S = TYScene, A = TYSound;
  const HOLD = 5, PUSH = 1.5, PUSH_HOLD = 3, BANK_LIMIT = 20, FREE_CAP = 45, KEY = 'tremoryard.v1';
  const store = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
  store.jobs = store.jobs || {};
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };
  const isXbox = /xbox/i.test(navigator.userAgent);

  await RAPIER_NS.default.init();
  const sim = new Sim(RAPIER_NS.default);

  /* ---- state ---- */
  const G = { screen: 'title', job: 0, phase: 'build', type: 'beam', tip: 0, yaw: 0, x: 0, z: 0, lever: 0, held: 0, pushed: 0, passed: false, bonus: 0, peak: 0, miss: 0, past: 0, before: [], undo: [], input: 'pointer', spot: null, fine: false, touch: !isXbox && matchMedia('(pointer: coarse)').matches, full: true, fullT: 0 };
  const FREE = { name: 'Free build', free: true, goal: { type: 'height', h: 0 }, mag: 0, stock: Object.fromEntries(ORDER.map(k => [k, 99])) };
  const cm = v => (v * TY.UNIT / 10).toFixed(1), aimCm = v => String(+(v * TY.UNIT / 10).toFixed(1));   // the toy's real size
  const job = () => G.job < 0 ? FREE : JOBS[G.job];
  const used = t => sim.pieces.reduce((n, p) => n + (p.type === t), 0);
  const left = t => job().free ? (sim.pieces.length < FREE_CAP ? 99 : 0) : (job().stock[t] || 0) - used(t);

  /* ---- keep 3D meshes in step with the physics bodies ---- */
  const meshes = new Map();
  function sync(dt) {
    const alive = new Set(sim.pieces);
    for (const [p, m] of meshes) if (!alive.has(p)) { S.drop(m); meshes.delete(p); }
    for (const p of sim.pieces) {
      let m = meshes.get(p); if (!m) { m = S.make(p.type); m.userData.lift = p.fresh ? 0.3 : 0; m.userData.v = 0; meshes.set(p, m); }
      const t = p.body.translation(), q = p.body.rotation(); { const u = m.userData; if (u.lift > 0) { u.v += 28 * dt; u.lift -= u.v * dt; if (u.lift <= 0) { u.lift = 0; A.clack(1.6); buzz(60, 0.35); } } }
      m.position.set(t.x, t.y + m.userData.lift, t.z); m.quaternion.set(q.x, q.y, q.z, q.w);
    }
  }

  /* ---- small drawings ---- */
  const css = c => '#' + c.toString(16).padStart(6, '0');
  const ICON = {
    beam: '<rect x="4" y="19" width="52" height="8" rx="1.5"/>', column: '<rect x="24" y="3" width="12" height="34" rx="1.5"/>',
    arch: '<path d="M6 34V8h48v26H45a15 15 0 0 0-30 0z"/>', wedge: '<path d="M12 32V11l37 21z"/>',
    brace: '<path d="M12 4h36v6h-8l-6 10 6 10h8v6H12v-6h8l6-10-6-10h-8zM27 10l3 5 3-5zm0 20h6l-3-5z"/>',
    can: '<path d="M19 5h22v4h-2v23h2v4H19v-4h2V9h-2z"/>' };
  const icon = t => `<svg viewBox="0 0 60 40" aria-hidden="true" fill="${css(PIECES[t].color)}" stroke="#1d1712" stroke-width="1.5">${ICON[t]}</svg>`;
  const star = on => `<svg viewBox="0 0 24 24" class="${on ? 'on' : ''}" aria-hidden="true"><path d="M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5L7 14.3l-5.3-5 7.2-.9z"/></svg>`;
  const stars = a => `<span class="stars" role="img" aria-label="${(a || []).filter(Boolean).length} of 3 stars">${[0, 1, 2].map(i => star(a && a[i])).join('')}</span>`;

  /* Which menu button the controller is on. Kept here because a page inside a frame may not be allowed to move browser focus. */
  let spot = null;
  function mark(b) { spot?.classList.remove('foc'); spot = b || null; if (!b) return; b.classList.add('foc'); b.scrollIntoView?.({ block: 'nearest' }); if (document.hasFocus()) b.focus({ preventScroll: true }); }
  addEventListener('focusin', e => { if (e.target.tagName === 'BUTTON' && e.target !== spot && SCREENS.includes(G.screen)) mark(e.target); });

  /* ---- screens ---- */
  let backTo = 'title';
  const SCREENS = ['title', 'setup', 'jobs', 'pause', 'result'];
  function show(name) {
    G.screen = name;
    for (const s of SCREENS) $(s).hidden = s !== name;
    $('hud').hidden = !(name === 'play' || name === 'result'); $('foot').hidden = $('lever').hidden = $('pauseB').hidden = name !== 'play';
    $('viewB').hidden = $('nudge').hidden = name !== 'play'; if (name !== 'play') { $('hold').hidden = true; S.ghost.visible = S.guide.visible = false; }
    if (name === 'result') $('brief').hidden = true; else $('brief').hidden = false;
    if (name === 'jobs') drawJobs();
    if (name === 'setup') { $('xboxHelp').hidden = false; drawKeys(); }
    S.cam.shift = name === 'title' ? (innerWidth > innerHeight ? 0.2 : -0.2) : name === 'result' && innerWidth > innerHeight ? 0.24 : 0;
    S.cam.rise = name === 'play' ? 0.09 : 0;
    const f = $(name === 'play' ? 'hud' : name)?.querySelector('button.go') || $(name)?.querySelector('button');
    if (name !== 'play' && f) mark(f); else { mark(null); document.activeElement?.blur?.(); }
  }
  function title() {
    G.job = -1; G.phase = 'build'; sim.clear(); sim.stopPlate(); G.lever = 0; A.rumble(0); S.setWet(0); S.setGoal(0);
    for (const [t, tip, yaw, x, z] of JOBS[7].ref) { const s = sim.rest(t, tip, yaw, x, z); sim.add(t, s, s.q); for (let i = 0; i < 14; i++) sim.step(0); }
    Object.assign(S.cam, { aim: 2.1, dist: 17.5, pitch: 0.17, zoom: 1, yaw: -0.5, tx: 0, tz: 0 }); show('title');
  }
  function drawJobs() {
    $('grid').innerHTML = JOBS.map((j, i) => { const b = store.jobs[i]; return `<button data-job="${i}"${i === firstOpen() ? ' class="next"' : ''}><span class="nm">${i + 1}. ${j.name}</span><span class="ds">${goalText(j)}</span><span class="pc">${ORDER.filter(t => j.stock[t]).map(icon).join('')}</span><span class="st">${stars(b?.stars)}<b>${b ? b.score.toLocaleString() : ''}</b></span></button>`; }).join('');
    $('grid').querySelectorAll('button').forEach(b => b.onclick = () => begin(+b.dataset.job));
    setTimeout(() => G.screen === 'jobs' && mark($('grid').querySelector('.next')));
  }
  const firstOpen = () => { const i = JOBS.findIndex((_, i) => !store.jobs[i]); return i < 0 ? 0 : i; };
  const goalText = j => (j.goal.type === 'can' ? `Paint can at ${aimCm(j.goal.h)} cm` : `Reach ${aimCm(j.goal.h)} cm`) + `, magnitude ${j.mag.toFixed(1)}`;

  function begin(i, layout) {
    G.job = i; const j = job(); sim.clear(); sim.stopPlate(); if (layout) sim.load(layout);
    Object.assign(G, { phase: 'build', lever: 0, undo: [], tip: 0, yaw: 0, x: 0, z: 0 });
    G.type = ORDER.find(t => left(t) > 0) || 'beam';
    S.calmDown(); toastT = 0; $('toast').hidden = true;
    S.setWet(j.pit || 0); Object.assign(S.cam, { yaw: 0.35, pitch: 0.3, zoom: 1 });
    $('jName').textContent = j.name;
    $('jGoal').textContent = j.free ? `Up to ${FREE_CAP} pieces. Shake it whenever you like.` : (j.goal.type === 'can' ? `Get the paint can up to ${aimCm(j.goal.h)} cm` : `Build up to ${aimCm(j.goal.h)} cm`) + `, then hold magnitude ${j.mag.toFixed(1)} for ${HOLD} seconds.`;
    $('jTip').textContent = j.free ? '' : j.tip; $('hBar').hidden = !!j.free;
    $('want').hidden = !!j.free; if (!j.free) { $('want').style.bottom = j.mag * 10 + '%'; $('want').textContent = j.mag.toFixed(1); }
    G.full = store.panel === 'full' || (!j.free && store.panel !== 'small'); G.fullT = 7; G.fine = false; drawPanel();
    show('play'); drawTray(); drawActs();
  }

  /* ---- tray and action buttons: these double as the control hints ---- */
  let traySig = '', actSig = '';
  const LABEL = { place: ['A', 'Space', 'Place'], turn: ['X', 'R', 'Turn'], tip: ['Y', 'F', 'Tip over'], undo: ['B', 'Z', 'Undo'], shake: ['RT', 'Enter', 'Shake it'], camL: ['RS', '←', 'Look left'], camR: ['', '→', 'Look right'],
    up: ['RT', '↑', 'Raise'], down: ['LT', '↓', 'Lower'], bank: ['A', 'Enter', 'Bank it'], stop: ['B', 'Esc', 'Stop'], fine: ['LT', 'G', 'Fine'], zoom: ['R3', '', 'Zoom'] };
  const glyph = k => { const g = G.input === 'pad' ? LABEL[k][0] : G.input === 'keys' ? LABEL[k][1] : ''; return g ? `<span class="glyph">${g}</span>` : ''; };
  function drawTray() {
    const j = job(), list = ORDER.filter(t => j.stock[t]), sig = G.input + G.phase + G.type + list.map(left); if (sig === traySig) return; traySig = sig;
    $('tray').hidden = G.phase !== 'build'; const e = G.input === 'pad' ? ['LB', 'RB'] : G.input === 'keys' ? ['Q', 'E'] : null;
    $('tray').innerHTML = (e ? `<span class="glyph">${e[0]}</span>` : '') + list.map(t => `<button data-t="${t}" class="${t === G.type ? 'sel ' : ''}${left(t) > 0 ? '' : 'out'}">${icon(t)}<span>${PIECES[t].name}${j.free ? '' : ' ×' + left(t)}</span></button>`).join('') + (e ? `<span class="glyph">${e[1]}</span>` : '');
    $('tray').querySelectorAll('button').forEach(b => b.onclick = () => choose(b.dataset.t));
  }
  function drawActs() {
    const list = G.phase === 'build' ? ['camL', 'zoom', 'place', 'turn', 'tip', 'fine', 'undo', 'shake', 'camR'] : G.phase === 'shake' ? ['zoom', 'down', 'up', ...(G.passed || job().free ? [] : ['stop']), ...(G.passed || job().free ? ['bank'] : [])] : [];
    const sig = G.input + list + G.fine; if (sig === actSig) return; actSig = sig;
    $('acts').innerHTML = list.filter(k => k === 'zoom' ? G.input === 'pad' : !(G.input === 'pad' && k === 'camR')).map(k => `<button data-a="${k}" class="${k === 'shake' || k === 'bank' ? 'go' : k.startsWith('cam') ? 'look' : k === 'fine' && G.fine ? 'on' : ''}"${k === 'fine' ? ` aria-pressed="${G.fine}"` : ''}>${glyph(k)}${G.input === 'pad' && k === 'camL' ? 'Look around' : k === 'bank' && job().free ? 'Stop shaking' : LABEL[k][2]}</button>`).join('');
    $('acts').querySelectorAll('button').forEach(b => { b.onclick = () => { act(b.dataset.a); b.blur(); }; });
  }
  let toastT = 0; function toast(s) { $('toast').textContent = s; $('toast').hidden = false; toastT = 2.6; }

  /* ---- building ---- */
  function choose(t) { if (t !== G.type) { G.type = t; G.tip = 0; A.tick(); } }
  function cycle(d) { const l = ORDER.filter(t => job().stock[t] && left(t) > 0); if (!l.length) return; choose(l[(l.indexOf(G.type) + d + l.length) % l.length]); }
  const step = () => G.fine ? 0.025 : 0.125, snap = v => { const c = Math.round(v * 4) / 4; return !G.fine && Math.abs(v - c) < 0.08 ? c : Math.round(v / step()) * step(); };   // 1 mm or 5 mm on the real toy; normal steps lean towards every whole centimeter so pieces line up
  function place() {
    if (left(G.type) <= 0) { A.no(); toast(job().free ? 'The table is full.' : 'None of those left. Pick another piece.'); return; }
    const s = G.spot; if (!s || !s.ok) { A.no(); toast(s?.why === 'wet' ? 'That would touch the spilled paint.' : 'It needs to rest on the platform or another piece.'); return; }
    G.undo.push(sim.save()); if (G.undo.length > 60) G.undo.shift();
    sim.add(G.type, s, s.q).fresh = true; G.fullT = 0;
    if (left(G.type) <= 0) { const n = ORDER.find(t => job().stock[t] && left(t) > 0); if (n) choose(n); }
  }
  function undo() { if (!G.undo.length) { A.no(); return; } sim.load(G.undo.pop()); A.tick(); }
  function sweep(dt) {                                  // pieces that slid off while building go back to the tray
    const down = sim.pieces.filter(p => sim.fallen(p)); down.forEach(p => p.gone = (p.gone || 0) + (dt || 9)); const gone = down.filter(p => p.gone > 1.3); if (!gone.length) return;   // leave them on the table long enough to be seen
    gone.forEach(p => sim.remove(p)); toast(gone.length > 1 ? 'Some pieces slid off. They are back in the tray.' : 'That one slid off. It is back in the tray.'); A.no();
  }

  /* ---- shaking ---- */
  function shake() {
    const j = job();
    if (!sim.pieces.length) { A.no(); toast('Put a piece on the platform first.'); return; }
    if (!j.free && !sim.goalMet(j.goal)) { A.no(); toast(j.goal.type === 'can' ? `The can is at ${cm(sim.goalValue(j.goal))} cm. It needs ${aimCm(j.goal.h)} cm.` : `You are at ${cm(sim.height())} cm. The line is ${aimCm(j.goal.h)} cm.`); return; }
    Object.assign(G, { phase: 'shake', lever: 1, held: 0, pushed: 0, passed: false, bonus: 0, peak: 0, miss: 0, past: 0, before: sim.save() }); A.start(); A.tick(); drawTray(); drawActs();
  }
  function shakeRules() {
    const j = job(), m = sim.mag; G.peak = Math.max(G.peak, m); if (j.free) return;
    if (sim.goalMet(j.goal)) G.miss = 0; else G.miss += DT;
    if (G.miss > 0.4) return finish(G.passed ? 'late' : 'fell');
    if (G.miss) return;
    if (m >= j.mag - 0.05) {
      if (!G.passed) { G.held += DT; if (G.held >= HOLD) { G.passed = true; A.win(); S.confetti(); toast('Job done. Bank it, or push the lever for a bonus.'); drawActs(); } }
      else { G.bonus += m * m * 4 * DT; if (m >= j.mag + PUSH - 0.05) G.pushed += DT; }
    }
    if (G.passed && (G.past += DT) > BANK_LIMIT) finish('bank');
  }
  function finish(how) {
    const j = job(); G.phase = 'done'; G.lever = 0; A.rumble(0); buzz(0, 0); drawTray(); drawActs();
    const btn = [], tally = [], wins = []; let head, text;
    if (j.free) {
      const stood = sim.pieces.filter(p => !sim.fallen(p)).length; head = 'The table goes still'; text = `${stood} of ${sim.pieces.length} pieces stayed on the platform.`;
      tally.push(['Strongest shake', G.peak.toFixed(1)], ['Height left', cm(sim.height()) + ' cm']);
      btn.push(['Rebuild my tower', () => resume(G.before)], ['Keep what is left', () => resume(null)], ['Title screen', title]);
    } else if (how === 'fell') {
      head = 'Down it came'; text = `It lasted ${G.held.toFixed(1)} of ${HOLD} seconds at magnitude ${j.mag.toFixed(1)}. A wider base or a cross-brace usually helps.`; A.lose();
      btn.push(['Fix my tower', () => resume(G.before)], ['Start over', () => begin(G.job)], ['Pick another job', () => show('jobs')]);
    } else {
      const bonus = how === 'late' ? 0 : Math.round(G.bonus), total = Object.values(j.stock).reduce((a, b) => a + b, 0), spare = total - sim.pieces.length;
      const st = [true, G.pushed >= PUSH_HOLD && how !== 'late', sim.pieces.length <= j.par], score = 500 + spare * 100 + bonus, old = store.jobs[G.job];
      store.jobs[G.job] = { score: Math.max(score, old?.score || 0), stars: st.map((v, i) => v || !!old?.stars[i]) }; keep();
      head = how === 'late' ? 'Passed, then it fell' : 'Still standing'; text = how === 'late' ? 'The job counts, but the bonus went down with the tower. Bank sooner next time.' : `Strongest shake: magnitude ${G.peak.toFixed(1)}.`; if (how === 'late') A.lose();
      wins.push([st[0], `Held magnitude ${j.mag.toFixed(1)}`], [st[1], `Banked after ${PUSH_HOLD} s at magnitude ${(j.mag + PUSH).toFixed(1)}`], [st[2], `Used ${j.par} pieces or fewer (you used ${sim.pieces.length})`]);
      tally.push(['Job', '500'], [`Spare pieces, ${spare}`, String(spare * 100)], ['Shake bonus', String(bonus)], ['Score', score.toLocaleString() + (old && score > old.score ? ', new best' : '')]);
      if (G.job < JOBS.length - 1) btn.push(['Next job', () => begin(G.job + 1)]);
      btn.push(['Shake it again', () => resume(G.before)], ['All jobs', () => show('jobs')]);
    }
    $('rHead').textContent = head; $('rText').textContent = text;
    $('rWins').innerHTML = wins.map(([on, s]) => `<li><span class="stars">${star(on)}</span>${s}</li>`).join('');
    $('rTally').innerHTML = tally.map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('');
    $('rBtns').innerHTML = btn.map((b, i) => `<button class="${i ? '' : 'go'}">${b[0]}</button>`).join('');
    [...$('rBtns').children].forEach((b, i) => b.onclick = btn[i][1]);
    setTimeout(() => { if (G.phase === 'done' && G.screen === 'play') { $('toast').hidden = true; show('result'); lockA = 0.35; } }, how === 'bank' ? 500 : 1900);
  }
  function resume(layout) { sim.stopPlate(); if (layout) sim.load(layout); else sweep(); G.phase = 'build'; G.lever = 0; G.undo = []; if (left(G.type) <= 0) cycle(1); show('play'); drawTray(); drawActs(); }

  /* ---- actions shared by every input device ---- */
  function act(a) {
    A.start();
    if (G.screen !== 'play') return;
    if (a === 'pause') return pause();
    if (a === 'zoom') { const l = ZOOMS, i = l.findIndex(z => Math.abs(z - S.cam.zoom) < 0.02); S.cam.zoom = l[(i + 1) % l.length]; A.tick(); return; }
    if (G.phase === 'build') {
      if (a === 'place') place(); else if (a === 'turn') { G.yaw = G.fine ? Math.round(G.yaw * 9 + 1) / 9 % 8 : (Math.floor(G.yaw + 1e-6) + 1) % 8; A.tick(); } else if (a === 'tip') { G.tip = (G.tip + 1) % PIECES[G.type].turns.length; A.tick(); }
      else if (a === 'undo') undo(); else if (a === 'shake') shake(); else if (a === 'fine') { G.fine = !G.fine; A.tick(); toast(G.fine ? 'Fine mode: 1 mm steps and small turns.' : 'Normal steps.'); drawActs(); } else if (a === 'camL') S.cam.yaw -= Math.PI / 4; else if (a === 'camR') S.cam.yaw += Math.PI / 4;
    } else if (G.phase === 'shake') {
      if (a === 'up') lever(G.lever + 0.5); else if (a === 'down') lever(G.lever - 0.5);
      else if (a === 'bank' && (G.passed || job().free)) finish('bank'); else if (a === 'stop' && !G.passed) { if (job().free) finish('bank'); else { resume(G.before); toast('Stopped. Your tower is back as it was.'); } }
    }
  }
  const ZOOMS = [1, 0.65, 0.4, 1.6], zoom = k => { S.cam.zoom = Math.min(2, Math.max(0.32, S.cam.zoom * k)); };
  const lever = v => { G.lever = Math.min(10, Math.max(0, v)); };
  function pause() { if (G.phase === 'done') return; if (G.phase === 'shake') { G.phase = 'build'; sim.stopPlate(); sim.load(G.before); G.lever = 0; A.rumble(0); drawTray(); drawActs(); } show('pause'); }
  function setup(from) { backTo = from; show('setup'); }
  const sound = () => { const s = 'Sound: ' + (A.toggle() ? 'on' : 'off'); $('bSound').textContent = $('bPSound').textContent = s; };
  const ON = { bPlay: () => (isXbox && !padSeen && !setup.done) ? (setup.done = 1, setup('jobs')) : show('jobs'), bFree: () => begin(-1), bCtl: () => setup('title'), bSound: sound, bPSound: sound,
    bFull: () => { const d = document; (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => { $('bFull').textContent = 'Full screen: use the browser'; }); },
    bSetupGo: () => show(backTo), bJobsBack: title, bResume: () => show('play'), bClear: () => { if (sim.pieces.length) G.undo.push(sim.save()); sim.clear(); show('play'); }, bPCtl: () => setup('pause'), bPanel: () => { store.panel = store.panel === 'full' ? 'small' : 'full'; keep(); G.full = store.panel === 'full'; drawPanel(); }, bPJobs: () => show('jobs'), bPTitle: title, pauseB: pause };
  for (const id in ON) $(id).onclick = () => { A.start(); A.tick(); ON[id](); };
  if (!document.documentElement.requestFullscreen) $('bFull').hidden = true;

  function drawKeys() {
    const rows = [['Move the piece', 'Left stick', 'W A S D'], ['Nudge one step', 'D-pad', 'I J K L'], ['Fine placing, on or off', 'LT', 'G'], ['Zoom', 'Click right stick', '+ and -'], ['Look around', 'Right stick', 'Arrow keys'], ['Change piece', 'LB, RB', 'Q, E'], ['Place', 'A', 'Space'], ['Turn, tip over', 'X, Y', 'R, F'], ['Undo', 'B', 'Z'], ['Shake, raise lever', 'RT', 'Enter, Up'], ['Lower lever', 'LT', 'Down'], ['Shrink the job panel', 'In the pause menu', 'H'], ['Pause', 'Click left stick', 'Esc']];
    $('keyTable').style.gridTemplateColumns = 'repeat(3,auto)';
    $('keyTable').innerHTML = '<span></span><span class="h">Controller</span><span class="h">Keyboard</span>' + rows.map(r => `<span>${r[0]}</span><b>${r[1]}</b><b>${r[2]}</b>`).join('');
  }
  function setInput(k) { if (G.input !== k) { G.input = k; document.body.dataset.input = k; if (G.screen === 'play') { drawTray(); drawActs(); } } }

  /* ---- menus by controller or arrows: jump to the nearest button that way ---- */
  function nav(dx, dy) {
    const box = $(G.screen); if (!box) return; const all = [...box.querySelectorAll('button')].filter(b => b.offsetParent !== null), cur = spot;
    if (!all.includes(cur)) { mark(all[0]); return; }
    const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2; let best, score = 1e9;
    for (const b of all) { if (b === cur) continue; const r = b.getBoundingClientRect(), x = r.left + r.width / 2 - cx, y = r.top + r.height / 2 - cy, f = x * dx + y * dy, s = Math.abs(x * dy) + Math.abs(y * dx); if (f < 4) continue; if (f + s * 2.5 < score) { score = f + s * 2.5; best = b; } }
    if (best) { mark(best); A.tick(); }
  }
  function back() { if (G.screen === 'setup') $('bSetupGo').click(); else if (G.screen === 'title' || G.screen === 'result') return; else $(G.screen)?.querySelector('[data-back]')?.click(); }

  /* ---- controller ---- */
  let padSeen = false, padBlocked = false, was = [], navT = 0, nudgeT = 0, lockA = 0, lookT = 0;
  function readPad() { try { const l = navigator.getGamepads ? [...navigator.getGamepads()] : []; padBlocked = !navigator.getGamepads; const c = l.filter(p => p && p.connected); return c.find(p => p.buttons.some(b => b.pressed)) || c[0] || null; } catch { padBlocked = true; return null; } }
  function buzz(ms, k) { const p = padSeen && G.input === 'pad' && readPad(), v = p && p.vibrationActuator; if (!v || !v.playEffect) return; try { const r = ms ? v.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, k), weakMagnitude: Math.min(1, k * 0.6) }) : v.reset(); r?.catch?.(() => {}); } catch {} }
  const dead = v => Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82;
  const ease = v => v * (0.4 + 0.6 * Math.abs(v)), pace = () => (G.fine ? 0.3 : 1) * Math.min(1, 0.35 + S.cam.zoom * 0.65);   // slower in fine mode and when zoomed in
  let buzzT = 0;
  function pad(dt) {
    const p = readPad();
    if (G.screen === 'setup') { const s = $('padState'); s.classList.toggle('ok', !!p); s.textContent = p ? 'Controller found. Press A to carry on.' : padBlocked ? 'This browser or page is not letting games read controllers. The pointer still works for everything.' : 'No controller seen yet. The pointer works for everything too.'; }
    if (!p) { was = []; return; }
    padSeen = true;
    const val = i => p.buttons[i]?.value || (p.buttons[i]?.pressed ? 1 : 0), now = Array.from({ length: 17 }, (_, i) => val(i) > 0.45), hit = i => now[i] && !was[i];
    const lx = dead(p.axes[0] || 0), ly = dead(p.axes[1] || 0), rx = dead(p.axes[2] || 0), ry = dead(p.axes[3] || 0);
    if (now.some(Boolean) || lx || ly || rx || ry) setInput('pad');
    lockA = Math.max(0, lockA - dt);
    if (G.screen === 'play') {
      if (hit(11)) act('zoom');
      if (hit(10) || hit(9)) act('pause');
      else if (G.phase === 'build') {
        if (lx || ly) move(ease(lx), ease(ly), dt * 2.3 * pace());
        for (const [i, x, y] of [[12, 0, -1], [13, 0, 1], [14, -1, 0], [15, 1, 0]]) if (hit(i)) { nudge(x, y); nudgeT = 0.3; } else if (now[i] && (nudgeT -= dt) <= 0) { nudge(x, y); nudgeT = 0.06; }
        if (hit(4)) cycle(-1); if (hit(5)) cycle(1); if (hit(0) && !lockA) act('place'); if (hit(1)) act('undo'); if (hit(2)) act('turn'); if (hit(3)) act('tip'); if (hit(7)) act('shake'); if (hit(6)) act('fine');
      } else if (G.phase === 'shake') {
        const d = val(7) - val(6); if (Math.abs(d) > 0.08) lever(G.lever + d * dt * 2.6);
        if (hit(0)) act('bank'); if (hit(1)) act('stop');
        if ((buzzT -= dt) <= 0) { buzzT = 0.2; if (sim.mag > 0.3) buzz(240, sim.mag / 9); }
      }
      S.cam.yaw += rx * dt * 2.2; S.cam.pitch = Math.min(1.5, Math.max(0.06, S.cam.pitch + ry * dt * 1.5));
    } else {
      const x = now[15] || lx > 0.5 ? 1 : now[14] || lx < -0.5 ? -1 : 0, y = now[13] || ly > 0.5 ? 1 : now[12] || ly < -0.5 ? -1 : 0;
      navT -= dt; if (!x && !y) navT = 0; else if (navT <= 0) { nav(y ? 0 : x, y); navT = navT < -0.5 || !pad.rep ? 0.32 : 0.16; }
      pad.rep = !!(x || y);
      if (hit(0) && !lockA) { const b = spot; if (b && b.isConnected && b.offsetParent) b.click(); else nav(0, 1); lockA = 0.15; } else if (hit(1)) back();
    }
    was = now;
  }
  function move(x, y, k) { const a = S.cam.yaw; G.x += (x * Math.cos(a) + y * Math.sin(a)) * k; G.z += (-x * Math.sin(a) + y * Math.cos(a)) * k; const r = Math.hypot(G.x, G.z); if (r > 1.8) { G.x *= 1.8 / r; G.z *= 1.8 / r; } }
  function nudge(x, y) { const a = Math.round(S.cam.yaw / (Math.PI / 2)) * Math.PI / 2, d = step(); G.x = snap(G.x); G.z = snap(G.z); move0(G.x + (x * Math.cos(a) + y * Math.sin(a)) * d, G.z + (-x * Math.sin(a) + y * Math.cos(a)) * d); G.x = snap(G.x); G.z = snap(G.z); }
  function move0(x, z) { const r = Math.hypot(x, z), k = r > 1.8 ? 1.8 / r : 1; G.x = x * k; G.z = z * k; }

  /* ---- keyboard ---- */
  const down = new Set();
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; A.start();
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (G.screen !== 'play') { if (arrows) { nav(...arrows); e.preventDefault(); } else if (k === 'Escape') back(); else if (k === 'Enter' && document.activeElement === document.body && spot) spot.click(); return; }
    if (k === 'Tab') return; setInput('keys'); down.add(k); if (arrows || k === ' ' || k === 'Enter') e.preventDefault(); if (e.repeat && !'ijkl+-='.includes(k)) return;
    if (k === '+' || k === '=') return zoom(0.88); if (k === '-') return zoom(1.14); if (k === 'h') return panel();
    if (k === 'Escape') return act(G.phase === 'shake' ? (G.passed || job().free ? 'bank' : 'stop') : 'pause');
    if (G.phase === 'build') { const n = { i: [0, -1], k: [0, 1], j: [-1, 0], l: [1, 0] }[k]; if (n) nudge(...n); if (k === 'q') cycle(-1); if (k === 'e') cycle(1); const a = { ' ': 'place', r: 'turn', f: 'tip', z: 'undo', g: 'fine', Enter: 'shake' }[k]; if (a) act(a); }
    else if (G.phase === 'shake' && (k === 'Enter' || k === ' ')) act('bank');
  });
  addEventListener('keyup', e => down.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key)); addEventListener('blur', () => down.clear());
  function keys(dt) {
    if (G.screen !== 'play' || !down.size) return; const d = k => down.has(k) ? 1 : 0;
    if (G.phase === 'build') { const x = d('d') - d('a'), y = d('s') - d('w'); if (x || y) move(x, y, dt * 1.8 * pace()); S.cam.pitch = Math.min(1.5, Math.max(0.06, S.cam.pitch + (d('ArrowUp') - d('ArrowDown')) * dt * 1.2)); }
    else if (G.phase === 'shake') lever(G.lever + (d('ArrowUp') - d('ArrowDown')) * dt * 2.6);
    S.cam.yaw += (d('ArrowRight') - d('ArrowLeft')) * dt * 2;
  }

  /* ---- mouse, touch and the Xbox pointer ---- */
  const view = $('view'); let drag = null;
  const aim = e => { const p = S.pick(e.clientX, e.clientY, [...meshes.values()]); if (!p) return; const r = Math.hypot(p.x, p.z), k = r > 1.8 ? 1.8 / r : 1; G.x = p.x * k; G.z = p.z * k; };
  const fingers = new Map(), spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }; let pinch = null;
  const building = () => G.screen === 'play' && G.phase === 'build';
  view.addEventListener('pointerdown', e => {
    A.start(); setInput('pointer'); G.touch = e.pointerType === 'touch'; fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { view.setPointerCapture(e.pointerId); } catch {}
    if (fingers.size === 2) { pinch = { gap: spread(), zoom: S.cam.zoom }; drag = null; return; }
    if (fingers.size > 2) return;
    drag = { x: e.clientX, y: e.clientY, far: false, yaw: S.cam.yaw, pitch: S.cam.pitch, piece: null };
    // a finger that lands on the held piece slides it; anywhere else turns the view
    if (G.touch && building() && S.ghost.visible) { const c = S.onScreen(S.ghost.position), reach = Math.max(48, 0.9 / S.perPixel); if (Math.hypot(c.x - e.clientX, c.y - e.clientY) < reach) drag.piece = { x: G.x, z: G.z, k: S.perPixel }; }
  });
  view.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) { setInput('pointer'); G.touch = false; }
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) { if (fingers.size === 2) S.cam.zoom = Math.min(2, Math.max(0.32, pinch.zoom * pinch.gap / Math.max(20, spread()))); return; }
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > (drag.piece ? 5 : 14)) drag.far = true; if (!drag.far) return;
      if (drag.piece) { const a = S.cam.yaw, k = drag.piece.k * (G.fine ? 0.35 : 1), x = dx * k, y = dy * k / Math.max(0.4, Math.sin(S.cam.pitch)); move0(drag.piece.x + x * Math.cos(a) + y * Math.sin(a), drag.piece.z - x * Math.sin(a) + y * Math.cos(a)); }
      else { S.cam.yaw = drag.yaw - dx * 0.007; S.cam.pitch = Math.min(1.5, Math.max(0.06, drag.pitch + dy * 0.005)); }
    } else if (building() && G.input === 'pointer') aim(e);
  });
  const lift = e => { fingers.delete(e.pointerId); if (pinch) { if (!fingers.size) pinch = null; drag = null; return true; } };
  view.addEventListener('pointerup', e => { if (lift(e)) return; if (drag && !drag.far && !drag.piece && building()) { aim(e); if (e.pointerType !== 'touch') { ghost(); act('place'); } } drag = null; });
  view.addEventListener('pointercancel', e => { lift(e); drag = null; });
  view.addEventListener('wheel', e => { zoom(1 + Math.sign(e.deltaY) * 0.1); }, { passive: true });
  const slide = e => { const r = $('track').getBoundingClientRect(); lever((r.bottom - e.clientY) / r.height * 10); };
  $('lever').addEventListener('pointerdown', e => { setInput('pointer'); A.start(); if (G.phase === 'build') shake(); if (G.phase !== 'shake') return; slide(e); try { $('lever').setPointerCapture(e.pointerId); } catch {} $('lever').onpointermove = slide; });
  for (const n of ['pointerup', 'pointercancel']) $('lever').addEventListener(n, () => $('lever').onpointermove = null);

  /* ---- on-screen zoom and nudge buttons: hold to repeat ---- */
  const hold = (b, f) => { let t = 0; const end = () => { clearTimeout(t); t = 0; }; b.addEventListener('pointerdown', e => { e.preventDefault(); setInput('pointer'); G.touch = e.pointerType === 'touch'; A.start(); f(); const again = () => { f(); t = setTimeout(again, 70); }; end(); t = setTimeout(again, 320); }); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(n, end); b.addEventListener('click', e => { if (!e.detail) f(); }); };
  hold($('zIn'), () => zoom(0.9)); hold($('zOut'), () => zoom(1.11));
  $('zTop').onclick = () => { A.tick(); $('zTop').blur(); S.cam.pitch = S.cam.pitch > 1.2 ? 0.3 : 1.45; };
  for (const [id, x, y] of [['nU', 0, -1], ['nD', 0, 1], ['nL', -1, 0], ['nR', 1, 0]]) hold($(id), () => { if (building()) { nudge(x, y); A.tick(); } });

  /* ---- job panel: full for a moment, then a small see-through strip, unless the player says otherwise ---- */
  function panel() { store.panel = $('brief').classList.contains('min') ? 'full' : 'small'; keep(); G.full = store.panel === 'full'; drawPanel(); }
  function drawPanel() { const min = !G.full; $('brief').classList.toggle('min', min); $('brief').setAttribute('aria-expanded', String(!min)); txt($('briefB'), min ? 'More' : 'Hide'); txt($('bPanel'), 'Job panel: ' + (store.panel === 'full' ? 'stays open' : 'small')); }
  $('brief').onclick = () => { A.tick(); panel(); };

  /* ---- ghost piece ---- */
  function ghost() {
    const on = G.screen === 'play' && G.phase === 'build' && left(G.type) > 0; S.ghost.visible = S.guide.visible = on; if (!on) { G.spot = null; return; }
    const x = snap(G.x), z = snap(G.z), s = G.spot = sim.rest(G.type, G.tip, G.yaw, x, z, job().pit);
    S.setGhost(G.type, s.ok); S.ghost.position.set(x, Number.isFinite(s.y) ? s.y : 0, z); S.ghost.quaternion.set(s.q.x, s.q.y, s.q.z, s.q.w);
    S.guide.position.set(x, S.ghost.position.y + 1.4, z); S.guide.scale.set(1, 2, 1);
  }

  /* ---- heads-up display ---- */
  const txt = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  function hud() {
    if (G.screen !== 'play') return; const j = job(), v = sim.goalValue(j.goal), met = !j.free && sim.goalMet(j.goal);
    const s = j.free ? `${cm(v)} cm` : `${cm(v)} of ${aimCm(j.goal.h)} cm`; txt($('read'), s);
    if (!j.free) { $('hBar').firstElementChild.style.width = Math.min(100, v / j.goal.h * 100) + '%'; $('hBar').classList.toggle('ok', met); }
    S.setGoal(j.goal.h, met); drawTray();
    const m = G.phase === 'shake' ? G.lever : 0; txt($('mag'), m.toFixed(1)); $('fill').style.height = $('knob').style.bottom = m * 10 + '%'; $('lever').setAttribute('aria-valuenow', m.toFixed(1));
    $('nudge').hidden = G.phase !== 'build' || G.input !== 'pointer' || !G.touch; $('viewB').hidden = G.input === 'pad';
    const h = $('hold'); h.hidden = G.phase !== 'shake' || !!j.free;
    if (!h.hidden) { txt($('holdT'), G.passed ? `Bonus ${Math.round(G.bonus)}` : sim.mag < j.mag - 0.05 ? `Push the lever to ${j.mag.toFixed(1)}` : `Hold on: ${(HOLD - G.held).toFixed(1)}`); const b = h.children[1]; b.classList.toggle('ok', G.passed); b.firstElementChild.style.width = (G.passed ? Math.min(1, G.pushed / PUSH_HOLD) : G.held / HOLD) * 100 + '%'; txt($('holdS'), G.passed ? `Hold ${(j.mag + PUSH).toFixed(1)} for ${PUSH_HOLD} seconds for the second star, then bank it` : 'Keep it above the dashed line'); }
  }

  /* ---- main loop ---- */
  let last = performance.now(), acc = 0, titleT = 0;
  function tick(dt) {
    pad(dt); keys(dt);
    if (G.screen !== 'pause' && G.screen !== 'setup' || G.job < 0) { acc = Math.min(acc + dt, DT * 3); while (acc >= DT - 1e-4) { acc -= DT; sim.step(G.phase === 'shake' ? G.lever : 0); if (sim.hits) A.clack(sim.hits); if (G.phase === 'shake') shakeRules(); } }
    if (G.phase === 'build' && G.screen === 'play') sweep(dt);
    if (G.phase === 'shake') A.rumble(sim.mag);
    if (G.screen === 'title' && !S.calm) S.cam.yaw = -0.5 + Math.sin(titleT += dt * 0.09) * 0.55;
    if (G.screen === 'play') { const h = Math.max(sim.height(), job().goal.h, 1.5); 
      const near = G.phase === 'build' ? Math.min(1, Math.max(0, (1 - S.cam.zoom) / 0.45)) : 0, held = G.input !== 'pointer' || G.touch, top = held && S.ghost.visible ? S.ghost.position.y : sim.height(), base = Math.max(0.35, h * 0.45);
      if (!drag?.piece) { S.cam.aim = base + (Math.max(0.2, top) - base) * near; S.cam.tx = held ? G.x * near : 0; S.cam.tz = held ? G.z * near : 0; }   // zoomed in, the view follows the held piece
      const sh = G.phase !== 'build'; S.cam.dist = (12.5 + h * 1.75) * (sh ? 1.06 : 1); S.cam.rise = sh ? -0.03 : 0.09 + 0.04 * near; }
    A.music(G.screen !== 'pause' && G.phase !== 'shake' && !document.hidden);
    if (G.full && store.panel !== 'full' && G.screen === 'play' && ((G.fullT -= dt) <= 0 || G.phase === 'shake')) { G.full = false; drawPanel(); }
    if (toastT > 0 && (toastT -= dt) <= 0) $('toast').hidden = true;
    sync(dt); ghost(); hud(); S.draw(dt, sim, sim.mag);
  }
  function frame(t) { const dt = Math.min(0.2, (t - last) / 1000); last = t; if (!TY.manual) tick(dt); requestAnimationFrame(frame); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) { A.rumble(0); if (G.screen === 'play' && G.phase === 'shake') pause(); } });

  TY.game = { G, sim, tick, begin, act, show, S, store };      // used by the automated tests
  const hot = window.claude?.hot; hot?.snapshot?.(() => ({ screen: G.screen, job: G.job, pieces: G.phase === 'build' ? sim.save() : G.before }));
  const boot = async d => { await S.ready; $('load').remove(); if (d && d.pieces && ['play', 'pause'].includes(d.screen)) begin(d.job, d.pieces); else title(); requestAnimationFrame(t => { last = t; frame(t); }); };
  hot?.ready ? hot.ready(boot) : boot(hot?.data);
})().catch(e => { console.error(e); const t = document.getElementById('loadT'); if (t) t.textContent = 'The game could not open here: ' + e.message + '. It needs WebGL and WebAssembly.'; });
window.addEventListener('error', () => { const t = document.getElementById('loadT'); if (t && !window.TYScene) t.textContent = 'The game could not open here. This browser has 3D graphics turned off.'; });
