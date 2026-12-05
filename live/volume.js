/* Гучність музики лайв-гри: одне сховище й один компонент для сторінки налаштувань і для самої гри.
   QFVol.get()            поточна гучність 0..1 (0, якщо звук вимкнено)
   QFVol.on(fn)           підписка: fn(гучність) викликається при будь-якій зміні, у тому числі з іншої вкладки
   QFVol.set(v) / step(d) / toggle()
   QFVol.mount(елемент, { light })   малює значок-кнопку, повзунок і відсоток */
(function () {
  "use strict";
  const KEY = "qf-live-vol", MKEY = "qf-live-muted", DEF = 0.7;
  const rd = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const st = { vol: clamp(Number(rd(KEY, DEF))), muted: rd(MKEY, false) === true };
  if (!Number.isFinite(st.vol)) st.vol = DEF;
  const subs = new Set();
  const eff = () => (st.muted ? 0 : st.vol);
  const emit = () => subs.forEach((f) => { try { f(eff(), st); } catch (e) { console.warn(e); } });
  const save = () => { wr(KEY, st.vol || DEF); wr(MKEY, st.muted); };

  const api = {
    get: eff,
    vol: () => st.vol,
    muted: () => st.muted || st.vol === 0,
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    set(v) { st.vol = clamp(Math.round(v * 100) / 100); st.muted = false; if (st.vol > 0) save(); else { wr(MKEY, false); wr(KEY, 0); } emit(); },
    step(d) { api.set((st.muted ? 0 : st.vol) + d); },
    toggle() {
      if (api.muted()) { st.muted = false; if (st.vol === 0) st.vol = DEF; } else st.muted = true;
      save(); emit();
    },
  };
  // Зміна в іншій вкладці (налаштування ↔ гра) одразу підхоплюється
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== MKEY) return;
    st.vol = clamp(Number(rd(KEY, DEF))); st.muted = rd(MKEY, false) === true; emit();
  });

  const IC = (lvl) => {
    const sp = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>';
    const w1 = '<path d="M15.5 8.5a5 5 0 0 1 0 7"/>', w2 = '<path d="M19 5a10 10 0 0 1 0 14"/>';
    const x = '<path d="M22 9l-6 6M16 9l6 6"/>';
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${sp}${lvl === 0 ? x : lvl === 1 ? w1 : w1 + w2}</svg>`;
  };

  const css = `
.qfv{--fg:#fff;--track:rgba(255,255,255,.22);--fill:#C4B5FD;--ring:rgba(167,139,250,.5);--btn:rgba(255,255,255,.12);--btn-h:rgba(255,255,255,.22);display:inline-flex;align-items:center;gap:10px;user-select:none;-webkit-user-select:none}
.qfv.light{--fg:var(--ink,#1d1930);--track:var(--line-2,#dcd9ee);--fill:var(--accent,#5B4FE8);--ring:rgba(91,79,232,.28);--btn:var(--accent-soft,#eceafc);--btn-h:#dedaf8}
.qfv-ic{flex:none;width:36px;height:36px;border-radius:50%;border:0;background:var(--btn);color:var(--fg);display:grid;place-items:center;cursor:pointer;transition:background .15s}
.light .qfv-ic{color:var(--accent,#5B4FE8)}
.qfv-ic:hover{background:var(--btn-h)}
.qfv-ic:focus-visible,.qfv-track:focus-visible{outline:2px solid var(--fill);outline-offset:2px}
.qfv-track{position:relative;width:128px;height:32px;cursor:pointer;touch-action:none;border-radius:8px}
.qfv-track::before{content:"";position:absolute;left:0;right:0;top:50%;height:6px;margin-top:-3px;border-radius:3px;background:var(--track)}
.qfv-fill{position:absolute;left:0;top:50%;height:6px;margin-top:-3px;border-radius:3px;background:var(--fill);width:var(--p,70%)}
.qfv-thumb{position:absolute;top:50%;left:var(--p,70%);width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.35),0 0 0 3px var(--ring);transition:transform .12s}
.qfv-track:hover .qfv-thumb,.qfv.drag .qfv-thumb{transform:scale(1.15)}
.qfv-pct{min-width:40px;text-align:right;font:700 13px "Geist Mono",ui-monospace,monospace;color:var(--fg);font-variant-numeric:tabular-nums}
.qfv.off .qfv-fill{opacity:.3}.qfv.off .qfv-pct{opacity:.55}
@media (pointer:coarse){.qfv-track{height:44px}.qfv-ic{width:44px;height:44px}}
`;
  let styled = false;
  api.mount = function (host, opts) {
    if (!host) return () => {};
    if (!styled) { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); styled = true; }
    host.classList.add("qfv"); if (opts && opts.light) host.classList.add("light");
    host.innerHTML = `<button type="button" class="qfv-ic" aria-label="Вимкнути звук" title="Звук (M)"></button>`
      + `<div class="qfv-track" role="slider" tabindex="0" aria-label="Гучність музики" aria-valuemin="0" aria-valuemax="100" title="Гучність: тягніть, крутіть колесо або стрілки ←/→"><div class="qfv-fill"></div><div class="qfv-thumb"></div></div>`
      + `<output class="qfv-pct" aria-live="off"></output>`;
    const ic = host.querySelector(".qfv-ic"), tr = host.querySelector(".qfv-track"), pct = host.querySelector(".qfv-pct");
    const paint = () => {
      const v = api.muted() ? 0 : st.vol, p = Math.round(v * 100);
      host.style.setProperty("--p", (api.muted() ? st.vol * 100 : p) + "%");
      host.classList.toggle("off", api.muted());
      pct.textContent = p + "%";
      tr.setAttribute("aria-valuenow", String(p)); tr.setAttribute("aria-valuetext", api.muted() ? "звук вимкнено" : p + "%");
      ic.innerHTML = IC(api.muted() ? 0 : v < 0.45 ? 1 : 2);
      ic.setAttribute("aria-label", api.muted() ? "Увімкнути звук" : "Вимкнути звук");
    };
    const off = api.on(paint); paint();
    const at = (e) => { const r = tr.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width); };
    tr.addEventListener("pointerdown", (e) => { tr.setPointerCapture(e.pointerId); host.classList.add("drag"); api.set(at(e)); tr.focus({ preventScroll: true }); });
    tr.addEventListener("pointermove", (e) => { if (host.classList.contains("drag")) api.set(at(e)); });
    const end = () => host.classList.remove("drag");
    tr.addEventListener("pointerup", end); tr.addEventListener("pointercancel", end);
    tr.addEventListener("wheel", (e) => { e.preventDefault(); api.step(e.deltaY < 0 ? 0.05 : -0.05); }, { passive: false });
    tr.addEventListener("keydown", (e) => {
      const big = e.shiftKey ? 0.1 : 0.05; let h = true;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") api.step(big);
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") api.step(-big);
      else if (e.key === "PageUp") api.step(0.1); else if (e.key === "PageDown") api.step(-0.1);
      else if (e.key === "Home") api.set(0); else if (e.key === "End") api.set(1);
      else h = false;
      if (h) { e.preventDefault(); e.stopPropagation(); }
    });
    ic.addEventListener("click", () => api.toggle());
    return () => { off(); host.innerHTML = ""; };
  };
  window.QFVol = api;
})();
