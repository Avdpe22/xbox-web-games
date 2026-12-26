/* All sound is made here with Web Audio; there are no audio files. */
window.TYSound = (function () {
  let ctx, out, rumbleGain, rumbleTone, rattleGain, knocks = [], on = true, beat = 0, nextBeat = 0, musicOn = true;
  const NOTES = [0, 4, 7, 9, 12, 9, 7, 4, 2, 5, 9, 12, 14, 12, 9, 5];
  function start() {                        // must first be called from a click or key press
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC(); out = ctx.createGain(); out.gain.value = on ? 0.8 : 0; out.connect(ctx.destination);
      const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = buf.getChannelData(0); let v = 0;
      for (let i = 0; i < d.length; i++) { v = (v + (Math.random() * 2 - 1) * 0.04) * 0.995; d[i] = v * 2.2; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      rumbleTone = ctx.createBiquadFilter(); rumbleTone.type = 'lowpass'; rumbleTone.frequency.value = 120;
      rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0;
      // hard plastic knocks: a sharp contact click ringing a few damped body modes, plus a duller thud from the table
      for (let k = 0; k < 6; k++) {
        const n = Math.floor(ctx.sampleRate * 0.16), b = ctx.createBuffer(1, n, ctx.sampleRate), a = b.getChannelData(0), f = 760 + k * 95, modes = [[f, 0.55, 95], [f * 1.83, 0.4, 130], [f * 2.71, 0.3, 175], [f * 4.2, 0.16, 260], [185 + k * 12, 0.5, 48]].map(m => [...m, Math.random() * 6]);
        for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate; let v = (Math.random() * 2 - 1) * Math.exp(-t * 900) * 0.8; for (const [hz, g, dec, ph] of modes) v += Math.sin(6.2832 * hz * t + ph) * g * Math.exp(-t * dec); a[i] = v * Math.min(1, i / 12) * 0.5; }
        knocks.push(b);
      }
      // loose pieces chattering while the platform rocks
      const rb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), rd = rb.getChannelData(0); for (let j = 0; j < 90; j++) { const at = Math.floor(Math.random() * (rd.length - 1500)), f = 1500 + Math.random() * 2600, g = 0.05 + Math.random() * 0.22; for (let i = 0; i < 1400; i++) { const t = i / ctx.sampleRate; rd[at + i] += (Math.sin(6.2832 * f * t) * 0.6 + (Math.random() - 0.5)) * g * Math.exp(-t * 260); } }
      const rs = ctx.createBufferSource(); rs.buffer = rb; rs.loop = true; rattleGain = ctx.createGain(); rattleGain.gain.value = 0; rs.connect(rattleGain).connect(out); rs.start();
      src.connect(rumbleTone).connect(rumbleGain).connect(out); src.start();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
  function tone(freq, at, len, vol, type = 'sine', to) {
    if (!ctx || ctx.state !== 'running') return;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(out); o.start(at); o.stop(at + len + 0.02);
  }
  const now = () => ctx ? ctx.currentTime : 0;
  const hz = n => 196 * Math.pow(2, n / 12);
  let lastClack = 0;
  return {
    start,
    get on() { return on; },
    toggle() { on = !on; if (out) out.gain.setTargetAtTime(on ? 0.8 : 0, now(), 0.03); return on; },
    rumble(m) { if (ctx) { rumbleGain.gain.setTargetAtTime(Math.min(1, m / 8) * 0.9, now(), 0.06); rumbleTone.frequency.setTargetAtTime(60 + m * 24, now(), 0.1); rattleGain.gain.setTargetAtTime(Math.pow(Math.min(1, m / 9), 1.5) * 0.7, now(), 0.08); } },
    clack(power = 1) {
      if (!ctx || ctx.state !== 'running' || now() - lastClack < 0.03) return; lastClack = now();
      const b = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter(), k = Math.min(1, power / 3); b.buffer = knocks[Math.floor(Math.random() * knocks.length)]; b.playbackRate.value = 0.88 + Math.random() * 0.26;
      f.type = 'lowpass'; f.frequency.value = 1800 + 9000 * k; g.gain.value = 0.12 + 0.7 * k; b.connect(f).connect(g).connect(out); b.start();
    },
    tick() { tone(720, now(), 0.04, 0.07, 'triangle'); },
    no() { tone(180, now(), 0.16, 0.16, 'triangle', 120); },
    win() { [0, 4, 7, 12, 16].forEach((n, i) => { tone(hz(n + 12), now() + i * 0.09, 0.5, 0.2, 'triangle'); }); },
    lose() { [7, 3, 0, -5].forEach((n, i) => tone(hz(n), now() + i * 0.14, 0.4, 0.2, 'triangle')); },
    music(playing) {                        // a quiet marimba line while building
      if (!ctx || ctx.state !== 'running' || !playing) { nextBeat = 0; return; }
      if (!nextBeat || nextBeat < now() - 0.5) nextBeat = now() + 0.05;
      while (nextBeat < now() + 0.12) {
        const n = NOTES[beat % 16], bar = Math.floor(beat / 16) % 4, shift = [0, -3, 5, 2][bar];
        if (beat % 4 !== 3 || bar === 3) tone(hz(n + shift), nextBeat, 0.32, 0.045);
        if (beat % 8 === 0) tone(hz(shift - 12), nextBeat, 0.6, 0.07);
        beat++; nextBeat += 0.24;
      }
    },
  };
})();
