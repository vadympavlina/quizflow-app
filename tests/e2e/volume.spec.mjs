// Гучність музики: один компонент у налаштуваннях і в грі, спільне збережене значення, керування мишею, колесом і клавішами
import { test, expect, seed } from "./fixtures.mjs";

const db = () => ({
  users: { t1: { role: "teacher" } },
  teachers: { t1: { liveRooms: { "12345678": { key: { 0: 0 } } }, tests: { T1: { title: "Тест", status: "published", createdAt: Date.now(), questions: [{ id: "a", type: "single", text: "Питання", options: ["A", "B"], correct: 0 }] } } } },
  rooms: { "12345678": { hostUid: "t1", status: "question", currentQ: 0, questionStartedAt: Date.now(), timePerQ: 30, scoring: "speed", testTitle: "Т",
    questions: [{ type: "single", text: "Питання", options: ["A", "B"] }], players: { p1: { nickname: "Г" } }, answers: {} } },
});
const store = (page, k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), k);

test("налаштування: повзунок гучності, відсоток, клавіші, вимкнення звуку", async ({ page, errors }) => {
  await seed(page, db(), "t1");
  await page.goto("/live/setup?testId=T1");
  const pct = page.locator("#vol-host .qfv-pct"), track = page.locator("#vol-host .qfv-track");
  await expect(pct).toHaveText("70%");
  await track.focus();
  await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
  await expect(pct).toHaveText("60%");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(pct).toHaveText("50%");
  await page.keyboard.press("End");
  await expect(pct).toHaveText("100%");
  await page.keyboard.press("Home");
  await expect(page.locator("#vol-host")).toHaveClass(/off/);
  expect(await store(page, "qf-live-vol")).toBe(0);
  // клік на значок повертає звук на звичну гучність
  await page.locator("#vol-host .qfv-ic").click();
  await expect(pct).toHaveText("70%");
  await page.locator("#vol-host .qfv-ic").click();                         // вимкнути
  await expect(page.locator("#vol-host")).toHaveClass(/off/);
  expect(await store(page, "qf-live-muted")).toBe(true);
  // клік по доріжці ставить гучність у цьому місці
  await track.click({ position: { x: 26, y: 16 } });
  const v = await store(page, "qf-live-vol");
  expect(v).toBeGreaterThan(0.1); expect(v).toBeLessThan(0.35);
  // прев'ю мелодії при вимкненому звуку вмикає його
  await page.locator("#vol-host .qfv-ic").click();
  await page.locator('[data-play="jazz"]').click();
  await expect(page.locator("#vol-host")).not.toHaveClass(/off/);
  expect(errors).toEqual([]);
});

test("гра: те, що виставлено в налаштуваннях, діє в грі; M і стрілки ↑↓ керують гучністю", async ({ page, errors }) => {
  await seed(page, db(), "t1");
  await page.addInitScript(() => { localStorage.setItem("qf-live-vol", "0.4"); });
  await page.goto("/live/play-teacher?code=12345678");
  const pct = page.locator("#vol-host .qfv-pct");
  await expect(pct).toHaveText("40%");
  await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp");
  await expect(pct).toHaveText("50%");
  await page.keyboard.press("ArrowDown");
  await expect(pct).toHaveText("45%");
  await page.keyboard.press("m");
  await expect(page.locator("#vol-host")).toHaveClass(/off/);
  await page.keyboard.press("m");
  await expect(page.locator("#vol-host")).not.toHaveClass(/off/);
  expect(await store(page, "qf-live-vol")).toBeCloseTo(0.45, 2);
  expect(errors).toEqual([]);
});
