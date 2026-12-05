// ═══════════════════════════════════════════════════════════════════════
// live/live-core.js — спільне ядро всіх сторінок QuizFlow Live
//
// Раніше кожна сторінка мала власну копію конфігу Firebase, тем, патернів,
// esc()/initialsOf() і логіки підрахунку балів — і вони встигли розійтися
// (прев'ю в setup показувало інші кольори, ніж бачили учні). Тепер усе тут.
// ═══════════════════════════════════════════════════════════════════════

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getDatabase, ref, get, set, update, remove, onValue, serverTimestamp, onDisconnect,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";
// firebase-auth (≈100 КБ) підвантажуємо лише на сторінках викладача — учням він не потрібен.
const AUTH_URL = "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

const FC = {apiKey:"AIzaSyDsA4IQkn5tV41LDK43vzgm0XnRnbdgvTc",authDomain:"quizflow-8a978.firebaseapp.com",databaseURL:"https://quizflow-8a978-default-rtdb.europe-west1.firebasedatabase.app",projectId:"quizflow-8a978",storageBucket:"quizflow-8a978.firebasestorage.app",messagingSenderId:"206469794166",appId:"1:206469794166:web:55cd7007b429607acd5257"};
export const app  = getApps().length ? getApps()[0] : initializeApp(FC);
export const db   = getDatabase(app);

export { ref, get, set, update, remove, onValue, serverTimestamp, onDisconnect };

// Шляхи відносно цього модуля — працює і в корені домену, і на GitHub Pages
// у підпапці (раніше було жорстко "/live/patterns/…" і "/play.html").
const HERE = new URL(".", import.meta.url);
export const pageUrl = (rel) => new URL(rel, HERE).href;
// Учні приєднуються на окремому піддомені (репозиторій quizflow-play)
export const PLAY_HOME = "https://play.quizflow.space/";
export const joinUrl = (code) => `${PLAY_HOME}?code=${encodeURIComponent(code)}`;
export const HOME_URL = pageUrl("../");

// ─── Auth ──────────────────────────────────────────────────────────────
export async function requireTeacher() {
  const { getAuth, onAuthStateChanged } = await import(AUTH_URL);
  const auth = getAuth(app);
  const user = await new Promise(r => { const u = onAuthStateChanged(auth, x => { u(); r(x); }); });
  if (!user) {
    const here = "live/" + (location.pathname.split("/").pop() || "") + location.search;
    location.href = pageUrl("../login") + "?next=" + encodeURIComponent(here);
    throw new Error("no auth");
  }
  return user;
}

// ─── Серверний час ─────────────────────────────────────────────────────
// Годинники викладача і учнів можуть розходитись на секунди — таймер і бали
// «за швидкість» рахуємо за часом сервера Firebase.
let _offset = 0;
onValue(ref(db, ".info/serverTimeOffset"), s => { _offset = Number(s.val()) || 0; });
export const serverNow = () => Date.now() + _offset;

// ─── Присутність гравця ────────────────────────────────────────────────
// players/{pid}/online = true, поки вкладка відкрита; сервер сам ставить false,
// коли з'єднання обривається. Викладач не чекає тих, хто вже пішов.
export function trackPresence(code, pid) {
  const onlineRef = ref(db, `rooms/${code}/players/${pid}/online`);
  return onValue(ref(db, ".info/connected"), s => {
    if (s.val() !== true) return;
    onDisconnect(onlineRef).set(false).then(() => set(onlineRef, true)).catch(() => {});
  });
}
export const isActive = (p) => !!p && p.active !== false;
export const isOnline = (p) => isActive(p) && p.online !== false;

// ─── Кодування параметрів ──────────────────────────────────────────────
export function readParams(...keys) {
  const p = new URLSearchParams(location.search);
  return Object.fromEntries(keys.map(k => [k, p.get(k)]));
}
export const isValidCode = (c) => /^\d{8}$/.test(String(c || ""));

// ─── Рядки ─────────────────────────────────────────────────────────────
const ESC = { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ESC[c]);

// Текст питання — HTML з конструктора (жирний, курсив, колір). Конструктор
// очищає його при збереженні, але старі тести могли зберегтися раніше — тож
// на екранах гри ще раз лишаємо лише безпечні теги.
const RICH_OK = new Set(["B", "STRONG", "I", "EM", "U", "S", "SUB", "SUP", "BR", "P", "DIV", "SPAN", "UL", "OL", "LI", "CODE", "PRE", "MARK", "SMALL", "IMG"]);
const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/i;
// Колір, вибраний у конструкторі, може зливатися з тлом (темно-червоний на темно-синьому екрані гри):
// тоді підкладаємо світлу (або темну) плашку, щоб текст читався за будь-якого кольору.
const ON_DARK = true;
function colorLum(c) {
  let r, g, b;
  const m = c.match(/^#([0-9a-f]{3,8})$/i);
  if (m) { let h = m[1]; if (h.length <= 4) h = h.split("").map(x => x + x).join(""); r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16); }
  else { [r, g, b] = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number); }
  const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  return .2126 * f(r) + .7152 * f(g) + .0722 * f(b);
}
function markContrast(el, col) {
  const L = colorLum(col);
  if (!Number.isFinite(L)) return;
  const weak = ON_DARK ? L < .265 : L > .183;
  if (!weak) return;
  el.style.background = ON_DARK ? "rgba(255,255,255,.94)" : "#14195A";
  el.style.padding = "0 .28em";
  el.style.borderRadius = ".3em";
  el.style.boxDecorationBreak = "clone";
  el.style.webkitBoxDecorationBreak = "clone";
}
export function richHtml(html) {
  const src = String(html ?? "");
  if (!/[<&]/.test(src)) return esc(src).replace(/\r?\n/g, "<br>");
  const doc = new DOMParser().parseFromString(`<div>${src}</div>`, "text/html");
  const walk = (from, to) => {
    for (const n of [...from.childNodes]) {
      if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.textContent)); continue; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|SVG|MATH|TEMPLATE|FORM|INPUT|BUTTON|TEXTAREA|SELECT)$/.test(n.tagName)) continue;
      if (!RICH_OK.has(n.tagName)) { walk(n, to); continue; }
      const el = document.createElement(n.tagName);
      if (n.tagName === "IMG") {
        const srcAttr = n.getAttribute("src") || "";
        if (!/^(https:\/\/|data:image\/(png|jpe?g|gif|webp);)/i.test(srcAttr)) continue;
        el.src = srcAttr; el.alt = n.getAttribute("alt") || ""; el.loading = "lazy";
      }
      const col = (n.style?.color || "").trim();
      if (col && COLOR_RE.test(col)) { el.style.color = col; markContrast(el, col); }
      walk(n, el);
      to.appendChild(el);
    }
  };
  const out = document.createElement("div");
  walk(doc.body.firstChild, out);
  return out.innerHTML;
}

// ─── Аватари гравців (герої): обирає учень при вході, діє лише в цій грі ───
// Список генерується: cd tests && npm run avatars (quizflow-play). Картинки — assets/avatars/<id>.svg.
import { AVATARS } from "./avatars.js?v=4";
import { HATS, GLASSES, CLOTHES, HF, HAT_OV } from "./accessories.js?v=7";
export { AVATARS, HATS, GLASSES, CLOTHES };
const AV_V = 4;                                           // піднімати, коли змінюються картинки
const AV_BY = new Map(AVATARS.map(a => [a.id, a]));
export const avatarInfo = (id) => AV_BY.get(id) || null;
export const avatarSrc = (id) => new URL(`../assets/avatars/${id}.svg?v=${AV_V}`, import.meta.url).href;
export const AVATAR_ID_RE = /^[a-z0-9-]{1,24}$/;
// Без аватара (старі гравці) лишаються ініціали на кольоровому тлі
export const avatarFill = (nick, id) => avatarInfo(id)?.bg || avatarColor(nick);
const HAT_BY = new Map(HATS.map(h => [h.id, h])), GL_BY = new Map(GLASSES.map(g => [g.id, g])), CL_BY = new Map(CLOTHES.map(c => [c.id, c]));
export const hatInfo = (id) => HAT_BY.get(id) || null;
export const glassesInfo = (id) => GL_BY.get(id) || null;
export const outfitInfo = (id) => CL_BY.get(id) || null;
// Усе розміщення рахується від даних героя (HF): де очі, де верх і краї голови, де підборіддя.
const htAt = (H, dx) => { const i = Math.min(Math.abs(dx) / 5, H.ht.length - 1), a = Math.floor(i), b = Math.min(a + 1, H.ht.length - 1); return H.ht[a] + (H.ht[b] - H.ht[a]) * (i - a); };
// Окуляри: центри лінз (72/128, ширина арту 56) стають на очі
const glT = (H) => `translate(100 ${H.eyeY}) scale(${H.eyeSpan / 56}) translate(-100 -100)`;
// Капелюх: низ іде по верху голови, розмір — від ширини голови, очі лишаються відкритими, верх не виходить за кадр
const hatT = (id, H, h) => {
  const half = H.w / 2, o = HAT_OV[id] || {};
  if (h.id === "headphones") return `translate(100 ${H.top - 2}) scale(${Math.min((half + 8) / 80, 1)}) translate(-100 -36)`;
  const s = (h.t * half / h.hw) * (o.sc ?? 1), cx = h.hw * s * .85;
  let base = h.id === "halo" ? H.top : htAt(H, cx);
  base = Math.min(base, H.eyeTop - 7) + h.sink * s;
  const s2 = Math.min(s, (base + 18) / (h.y1 - h.top));
  return `translate(100 ${base}) scale(${s2}) translate(-100 -${h.y1})`;
};
// Одяг: герой стає так, щоб підборіддя лягло на лінію шиї (розмір і висота залежать від одягу), одяг малюється під головою й поверх неї
const wearFit = (H, c) => {
  const chin = Math.max(H.bottom, Math.min(H.full, H.bottom + 10)), ks = Math.min(c.fit.ks, (c.fit.chin - 8) / (chin - H.ovTop)), dy = c.fit.chin - chin * ks;
  const half = H.w / 2 * ks, s = Math.max(.8, Math.min(1.14, half / 54));
  return { HT: `translate(0 ${dy}) translate(100 0) scale(${ks}) translate(-100 0)`, T: `translate(100 ${c.fit.chin}) scale(${s}) translate(-100 -120)`, half, chin: c.fit.chin };
};
const NECK = `<defs><radialGradient id="cl-neck"><stop offset="0" stop-color="#000" stop-opacity=".34"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>`;
// Герой (+ окуляри, капелюх, одяг). Без аксесуарів — звичайна картинка; з ними — один inline-SVG (однакові id градієнтів скрізь однакові, тож на сторінці не конфліктують).
export const avatarInner = (nick, id, opts = {}) => {
  if (!avatarInfo(id)) return esc(initialsOf(nick));
  const hat = HAT_BY.get(opts?.hat), gl = GL_BY.get(opts?.glasses), cl = CL_BY.get(opts?.outfit), H = HF[id];
  if ((!hat && !gl && !cl) || !H) return `<img src="${esc(avatarSrc(id))}" alt="" draggable="false">`;
  const w = cl ? wearFit(H, cl) : null;
  const hero = `<image href="${esc(avatarSrc(id))}" x="12" y="8" width="176" height="176"/>`
    + (gl ? `<g transform="${glT(H)}">${gl.svg}</g>` : "") + (hat ? `<g transform="${hatT(id, H, hat)}">${hat.svg}</g>` : "");
  const vb = hat ? "0 -22 200 200" : "12 8 176 176";
  if (!w) return `<svg viewBox="${vb}" aria-hidden="true">${hero}</svg>`;
  return `<svg class="ob" viewBox="${vb}" aria-hidden="true">${NECK}<g transform="${w.T}">${cl.back}</g><ellipse cx="100" cy="${w.chin - 3}" rx="${w.half * .9}" ry="7" fill="url(#cl-neck)"/><g transform="${w.HT}">${hero}</g><g transform="${w.T}">${cl.front}</g></svg>`;
};
export const randomAvatar = () => AVATARS[Math.floor(Math.random() * AVATARS.length)]?.id || "";

export function initialsOf(nick) {
  const parts = String(nick || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (String(nick || "").trim() || "??").slice(0, 2).toUpperCase();
}

const AV_COLORS = ["#5B4FE8","#2F7F9E","#3F8A5A","#B0563E","#7A4FB5","#B0457A","#2E8A86","#9A7A1E"];
export function avatarColor(name) {
  let h = 0;
  for (const ch of String(name || "?")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}

export const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
};
export const fmtNum = (n) => Number(n || 0).toLocaleString("uk");

// ─── Теми ──────────────────────────────────────────────────────────────
// Єдине джерело правди для прев'ю в setup і для екранів гри.
export const THEMES = {
  "g-default":   { name:"Океан", css:"radial-gradient(70% 55% at 12% 6%,rgba(59,130,246,0.55),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(6,182,212,0.3),transparent 64%),linear-gradient(155deg,#1A3A8F,#0A1245)" },
  "g-night":     { name:"Ніч", css:"radial-gradient(70% 55% at 12% 6%,rgba(99,102,241,0.32),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(139,92,246,0.2),transparent 64%),linear-gradient(155deg,#151B49,#070A1D)" },
  "g-forest":    { name:"Ліс", css:"radial-gradient(70% 55% at 12% 6%,rgba(52,211,153,0.3),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(163,230,53,0.16),transparent 64%),linear-gradient(155deg,#1B5E34,#071B0F)" },
  "g-amber":     { name:"Янтар", css:"radial-gradient(70% 55% at 12% 6%,rgba(251,146,60,0.4),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(244,63,94,0.2),transparent 64%),linear-gradient(155deg,#8A3510,#2A0F05)" },
  "g-grape":     { name:"Виноград", css:"radial-gradient(70% 55% at 12% 6%,rgba(168,85,247,0.42),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(236,72,153,0.22),transparent 64%),linear-gradient(155deg,#541F8C,#190F42)" },
  "g-sun":       { name:"Сонце", css:"radial-gradient(70% 55% at 12% 6%,rgba(251,191,36,0.28),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(251,146,60,0.24),transparent 64%),linear-gradient(155deg,#7A4A08,#2A1603)" },
  "g-ocean":     { name:"Глибина", css:"radial-gradient(70% 55% at 12% 6%,rgba(34,211,238,0.28),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(59,130,246,0.26),transparent 64%),linear-gradient(155deg,#0A5F76,#0A1840)" },
  "g-violet":    { name:"Електрик", css:"radial-gradient(70% 55% at 12% 6%,rgba(129,140,248,0.46),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(232,121,249,0.22),transparent 64%),linear-gradient(155deg,#4F2AB0,#140E55)" },
  "g-mint":      { name:"Мʼята", css:"radial-gradient(70% 55% at 12% 6%,rgba(94,234,212,0.27),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(52,211,153,0.22),transparent 64%),linear-gradient(155deg,#0C5C48,#04231E)" },
  "g-sky":       { name:"Небо", css:"radial-gradient(70% 55% at 12% 6%,rgba(125,211,252,0.31),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(96,165,250,0.24),transparent 64%),linear-gradient(155deg,#1D4E9E,#0A1F52)" },
  "g-jade":      { name:"Джейд", css:"radial-gradient(70% 55% at 12% 6%,rgba(45,212,191,0.32),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(56,189,248,0.2),transparent 64%),linear-gradient(155deg,#0B5C5C,#042329)" },
  "g-rose":      { name:"Троянда", css:"radial-gradient(70% 55% at 12% 6%,rgba(251,113,133,0.42),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(244,114,182,0.22),transparent 64%),linear-gradient(155deg,#8A1A40,#2A0715)" },
  "g-magenta":   { name:"Магента", css:"radial-gradient(70% 55% at 12% 6%,rgba(232,121,249,0.42),transparent 66%),radial-gradient(65% 55% at 94% 98%,rgba(244,114,182,0.24),transparent 64%),linear-gradient(155deg,#7A1A82,#280A33)" },
};

// Анімовані фони: 5 «хвиль» світла на фон, кожна зі своєю траєкторією, обертанням і диханням яскравості.
// Рух лише кольору (візерунок стоїть на місці). Анімуються тільки transform і opacity, тому це дешево для відеокарти.
// css — статичний знімок для зразків, base — темна основа, anim — кольори плям.
const animTheme = (name, base, [c1, c2, c3]) => ({
  name, anim: [c1, c2, c3], base,
  css: `radial-gradient(60% 50% at 25% 30%,${c1},transparent 70%),radial-gradient(55% 50% at 75% 65%,${c2},transparent 70%),radial-gradient(50% 45% at 65% 22%,${c3},transparent 70%),${base}`,
});
Object.assign(THEMES, {
  "a-aurora": animTheme("Північне сяйво", "linear-gradient(160deg,#06202E,#0A0F2E)", ["rgba(16,185,129,.5)", "rgba(6,182,212,.42)", "rgba(124,58,237,.42)"]),
  "a-lava":   animTheme("Лава",           "linear-gradient(160deg,#2A0A08,#14040A)", ["rgba(234,88,12,.5)", "rgba(220,38,38,.45)", "rgba(236,72,153,.32)"]),
  "a-nebula": animTheme("Туманність",     "linear-gradient(160deg,#140A33,#070418)", ["rgba(147,51,234,.5)", "rgba(219,39,119,.38)", "rgba(59,130,246,.4)"]),
  "a-deep":   animTheme("Морське дно",    "linear-gradient(160deg,#052238,#030C22)", ["rgba(14,165,233,.46)", "rgba(20,184,166,.42)", "rgba(37,99,235,.42)"]),
  "a-sunset": animTheme("Захід",          "linear-gradient(160deg,#2D0F3E,#12061F)", ["rgba(249,115,22,.46)", "rgba(236,72,153,.42)", "rgba(168,85,247,.4)"]),
  "a-neon":   animTheme("Неон",           "linear-gradient(160deg,#0B1030,#05071A)", ["rgba(34,211,238,.42)", "rgba(217,70,239,.42)", "rgba(99,102,241,.45)"]),
});
// Хвиля: [колір 0-2, x%, y%, ширина (% більшої сторони), висота/ширина, хід по X, хід по Y (% більшої сторони),
//         секунд на X, секунд на Y, кут, поворот, прозорість від, до, секунд «дихання», зсув старту]
// Різні періоди по X і по Y дають органічну криву (як фігура Ліссажу), а не їзду туди-сюди.
const BLOBS = {
  "a-aurora": [  // широкі стрічки, що плавно гойдаються
    [0, 28, 26, 95, .42, 20, 5, 27, 19, -16, 22, .55, 1, 11, -9], [1, 72, 38, 90, .46, 18, 7, 33, 23, 14, -18, .5, .95, 14, -17],
    [2, 50, 18, 80, .5, 24, 4, 39, 28, -6, 14, .45, .9, 17, -3], [0, 24, 74, 90, .5, 16, 8, 35, 26, 10, -14, .4, .85, 13, -21], [1, 80, 76, 80, .55, 14, 6, 29, 31, -12, 16, .4, .8, 19, -12]],
  "a-lava": [    // повільні кулі, що піднімаються й тануть
    [0, 30, 86, 70, 1, 12, 22, 34, 24, 0, 40, .6, 1, 12, -8], [1, 70, 92, 80, 1, 14, 24, 41, 28, 0, -50, .55, 1, 15, -18],
    [2, 52, 78, 60, 1, 18, 18, 30, 21, 0, 60, .4, .8, 10, -4], [0, 86, 70, 55, 1, 10, 20, 37, 26, 0, -35, .45, .9, 13, -25], [1, 14, 60, 60, 1, 10, 22, 45, 33, 0, 45, .4, .85, 16, -14]],
  "a-nebula": [  // еліпси, що повільно обертаються, як вир
    [0, 35, 35, 90, .5, 16, 12, 46, 33, -30, 120, .55, 1, 15, -10], [1, 68, 55, 85, .45, 14, 14, 52, 38, 40, -140, .5, .95, 19, -24],
    [2, 50, 75, 80, .5, 18, 10, 58, 42, 10, 100, .5, .9, 23, -6], [0, 78, 22, 60, .6, 12, 10, 40, 29, -50, -90, .4, .85, 17, -30], [1, 22, 68, 65, .6, 12, 12, 49, 36, 20, 110, .4, .8, 21, -16]],
  "a-deep": [    // довгі хвилі й яскраві відблиски, що швидше мерехтять
    [0, 40, 28, 110, .28, 26, 3, 36, 26, -4, 6, .5, .9, 16, -8], [2, 62, 52, 120, .3, 28, 4, 43, 31, 3, -6, .45, .85, 19, -20],
    [1, 36, 78, 110, .3, 24, 3, 40, 29, -3, 5, .45, .85, 22, -13], [1, 68, 26, 30, 1, 18, 14, 15, 11, 0, 30, .35, .9, 7, -3], [0, 26, 58, 26, 1, 16, 16, 18, 13, 0, -30, .3, .8, 9, -6]],
  "a-sunset": [  // смуги над горизонтом, що дихають
    [0, 50, 92, 130, .4, 18, 4, 40, 28, 0, 4, .6, 1, 18, -9], [1, 40, 70, 120, .38, 22, 6, 46, 33, 3, -5, .5, .95, 22, -20],
    [2, 60, 28, 110, .5, 20, 6, 52, 36, -4, 5, .45, .9, 26, -5], [0, 85, 52, 50, 1, 12, 10, 30, 22, 0, 25, .4, .8, 14, -14], [1, 12, 40, 55, 1, 12, 10, 34, 25, 0, -25, .35, .8, 16, -2]],
  "a-neon": [    // швидші яскраві кулі, що пульсують
    [0, 25, 30, 55, 1, 28, 22, 17, 13, 0, 50, .6, 1, 7, -5], [1, 75, 35, 60, 1, 26, 24, 20, 15, 0, -60, .6, 1, 8, -12],
    [2, 50, 70, 70, 1, 30, 20, 24, 17, 0, 40, .55, .95, 9, -3], [0, 80, 80, 45, 1, 22, 18, 16, 12, 0, -40, .5, .95, 6, -9], [1, 18, 78, 48, 1, 22, 18, 19, 14, 0, 30, .5, .9, 7, -15]],
};
Object.assign(THEMES, {
  "a-lamp":     animTheme("Лава-лампа",   "linear-gradient(160deg,#2D0F3E,#12061F)", ["rgba(249,115,22,.46)", "rgba(236,72,153,.42)", "rgba(168,85,247,.4)"]),
  "a-vortex":   animTheme("Вир",          "linear-gradient(160deg,#140A33,#070418)", ["rgba(147,51,234,.5)", "rgba(219,39,119,.38)", "rgba(59,130,246,.4)"]),
  "a-beams":    animTheme("Промені",      "linear-gradient(160deg,#0B1030,#05071A)", ["rgba(34,211,238,.42)", "rgba(217,70,239,.42)", "rgba(99,102,241,.45)"]),
  "a-bokeh":    animTheme("Боке",         "linear-gradient(160deg,#0F1B3D,#060A1E)", ["rgba(251,191,36,.45)", "rgba(244,114,182,.42)", "rgba(56,189,248,.42)"]),
  "a-curtains": animTheme("Завіси сяйва", "linear-gradient(160deg,#04141F,#070A1E)", ["rgba(52,211,153,.5)", "rgba(34,211,238,.42)", "rgba(168,85,247,.42)"]),
  // варіанти лава-лампи: той самий липкий рух, інші кольори й характер (параметри в LAMP нижче)
  "a-lampsea":   animTheme("Морська лампа",   "linear-gradient(160deg,#04222F,#030C22)", ["rgba(34,211,238,.46)", "rgba(20,184,166,.42)", "rgba(59,130,246,.42)"]),
  "a-lamplime":  animTheme("Кислотна лампа",  "linear-gradient(160deg,#0A1F0F,#041006)", ["rgba(163,230,53,.4)", "rgba(34,197,94,.42)", "rgba(250,204,21,.34)"]),
  "a-lampcandy": animTheme("Цукерка",         "linear-gradient(160deg,#2A0B2E,#12051C)", ["rgba(244,114,182,.46)", "rgba(217,70,239,.42)", "rgba(251,146,60,.38)"]),
  "a-lampmagma": animTheme("Магма",           "linear-gradient(160deg,#1F0805,#0D0304)", ["rgba(239,68,68,.46)", "rgba(249,115,22,.46)", "rgba(250,204,21,.38)"]),
  "a-lampneon":  animTheme("Неонова лампа",   "linear-gradient(160deg,#070B1F,#03040F)", ["rgba(34,211,238,.46)", "rgba(217,70,239,.46)", "rgba(99,102,241,.46)"]),
  "a-lampgiant": animTheme("Гіганти",         "linear-gradient(160deg,#0C1230,#05081C)", ["rgba(59,130,246,.46)", "rgba(139,92,246,.46)", "rgba(236,72,153,.4)"]),
});
// Стиль руху: без запису — «хвилі» світла (BLOBS); решта малюється власними фабриками нижче
const KINDS = { "a-lamp": "lamp", "a-lampsea": "lamp", "a-lamplime": "lamp", "a-lampcandy": "lamp", "a-lampmagma": "lamp", "a-lampneon": "lamp", "a-lampgiant": "lamp", "a-vortex": "vortex", "a-beams": "beams", "a-bokeh": "bokeh", "a-curtains": "curtains" };
for (const id in BLOBS) THEMES[id].blobs = BLOBS[id];

// ── Фабрики рухомих фонів: повертають HTML шару; випадковість із зерном, тож вигляд стабільний ──
function seeded(id) { let h = 2166136261; for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); let a = h >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const withA = (c, a) => c.replace(/rgba\(([^)]+),[.\d]+\)/, `rgba($1,${a})`);
// Параметри лави-ламп: n куль, розмір s, хід по X/Y (ax, ay), секунди на хід (tx, ty), прозорість кулі a
const LAMP = {
  "a-lamp":      { n: 9,  s: [11, 24], ax: [8, 26],  ay: [8, 22],  tx: [13, 26], ty: [11, 22], o: .67 },
  "a-lampsea":   { n: 8,  s: [12, 26], ax: [8, 22],  ay: [8, 20],  tx: [20, 36], ty: [16, 30], o: .46 },
  "a-lamplime":  { n: 9,  s: [10, 20], ax: [8, 24],  ay: [8, 22],  tx: [10, 20], ty: [9, 18],  o: .42 },
  "a-lampcandy": { n: 9,  s: [10, 22], ax: [8, 24],  ay: [8, 20],  tx: [14, 28], ty: [12, 24], o: .57 },
  "a-lampmagma": { n: 8,  s: [9, 20],  ax: [6, 16],  ay: [24, 44], tx: [18, 32], ty: [16, 30], o: .42, pool: true },
  "a-lampneon":  { n: 9,  s: [9, 20],  ax: [10, 28], ay: [10, 26], tx: [8, 15],  ty: [7, 13],  o: .5 },
  "a-lampgiant": { n: 4,  s: [30, 46], ax: [6, 16],  ay: [6, 16],  tx: [28, 46], ty: [24, 40], o: .78 },
};
const FX = {
  blobs: (th) => th.blobs.map(([ci, x, y, w, ar, ax, ay, tx, ty, r, rd, o0, o1, tb, dl]) =>
    `<i class="qf-bl" style="--c:${th.anim[ci]};--x:${x}%;--y:${y}%;--w:${w};--ar:${ar};--ax:${ax};--ay:${ay};--tx:${tx}s;--ty:${ty}s;--r:${r}deg;--rd:${rd}deg;--o0:${o0};--o1:${o1};--tb:${tb}s;--dl:${dl}s"><b></b></i>`).join(""),
  // липкі кулі: малюються вдвічі меншими й збільшуються, щоб фільтр «злипання» коштував вчетверо менше
  lamp: (th, R, id) => { const o = LAMP[id] || LAMP["a-lamp"], rr = ([a, b]) => a + R() * (b - a);
    const balls = Array.from({ length: o.n }, (_, i) => `<i class="qf-ball" style="--x:${8 + R() * 84}%;--y:${o.pool ? 40 + R() * 60 : 10 + R() * 80}%;--s:${rr(o.s)};--c:${withA(th.anim[i % 3], .8)};--ax:${rr(o.ax)};--ay:${rr(o.ay)};--tx:${rr(o.tx)}s;--ty:${rr(o.ty)}s;--dl:${-R() * 25}s"><b></b></i>`);
    // «калюжа» внизу, з якої підіймаються кулі
    if (o.pool) for (let i = 0; i < 3; i++) balls.push(`<i class="qf-ball" style="--x:${18 + i * 32 + R() * 8}%;--y:${100 + R() * 6}%;--s:${34 + R() * 16};--c:${withA(th.anim[(i + 1) % 3], .8)};--ax:${10 + R() * 10};--ay:${2 + R() * 3};--tx:${20 + R() * 10}s;--ty:${14 + R() * 8}s;--dl:${-R() * 20}s"><b></b></i>`);
    return `<div class="qf-lamp" style="--lo:${o.o}">${balls.join("")}</div>`; },
  vortex: (th) => { const [a, b, c] = th.anim; return `<div class="qf-sp" style="background:conic-gradient(from 0deg,${withA(a, 0)},${withA(a, .75)} 14%,${withA(b, 0)} 30%,${withA(c, .7)} 50%,${withA(b, 0)} 68%,${withA(a, .65)} 84%,${withA(a, 0)});--t:70s"></div>`
    + `<div class="qf-sp" style="background:conic-gradient(from 90deg,${withA(c, 0)},${withA(b, .7)} 18%,${withA(a, 0)} 36%,${withA(b, .65)} 60%,${withA(c, 0)} 80%);left:35%;top:60%;animation-direction:reverse;--t:110s;--m:52%"></div>`; },
  beams: (th, R) => Array.from({ length: 7 }, (_, i) => `<div class="qf-bm" style="--x:${12 + i * 13 + (R() - .5) * 8}%;--w:${9 + R() * 9};--c:${withA(th.anim[i % 3], .6)};--a:${10 + R() * 16};--t:${9 + R() * 8}s;--b:${5 + R() * 5}s;--dl:${-R() * 14}s"></div>`).join(""),
  bokeh: (th, R) => Array.from({ length: 30 }, (_, i) => { const s = 3 + R() * 11; return `<div class="qf-bk" style="--x:${R() * 100}%;--s:${s};--c:${withA(th.anim[i % 3], s > 8 ? .4 : .55)};--bl:${s > 9 ? 6 : s > 6 ? 3 : 1}px;--t:${30 + R() * 40}s;--ts:${5 + R() * 5}s;--tw:${3 + R() * 5}s;--dl:${-R() * 60}s"><i></i></div>`; }).join(""),
  curtains: (th, R) => Array.from({ length: 9 }, (_, i) => `<div class="qf-cu" style="--x:${6 + i * 11.5 + (R() - .5) * 6}%;--w:${7 + R() * 8};--h:${70 + R() * 30}%;--c:${withA(th.anim[i % 3], .52)};--t:${7 + R() * 7}s;--t2:${9 + R() * 8}s;--t3:${6 + R() * 6}s;--dl:${-R() * 14}s"></div>`).join(""),
};

let _animCss = false;
function ensureAnimCss() {
  if (_animCss || typeof document === "undefined") return; _animCss = true;
  const noise = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 .6 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";
  const st = document.createElement("style");
  st.textContent = `.qf-anim{overflow:hidden;container-type:size}
.qf-blobs{position:absolute;inset:0;overflow:hidden;pointer-events:none;--u:1vmax}
@supports (width:1cqmax){.qf-blobs{--u:1cqmax}}
.qf-blobs::after{content:"";position:absolute;inset:0;background-image:${noise};background-size:160px 160px;opacity:.06}
.qf-bl{position:absolute;left:var(--x);top:var(--y);width:calc(var(--w) * var(--u));aspect-ratio:calc(1 / var(--ar));translate:-50% -50%;will-change:transform;animation:qfX var(--tx) ease-in-out var(--dl) infinite alternate}
.qf-bl>b{display:block;width:100%;height:100%;border-radius:50%;background:radial-gradient(closest-side,var(--c),transparent);will-change:transform,opacity;animation:qfY var(--ty) ease-in-out var(--dl) infinite alternate,qfB var(--tb) ease-in-out var(--dl) infinite alternate}
@keyframes qfX{from{transform:translate3d(calc(var(--ax) * var(--u) * -1),0,0)}to{transform:translate3d(calc(var(--ax) * var(--u)),0,0)}}
@keyframes qfY{from{transform:translate3d(0,calc(var(--ay) * var(--u) * -1),0) rotate(var(--r)) scale(.9)}to{transform:translate3d(0,calc(var(--ay) * var(--u)),0) rotate(calc(var(--r) + var(--rd))) scale(1.1)}}
@keyframes qfB{from{opacity:var(--o0)}to{opacity:var(--o1)}}
@media (prefers-reduced-motion:reduce){.qf-bl,.qf-bl>b{animation:none}}
.qf-lamp{position:absolute;left:0;top:0;width:50%;height:50%;transform:scale(2);transform-origin:0 0;filter:url(#qf-goo);opacity:var(--lo,.7);--u:.5vmax}
@supports (width:1cqmax){.qf-lamp{--u:.5cqmax}}
.qf-ball{position:absolute;left:var(--x);top:var(--y);width:calc(var(--s) * var(--u));aspect-ratio:1;translate:-50% -50%;animation:qfX var(--tx) ease-in-out var(--dl) infinite alternate}
.qf-ball>b{display:block;width:100%;height:100%;border-radius:50%;background:var(--c);animation:qfBy var(--ty) ease-in-out var(--dl) infinite alternate}
@keyframes qfBy{from{transform:translateY(calc(var(--ay) * var(--u) * -1)) scale(.85)}to{transform:translateY(calc(var(--ay) * var(--u))) scale(1.15)}}
.qf-sp{position:absolute;left:50%;top:50%;width:calc(130 * var(--u));aspect-ratio:1;translate:-50% -50%;border-radius:50%;filter:blur(22px);-webkit-mask-image:radial-gradient(circle,#000 8%,transparent var(--m,62%));mask-image:radial-gradient(circle,#000 8%,transparent var(--m,62%));animation:qfSpin var(--t) linear infinite}
@keyframes qfSpin{to{transform:rotate(360deg)}}
.qf-bm{position:absolute;top:-12%;left:var(--x);width:calc(var(--w) * var(--u));height:calc(150 * var(--u));translate:-50% 0;transform-origin:50% 0;background:linear-gradient(to bottom,var(--c),transparent 78%);filter:blur(10px);-webkit-mask-image:linear-gradient(to right,transparent,#000 50%,transparent);mask-image:linear-gradient(to right,transparent,#000 50%,transparent);animation:qfSw var(--t) ease-in-out var(--dl) infinite alternate,qfBr var(--b) ease-in-out var(--dl) infinite alternate}
@keyframes qfSw{from{transform:rotate(calc(var(--a) * -1deg))}to{transform:rotate(calc(var(--a) * 1deg))}}
@keyframes qfBr{from{opacity:.35}to{opacity:1}}
.qf-bk{position:absolute;left:var(--x);bottom:calc(-20 * var(--u));width:calc(var(--s) * var(--u));aspect-ratio:1;animation:qfFl var(--t) linear var(--dl) infinite}
.qf-bk>i{display:block;width:100%;height:100%;border-radius:50%;background:radial-gradient(circle,var(--c) 0,var(--c) 38%,transparent 70%);filter:blur(var(--bl));animation:qfSy var(--ts) ease-in-out var(--dl) infinite alternate,qfTw var(--tw) ease-in-out var(--dl) infinite alternate}
@keyframes qfFl{from{transform:translateY(0)}to{transform:translateY(calc(-1 * (100cqh + 40 * var(--u))))}}
@supports not (height:1cqh){@keyframes qfFl{from{transform:translateY(0)}to{transform:translateY(-140vh)}}}
@keyframes qfSy{from{transform:translateX(calc(-2 * var(--u)))}to{transform:translateX(calc(2 * var(--u)))}}
@keyframes qfTw{from{opacity:.35}to{opacity:1}}
.qf-cu{position:absolute;bottom:-8%;left:var(--x);width:calc(var(--w) * var(--u));height:var(--h);translate:-50% 0;transform-origin:50% 100%;background:linear-gradient(to top,transparent 0,var(--c) 38%,transparent 100%);filter:blur(12px);animation:qfSk var(--t) ease-in-out var(--dl) infinite alternate,qfSc var(--t2) ease-in-out var(--dl) infinite alternate,qfOp var(--t3) ease-in-out var(--dl) infinite alternate}
@keyframes qfSk{from{transform:skewX(-14deg) translateX(calc(-2 * var(--u)))}to{transform:skewX(14deg) translateX(calc(2 * var(--u)))}}
@keyframes qfSc{from{scale:1 .72}to{scale:1 1.08}}
@keyframes qfOp{from{opacity:.3}to{opacity:.85}}
@media (prefers-reduced-motion:reduce){.qf-blobs *{animation:none!important}}`;
  document.head.appendChild(st);
  const f = document.createElement("div");
  f.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="qf-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10"/></filter></defs></svg>';
  document.body.appendChild(f.firstChild);
}
function setBlobs(gradEl, id, th) {
  const cur = gradEl.querySelector(":scope > .qf-blobs");
  const kind = KINDS[id] || "blobs";
  if (!th || !(th.blobs || KINDS[id])) { cur?.remove(); delete gradEl.dataset.qfBlobs; return; }
  if (cur && gradEl.dataset.qfBlobs === id) return;
  cur?.remove();
  const box = document.createElement("div"); box.className = "qf-blobs qf-k-" + kind; box.setAttribute("aria-hidden", "true");
  box.innerHTML = FX[kind](th, seeded(id), id);
  gradEl.prepend(box); gradEl.dataset.qfBlobs = id;
}

const PAT_DEFS = [
  ["grid","Сітка","72px 72px"],
  ["dots","Крапки","32px 32px"],
  ["waves","Хвилі","140px 60px"],
  ["hex","Соти","34.64px 60px"],
  ["diag","Діагоналі","40px 40px"],
  ["target","Мішень","120px 120px"],
  ["star","Зірки","100px 100px"],
  ["snow","Сніжинки","110px 110px"],
  ["heart","Серця","100px 100px"],
  ["flower","Квіти","110px 110px"],
  ["leaf","Листя","100px 100px"],
  ["prism","Призма","90px 77.94px"],
  ["wave2","Хвилі 2","80px 44px"],
];
export const PATTERNS = Object.fromEntries(PAT_DEFS.map(([id, name, size]) => [id, {
  name, size, bg: `url("${pageUrl(`patterns/${id}.svg?v=3`)}")`,
}]));

export const DEFAULT_THEME = { grad: "g-default", pat: "grid" };

export function applyTheme(theme, gradEl, patEl) {
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  if (gradEl) {
    const th = THEMES[t.grad] || THEMES[DEFAULT_THEME.grad];
    gradEl.style.background = th.anim ? th.base : th.css;
    if (th.anim) ensureAnimCss();
    gradEl.classList.toggle("qf-anim", !!th.anim);
    setBlobs(gradEl, t.grad, th.anim ? th : null);
    gradEl.style.opacity = "1";
  }
  if (patEl) {
    const p = PATTERNS[t.pat];
    patEl.style.backgroundImage = p ? p.bg : "none";
    patEl.style.backgroundSize = p ? p.size : "";
    patEl.style.backgroundRepeat = "repeat";
    patEl.style.opacity = p ? ".62" : "0";   // яскравість задана в самих SVG: дрібні мотиви з повітрям, а не суцільна рябизна
  }
}

// ─── Питання й оцінювання ──────────────────────────────────────────────
export const LIVE_TYPES = ["single", "multi", "truefalse", "ordering", "matching", "text", "number", "long"];
// Скільки пунктів у впорядкуванні вміщується на телефоні й на проєкторі
export const ORDER_MAX = 6;
export const OPT_CLASSES = ["a","b","c","d","e","f"];
export const OPT_LETTERS = ["A","B","C","D","E","F"];
export const isFreeform = (q) => q?.type === "text" || q?.type === "number" || q?.type === "long";

export const TYPE_LABELS = {
  single: { cls:"single", label:"Одна правильна відповідь" },
  multi:  { cls:"multi",  label:"Кілька правильних відповідей" },
  truefalse: { cls:"truefalse", label:"Правда чи неправда" },
  ordering: { cls:"ordering", label:"Розставте за порядком" },
  matching: { cls:"matching", label:"Зіставте пари" },
  text:   { cls:"text",   label:"Впишіть відповідь" },
  number: { cls:"number", label:"Введіть число" },
  long:   { cls:"long",   label:"Розгорнута відповідь" },
};
// Значок типу питання (контурний SVG, колір від тексту)
const TYPE_ICONS = {
  single: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none"/>',
  multi:  '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><path d="M5.3 7.3l1.6 1.6 2.4-3"/><rect x="13" y="13" width="7.5" height="7.5" rx="2"/><path d="M14.8 16.8l1.6 1.6 2.4-3"/><path d="M14 6.5h6.5M3.5 17h6.5"/>',
  truefalse: '<path d="M3.5 8.5l3.2 3.2L11.5 5"/><path d="M14 14l6.5 6.5M20.5 14L14 20.5"/>',
  ordering: '<path d="M3 6h12M3 12h9M3 18h6M18 8V20M15 17l3 3 3-3"/>',
  matching: '<circle cx="5" cy="7" r="2"/><circle cx="19" cy="7" r="2"/><circle cx="5" cy="17" r="2"/><circle cx="19" cy="17" r="2"/><path d="M7 7h10M7 17h10"/>',
  text:   '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  number: '<path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16"/>',
  long:   '<path d="M4 6h16M4 11h16M4 16h10"/>',
};
// Позначка варіанта: буква, а в «Правда / Неправда» — значок ✓ чи ✕ (не лише колір)
export const optMark = (type, i) => type === "truefalse"
  ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i === 0 ? '<path d="M20 6L9 17l-5-5"/>' : '<path d="M18 6L6 18M6 6l12 12"/>'}</svg>`
  : OPT_LETTERS[i];
// Виразний ярлик типу питання: значок + підпис. Стилі .tchip — у сторінках гри.
export const typeChip = (type, extraCls = "") => {
  const t = TYPE_LABELS[type] || TYPE_LABELS.single;
  return `<span class="tchip ${t.cls} ${extraCls}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TYPE_ICONS[t.cls] || TYPE_ICONS.single}</svg><span>${t.label}</span></span>`;
};
// Усі допустимі текстові відповіді в тому вигляді, як їх написав викладач (для показу)
export const textAnswers = (correct, type) => type === "long" ? [] : type === "number"
  ? (String(correct ?? "").trim() ? [String(correct).trim()] : [])
  : String(correct ?? "").split(/\s*(?:або|or|\||\/|,)\s*/i).map(x => x.trim()).filter(Boolean);

// Порівняння текстових відповідей не залежить від регістру, пробілів, лапок, крапок на кінці, апострофів і дефісів:
// «Івано-Франківськ» = «івано франківськ», «Кобзар» = «"Кобзар".»
const normText = (s) => String(s ?? "").trim().toLowerCase()
  .replace(/[’ʼ`‘´]/g, "'").replace(/[«»"“”„]/g, "").replace(/[-‐‑–—_]+/g, " ")
  .replace(/[.,;:!?()…]+/g, " ").replace(/\s+/g, " ").trim();
// Відстань Левенштейна для допуску описок (лише для довгих слів)
function editDist(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
// Допуск описок: слово від 6 літер — одна помилка, від 12 — дві; короткі й ті, де є цифри, лише точно
export const typoLimit = (v) => /\d/.test(v) ? 0 : v.length >= 12 ? 2 : v.length >= 6 ? 1 : 0;
// Правильних відповідей у текстовому питанні може бути кілька: «Київ / м. Київ», «HTML, або HyperText…».
// Роздільники ті самі, що в конструкторі й у тесті: «/», «|», кома, «або», «or».
export const textVariants = (correct) => String(correct ?? "").split(/\s*(?:або|or|\||\/|,)\s*/i).map(normText).filter(Boolean);
// Число: «3,5», «1 000», «5 см» — так; «5 6», «1e5», «5-6» — ні (раніше parseFloat мовчки брав початок рядка)
const toNum = (s) => {
  const t = String(s ?? "").trim().replace(/(\d)[\s\u00A0](?=\d{3}(\D|$))/g, "$1");
  const m = t.match(/^([+-]?\d+(?:[.,]\d+)?)\s*([^\d\s.,+-][^\d]*)?$/);
  return m ? parseFloat(m[1].replace(",", ".")) : NaN;
};
// Набір індексів варіантів: без дублікатів і сміття. Firebase інколи віддає
// масив як об'єкт {0:1,1:2} — теж приймаємо.
export function asIndexList(v) {
  const raw = Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : [v];
  const nums = raw.filter(x => x !== null && x !== undefined && x !== "" && typeof x !== "boolean")
    .map(Number).filter(n => Number.isInteger(n) && n >= 0);
  return [...new Set(nums)].sort((a, b) => a - b);
}
// Порядок індексів зберігається як є (на відміну від asIndexList, що сортує): [2,0,1] ≠ [0,1,2]
export function orderList(v) {
  const raw = Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : [];
  return raw.filter(x => typeof x !== "boolean" && x !== null && x !== "").map(Number).filter(n => Number.isInteger(n) && n >= 0);
}
// Пункти впорядкування з питання: без порожніх, не більше ORDER_MAX і не менше двох
export const orderItems = (q) => (Array.isArray(q?.items) ? q.items : Object.values(q?.items || {})).map(x => String(x ?? "").trim()).filter(Boolean);
// Зіставлення в грі: від 2 до ORDER_MAX пар. Кожна пара в конструкторі має власні варіанти й позначену правильну; у гру йдуть саме
// правильні відповіді всіх пар (вони й стають «банком» відповідей), хибні варіанти окремих пар не потрібні.
// Не підходить, якщо в двох пунктів однакова правильна відповідь (тоді в банку було б не відрізнити, кому яка).
// Повертає { lefts, rights, correct } або null (тоді питання в гру не входить).
export function matchingSpec(q) {
  const pairs = Array.isArray(q?.pairs) ? q.pairs : Object.values(q?.pairs || {});
  if (pairs.length < 2 || pairs.length > ORDER_MAX) return null;
  const lefts = pairs.map(p => String(p?.left ?? "").trim());
  if (lefts.some(x => !x)) return null;
  const rights = pairs.map(p => {
    const opts = Array.isArray(p?.options) ? p.options : Object.values(p?.options || {});
    const c = Number(p?.correct);
    return Number.isInteger(c) && c >= 0 && c < opts.length ? String(opts[c] ?? "").trim() : "";
  });
  if (rights.some(x => !x) || new Set(rights.map(x => x.toLowerCase())).size !== rights.length) return null;
  return { lefts, rights, correct: rights.map((_, i) => i) };
}
export const isLiveQuestion = (q) => !!q && LIVE_TYPES.includes(q.type || "single")
  && (q.type !== "ordering" || (orderItems(q).length >= 2 && orderItems(q).length <= ORDER_MAX))
  && (q.type !== "matching" || !!matchingSpec(q));
// У кімнату йдуть пункти (lefts) і перемішані відповіді (options); correct[i] — номер відповіді з options для пункту i (лише в ключі викладача).
// Перемішування ніколи не лишає пари «навпроти»: першому пункту не відповідає перша відповідь і т. д.
export function shuffleMatching(q, seedStr) {
  const { lefts, rights, correct } = matchingSpec(q), n = rights.length;
  const build = (perm) => ({ lefts, options: perm.map(j => rights[j]), correct: correct.map(c => perm.indexOf(c)) });
  const same = (r) => r.correct.every((v, i) => v === i);
  let r = build(seededOrder(n, seedStr));
  for (let t = 1; t < 24 && same(r); t++) r = build(seededOrder(n, `${seedStr}#${t}`));
  if (same(r)) { const perm = Array.from({ length: n }, (_, i) => (i + 1) % n); r = build(perm); }
  return r;
}

// У публічну кімнату йдуть пункти в перемішаному порядку (options), а правильна послідовність — лише в ключі викладача:
// correct[k] = номер пункту з options, який має стояти на місці k. Перемішане ніколи не збігається з правильним.
export function shuffleOrdering(q, seedStr) {
  const items = orderItems(q), n = items.length;
  let perm = seededOrder(n, seedStr);
  for (let t = 1; t < 24 && perm.every((v, i) => v === i); t++) perm = seededOrder(n, `${seedStr}#${t}`);
  if (perm.every((v, i) => v === i)) perm = perm.slice(1).concat(perm[0]);
  return { options: perm.map(j => items[j]), correct: items.map((_, j) => perm.indexOf(j)) };
}
// Скільки варіантів має обрати учень (для підказки «Оберіть 2»)
export const pickCount = (correct) => asIndexList(correct).length;

// Суворе оцінювання «кількох правильних»: зараховується ЛИШЕ точний збіг.
//   правильні A,C:  A → ✗   A,C → ✓   A,B,C → ✗   A,B,C,D → ✗
// Тож вибрати «все підряд» чи вгадати половину не вийде.
export function checkCorrect(q, correct, value) {
  if (!q || value === undefined || value === null) return false;
  switch (q.type) {
    case "multi": {
      const want = asIndexList(correct), got = asIndexList(value);
      return want.length > 0 && got.length === want.length && got.every((v, i) => v === want[i]);
    }
    case "matching":
    case "ordering": {
      const want = orderList(correct), got = orderList(value);
      return want.length >= 2 && got.length === want.length && got.every((v, i) => v === want[i]);
    }
    case "long": return false;   // розгорнуту відповідь автоматично не перевіряємо: її зараховує викладач вручну
    case "number": { const c = toNum(correct), u = toNum(value); return !isNaN(c) && !isNaN(u) && Math.abs(c - u) < 1e-9; }
    case "text": {
      const v = normText(value);
      if (v === "") return false;
      const vars = [normText(correct), ...textVariants(correct)];
      return vars.some(w => w === v || (w !== "" && typoLimit(w) > 0 && editDist(w, v) <= typoLimit(w)));
    }
    default: {
      // single: рівно один вибраний варіант і він правильний
      const want = asIndexList(correct), got = asIndexList(value);
      return got.length === 1 && want.includes(got[0]);
    }
  }
}

// Відповідь, надіслана пізніше за цей запас після кінця таймера, балів не отримує.
export const LATE_GRACE_MS = 1500;

export function calcPoints({ scoring, isCorrect, elapsedMs, timePerQ }) {
  if (!isCorrect) return 0;
  if (scoring !== "speed") return 1000;
  const ratio = Math.max(0, Math.min(1, 1 - (elapsedMs / 1000) / timePerQ));
  return Math.round(500 + 500 * ratio);
}

// Щільне ранжування: 1,1,2,3 — однаковий бал = однакове місце.
export function denseRank(list, key = "score") {
  let rank = 0, prev = null;
  list.forEach(p => { if (p[key] !== prev) { rank++; prev = p[key]; } p.rank = rank; });
  return list;
}

// Підсумки гри з вузла answers: { pid: { score, correct, answered } }
export function tallyAnswers(allAnswers) {
  const out = {};
  // питання йдуть за номером: серія = правильні підряд до останнього відповіді гравця
  Object.keys(allAnswers || {}).map(Number).sort((x, y) => x - y).forEach(qi => {
    const qA = allAnswers[qi] || allAnswers[String(qi)] || {};
    Object.entries(qA).forEach(([pid, a]) => {
      const t = out[pid] || (out[pid] = { score: 0, correct: 0, answered: 0, streak: 0 });
      t.score += Number(a?.points) || 0;
      if (a?.isCorrect) { t.correct++; t.streak++; } else if (typeof a?.isCorrect === "boolean") t.streak = 0;
      t.answered++;
    });
  });
  return out;
}

// Порядок серед рівних за результатом не за алфавітом (інакше «Аня» завжди вище за «Ярика»),
// а стабільний «випадковий» за кодом гравця: однаковий на всіх екранах.
function tieKey(pid) { let h = 2166136261; for (const ch of String(pid)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export function standings(players, allAnswers) {
  const tally = tallyAnswers(allAnswers);
  const list = Object.entries(players || {})
    .filter(([, p]) => p && p.active !== false)
    .map(([pid, p]) => ({ pid, nickname: p.nickname || "—", avatar: p.avatar || "", hat: p.hat || "", glasses: p.glasses || "", outfit: p.outfit || "", ...(tally[pid] || { score: 0, correct: 0, answered: 0, streak: 0 }) }))
    .sort((a, b) => b.score - a.score || b.correct - a.correct || tieKey(a.pid) - tieKey(b.pid));
  return denseRank(list);
}

// Компактна таблиця для телефонів учнів: { pid: { r: місце, s: бали, g: до попереднього місця, n: гравців } }.
// Викладач пише її разом із розкриттям відповіді — учень слухає лише свій рядок
// замість усіх відповідей класу.
export function rankMap(list) {
  const out = {};
  let prevRankScore = null, lastScore = null, lastRank = 0;
  list.forEach(p => {
    if (p.rank !== lastRank) { prevRankScore = lastScore; lastRank = p.rank; lastScore = p.score; }
    out[p.pid] = { r: p.rank, s: p.score, k: p.correct, st: p.streak || 0, g: p.rank > 1 && prevRankScore != null ? prevRankScore - p.score : 0, n: list.length };
  });
  return out;
}

// Детерміноване перемішування (однакове для учня після перезавантаження).
// Рядок-зерно → 32-бітний хеш з повним «лавинним» перемішуванням (murmur3) → генератор mulberry32:
// сусідні зерна («p1:3» і «p1:4») дають зовсім різні послідовності, а не схожі.
export function seededOrder(n, seedStr) {
  let h = 1779033703 ^ String(seedStr).length;
  for (const ch of String(seedStr)) { h = Math.imul(h ^ ch.codePointAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
  let a = h >>> 0;
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < 4; i++) rnd();   // прогрів
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order;
}


// Варіанти на кшталт «Усе вищеперелічене», «Жоден із варіантів», «А і Б» мають сенс лише на своєму місці: не перемішуємо
const PINNED_RE = /^\s*(?:(?:усе|все|всі|усі)\s+(?:вище|вищевказан\S*|вищеперелічен\S*|вищенаведен\S*|наведен\S*|перелічен\S*|з\s+перелічен\S*|з\s+вищеперелічен\S*|відповіді|варіанти|правильн\S*)|(?:жоден|жодна|жодне|жодні)(?:\s+(?:з|із)(?![\p{L}]).*)?\s*$|(?:немає|нема)\s+правильн\S*|(?:обидва|обидві|обоє)(?![\p{L}])|[а-дa-d]\s*(?:і|й|та|,|\+|and)\s*[а-дa-d]\s*[.)]?\s*$)/iu;
export const isPinnedOption = (t) => PINNED_RE.test(String(t ?? ""));
// Порядок показу варіантів: решта перемішується, закріплені лишаються на своїх місцях
export function optionOrder(options, seedStr) {
  const n = (options || []).length;
  const pinned = new Set(); (options || []).forEach((o, i) => { if (isPinnedOption(o)) pinned.add(i); });
  const free = []; for (let i = 0; i < n; i++) if (!pinned.has(i)) free.push(i);
  const mixed = seededOrder(free.length, seedStr).map(k => free[k]);
  const out = []; let f = 0;
  for (let i = 0; i < n; i++) out.push(pinned.has(i) ? i : mixed[f++]);
  return out;
}

// Порядок показу для питання qi з урахуванням попередніх: жоден (не закріплений) варіант не стає на те саме місце,
// що й у попередньому питанні. Тож якщо в тесті скрізь правильна, скажімо, третя відповідь, вона не «прилипає» до одного місця.
// Усе детерміновано: ті самі questions і seedBase завжди дають той самий порядок.
export function optionOrderFor(questions, qi, seedBase) {
  let prev = null, cur = null;
  for (let k = 0; k <= qi; k++) {
    const opts = (questions && questions[k] && questions[k].options) || [];
    const pinned = opts.map(isPinnedOption);
    const clash = (o) => prev && prev.length === o.length && o.some((v, s) => !pinned[s] && v === prev[s]);
    const freeN = pinned.filter(x => !x).length;
    cur = optionOrder(opts, `${seedBase}:${k}`);
    if (freeN >= 3 && clash(cur)) {
      let ok = null;
      for (let t = 1; t <= 16 && !ok; t++) { const o = optionOrder(opts, `${seedBase}:${k}#${t}`); if (!clash(o)) ok = o; }
      if (!ok) {   // запасний шлях: зсунути вільні місця попереднього порядку на одне
        const fs = []; for (let s = 0; s < opts.length; s++) if (!pinned[s]) fs.push(s);
        ok = prev.slice(); fs.forEach((s, x) => { ok[s] = prev[fs[(x + 1) % fs.length]]; });
      }
      cur = ok;
    }
    prev = cur;
  }
  return cur || [];
}

// ─── Підписки ──────────────────────────────────────────────────────────
// Слухає кілька вузлів і викликає cb один раз на «пачку» змін — multi-path
// update від викладача приходить як кілька подій в одному такті, тож без
// цього сторінка бачила б проміжні стани (новий currentQ зі старим статусом).
export function watchFields(base, fields, cb) {
  const state = {};
  const seen = new Set();
  let queued = false;
  const flush = () => { queued = false; if (seen.size === fields.length) cb({ ...state }); };
  const unsubs = fields.map(f => onValue(ref(db, `${base}/${f}`), s => {
    state[f] = s.val();
    seen.add(f);
    if (!queued) { queued = true; queueMicrotask(flush); }
  }));
  return () => unsubs.forEach(u => u());
}

// ─── Автопідбір розміру тексту ─────────────────────────────────────────
// Короткий текст — великим шрифтом, довгий — меншим, але так, щоб вміщувався
// в заданий простір без обрізання. Двійковий пошук по розміру шрифту.
export function fitText(el, { max, min, maxHeight }) {
  if (!el) return min;
  const fits = () => el.scrollHeight <= maxHeight + 1;
  el.style.fontSize = max + "px";
  if (fits()) return max;
  let lo = min, hi = max;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    el.style.fontSize = mid + "px";
    if (fits()) lo = mid; else hi = mid;
  }
  el.style.fontSize = lo + "px";
  return lo;
}
// Однаковий розмір для групи (варіанти відповідей) — за найдовшим
export function fitGroup(els, opts) {
  const list = [...els];
  if (!list.length) return;
  const size = Math.min(...list.map(el => fitText(el, opts)));
  list.forEach(el => { el.style.fontSize = size + "px"; });
  return size;
}
// Перерахунок при зміні розміру вікна та після завантаження картинок у питанні
export function onRefit(fn, root) {
  let raf = 0;
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fn); };
  window.addEventListener("resize", run);
  root?.addEventListener("load", run, true);   // img load не спливає — ловимо на capture
  document.fonts?.ready?.then(run);
  return run;
}

// ─── UI-дрібниці ───────────────────────────────────────────────────────
export function toast(msg, kind = "info", ms = 3200) {
  let host = document.getElementById("lv-toasts");
  if (!host) {
    host = document.createElement("div");
    host.id = "lv-toasts";
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "polite");
    host.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:1000;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;width:max-content;max-width:calc(100vw - 32px)";
    document.body.appendChild(host);
  }
  const el = document.createElement("div");
  const bg = kind === "err" ? "#B42323" : kind === "ok" ? "#1F7A4A" : "#201C33";
  el.style.cssText = `background:${bg};color:#fff;padding:11px 18px;border-radius:12px;font:600 14px/1.35 Manrope,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.28);pointer-events:auto;transition:opacity .25s,transform .25s;opacity:0;transform:translateY(8px)`;
  el.textContent = msg;
  host.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "none"; });
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, ms);
}

// Власне вікно підтвердження замість confirm(): на проєкторі й телефонах
// системне вікно виглядає чужорідно, а в повноекранному режимі ще й виходить з нього.
export function confirmDlg({ title, text = "", ok = "Так", cancel = "Скасувати", danger = false } = {}) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const bd = document.createElement("div");
    bd.className = "lv-dlg-bd";
    bd.innerHTML = `<div class="lv-dlg" role="alertdialog" aria-modal="true" aria-labelledby="lv-dlg-t" aria-describedby="lv-dlg-x">
      <h2 id="lv-dlg-t">${esc(title)}</h2>${text ? `<p id="lv-dlg-x">${esc(text)}</p>` : ""}
      <div class="lv-dlg-a"><button type="button" data-v="0">${esc(cancel)}</button><button type="button" data-v="1" class="${danger ? "danger" : "ok"}">${esc(ok)}</button></div></div>`;
    if (!document.getElementById("lv-dlg-css")) {
      const st = document.createElement("style"); st.id = "lv-dlg-css";
      st.textContent = `.lv-dlg-bd{position:fixed;inset:0;z-index:2000;display:grid;place-items:center;padding:20px;background:rgba(8,10,30,.55);backdrop-filter:blur(6px);animation:lvDlgF .15s ease-out}
.lv-dlg{width:100%;max-width:400px;background:#fff;color:#1D1930;border-radius:18px;padding:22px 22px 18px;box-shadow:0 30px 70px -20px rgba(0,0,0,.5);font-family:Manrope,system-ui,sans-serif;animation:lvDlgU .2s cubic-bezier(.22,1,.36,1)}
.lv-dlg h2{margin:0;font-size:18px;font-weight:800;letter-spacing:-.01em;line-height:1.3}
.lv-dlg p{margin:8px 0 0;font-size:14px;line-height:1.5;color:#5F5876}
.lv-dlg-a{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}
.lv-dlg-a button{font:700 14px Manrope,system-ui,sans-serif;padding:11px 16px;border-radius:11px;border:1.5px solid #E4E1F4;background:#fff;color:#1D1930;cursor:pointer}
.lv-dlg-a button:hover{background:#F6F5FB}
.lv-dlg-a .ok{background:#5B4FE8;border-color:#5B4FE8;color:#fff}.lv-dlg-a .ok:hover{background:#4A3FD1}
.lv-dlg-a .danger{background:#D14343;border-color:#D14343;color:#fff}.lv-dlg-a .danger:hover{background:#B83636}
.lv-dlg-a button:focus-visible{outline:2.5px solid #5B4FE8;outline-offset:2px}
@keyframes lvDlgF{from{opacity:0}}@keyframes lvDlgU{from{opacity:0;transform:translateY(10px) scale(.98)}}`;
      document.head.appendChild(st);
    }
    const close = (v) => { document.removeEventListener("keydown", onKey, true); bd.remove(); prevFocus?.focus?.({ preventScroll: true }); resolve(v); };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false); }
      else if (e.key === "Tab") {           // фокус не виходить за межі вікна
        const b = [...bd.querySelectorAll("button")], i = b.indexOf(document.activeElement);
        e.preventDefault(); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus();
      } else e.stopPropagation();           // пробіл/Enter/P не доходять до гарячих клавіш сторінки
    };
    bd.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) close(b.dataset.v === "1"); else if (e.target === bd) close(false); });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(bd);
    bd.querySelector(danger ? "[data-v='0']" : "[data-v='1']").focus();
  });
}

export function fatal(msg, backHref = HOME_URL) {
  document.body.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,sans-serif;background:#F6F5FB;color:#201C33;text-align:center">
    <div style="max-width:420px"><div style="width:60px;height:60px;margin:0 auto 12px;border-radius:18px;background:#FEF3C7;color:#B45309;display:grid;place-items:center"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
    <h1 style="font-size:22px;margin:0 0 8px">${esc(msg)}</h1>
    <a href="${esc(backHref)}" style="display:inline-block;margin-top:14px;padding:11px 20px;border-radius:10px;background:#5B4FE8;color:#fff;text-decoration:none;font-weight:700">Повернутися</a></div></div>`;
  throw new Error(msg);
}

// Чи дозволено викладачу (дозволи з адмінки). Достатньо будь-якого з перелічених.
// Недоступна сторінка за прямим посиланням показує пояснення замість гри.
export async function requirePerm(uid, ...perms) {
  let caps = null;
  try {
    const { loadCaps } = await import("../shared/caps.js?v=4");
    const prof = (await get(ref(db, `users/${uid}`))).val() || {};
    caps = await loadCaps(db, { ...prof, role: prof.role || "teacher" });
  } catch { return null; }                       // базу не прочитали — не блокуємо
  if (!perms.some(p => caps.perms[p] !== false)) fatal("Ця дія недоступна для вашого акаунта. Зверніться до адміністратора.");
  return caps;
}

export const safeStore = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
