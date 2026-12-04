// Сторінка налаштувань гри вміщається в екран ПК без вертикальної прокрутки (ноутбук, Full HD, великий монітор)
import { test, expect, seed } from "./fixtures.mjs";

const db = () => ({ users: { t1: { role: "teacher" } }, teachers: { t1: { tests: { T1: { title: "Основи Python для початківців: змінні, цикли й функції", status: "published", createdAt: Date.now(), questions: [
  { id: "a", type: "single", text: "Що таке змінна?", options: ["A", "B"], correct: 0 },
  { id: "b", type: "text", text: "Текст", correct: "x" },
  { id: "c", type: "ordering", text: "Порядок з одного пункту", items: ["1"] }] } } } } });

for (const [w, h] of [[1366, 657], [1280, 650], [1536, 730], [1920, 940], [1920, 1080]]) {
  test(`налаштування гри ${w}×${h}: усе в екрані, без прокрутки`, async ({ page, errors }) => {
    await seed(page, db(), "t1");
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/live/setup?testId=T1");
    await page.locator("#launch-btn:not([disabled])").waitFor();
    const over = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    expect(over, "вертикальна прокрутка сторінки").toBeLessThanOrEqual(0);
    await expect(page.locator("#launch-btn")).toBeInViewport();
    await expect(page.locator("#tracks .trk").last()).toBeInViewport();
    expect(errors).toEqual([]);
  });
}
