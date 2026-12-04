// Музика лайв-гри: три треки однакової гучності без спотворень, вибір треку на екрані викладача зберігається
import { test, expect, seed } from "./fixtures.mjs";

const room = (status = "question") => ({
  users: { t1: { role: "teacher" } }, teachers: { t1: { liveRooms: { "12345678": { key: { 0: 0 } } } } },
  rooms: { "12345678": { hostUid: "t1", status, currentQ: 0, questionStartedAt: Date.now(), timePerQ: 30, scoring: "speed", testTitle: "Т",
    questions: [{ type: "single", text: "Яка річка найдовша в Україні?", options: ["Дніпро", "Дністер", "Південний Буг", "Десна"] }],
    players: { p1: { nickname: "Гравець" } }, answers: {} } },
});

test("музика: три треки рендеряться без тиші, спотворень і з вирівняною гучністю", async ({ page }) => {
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

test("вибір музики: меню з трьома треками, вибір зберігається в браузері", async ({ page, errors }) => {
  await seed(page, room(), "t1");
  await page.goto("/live/play-teacher?code=12345678");
  await expect(page.locator("#mus-name")).toHaveText("Драйв");
  await page.locator("#mus-btn").click();
  await expect(page.locator(".mus-it")).toHaveCount(3);
  await expect(page.locator('.mus-it[aria-checked="true"]')).toContainText("Драйв");
  await page.locator('.mus-it[data-id="lofi"]').click();
  await expect(page.locator("#mus-pop")).toBeHidden();
  await expect(page.locator("#mus-name")).toHaveText("Лоу-фай");
  // вибір лежить у localStorage і підхоплюється при наступному відкритті гри
  expect(await page.evaluate(() => localStorage.getItem("qf-live-track"))).toContain("lofi");
  await page.locator("#mus-btn").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#mus-pop")).toBeHidden();
  expect(errors).toEqual([]);
});
