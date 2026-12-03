// AI через воркер у конструкторі: браузер не бачить ключів, запит іде у воркер з токеном викладача,
// облік використання веде воркер (браузер не дублює його).
import { test, expect, seed, readDb } from "./fixtures.mjs";
import { rich } from "./seeds/rich.mjs";

const WORKER = "https://mail.quizflow.test";
const ANSWER = JSON.stringify([{ type: "single", text: "Столиця Франції?", options: ["Париж", "Рим", "Берлін", "Мадрид"], correct: [0] }]);

async function fakeWorker(page, calls, { status = 200, body } = {}) {
  await page.context().route(`${WORKER}/**`, async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push({ path, body: req.postData() ? JSON.parse(req.postData()) : null, auth: req.headers()["authorization"] });
    route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body || { ok: true, text: ANSWER, tokens: 120, provider: "groq" }) });
  });
}
const db = (viaWorker = true) => {
  const d = rich(Date.now());
  d.settings = { mail: { workerUrl: WORKER }, ai: { enabled: true, groqModel: "llama-3.3-70b-versatile", ...(viaWorker ? { viaWorker: true } : {}) } };
  return d;
};
async function generate(page, { verify = false } = {}) {
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Столиці Європи");
  if (!verify) await page.locator(".ai-verify").click();        // перемикач за замовчуванням увімкнений
  await page.locator("#ai-go").click();
}
// Другий крок модалки: питання показано для перегляду, додаємо вибрані
const accept = async page => { await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 }); await page.locator("#ai-add").click(); };

test("конструктор: генерація питань іде через воркер з токеном викладача й без ключа", async ({ page, errors }) => {
  const calls = [];
  await fakeWorker(page, calls);
  await seed(page, db(), "t1");
  await generate(page);
  await accept(page);
  await expect(page.getByText("Додано 1 питання")).toBeVisible({ timeout: 8000 });
  expect(calls.length).toBe(1);
  expect(calls[0].path).toBe("/ai");
  expect(calls[0].auth).toBe("Bearer mock-token-t1");
  expect(calls[0].body.feature).toBe("generation");
  expect(calls[0].body.messages[0].content).toContain("Столиці Європи");
  expect(JSON.stringify(calls[0].body)).not.toMatch(/gsk_|AIza/);
  // облік веде воркер: браузер лічильник не пише
  const usage = (await readDb(page)).aiUsage || {};
  expect(JSON.stringify(usage)).not.toContain("generation");
  expect(errors).toEqual([]);
});

test("відмова воркера (ліміт) показується викладачу, браузер не рахує її помилкою AI", async ({ page }) => {
  const calls = [];
  await fakeWorker(page, calls, { status: 429, body: { ok: false, error: "Ліміт AI-запитів на цей місяць вичерпано (50). Зверніться до адміністратора.", code: "qf/ai-quota" } });
  await seed(page, db(), "t1");
  await generate(page);
  await expect(page.getByText("Ліміт AI-запитів на цей місяць вичерпано")).toBeVisible({ timeout: 8000 });
  expect(JSON.stringify((await readDb(page)).aiUsage || {})).not.toContain("errors");
});

test("без прапорця viaWorker запит у воркер не йде (старий режим напряму)", async ({ page }) => {
  const calls = [];
  await fakeWorker(page, calls);
  await seed(page, db(false), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Тема");
  await page.locator("#ai-go").click();
  await page.waitForTimeout(1200);
  expect(calls.length).toBe(0);
});

// ── Нова генерація: матеріал, типи, перевірка якості, перемішування варіантів ──
const TWO = JSON.stringify([
  { type: "single", text: "Столиця Франції?", options: ["Париж", "Рим", "Берлін", "Мадрид"], correct: [0] },
  { type: "single", text: "Столиця Італії?", options: ["Париж", "Рим", "Берлін", "Мадрид"], correct: [0] },
]);
async function scripted(page, calls, answers) {
  await page.context().route(`${WORKER}/**`, async route => {
    const req = route.request();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push(JSON.parse(req.postData()));
    const text = answers[Math.min(calls.length - 1, answers.length - 1)];
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: true, text, tokens: 50, provider: "groq" }) });
  });
}

test("генерація: матеріал, типи й кількість варіантів потрапляють у запит", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [ANSWER]);
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Столиці");
  await page.locator('#ai-src [data-v="text"]').click();
  await page.locator("#ai-mat").fill("Париж є столицею Франції, а Рим столицею Італії. Берлін — столиця Німеччини, Мадрид — столиця Іспанії.");
  await page.locator("#ai-wish-t").click();
  await page.locator("#ai-desc").fill("Більше практики");
  await page.locator('#ai-mode [data-v="mix"]').click();          // свій склад: 2 числа й 1 вибір
  const inc = t => page.locator(`.ai-mix-r[data-t="${t}"] [data-act="mix-inc"]`).click();
  await inc("number"); await inc("number"); await inc("single");
  await expect(page.locator("#ai-mix-sum")).toContainText("Разом: 3");
  await expect(page.locator("#ai-go")).toContainText("Згенерувати 3 питання");
  await page.locator(".ai-verify").click();
  await page.locator("#ai-go").click();
  await accept(page);
  await expect(page.getByText("Додано 1 питання")).toBeVisible({ timeout: 8000 });
  const prompt = calls[0].messages[0].content;
  expect(prompt).toContain("МАТЕРІАЛ");
  expect(prompt).toContain("Париж є столицею Франції");
  expect(prompt).toContain("Вимоги викладача: Більше практики");
  expect(prompt).toContain("Склади рівно 3");
  expect(prompt).toContain("2 × number —");
  expect(prompt).toContain("1 × single —");
  expect(prompt).not.toContain("multi —");
  expect(prompt).toContain("рівно 4 варіанти");
  expect(errors).toEqual([]);
});

test("перевірка якості: сумнівне питання без виправлення прибирається, про це сказано", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [TWO, JSON.stringify([{ i: 0, ok: true }, { i: 1, ok: false, reason: "Рим, а не Париж" }])]);
  await seed(page, db(), "t1");
  await generate(page, { verify: true });
  await expect(page.locator("#ai-note")).toContainText("виправлено 0, прибрано 1", { timeout: 8000 });
  await accept(page);
  await expect(page.getByText("Додано 1 питання")).toBeVisible();
  expect(calls.length).toBe(2);
  expect(calls[1].messages[0].content).toContain("суворий рецензент");
  expect(errors).toEqual([]);
});

test("перевірка якості: виправлене питання замінює хибне", async ({ page, errors }) => {
  const calls = [];
  const fix = { type: "single", text: "Столиця Італії?", options: ["Париж", "Рим", "Берлін", "Мадрид"], correct: [1] };
  await scripted(page, calls, [TWO, JSON.stringify([{ i: 0, ok: true }, { i: 1, ok: false, fix }])]);
  await seed(page, db(), "t1");
  await generate(page, { verify: true });
  await expect(page.locator("#ai-note")).toContainText("виправлено 1, прибрано 0", { timeout: 8000 });
  await accept(page);
  await expect(page.getByText("Додано 2 питання")).toBeVisible();
  expect(errors).toEqual([]);
});

test("перевірка якості: збій другого проходу не втрачає питання", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [TWO, "це не JSON"]);
  await seed(page, db(), "t1");
  await generate(page, { verify: true });
  await expect(page.locator("#ai-note")).toContainText("перевірку якості виконати не вдалося", { timeout: 8000 });
  await accept(page);
  await expect(page.getByText("Додано 2 питання")).toBeVisible();
  expect(errors).toEqual([]);
});

test("правильна відповідь зберігається після перемішування варіантів", async ({ page, errors }) => {
  const calls = [];
  const C = [["Франції", "Париж"], ["Німеччини", "Берлін"], ["Іспанії", "Мадрид"], ["Польщі", "Варшава"], ["Австрії", "Відень"]];
  await scripted(page, calls, C.map(([c, cap]) => JSON.stringify([{ type: "single", text: `Яке місто є столицею ${c}?`, options: [cap, "Лісабон", "Прага", "Осло"], correct: [0] }])));
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  for (let i = 0; i < 5; i++) {              // кілька разів: перемішування випадкове
    await expect(page.locator("#m-ai")).toBeHidden();
    const before = await page.locator(".qi").count();
    await page.locator('.tb[data-act="ai"]').click();
    await page.locator("#ai-topic").fill("Столиці Європи");
    if (i === 0) await page.locator(".ai-verify").click();
    await page.locator("#ai-go").click();
    await accept(page);
    await expect(page.locator(".qi")).toHaveCount(before + 1, { timeout: 8000 });
    const right = await page.locator(".opt.ok [data-f='opt']").first().inputValue();
    expect(right.trim()).toBe(C[i][1]);
    await page.waitForTimeout(150);
  }
  expect(errors).toEqual([]);
});

test("повтори питань, що вже є в тесті, відсіюються", async ({ page }) => {
  const calls = [];
  await scripted(page, calls, [JSON.stringify([{ type: "text", text: "Яка столиця Франції?", correct: "Париж" }, { type: "text", text: "Столиця Італії?", correct: "Рим" }])]);
  const d = db(); d.teachers.t1.tests.T2.questions = [{ id: "x1", type: "text", text: "Яка столиця Франції?", correct: "Париж" }];
  await seed(page, d, "t1");
  await generate(page);
  await accept(page);
  await expect(page.getByText("Додано 1 питання")).toBeVisible({ timeout: 8000 });
});

test("модалка: два кроки; результат можна переглянути, зняти зайві питання й повернутись до налаштувань", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [TWO]);
  await seed(page, db(), "t1");
  await generate(page);
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#ai-p1")).toBeHidden();
  await expect(page.locator(".ai-q")).toHaveCount(2);
  await expect(page.locator(".ai-qa li.ok").first()).toBeVisible();      // правильна відповідь виділена
  await page.locator(".ai-q").first().click();                           // зняли перше
  await expect(page.locator("#ai-add")).toHaveText("Додати в тест: 1");
  await page.locator("#ai-all").click();                                 // «Вибрати всі»
  await expect(page.locator("#ai-add")).toHaveText("Додати в тест: 2");
  await page.locator("#ai-all").click();                                 // «Зняти всі»
  await expect(page.locator("#ai-add")).toBeDisabled();
  await page.locator('[data-act="ai-back"]').click();                    // назад: налаштування збереглись
  await expect(page.locator("#ai-p1")).toBeVisible();
  await expect(page.locator("#ai-topic")).toHaveValue("Столиці Європи");
  expect(errors).toEqual([]);
});

test("модалка: побажання сховані, «Автоматично» — лише кількість, «Вибрати типи» — склад; «За текстом» вимагає текст", async ({ page, errors }) => {
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await expect(page.locator("#ai-wish")).toBeHidden();
  await expect(page.locator("#ai-auto")).toBeVisible();
  await expect(page.locator("#ai-mix")).toBeHidden();
  await expect(page.locator("#ai-go")).toContainText("Згенерувати 10 питань");
  await page.locator('[data-act="ai-inc"]').click();
  await expect(page.locator("#ai-go")).toContainText("Згенерувати 11 питань");
  await page.locator('#ai-mode [data-v="mix"]').click();
  await expect(page.locator("#ai-mix .ai-mix-r")).toHaveCount(8);
  await page.locator("#ai-go").click();
  await expect(page.getByText("Оберіть, скільки питань якого типу")).toBeVisible();
  await page.locator('#ai-mode [data-v="auto"]').click();
  await expect(page.locator("#ai-mat")).toBeHidden();
  await page.locator('#ai-src [data-v="text"]').click();
  await expect(page.locator("#ai-mat")).toBeVisible();
  await page.locator("#ai-go").click();
  await expect(page.getByText("Вставте текст")).toBeVisible();
  expect(errors).toEqual([]);
});

test("генерація: поки AI працює, показується сплеш із кроками; «Скасувати» повертає до налаштувань", async ({ page, errors }) => {
  let release;
  const gate = new Promise(r => { release = r; });
  await page.context().route(`${WORKER}/**`, async route => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    await gate;
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: true, text: ANSWER, tokens: 5, provider: "groq" }) });
  });
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Столиці");
  await page.locator("#ai-go").click();
  await expect(page.locator("#ai-splash")).toBeVisible();
  await expect(page.locator('#ai-sp-steps li[data-s="gen"]')).toHaveClass(/on/);
  await expect(page.locator("#ai-sp-t")).toHaveText("Складаю питання…");
  await expect.poll(async () => parseInt(await page.locator("#ai-sp-p").textContent(), 10)).toBeGreaterThan(3);   // відсоток росте
  const w = await page.locator("#ai-sp-bar").evaluate(el => parseFloat(el.style.width));
  expect(w).toBeGreaterThan(3);
  await page.screenshot({ path: "/tmp/claude-0/-home-user-QuizFlow/45fb55bb-9a1f-5088-bc4a-437be91ed82d/scratchpad/gen-splash.png" });
  await page.locator('[data-act="ai-cancel"]').click();
  await expect(page.locator("#ai-splash")).toBeHidden();
  await expect(page.locator("#ai-p1")).toBeVisible();
  release();
  await page.waitForTimeout(500);
  await expect(page.locator("#ai-p2")).toBeHidden();                 // відповідь після скасування ігнорується
  await page.locator("#ai-go").click();                              // новий запуск починається з нуля
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 });
  expect(errors).toEqual([]);
});

// ── AI-помічник у питанні: перефразувати, покращити, перевірити відповідь ──
async function openAiMenu(page){ await page.locator('[data-act="ai-menu"]').click(); await expect(page.locator(".pop")).toBeVisible(); }

test("AI-помічник: «Покращити» замінює питання з відповідями після перевірки; «Повернути» відновлює", async ({ page, errors }) => {
  const calls = [];
  const better = { type: "single", text: "Що таке змінна в Python і для чого вона потрібна?", options: ["Іменоване посилання на значення", "Тип даних", "Цикл", "Модуль"], correct: [0] };
  await scripted(page, calls, [JSON.stringify(better), JSON.stringify([{ i: 0, ok: true }])]);
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await openAiMenu(page);
  await expect(page.locator('.pop [data-v="check"]')).toHaveCount(0);       // для вибору немає «Перевірити відповідь»
  await page.locator('.pop [data-v="improve"]').click();
  await expect(page.getByText("Питання покращено й перевірено")).toBeVisible({ timeout: 8000 });
  expect(calls.length).toBe(2);
  expect(calls[0].messages[0].content).toContain("Покращи тестове питання");
  expect(calls[1].messages[0].content).toContain("суворий рецензент");
  await expect(page.locator("#q-text")).toContainText("для чого вона потрібна");
  await page.locator("#toast button").click();                                // «Повернути»
  await expect(page.locator("#q-text")).toHaveText("Що таке змінна в Python?");
  expect(errors).toEqual([]);
});

test("AI-помічник: «Перевірити відповідь» для текстового питання додає синоніми; правильну лишає", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [JSON.stringify({ ok: true, correct: "Київ / Kyiv / м. Київ", note: "Відповідь правильна, додано варіанти написання." }), JSON.stringify({ ok: true, correct: "Київ / Kyiv / м. Київ", note: "Усе гаразд." })]);
  const d = db(); d.teachers.t1.tests.T2.questions[0] = { id: "T2q0", type: "text", text: "Столиця України?", correct: "Київ", points: 1 };
  await seed(page, d, "t1");
  await page.goto("/constructor?id=T2");
  await openAiMenu(page);
  await page.locator('.pop [data-v="check"]').click();
  await expect(page.getByText("Додано варіанти відповіді: Київ / Kyiv / м. Київ")).toBeVisible({ timeout: 8000 });
  expect(calls[0].messages[0].content).toContain("Поточна відповідь викладача: \"Київ\"");
  await openAiMenu(page);
  await page.locator('.pop [data-v="check"]').click();                      // тепер відповідь та сама — лише повідомлення
  await expect(page.getByText("Відповідь правильна: Усе гаразд.")).toBeVisible({ timeout: 8000 });
  expect(errors).toEqual([]);
});

test("AI-помічник: «Перефразувати» з меню працює як раніше", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [JSON.stringify({ question: "Що означає змінна в Python?", options: ["А", "Б", "В", "Г"] })]);
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await openAiMenu(page);
  await page.locator('.pop [data-v="rephrase"]').click();
  await expect(page.getByText("Питання перефразовано")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#q-text")).toHaveText("Що означає змінна в Python?");
  expect(errors).toEqual([]);
});

test("AI-помічник: поки AI покращує, питання читабельне, видно статус, редагувати не можна; бали питання зберігаються", async ({ page, errors }) => {
  const calls = [];
  const better = { type: "single", text: "Що таке змінна в Python і для чого вона потрібна?", options: ["Іменоване посилання на значення", "Тип даних", "Цикл", "Функція"], correct: [0] };
  await page.context().route(`${WORKER}/**`, async route => {
    const req = route.request(), cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push(1);
    await new Promise(r => setTimeout(r, 1500));
    const text = calls.length === 1 ? JSON.stringify(better) : JSON.stringify([{ i: 0, ok: true }]);
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: true, text, tokens: 50, provider: "groq" }) });
  });
  const d = db(); d.teachers.t1.tests.T2.questions[0].points = 3;
  await seed(page, d, "t1");
  await page.goto("/constructor?id=T2");
  await openAiMenu(page);
  await page.locator('.pop [data-v="improve"]').click();
  const cover = page.locator(".qc .ai-cover:not(.fl)");
  await expect(cover).toBeVisible();
  await expect(cover).toContainText("Покращую питання");
  await expect(page.locator(".qc")).toHaveClass(/ai-busy/);
  expect(await page.locator(".qc .q-text").evaluate(el => getComputedStyle(el).filter)).toBe("none");   // текст не розмито
  await expect(page.locator(".qc .rte")).toHaveJSProperty("inert", true);     // редагувати під час роботи AI не можна
  await openAiMenu(page).catch(() => {});                                       // друга дія під час роботи не стартує
  await expect(page.getByText("Питання покращено й перевірено")).toBeVisible({ timeout: 10000 });
  await expect(cover).toHaveCount(0);
  await expect(page.locator(".qc")).not.toHaveClass(/ai-busy/);
  await expect(page.locator(".qc .ai-cover.fl.ok")).toBeVisible();                // короткий зелений спалах рамки
  await page.locator("#save-btn").click();
  await expect.poll(async () => {                                                // бали пережили заміну питання
    const q = Object.values((await readDb(page)).teachers.t1.tests.T2.questions || {})[0];
    return q && /для чого/.test(q.text) ? q.points : null;
  }, { timeout: 10000 }).toBe(3);
  expect(calls.length).toBe(2);
  expect(errors).toEqual([]);
});

test("вибрані типи: зайві типи відкидаються, яких не вистачило — доскладаються другим запитом", async ({ page, errors }) => {
  const calls = [];
  const first = JSON.stringify([
    { type: "number", text: "Скільки континентів на Землі?", correct: "7" },
    { type: "single", text: "Найбільший океан?", options: ["Тихий", "Атлантичний", "Індійський", "Північний Льодовитий"], correct: [0] },   // не замовляли
    { type: "number", text: "Скільки океанів на Землі?", correct: 5 },
  ]);
  const second = JSON.stringify([
    { type: "ordering", text: "Розташуйте планети від Сонця", items: ["Меркурій", "Венера", "Земля", "Марс"] },
  ]);
  await scripted(page, calls, [first, second]);
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Географія");
  await page.locator('#ai-mode [data-v="mix"]').click();
  const inc = t => page.locator(`.ai-mix-r[data-t="${t}"] [data-act="mix-inc"]`).click();
  await inc("number"); await inc("number"); await inc("ordering");
  await page.locator(".ai-verify").click();
  await page.locator("#ai-go").click();
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 });
  expect(calls.length).toBe(2);
  expect(calls[1].messages[0].content).toContain("Склади рівно 1");
  expect(calls[1].messages[0].content).toContain("1 × ordering —");
  expect(calls[1].messages[0].content).toContain("Скільки континентів");          // не повторювати вже складені
  await expect(page.locator("#ai-list .ai-q")).toHaveCount(3);
  await expect(page.locator("#ai-list")).not.toContainText("Найбільший океан");
  await expect(page.locator("#ai-note")).toContainText("1 повтор або непридатне питання відкинуто");
  expect(errors).toEqual([]);
});

test("вибрані типи: AI так і не склав потрібного — питання, що є, показуються, а нестача названа", async ({ page, errors }) => {
  const calls = [];
  await scripted(page, calls, [JSON.stringify([{ type: "number", text: "Скільки днів у тижні?", correct: "7" }]), "[]"]);
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Календар");
  await page.locator('#ai-mode [data-v="mix"]').click();
  await page.locator('.ai-mix-r[data-t="number"] [data-act="mix-inc"]').click();
  await page.locator('.ai-mix-r[data-t="matching"] [data-act="mix-inc"]').click();
  await page.locator('.ai-mix-r[data-t="matching"] [data-act="mix-inc"]').click();
  await page.locator(".ai-verify").click();
  await page.locator("#ai-go").click();
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#ai-list .ai-q")).toHaveCount(1);
  await expect(page.locator("#ai-note")).toContainText("не вистачило: зіставлення — 2");
  expect(errors).toEqual([]);
});

test("AI повертає «брудний» формат: варіанти-об'єкти, правильна як літера чи текст, обгортка questions — усе приймається", async ({ page, errors }) => {
  const calls = [];
  const messy = JSON.stringify({ questions: [
    { type: "single", question: "Столиця Франції?", options: [{ text: "Рим" }, { text: "Париж" }, { text: "Берлін" }, { text: "Мадрид" }], correct: "B" },
    { type: "multiple_choice", text: "Оберіть парні числа", options: ["1", "2", "3", "4"], correct: ["2", "4"] },
    { type: "single", text: "Найдовша річка України?", options: [{ text: "Дністер" }, { text: "Дніпро", correct: true }, { text: "Десна" }, { text: "Буг" }] },
    { type: "short_answer", text: "Хімічний символ золота?", correct: ["Au"] },
    { type: "matching", text: "Зіставте країну й столицю", pairs: [["Україна", "Київ"], ["Польща", "Варшава"]] },
    "просто рядок", null, 42,
  ] });
  await scripted(page, calls, [messy]);
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Різне");
  await page.locator(".ai-verify").click();
  await page.locator("#ai-go").click();
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#ai-list .ai-q")).toHaveCount(5);
  await expect(page.locator("#ai-list .ai-q").nth(0).locator("li.ok")).toHaveText("Париж");
  expect((await page.locator("#ai-list .ai-q").nth(1).locator("li.ok").allTextContents()).sort()).toEqual(["2", "4"]);   // варіанти перемішуються
  await expect(page.locator("#ai-list .ai-q").nth(2).locator("li.ok")).toHaveText("Дніпро");
  await page.locator("#ai-add").click();
  await expect(page.getByText("Додано 5 питань")).toBeVisible();
  expect(errors).toEqual([]);
});

test("генерація: помилка AI — червона заставка з причиною, «Спробувати ще» запускає знову, «Закрити» повертає до налаштувань", async ({ page, errors }) => {
  let fail = true;
  await page.context().route(`${WORKER}/**`, async route => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (fail) return route.fulfill({ status: 500, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: false, error: "Сервер AI не відповів" }) });
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: true, text: ANSWER, tokens: 5, provider: "groq" }) });
  });
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Столиці");
  await page.locator("#ai-go").click();
  const sp = page.locator("#ai-splash");
  await expect(sp).toHaveAttribute("data-st", "err", { timeout: 15000 });
  await expect(page.locator("#ai-sp-t")).toHaveText("Не вдалося скласти питання");
  await expect(page.locator("#ai-sp-r")).toBeVisible();
  await expect(page.locator("#ai-sp-x")).toHaveText("Закрити");
  expect(await sp.evaluate(el => getComputedStyle(el, "::before").backgroundImage)).toContain("239, 68, 68");   // червоний контур
  await page.screenshot({ path: "/tmp/claude-0/-home-user-QuizFlow/45fb55bb-9a1f-5088-bc4a-437be91ed82d/scratchpad/gen-err.png" });
  fail = false;
  await page.locator("#ai-sp-r").click();                              // спробувати ще: цього разу вдало
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 12000 });
  await expect(sp).toBeHidden();
  // закриття помилки повертає до налаштувань
  await page.locator('[data-act="ai-back"]').click();
  fail = true;
  await page.locator("#ai-go").click();
  await expect(sp).toHaveAttribute("data-st", "err", { timeout: 15000 });
  await page.locator("#ai-sp-x").click();
  await expect(sp).toBeHidden();
  await expect(page.locator("#ai-p1")).toBeVisible();
  expect(errors.filter(e => !/500|Failed to load resource/.test(e))).toEqual([]);
});

test("генерація: успіх — зелена заставка «готові» перед переглядом", async ({ page, errors }) => {
  await page.context().route(`${WORKER}/**`, async route => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ ok: true, text: ANSWER, tokens: 5, provider: "groq" }) });
  });
  await seed(page, db(), "t1");
  await page.goto("/constructor?id=T2");
  await page.locator('.tb[data-act="ai"]').click();
  await page.locator("#ai-topic").fill("Столиці");
  await page.locator("#ai-go").click();
  await expect(page.locator("#ai-splash")).toHaveAttribute("data-st", "done", { timeout: 15000 });
  await expect(page.locator("#ai-sp-t")).toHaveText("Питання готові");
  await expect(page.locator("#ai-sum-t")).toContainText("питан");
  await expect(page.locator("#ai-p2")).toBeVisible({ timeout: 8000 });
  expect(errors).toEqual([]);
});
