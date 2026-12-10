// 地図のおすすめルートの画面の「AI でつくるマイプラン」と、管理ページの「AI で下書きを作る」（中継サーバーの答えは差しかえる）
import { test, expect, seed, withSpots, readStore, PROFILE, spotNamed } from "../helpers.js";

const EUPHO = "響け！ユーフォニアム";
const ENDPOINT = "https://ai-plan.test/plan";
const [station, bridge, bench] = ["京阪宇治駅", "宇治橋", "久美子ベンチ"].map(spotNamed);

const PLAN = {
    title: "宇治の名場面めぐり",
    summary: "駅から宇治川沿いを歩く半日コース",
    walk_meters: 1500,
    total_minutes: 95,
    stops: [
        { id: station.id, name: station.spot_name, season: 1, episode: 1, stay_minutes: 15, comment: "麗奈と再会した駅" },
        { id: bridge.id, name: bridge.spot_name, season: 0, episode: 0, stay_minutes: 20, comment: "久美子が走った橋" },
        { id: bench.id, name: bench.spot_name, season: 0, episode: 0, stay_minutes: 30, comment: "いつものベンチ" }
    ]
};

// 中継サーバーの代わり。受け取った内容を requests に残す
async function fakeServer(page, answer) {
    const requests = [];
    await page.addInitScript((url) => { window.SEITI_AI_PLAN_ENDPOINT = url; }, ENDPOINT);
    await page.route(ENDPOINT, async (route) => {
        requests.push({ body: route.request().postDataJSON(), auth: route.request().headers().authorization });
        const [status, body] = answer();
        await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    });
    return requests;
}

const loggedIn = { user: "uid2", data: withSpots({ user: { uid2: PROFILE("巡礼者", "p@x.jp") } }) };

// 地図の「おすすめルート」を開き、マイプランの作品を選ぶ
async function openMyPlan(page) {
    await page.goto("html/map.html");
    await expect(page.locator("#my-plan")).toBeAttached();
    await expect.poll(() => page.locator("#my-plan-title option").count()).toBeGreaterThan(1);
    await page.evaluate(() => window.openCourses());
    await page.selectOption("#my-plan-title", EUPHO);
}

test("出発地・希望の入力例は、選んだ作品の聖地に合わせて変わる（ほかの作品の場所を出さない）", async ({ page }) => {
    await fakeServer(page, () => [200, PLAN]);
    await seed(page, loggedIn);
    await openMyPlan(page);
    // 響け！ユーフォニアム：駅の付く聖地を出発地の例に
    await expect(page.locator("#my-plan-start")).toHaveAttribute("placeholder", /^\(例\) .*駅/);
    const euphoStart = await page.locator("#my-plan-start").getAttribute("placeholder");

    // ほかの作品にすると、その作品の聖地の名前になる
    const other = "ゆるキャン△";
    await page.selectOption("#my-plan-title", other);
    const names = (await import("../fixtures/spots.json", { with: { type: "json" } })).default
        .filter((spot) => spot.title_name === other).map((spot) => spot.spot_name);
    const start = (await page.locator("#my-plan-start").getAttribute("placeholder")).replace("(例) ", "").replace("…", "");
    const wishes = await page.locator("#my-plan-wishes").getAttribute("placeholder");
    expect(names.some((name) => name.startsWith(start))).toBe(true);
    expect(start).not.toBe(euphoStart.replace("(例) ", ""));
    expect(wishes).not.toContain("宇治");
    expect(wishes).not.toContain("ベンチ");
});

test("作品ページには出さず、地図のおすすめルートの画面に出す", async ({ page }) => {
    await fakeServer(page, () => [200, { plan: PLAN, remaining: 4 }]);
    await seed(page, loggedIn);
    await page.goto("html/work.html?title=" + encodeURIComponent(EUPHO));
    await expect(page.locator("#work-title")).toHaveText(EUPHO);
    await expect(page.locator("#my-plan, #ai-section")).toHaveCount(0);

    await openMyPlan(page);
    await expect(page.locator("#my-plan")).toBeVisible();
    await expect(page.locator("#my-plan .my-plan-badge")).toContainText("AI");
    // 目立つように、運営のおすすめルートの一覧より上に出す
    const above = await page.evaluate(() =>
        document.getElementById("my-plan").getBoundingClientRect().top <
        document.getElementById("course-list").getBoundingClientRect().top);
    expect(above).toBe(true);
});

test("ふだんは公開した中継サーバーに作品名と条件を送る", async ({ page }) => {
    const sent = [];
    await page.route("https://seiti-ai-plan.x23u002.workers.dev/plan", async (route) => {
        sent.push(route.request().postDataJSON());
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ plan: PLAN, remaining: 4 }) });
    });
    await seed(page, loggedIn);
    await openMyPlan(page);
    await page.click("#my-plan-submit");
    await expect(page.locator("#my-plan-result h4")).toHaveText(PLAN.title);
    expect(sent).toEqual([{ title: EUPHO, duration: "half", start: "", wishes: "" }]);
});

test("未ログインだと、ログインへの案内を出す", async ({ page }) => {
    await fakeServer(page, () => [200, { plan: PLAN, remaining: 4 }]);
    await seed(page);
    await page.goto("html/map.html");
    await expect(page.locator("#my-plan-login")).toBeAttached();
    await page.evaluate(() => window.openCourses());
    await expect(page.locator("#my-plan-login")).toBeVisible();
    await expect(page.locator("#my-plan-form")).toBeHidden();
});

test("作品名・条件・ログインの証明を送り、プランを出してルート案内に入れられる。開き直しても残る", async ({ page }) => {
    const requests = await fakeServer(page, () => [200, { plan: PLAN, remaining: 4 }]);
    await seed(page, loggedIn);
    await openMyPlan(page);
    await expect(page.locator("#my-plan-login")).toBeHidden();
    await page.selectOption("#my-plan-duration", "short");
    await page.fill("#my-plan-start", "  京阪宇治駅  ");
    await page.fill("#my-plan-wishes", "1期の名場面中心で");
    await page.click("#my-plan-submit");

    const result = page.locator("#my-plan-result");
    await expect(result).toBeVisible();
    await expect(result.locator("h4")).toHaveText(PLAN.title);
    await expect(result).toContainText("3か所・約1.5km");
    await expect(result).toContainText("合計 約1時間35分");
    await expect(result.locator(".my-plan-stops > li")).toHaveCount(3);
    await expect(result.locator(".my-plan-stops > li").first()).toContainText("1期 EP1");
    await expect(result.locator(".my-plan-stops > li").first()).toContainText("麗奈と再会した駅");
    await expect(page.locator("#my-plan-status")).toContainText("あと 4 回");
    expect(requests).toEqual([{
        body: { title: EUPHO, duration: "short", start: "京阪宇治駅", wishes: "1期の名場面中心で" },
        auth: "Bearer test-token"
    }]);

    // このプランで巡る：ルート案内に順番どおりに入り、おすすめルートの画面は閉じる
    await result.locator(".my-plan-start").click();
    await expect(page.locator("#course-modal")).toBeHidden();
    await expect(page.locator(".routeItem")).toHaveCount(3);
    await expect(page.locator(".routeItem").first()).toContainText(station.spot_name);
    await expect(page.locator("#toast")).toContainText(PLAN.title);

    // 開き直すと、回数を使わずに前のプランが出る
    await openMyPlan(page);
    await expect(page.locator("#my-plan-result h4")).toHaveText(PLAN.title);
    await expect(page.locator("#my-plan-submit")).toHaveText("別のマイプランを作ってもらう");
    expect(requests).toHaveLength(1);
});

test("回数の上限など、サーバーの断りの文をそのまま出す", async ({ page }) => {
    await fakeServer(page, () => [429, { error: "limit", message: "今日はこれ以上作れません。明日またお試しください。" }]);
    await seed(page, loggedIn);
    await openMyPlan(page);
    await page.click("#my-plan-submit");
    await expect(page.locator("#my-plan-status")).toHaveText("今日はこれ以上作れません。明日またお試しください。");
    await expect(page.locator("#my-plan-result")).toBeHidden();
    await expect(page.locator("#my-plan-submit")).toBeEnabled();
});

test("ログインの証明を取り直せない時（広告ブロックなど）は、サーバーに送らずに分かる文を出す", async ({ page }) => {
    const requests = await fakeServer(page, () => [200, { plan: PLAN, remaining: 4 }]);
    await seed(page, Object.assign({ local: { mockTokenFail: "1" } }, loggedIn));
    await openMyPlan(page);
    await page.click("#my-plan-submit");
    await expect(page.locator("#my-plan-status")).toContainText("ログインの確認ができませんでした");
    expect(requests).toHaveLength(0);
});

// ---------- 管理ページ：おすすめルートの AI の下書き ----------

const adminData = (course) => withSpots({
    admin: { uid1: { name: "管理者" } },
    user: { uid1: PROFILE("管理者", "a@x.jp") },
    course: course || {}
});

async function openCourseEditor(page) {
    await page.goto("html/admin.html");
    await page.click("#tab-courses");
    await page.click("#course-new");
    await page.selectOption("#cs-title", EUPHO);
}

test("管理ページ：AI の下書きでルート名・紹介文・回る聖地が入り、直してから保存できる", async ({ page }) => {
    const requests = await fakeServer(page, () => [200, { plan: PLAN, remaining: 3 }]);
    await seed(page, { user: "uid1", data: adminData() });
    await openCourseEditor(page);

    await page.click("#cs-ai");
    await expect(page.locator("#cs-ai-status")).toContainText("あと 3 回");
    await expect(page.locator("#cs-name")).toHaveValue(PLAN.title);
    await expect(page.locator("#cs-description")).toHaveValue(PLAN.summary);
    await expect(page.locator("#cs-chosen > li")).toHaveCount(3);
    await expect(page.locator("#cs-chosen > li").first()).toContainText(station.spot_name);
    expect(requests).toEqual([{ body: { title: EUPHO, duration: "half" }, auth: "Bearer test-token" }]);

    // 保存されるのは、管理者が直した内容
    await page.fill("#cs-name", "宇治の名場面めぐり（改）");
    await page.click("#cs-submit");
    await expect(page.locator("#toast")).toContainText("保存");
    const courses = Object.values((await readStore(page)).course);
    expect(courses).toHaveLength(1);
    expect(courses[0]).toMatchObject({
        title_name: EUPHO,
        course_name: "宇治の名場面めぐり（改）",
        description: PLAN.summary,
        spot_ids: [station.id, bridge.id, bench.id]
    });
});

test("管理ページ：入力済みの内容は、確かめてから置きかえる。断りの文はそのまま出す", async ({ page }) => {
    const requests = await fakeServer(page, () => [429, { error: "limit", message: "今日はこれ以上作れません。明日またお試しください。" }]);
    await seed(page, { user: "uid1", data: adminData() });
    await openCourseEditor(page);
    await page.fill("#cs-name", "手で書いたルート");

    page.once("dialog", (dialog) => dialog.dismiss());
    await page.click("#cs-ai");
    await expect(page.locator("#cs-name")).toHaveValue("手で書いたルート");
    expect(requests).toHaveLength(0);

    page.once("dialog", (dialog) => dialog.accept());
    await page.click("#cs-ai");
    await expect(page.locator("#cs-ai-status")).toHaveText("今日はこれ以上作れません。明日またお試しください。");
    await expect(page.locator("#cs-name")).toHaveValue("手で書いたルート");
    await expect(page.locator("#cs-ai")).toBeEnabled();
});
