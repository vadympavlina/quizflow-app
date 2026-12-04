// Музика лайв-гри: шість треків однакової гучності без спотворень, вибір треку — на сторінці налаштувань гри
import { test, expect, seed, readDb } from "./fixtures.mjs";

const room = (status = "question") => ({
  users: { t1: { role: "teacher" } }, teachers: { t1: { liveRooms: { "12345678": { key: { 0: 0 } } } } },
  rooms: { "12345678": { hostUid: "t1", status, currentQ: 0, questionStartedAt: Date.now(), timePerQ: 30, scoring: "speed", testTitle: "Т",
    questions: [{ type: "single", text: "Яка річка найдовша в Україні?", options: ["Дніпро", "Дністер", "Південний Буг", "Десна"] }],
    players: { p1: { nickname: "Гравець" } }, answers: {} } },
});

test("музика: усі треки рендеряться без тиші, спотворень і з вирівняною гучністю", async ({ page }) => {
  await seed(page, room(), "t1");
  await page.goto("/live/play-teacher?code=12345678");
  const r = await page.evaluate(async () => {
    const out = {};
    for (const id of QFMusic.order) for (const loop0 of [0, 1]) {
      const ctx = new OfflineAudioContext(2, 44100 * 12, 44100);
      QFMusic.tracks[id].start(ctx, ctx.destination, { loop0 });
      const d = (await ctx.startRendering()).getChannelData(0);
      let peak = 0, sum = 0, bad = 0;
      for (let i = 0; i < d.length; i++) { const v = d[i]; if (v !== v) bad++; peak = Math.max(peak, Math.abs(v)); sum += v * v; }
      out[id + loop0] = { peak, rms: Math.sqrt(sum / d.length), bad };
    }
    return out;
  });
  for (const [k, v] of Object.entries(r)) {
    expect(v.bad, k).toBe(0);
    expect(v.peak, k + " peak").toBeLessThan(0.95);
    expect(v.rms, k + " rms").toBeGreaterThan(0.06);
    expect(v.rms, k + " rms").toBeLessThan(0.25);
  }
});

test("налаштування гри: шість треків, вибір і прев'ю, обраний трек потрапляє в кімнату", async ({ page, errors }) => {
  await seed(page, { users: { t1: { role: "teacher" } },
    teachers: { t1: { tests: { T1: { title: "Тест", status: "published", createdAt: Date.now(), questions: [{ id: "a", type: "single", text: "Питання", options: ["A", "B"], correct: 0 }] } } } } }, "t1");
  await page.goto("/live/setup?testId=T1");
  await expect(page.locator(".trk")).toHaveCount(6);
  await expect(page.locator('.trk-pick[aria-checked="true"]')).toContainText("Драйв");
  await page.locator('.trk-pick[data-pick="jazz"]').click();
  await expect(page.locator('.trk-pick[aria-checked="true"]')).toContainText("Джаз");
  await expect(page.locator('.trk-play.on')).toHaveCount(1);          // вибір одразу вмикає прев'ю
  await page.locator('.trk-play.on').click();
  await expect(page.locator('.trk-play.on')).toHaveCount(0);
  await page.locator("#launch-btn:not([disabled])").click();
  await page.waitForURL(/live\/lobby\?code=\d{8}/);
  const room = Object.values((await readDb(page)).rooms)[0];
  expect(room.music).toBe("jazz");
  expect(errors.filter(e => !/lobby|bad params/.test(e))).toEqual([]);
});

test("екран викладача: музика береться з кімнати, меню вибору в грі немає", async ({ page, errors }) => {
  const d = room(); d.rooms["12345678"].music = "epic";
  await seed(page, d, "t1");
  await page.goto("/live/play-teacher?code=12345678");
  await expect(page.locator("#stage")).toBeVisible();
  await expect(page.locator("#mus-btn")).toHaveCount(0);
  expect(errors).toEqual([]);
});
