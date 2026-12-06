// Оформлення гри на сторінці налаштувань: смуги великих карток (фони «Звичайні / Рухомі» і візерунки), вибір потрапляє в кімнату
import { test, expect, seed, readDb } from "./fixtures.mjs";

const db = () => ({ users: { t1: { role: "teacher" } }, teachers: { t1: { tests: { T1: { title: "Тест", status: "published", createdAt: Date.now(), questions: [{ id: "a", type: "single", text: "Питання", options: ["A", "B"], correct: 0 }] } } } } });

test("оформлення: вкладки «Звичайні / Рухомі», вибір фону й візерунка, прев'ю, збереження і кімната", async ({ page, errors }) => {
  await seed(page, db(), "t1");
  await page.goto("/live/setup?testId=T1");
  await page.locator("#launch-btn:not([disabled])").waitFor();
  await expect(page.locator("#n-s")).toHaveText("13");
  await expect(page.locator("#n-a")).toHaveText(/^1[7-9]|^[2-9]\d/);
  await expect(page.locator("#bg-strip .tile")).toHaveCount(13);
  await expect(page.locator("#bg-strip .tile .mv")).toHaveCount(0);
  await page.locator('#bg-tabs button[data-t="a"]').click();
  const n = await page.locator("#bg-strip .tile").count();
  expect(n).toBeGreaterThanOrEqual(17);
  await expect(page.locator("#bg-strip .tile .mv")).toHaveCount(n);                    // рухомі позначені крапкою
  await page.locator('#bg-strip .tile[data-id="a-lamp"]').click();
  await expect(page.locator("#preview")).toHaveClass(/qf-anim/);                       // у прев'ю фон рухається
  await expect(page.locator("#bg-strip .tile.on")).toHaveAttribute("data-id", "a-lamp");
  await page.locator('#pat-strip .tile[data-id="hex"]').click();
  await expect(page.locator("#pat-name")).toHaveText("Соти");
  await page.locator('#pat-strip .tile[data-id="none"]').click();
  await expect(page.locator("#pat-name")).toHaveText("без візерунка");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("qf-live-setup")));
  expect([saved.grad, saved.pat]).toEqual(["a-lamp", "none"]);
  // перемикання вкладки на «Звичайні» вибирає перший звичайний фон
  await page.locator('#bg-tabs button[data-t="s"]').click();
  expect(await page.locator("#bg-strip .tile.on").getAttribute("data-id")).toBe("g-default");
  await page.locator('#bg-strip .tile[data-id="g-forest"]').click();
  await page.locator("#launch-btn:not([disabled])").click();
  await page.waitForURL(/live\/lobby\?code=\d{8}/);
  const room = Object.values((await readDb(page)).rooms)[0];
  expect(room.theme).toEqual({ grad: "g-forest", pat: "none" });
  expect(errors.filter(e => !/lobby|bad params/.test(e))).toEqual([]);
});

test("оформлення: стрілки на клавіатурі гортають вибір, збережений рухомий фон відкриває вкладку «Рухомі»", async ({ page }) => {
  await seed(page, db(), "t1");
  await page.addInitScript(() => localStorage.setItem("qf-live-setup", JSON.stringify({ grad: "a-aurora", pat: "grid" })));
  await page.goto("/live/setup?testId=T1");
  await page.locator("#launch-btn:not([disabled])").waitFor();
  await expect(page.locator('#bg-tabs button[data-t="a"]')).toHaveClass(/on/);
  await expect(page.locator("#bg-strip .tile.on")).toHaveAttribute("data-id", "a-aurora");
  await page.locator("#bg-strip .tile.on").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#bg-strip .tile.on")).toHaveAttribute("data-id", "a-lava");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#bg-strip .tile.on")).toHaveAttribute("data-id", "a-aurora");
});
