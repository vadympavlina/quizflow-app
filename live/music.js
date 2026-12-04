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
  function shell(ctx, out, trim, thr) {
    const input = ctx.createGain();
    input.gain.setValueAtTime(0, ctx.currentTime);
    input.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.4);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = thr == null ? -18 : thr; comp.knee.value = 14; comp.ratio.value = 3.5; comp.attack.value = 0.008; comp.release.value = 0.22;
    const trimG = ctx.createGain(); trimG.gain.value = trim || 1;
    // «стеля» наприкінці: короткі піки (клавіші, барабани) не виходять за межі й не спотворюють звук
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.09;
    input.connect(comp); comp.connect(trimG); trimG.connect(lim); lim.connect(out);
    const srcs = [];
    return {
      input, srcs,
      end() {
        const now = ctx.currentTime;
        input.gain.cancelScheduledValues(now);
        input.gain.setValueAtTime(input.gain.value, now);
        input.gain.linearRampToValueAtTime(0, now + 0.5);
        setTimeout(() => { srcs.forEach(s => { try { s.stop(); } catch (e) {} }); input.disconnect(); comp.disconnect(); trimG.disconnect(); lim.disconnect(); }, 700);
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
    const sh = shell(ctx, out, 0.75);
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
    const sh = shell(ctx, out, 0.4);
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
    const sh = shell(ctx, out, 0.54);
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


  // ── 4. Джаз (свінг, живий контрабас і піаніно) ────────────────────────
  function jazz(ctx, out, opts) {
    const sh = shell(ctx, out, 1.4, -30);
    const B = 60 / 126, BAR = B * 4, LOOP = BAR * 8;
    const rev = reverbBus(ctx, sh, 1.5, 0.2, 4200);
    const sw = b => { const f = b % 1; return Math.floor(b) + (f === 0.5 ? 2 / 3 : f); };   // свінг: «і» вдвічі ближче до наступної долі
    const CH = [
      { v: [53, 57, 60, 64], bass: [[38, 41, 45, 48], [48, 45, 41, 42]], mel: [[1, 74, 1], [2.5, 77, 0.5], [3, 76, 0.5], [4, 74, 1.5], [6, 72, 1.5]] },                 // Dm7
      { v: [53, 59, 62, 64], bass: [[43, 47, 50, 53], [53, 50, 45, 47]], mel: [[0.5, 71, 0.5], [1, 74, 1], [3, 77, 1], [4.5, 74, 0.5], [5, 71, 2]] },                  // G7
      { v: [52, 55, 59, 62], bass: [[48, 52, 55, 59], [59, 55, 52, 46]], mel: [[0, 72, 1.5], [2, 76, 1], [3.5, 79, 0.5], [4, 76, 1], [6, 71, 1.5]] },                  // Cmaj7
      { v: [55, 61, 64, 66], bass: [[45, 49, 52, 55], [55, 52, 49, 37]], mel: [[0, 69, 1], [1.5, 73, 0.5], [2, 76, 1], [4, 73, 1], [5.5, 69, 0.5], [6, 67, 1.5]] },    // A7
    ];
    function piano(f, t, dur, vol) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), o = ctx.createOscillator(), o2 = ctx.createOscillator(), bg = ctx.createGain();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(3600, t); lp.frequency.exponentialRampToValueAtTime(1200, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.type = "triangle"; o.frequency.value = f; o2.type = "sine"; o2.frequency.value = f * 2; bg.gain.value = 0.35;
      o.connect(lp); o2.connect(bg); bg.connect(lp); lp.connect(g); g.connect(sh.input); g.connect(rev);
      o.start(t); o.stop(t + dur + 0.05); o2.start(t); o2.stop(t + dur + 0.05);
    }
    function upright(m, t, dur) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), o = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(260, t + dur);
      o.type = "triangle"; o.frequency.value = mtof(m); o2.type = "sine"; o2.frequency.value = mtof(m); g2.gain.value = 0.8;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + dur * 1.05);
      o.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(g); g.connect(sh.input);
      o.start(t); o.stop(t + dur + 0.1); o2.start(t); o2.stop(t + dur + 0.1);
    }
    function horn(f, t, dur, vol) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), vib = ctx.createOscillator(), vg = ctx.createGain();
      lp.type = "lowpass"; lp.frequency.value = 2300;
      env(g, t, dur, vol, 0.04, Math.min(0.2, dur * 0.4));
      vib.frequency.value = 5; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(10, t + 0.3); vib.connect(vg);
      lp.connect(g); g.connect(sh.input); g.connect(rev);
      [["sawtooth", -4, 0.35], ["triangle", 4, 0.8]].forEach(([ty, c, v]) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = ty; o.frequency.value = f; o.detune.value = c; vg.connect(o.detune); og.gain.value = v; o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.05); });
      vib.start(t); vib.stop(t + dur + 0.05);
    }
    const stopLoop = looper(ctx, LOOP, opts && opts.loop0, (t0, loop) => {
      const solo = loop % 2 === 1;
      CH.forEach((c, ci) => {
        const ct = t0 + ci * BAR * 2;
        c.bass.forEach((bar, bi) => bar.forEach((m, k) => upright(m, ct + (bi * 4 + k) * B, B * 0.92)));
        [[0, 1.2], [1.5, 0.7], [4, 1.1], [5.5, 0.7]].forEach(([b, d]) => c.v.forEach((m, i) => piano(mtof(m), ct + sw(b) * B + i * 0.011, d * B, 0.085 - i * 0.006)));
        if (solo) c.mel.forEach(([b, m, d]) => horn(mtof(m + 0), ct + sw(b) * B, d * B * 0.95, 0.075));
        for (let bar = 0; bar < 2; bar++) {
          const bt = ct + bar * BAR;
          [0, 1, 1.5, 2, 3, 3.5].forEach(b => nz(ctx, sh.input, bt + sw(b) * B, b % 1 ? 0.2 : 0.3, "bandpass", 8800, b % 1 ? 0.045 : 0.06, 0.7));   // ride
          [1, 3].forEach(b => nz(ctx, sh.input, bt + b * B, 0.07, "highpass", 5200, 0.09));                                                     // педальний хет
          for (let k = 0; k < 4; k++) kick(ctx, sh.input, bt + k * B, 0.1, 100, 48, 0.2);                                                      // тихий «пір'яний» бас-барабан
          if ((ci + bar) % 3 === 2) nz(ctx, sh.input, bt + sw(2.5) * B, 0.1, "bandpass", 2400, 0.07, 0.8);                                       // щітка
        }
      });
    });
    return () => { stopLoop(); sh.end(); };
  }

  // ── 5. Казка (вальс, музична скринька) ────────────────────────────────
  function fairy(ctx, out, opts) {
    const sh = shell(ctx, out, 1.75, -38);
    const B = 60 / 104, BAR = B * 3, LOOP = BAR * 8;
    const rev = reverbBus(ctx, sh, 2.8, 0.34, 6000);
    const dly = delayBus(ctx, sh, B * 0.5, 0.3, 0.18, 4200);
    const CH = [[55, 59, 62], [55, 59, 62], [52, 55, 59], [52, 55, 59], [48, 52, 55], [48, 52, 55], [50, 54, 57], [50, 54, 57]];   // G G Em Em C C D D
    const ROOT = [31, 31, 28, 28, 24, 24, 26, 26];
    const MEL = [
      [[0, 79, 1], [1, 83, 1], [2, 86, 1]], [[0, 84, 1.5], [1.5, 83, 0.5], [2, 81, 1]],
      [[0, 83, 1], [1, 79, 1], [2, 76, 1]], [[0, 79, 1.5], [1.5, 76, 0.5], [2, 74, 1]],
      [[0, 76, 1], [1, 79, 1], [2, 84, 1]], [[0, 83, 1.5], [1.5, 81, 0.5], [2, 79, 1]],
      [[0, 78, 1], [1, 81, 1], [2, 86, 1]], [[0, 85, 1.5], [1.5, 81, 0.5], [2, 78, 1]],
    ];
    function box(f, t, dur, vol) {
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      g.connect(sh.input); g.connect(rev); g.connect(dly);
      [[1, 1], [3, 0.28], [5.04, 0.14], [7.1, 0.06]].forEach(([k, a], i) => {
        const o = ctx.createOscillator(), og = ctx.createGain(); o.type = "sine"; o.frequency.setValueAtTime(f * k, t);
        og.gain.setValueAtTime(a, t); og.gain.exponentialRampToValueAtTime(0.001, t + dur / (1 + i * 1.2));
        o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 0.05);
      });
    }
    function softPad(f, t, dur, vol) {
      const g = ctx.createGain(), o = ctx.createOscillator(), lp = ctx.createBiquadFilter();
      o.type = "triangle"; o.frequency.value = f; lp.type = "lowpass"; lp.frequency.value = 1400;
      env(g, t, dur, vol, 0.35, 0.5); o.connect(lp); lp.connect(g); g.connect(sh.input); g.connect(rev); o.start(t); o.stop(t + dur + 0.05);
    }
    function pluckB(m, t, dur, vol) {
      const g = ctx.createGain(), o = ctx.createOscillator(), lp = ctx.createBiquadFilter();
      o.type = "triangle"; o.frequency.value = mtof(m); lp.type = "lowpass"; lp.frequency.setValueAtTime(1100, t); lp.frequency.exponentialRampToValueAtTime(300, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(lp); lp.connect(g); g.connect(sh.input); g.connect(rev); o.start(t); o.stop(t + dur + 0.05);
    }
    const stopLoop = looper(ctx, LOOP, opts && opts.loop0, (t0, loop) => {
      const full = loop % 2 === 1;
      for (let bar = 0; bar < 8; bar++) {
        const bt = t0 + bar * BAR;
        pluckB(ROOT[bar] + 12, bt, B * 0.95, 0.26);                                                   // вальсовий бас на «раз»
        CH[bar].forEach((m, i) => { pluckB(m - 12, bt + B, B * 0.8, 0.07); pluckB(m - 12, bt + B * 2, B * 0.8, 0.07); });   // акорд на «два-три»
        CH[bar].forEach((m, i) => box(mtof(m + 12), bt + i * B * 0.5 + (full ? B * 0.0 : 0), B * 1.6, 0.045));            // арпеджіо
        CH[bar].forEach((m, i) => box(mtof(m + 12), bt + B * 1.5 + i * B * 0.5, B * 1.4, 0.04));
        MEL[bar].forEach(([b, m, d]) => { box(mtof(m), bt + b * B, d * B * 1.5 + 0.6, 0.11); if (full) box(mtof(m - 4 + (m % 12 === 9 ? 1 : 0)), bt + b * B, d * B * 1.2 + 0.4, 0.045); });
        if (full && bar % 2 === 0) CH[bar].forEach(m => softPad(mtof(m), bt, BAR * 2, 0.045));
      }
    });
    return () => { stopLoop(); sh.end(); };
  }

  // ── 6. Епік (кінематографічний, барабани й мідь) ─────────────────────
  function epic(ctx, out, opts) {
    const sh = shell(ctx, out, 0.56);
    const B = 60 / 100, S = B / 2, BAR = B * 4, LOOP = BAR * 8;
    const rev = reverbBus(ctx, sh, 3.4, 0.34, 4200);
    const CH = [
      { r: 36, v: [60, 63, 67] },   // Cm
      { r: 32, v: [56, 60, 63] },   // Ab
      { r: 39, v: [58, 63, 67] },   // Eb
      { r: 34, v: [58, 62, 65] },   // Bb
    ];
    const HERO = [
      [[0, 67, 1.5], [1.5, 72, 0.5], [2, 75, 2], [4, 74, 1], [5, 72, 1], [6, 70, 2]],
      [[0, 72, 1.5], [1.5, 75, 0.5], [2, 80, 2], [4, 79, 1], [5, 75, 1], [6, 72, 2]],
      [[0, 70, 1.5], [1.5, 75, 0.5], [2, 79, 2], [4, 77, 1], [5, 75, 1], [6, 74, 2]],
      [[0, 74, 1.5], [1.5, 77, 0.5], [2, 82, 2], [4, 79, 1], [5, 77, 1], [6, 74, 2]],
    ];
    function strings(f, t, dur, vol) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.Q.value = 0.6; lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(2200, t + dur * 0.9);
      env(g, t, dur, vol, dur * 0.45, dur * 0.3); lp.connect(g); g.connect(sh.input); g.connect(rev);
      [-12, 0, 12].forEach(c => { const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = c; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); });
    }
    function ost(m, t, dur, vol) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), o = ctx.createOscillator();
      o.type = "sawtooth"; o.frequency.value = mtof(m); lp.type = "lowpass"; lp.Q.value = 1.2; lp.frequency.setValueAtTime(1500, t); lp.frequency.exponentialRampToValueAtTime(380, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(lp); lp.connect(g); g.connect(sh.input); o.start(t); o.stop(t + dur + 0.05);
    }
    function brass(f, t, dur, vol) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.setValueAtTime(900, t); lp.frequency.linearRampToValueAtTime(2800, t + Math.min(0.5, dur));
      env(g, t, dur, vol, 0.12, Math.min(0.35, dur * 0.4)); lp.connect(g); g.connect(sh.input); g.connect(rev);
      [["sawtooth", -6], ["sawtooth", 6], ["square", 0]].forEach(([ty, c]) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = ty; o.frequency.value = f; o.detune.value = c; og.gain.value = ty === "square" ? 0.4 : 0.6; o.connect(og); og.connect(lp); o.start(t); o.stop(t + dur + 0.05); });
    }
    function boom(t, vol) {
      kick(ctx, sh.input, t, vol, 95, 36, 0.7); kick(ctx, rev, t, vol * 0.7, 95, 36, 0.9);
      nz(ctx, sh.input, t, 0.2, "lowpass", 600, vol * 0.25);
    }
    function swell(t, dur, vol) {
      const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      s.buffer = noiseBuf(ctx); f.type = "highpass"; f.frequency.setValueAtTime(2500, t); f.frequency.linearRampToValueAtTime(9000, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.6);
      s.connect(f); f.connect(g); g.connect(sh.input); g.connect(rev); s.start(t, 0, dur + 0.7);
    }
    const stopLoop = looper(ctx, LOOP, opts && opts.loop0, (t0, loop) => {
      const hero = loop % 2 === 1;
      swell(t0, BAR * 1.8, 0.07);
      CH.forEach((c, ci) => {
        const ct = t0 + ci * BAR * 2;
        c.v.forEach(m => strings(mtof(m), ct, BAR * 2, 0.05));
        c.v.forEach(m => strings(mtof(m - 12), ct, BAR * 2, 0.04));
        for (let i = 0; i < 16; i++) ost(i % 4 === 3 ? c.r + 19 : (i % 2 ? c.r + 12 : c.r), ct + i * S, S * 0.85, i % 4 === 0 ? 0.13 : 0.085);
        if (hero) HERO[ci].forEach(([b, m, d]) => brass(mtof(m), ct + b * B, d * B * 0.96, 0.07));
        tone(ctx, sh.input, mtof(c.r), ct, BAR * 2 * 0.98, "sine", 0.22, 0.05, 0.3);
      });
      for (let bar = 0; bar < 8; bar++) {
        const bt = t0 + bar * BAR;
        boom(bt, 0.55); boom(bt + B * 2, 0.32); if (hero) boom(bt + B * 3.5, 0.28);
        if (hero || bar % 2) for (let i = 0; i < 4; i++) nz(ctx, sh.input, bt + B * 3 + i * S * 0.5, 0.1, "bandpass", 1800, 0.07 + i * 0.03, 0.8);
        if (bar === 7) for (let i = 0; i < 8; i++) nz(ctx, sh.input, bt + B * 2 + i * S * 0.5, 0.1, "bandpass", 1800, 0.06 + i * 0.02, 0.8);
      }
    });
    return () => { stopLoop(); sh.end(); };
  }

  window.QFMusic = {
    order: ["drive", "lofi", "synth", "jazz", "fairy", "epic"],
    tracks: {
      drive: { id: "drive", name: "Драйв", desc: "Бадьорий електронний ритм", start: drive },
      lofi: { id: "lofi", name: "Лоу-фай", desc: "Спокійно, для роздумів", start: lofi },
      synth: { id: "synth", name: "Синтвейв", desc: "Динамічно, нічне місто", start: synth },
      jazz: { id: "jazz", name: "Джаз", desc: "Свінг, контрабас і піаніно", start: jazz },
      fairy: { id: "fairy", name: "Казка", desc: "Вальс і музична скринька", start: fairy },
      epic: { id: "epic", name: "Епік", desc: "Барабани й мідь, як у кіно", start: epic },
    },
  };
})();
