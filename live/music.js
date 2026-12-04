/* Музика лайв-гри: кілька треків, які синтезуються у Web Audio (без файлів і ліцензій).
   window.QFMusic.tracks[id].start(ctx, out, { loop0 }) -> stop()
   Кожен трек іде через спільний компресор, тому гучність між треками вирівняна. */
(function () {
  "use strict";
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ── спільне ───────────────────────────────────────────────────────────
  const _noise = new WeakMap();
  function noiseBuf(ctx) {
    let b = _noise.get(ctx);
    if (!b) {
      b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      _noise.set(ctx, b);
    }
    return b;
  }
  function shell(ctx, out, trim) {
    const input = ctx.createGain();
    input.gain.setValueAtTime(0, ctx.currentTime);
    input.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.4);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 14; comp.ratio.value = 3.5; comp.attack.value = 0.008; comp.release.value = 0.22;
    const trimG = ctx.createGain(); trimG.gain.value = trim || 1;
    input.connect(comp); comp.connect(trimG); trimG.connect(out);
    const srcs = [];
    return {
      input, srcs,
      end() {
        const now = ctx.currentTime;
        input.gain.cancelScheduledValues(now);
        input.gain.setValueAtTime(input.gain.value, now);
        input.gain.linearRampToValueAtTime(0, now + 0.5);
        setTimeout(() => { srcs.forEach(s => { try { s.stop(); } catch (e) {} }); input.disconnect(); comp.disconnect(); trimG.disconnect(); }, 700);
      },
    };
  }
  function looper(ctx, LOOP, loop0, fn) {
    let stopped = false, timer = null, n = loop0 || 0;
    (function tick(t0) {
      if (stopped) return;
      fn(t0, n++);
      timer = setTimeout(() => tick(t0 + LOOP), Math.max((t0 + LOOP - ctx.currentTime) * 1000 - 150, 50));
    })(ctx.currentTime + 0.05);
    return () => { stopped = true; clearTimeout(timer); };
  }
  function reverbBus(ctx, sh, secs, wet, tone) {
    const len = Math.floor(ctx.sampleRate * secs), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    const inp = ctx.createGain(), lp = ctx.createBiquadFilter(), w = ctx.createGain();
    lp.type = "lowpass"; lp.frequency.value = tone || 4500; w.gain.value = wet;
    inp.connect(conv); conv.connect(lp); lp.connect(w); w.connect(sh.input);
    return inp;
  }
  function delayBus(ctx, sh, time, fb, wet, tone) {
    const inp = ctx.createGain(), d = ctx.createDelay(2), f = ctx.createGain(), lp = ctx.createBiquadFilter(), w = ctx.createGain();
    d.delayTime.value = time; f.gain.value = fb; lp.type = "lowpass"; lp.frequency.value = tone || 3200; w.gain.value = wet;
    inp.connect(d); d.connect(lp); lp.connect(f); f.connect(d); lp.connect(w); w.connect(sh.input);
    return inp;
  }
  const env = (g, t, dur, vol, a, rel) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.setValueAtTime(vol, Math.max(t + a, t + dur - rel));
    g.gain.linearRampToValueAtTime(0, t + dur);
  };
  function tone(ctx, dest, f, t, dur, type, vol, a = 0.015, rel = 0.08) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); env(g, t, dur, vol, a, rel);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  function nz(ctx, dest, t, dur, ftype, freq, vol, q) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    s.buffer = noiseBuf(ctx); f.type = ftype; f.frequency.value = freq; if (q) f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, rnd(0, 1.5), dur + 0.05);
  }
  function kick(ctx, dest, t, vol, f0, f1, dec) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.14);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + dec);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dec + 0.05);
  }
  function detunedSaws(ctx, dest, f, t, dur, vol, spreadCents, a, rel, cutoff) {
    const g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = cutoff; lp.Q.value = 0.7;
    env(g, t, dur, vol, a, rel);
    lp.connect(g); g.connect(dest);
    [-spreadCents, 0, spreadCents].forEach(c => {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(f, t); o.detune.value = c;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    });
  }

  // ── 1. Драйв (початковий трек гри) ────────────────────────────────────
  function drive(ctx, out, opts) {
    const sh = shell(ctx, out, 1);
    const B = 60 / 128, BAR = B * 4, LOOP = BAR * 8, local = sh.input;
    const PROG_A = [[110, 220, 277, 330], [87, 175, 220, 262], [131, 262, 330, 392], [98, 196, 247, 294]];
    const PROG_B = [[110, 220, 277, 330], [98, 196, 247, 294], [87, 175, 220, 262], [82, 165, 208, 247]];
    const MEL_A = [392, 440, 494, 440, 392, 349, 392, 440, 523, 494, 440, 392, 440, 392, 349, 330];
    const MEL_B = [330, 349, 392, 440, 494, 523, 494, 440, 392, 349, 330, 294, 330, 392, 440, 392];
    function drums(t0, variation) {
      for (let b = 0; b < 32; b++) {
        const t = t0 + b * B * 0.5;
        if (b % 8 === 0) kick(ctx, local, t, 0.5, 160, 40, 0.25);
        if (b % 8 === 4) nz(ctx, local, t, 0.12, "bandpass", 2000, 0.22);
        const open = b % 4 === 2 && variation > 0;
        if (b % 2 === 0 || open) nz(ctx, local, t, open ? 0.18 : 0.04, "highpass", 8000, open ? 0.08 : 0.05);
      }
    }
    const stopLoop = looper(ctx, LOOP, opts && opts.loop0, (t0, loop) => {
      const isB = loop % 2 === 1, variation = Math.floor(loop / 2);
      (isB ? PROG_B : PROG_A).forEach((ch, ci) => ch.forEach((f, fi) =>
        tone(ctx, local, f, t0 + ci * BAR * 2, BAR * 2 * 0.92, fi === 0 ? "sine" : "triangle", fi === 0 ? 0.18 : 0.07, 0.06, 0.2)));
      (isB ? MEL_B : MEL_A).forEach((f, i) => tone(ctx, local, f, t0 + i * B * 0.5, B * 0.45, "sine", 0.13, 0.01, 0.05));
      if (variation > 0) (isB ? MEL_A : MEL_B).slice(8).forEach((f, i) =>
        tone(ctx, local, f * 2, t0 + LOOP * 0.5 + i * B * 0.5, B * 0.42, "triangle", 0.06, 0.01, 0.04));
      drums(t0, variation);
    });
    return () => { stopLoop(); sh.end(); };
  }

  // ── 2. Лоу-фай (спокійно, для роздумів) ───────────────────────────────
  function lofi(ctx, out, opts) {
    const sh = shell(ctx, out, 0.52);
    const B = 60 / 78, S = B / 4, BAR = B * 4, LOOP = BAR * 8;
    // загальне «тепло»: зріз верхів
    const warm = ctx.createBiquadFilter(); warm.type = "lowpass"; warm.frequency.value = 5200; warm.Q.value = 0.5;
    warm.connect(sh.input);
    const rev = reverbBus(ctx, sh, 2.2, 0.3, 3200);
    const dly = delayBus(ctx, sh, B * 0.75, 0.32, 0.16, 2400);
    // платівка: тихий шум і потріскування
    const hissG = ctx.createGain(); hissG.gain.value = 0.012;
    const hiss = ctx.createBufferSource(), hf = ctx.createBiquadFilter();
    hiss.buffer = noiseBuf(ctx); hiss.loop = true; hf.type = "bandpass"; hf.frequency.value = 3200; hf.Q.value = 0.4;
    hiss.connect(hf); hf.connect(hissG); hissG.connect(sh.input); hiss.start(); sh.srcs.push(hiss);

    const CH = [
      { bass: 38, v: [50, 53, 57, 60, 64] },   // Dm9
      { bass: 43, v: [53, 57, 59, 64] },        // G13 (без прими)
      { bass: 48, v: [52, 55, 59, 62] },        // Cmaj9
      { bass: 45, v: [55, 59, 60, 64] },        // Am9
    ];
    const MEL = [
      [[0.5, 69, 1], [2, 72, 0.75], [3, 74, 1.5], [5.5, 72, 0.5], [6.5, 69, 1]],
      [[0.5, 71, 1], [2, 69, 0.75], [3, 67, 1.5], [5.5, 64, 0.5], [6.5, 67, 1]],
      [[0.5, 67, 1], [2, 71, 0.75], [3, 72, 1.5], [5.5, 74, 0.5], [6.5, 71, 1]],
      [[0.5, 72, 1], [2, 69, 0.75], [3, 67, 1.5], [5.5, 64, 1], [7, 67, 0.9]],
    ];
    // електропіано: основа + «дзвіночок» тону, плавне вібрато висоти
    function keys(f, t, dur, vol, dest) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      lp.connect(g); g.connect(dest); g.connect(rev);
      const det = rnd(-5, 5);
      const o1 = ctx.createOscillator(); o1.type = "triangle"; o1.frequency.setValueAtTime(f, t); o1.detune.value = det;
      const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.setValueAtTime(f * 4, t); o2.detune.value = det;
      const bell = ctx.createGain(); bell.gain.setValueAtTime(0.5, t); bell.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o2.connect(bell); bell.connect(lp); o1.connect(lp);
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 4.6; lg.gain.value = 5;
      lfo.connect(lg); lg.connect(o1.detune);
      [o1, o2, lfo].forEach(o => { o.start(t); o.stop(t + dur + 0.1); });
    }
    function bassNote(m, t, dur) {
      const g = ctx.createGain(), o = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter();
      o.type = "sine"; o2.type = "triangle"; o.frequency.value = mtof(m); o2.frequency.value = mtof(m);
      const g2 = ctx.createGain(); g2.gain.value = 0.25; o2.connect(g2); g2.connect(lp); o.connect(lp);
      lp.type = "lowpass"; lp.frequency.value = 420; lp.connect(g); g.connect(warm);
      env(g, t, dur, 0.34, 0.012, 0.12);
      o.start(t); o.stop(t + dur + 0.05); o2.start(t); o2.stop(t + dur + 0.05);
    }
    function pluck(f, t, dur, vol) {
      const o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = "triangle"; o.frequency.setValueAtTime(f, t);
      lp.type = "lowpass"; lp.frequency.setValueAtTime(2800, t); lp.frequency.exponentialRampToValueAtTime(900, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(lp); lp.connect(g); g.connect(warm); g.connect(dly); g.connect(rev); o.start(t); o.stop(t + dur + 0.05);
    }
    const stopLoop = looper(ctx, LOOP, opts && opts.loop0, (t0, loop) => {
      const odd = loop % 2 === 1;
      CH.forEach((c, ci) => {
        const ct = t0 + ci * BAR * 2;
        // комінг: довгий акорд, зсунутий короткий, повтор
        [[0, 2.3, 0.1], [2.5, 1.3, 0.075], [4, 2.3, 0.095], [6.5, 1.2, 0.07]].forEach(([b, d, v]) =>
          c.v.forEach((m, i) => keys(mtof(m), ct + b * B + i * 0.014, d * B, v * (1 - i * 0.06), warm)));
        bassNote(c.bass, ct, B * 1.8);
        bassNote(c.bass, ct + B * 2.5, B * 1.1);
        bassNote(c.bass + (ci === 3 ? 7 : 0), ct + B * 4, B * 1.8);
        bassNote(c.bass, ct + B * 6.75, B * 0.9);
        MEL[ci].forEach(([b, m, d], mi) => { if (odd && mi % 2 === 1) return; pluck(mtof(m + (odd ? 12 : 0)), ct + b * B, d * B * 1.1, odd ? 0.05 : 0.07); });
      });
      // ударні зі свінгом
      const sw = i => (i % 4 === 2 ? S * 0.55 : 0);
      for (let bar = 0; bar < 8; bar++) for (let i = 0; i < 16; i++) {
        const t = t0 + bar * BAR + i * S + (i % 2 ? S * 0.36 : 0);
        if (i === 0 || (i === 10 && bar % 2 === 1) || (i === 7 && bar % 4 === 3)) kick(ctx, warm, t, 0.5, 130, 42, 0.3);
        if (i === 4 || i === 12) { nz(ctx, warm, t, 0.18, "bandpass", 1700, 0.17, 0.8); tone(ctx, warm, 185, t, 0.1, "triangle", 0.1, 0.002, 0.08); }
        if (i % 2 === 0) nz(ctx, warm, t, i % 4 === 2 ? 0.07 : 0.035, "highpass", 7500, (i % 4 === 2 ? 0.05 : 0.032) * rnd(0.75, 1.1));
      }
      // потріскування
      for (let k = 0; k < 14; k++) nz(ctx, sh.input, t0 + rnd(0, LOOP), 0.012, "highpass", 3500, rnd(0.02, 0.06));
    });
    return () => { stopLoop(); sh.end(); };
  }

  // ── 3. Синтвейв (динамічно, нічне місто) ───────────────────────────────
  function synth(ctx, out, opts) {
    const sh = shell(ctx, out, 0.7);
    const B = 60 / 112, S = B / 4, BAR = B * 4, LOOP = BAR * 8;
    const rev = reverbBus(ctx, sh, 2.6, 0.26, 5200);
    const dly = delayBus(ctx, sh, B * 0.75, 0.38, 0.2, 3600);
    const CH = [
      { bass: 45, pad: [57, 60, 64], arp: [57, 60, 64, 69] },   // Am
      { bass: 41, pad: [53, 57, 60], arp: [53, 57, 60, 65] },   // F
      { bass: 48, pad: [55, 60, 64], arp: [55, 60, 64, 67] },   // C
      { bass: 43, pad: [55, 59, 62], arp: [55, 59, 62, 67] },   // G
    ];
    const HOOK = [
      [[0, 81, 1.5], [1.5, 79, 0.5], [2, 76, 2], [4, 79, 1.5], [5.5, 76, 0.5], [6, 74, 2]],
      [[0, 77, 1.5], [1.5, 76, 0.5], [2, 72, 2], [4, 76, 1.5], [5.5, 74, 0.5], [6, 72, 2]],
      [[0, 79, 1.5], [1.5, 76, 0.5], [2, 72, 2], [4, 76, 1.5], [5.5, 79, 0.5], [6, 76, 2]],
      [[0, 74, 1.5], [1.5, 76, 0.5], [2, 79, 2], [4, 76, 1.5], [5.5, 74, 0.5], [6, 71, 2]],
    ];
    const ARP = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 3, 2];
    function arpNote(f, t, dur, vol, cut) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.Q.value = 3; lp.frequency.setValueAtTime(cut * 1.8, t); lp.frequency.exponentialRampToValueAtTime(cut * 0.55, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      lp.connect(g); g.connect(sh.input); g.connect(dly);
      [-7, 7].forEach(c => { const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(f, t); o.detune.value = c; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); });
    }
    function bassNote(m, t, dur) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), o = ctx.createOscillator(), sub = ctx.createOscillator();
      o.type = "sawtooth"; sub.type = "sine"; o.frequency.value = mtof(m); sub.frequency.value = mtof(m);
      lp.type = "lowpass"; lp.Q.value = 2; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(260, t + dur);
      const sg = ctx.createGain(); sg.gain.value = 0.7; sub.connect(sg); sg.connect(g); o.connect(lp); lp.connect(g); g.connect(sh.input);
      env(g, t, dur, 0.26, 0.006, 0.05);
      o.start(t); o.stop(t + dur + 0.05); sub.start(t); sub.stop(t + dur + 0.05);
    }
    function lead(f, t, dur, vol) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), vib = ctx.createOscillator(), vg = ctx.createGain();
      lp.type = "lowpass"; lp.frequency.value = 3600; lp.Q.value = 0.8;
      env(g, t, dur, vol, 0.02, Math.min(0.25, dur * 0.4));
      vib.frequency.value = 5.2; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(9, t + 0.35); vib.connect(vg);
      lp.connect(g); g.connect(sh.input); g.connect(rev); g.connect(dly);
      [["sawtooth", -5], ["square", 6]].forEach(([ty, c]) => {
        const o = ctx.createOscillator(); o.type = ty; o.frequency.setValueAtTime(f, t); o.detune.value = c; vg.connect(o.detune);
        const og = ctx.createGain(); og.gain.value = ty === "square" ? 0.45 : 0.7; o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.05);
      });
      vib.start(t); vib.stop(t + dur + 0.05);
    }
    const stopLoop = looper(ctx, LOOP, opts && opts.loop0, (t0, loop) => {
      const withLead = loop % 2 === 1;
      CH.forEach((c, ci) => {
        const ct = t0 + ci * BAR * 2;
        // тепле полотно акордів (пульсуюча гучність у такт)
        c.pad.forEach(m => detunedSaws(ctx, rev, mtof(m), ct, BAR * 2, 0.05, 9, 0.5, 0.6, 1300));
        c.pad.forEach(m => detunedSaws(ctx, sh.input, mtof(m), ct, BAR * 2, 0.03, 9, 0.5, 0.6, 1100));
        for (let i = 0; i < 16; i++) arpNote(mtof(c.arp[ARP[i]] + 12 * (i % 8 === 7 ? 1 : 0)), ct + i * S * 2 * 0 + i * (BAR * 2 / 16), S * 1.7, 0.085, 900 + (ci * 2 + (i > 7 ? 1 : 0)) * 260);
        for (let i = 0; i < 16; i++) bassNote(c.bass, ct + i * B * 0.5, B * 0.42);
        if (withLead) HOOK[ci].forEach(([b, m, d]) => lead(mtof(m), ct + b * B, d * B * 0.95, 0.07));
      });
      for (let bar = 0; bar < 8; bar++) {
        const bt = t0 + bar * BAR;
        for (let k = 0; k < 4; k++) kick(ctx, sh.input, bt + k * B, 0.52, 150, 44, 0.3);
        [1, 3].forEach(k => { const t = bt + k * B; nz(ctx, sh.input, t, 0.16, "bandpass", 1500, 0.2, 0.7); nz(ctx, rev, t, 0.2, "bandpass", 1500, 0.12, 0.7); tone(ctx, sh.input, 200, t, 0.1, "triangle", 0.1, 0.002, 0.08); });
        for (let i = 0; i < 8; i++) nz(ctx, sh.input, bt + i * B * 0.5 + B * 0.5 * (i % 2 ? 0 : 0), i % 2 ? 0.1 : 0.04, "highpass", 8000, i % 2 ? 0.075 : 0.04);
        if (bar % 4 === 3) for (let i = 0; i < 4; i++) nz(ctx, sh.input, bt + B * 3 + i * S, 0.12, "bandpass", 1500, 0.1 + i * 0.03, 0.7); // філ перед новим колом
      }
    });
    return () => { stopLoop(); sh.end(); };
  }

  window.QFMusic = {
    order: ["drive", "lofi", "synth"],
    tracks: {
      drive: { id: "drive", name: "Драйв", desc: "Бадьорий електронний ритм", start: drive },
      lofi: { id: "lofi", name: "Лоу-фай", desc: "Спокійно, для роздумів", start: lofi },
      synth: { id: "synth", name: "Синтвейв", desc: "Динамічно, нічне місто", start: synth },
    },
  };
})();
