// 使いにくいところの見直し（スマホの幅）：地図の上のボタン・写真が無い聖地の詳細・スタンプのボタン・
// 作品ページの聖地のカード・お気に入り/履歴のタブ・ランキングへの入口
import { test, expect, seed, withSpots, PROFILE, spotNamed } from "../helpers.js";

const bridge = spotNamed("宇治橋");
const MEMBER = { user: "uid2", users: { "p@x.jp": { uid: "uid2", password: "password1" } } };
const member = (other = {}) => withSpots({ user: { uid2: PROFILE("巡礼者", "p@x.jp") }, ...other });

test.use({ viewport: { width: 390, height: 844 } });

test("地図：「作品で絞り込み」と「一覧」は横1列に並ぶ（2段にならない）", async ({ page }) => {
    await seed(page);
    await page.goto("html/map.html");
    const filter = await page.locator("#filter-btn").boundingBox();
    const list = await page.locator("#spot-list-btn").boundingBox();
    expect(Math.abs(filter.y - list.y)).toBeLessThan(2);
    expect(list.x).toBeGreaterThan(filter.x + filter.width);
    expect(list.x + list.width).toBeLessThanOrEqual(390);
});

test("聖地の詳細：写真が無い時の帯は細く、名前がすぐ下に見える", async ({ page }) => {
    await seed(page);
    await page.goto("html/map.html?spot=" + bridge.id);
    const band = page.locator(".popup-card .popup-image.no-image");
    await expect(band).toBeVisible();
    const box = await band.boundingBox();
    expect(box.height).toBeLessThanOrEqual(50);
    await expect(page.locator(".popup-card .popup-spot")).toBeInViewport();
});

test("作品ページ：聖地のカードを押すと地図で開く（大きな「地図で見る」ボタンは無い）。説明を押すと全部出るだけ", async ({ page }) => {
    await seed(page);
    await page.goto("html/work.html?title=" + encodeURIComponent(bridge.title_name));
    const card = page.locator(".work-spot", { has: page.locator("h3", { hasText: bridge.spot_name }) });
    await expect(card).toBeVisible();
    await expect(page.locator(".work-spot-map")).toHaveCount(0);
    await expect(card.locator(".work-spot-go")).toHaveText("地図 ›");

    // 説明を押しても地図へは行かず、全部出る
    await card.locator(".work-spot-info").click();
    await expect(card.locator(".work-spot-info")).toHaveClass(/is-open/);
    await expect(page).toHaveURL(/work\.html/);

    // カードの空いている所（右下）を押すと、地図でその聖地を開く
    const box = await card.boundingBox();
    await page.mouse.click(box.x + box.width - 12, box.y + 12);
    await expect(page).toHaveURL(new RegExp("map\\.html\\?spot=" + bridge.id + "$"));
});

test("お気に入り・履歴：タブは分かりやすい名前で、スマホでは2つずつ2段に並ぶ", async ({ page }) => {
    await seed(page, { ...MEMBER, data: member() });
    await page.goto("html/history.html");
    const tabs = page.locator(".saved-tab");
    await expect(tabs).toHaveText([/お気に入り/, /保存したルート/, /案内の履歴/, /行った聖地/]);
    const boxes = await tabs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, h: r.height })));
    expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(2);
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y + boxes[0].h - 1);
    // 文字が2行に折り返さない
    for (const box of boxes) expect(box.h).toBeLessThan(60);
});

test("ランキングへの入口：マイページの上に自分の順位が出て、押すとランキングが開く。スタンプ帳からも開ける", async ({ page }) => {
    const stamp = { user_id: { __ref: "user/uid2" }, spot_id: { __ref: "spot/" + bridge.id }, time_stamp: { __ts: Date.UTC(2026, 10, 1) }, position: bridge.coord };
    const other = { user_name: "たくさん回る人", icon: "🦊", spot_count: 5, title_counts: { [bridge.title_name]: 5 }, updated_at: { __ts: 1 } };
    await seed(page, { ...MEMBER, data: member({ stamp: { a: stamp }, ranking: { u1: other } }) });
    await page.goto("html/mypage.html");
    const banner = page.locator("#rank-banner");
    await expect(banner).toBeInViewport();
    await expect(page.locator("#rank-banner-value")).toHaveText("2位 / 2人");
    await banner.click();
    await expect(page).toHaveURL(/ranking\.html/);

    await page.goto("html/stamp.html");
    await page.locator(".ranking-link").click();
    await expect(page).toHaveURL(/ranking\.html/);
});

test("ランキングへの入口：ログインしていない時は、順位の代わりに「みんなの順位を見る」", async ({ page }) => {
    await seed(page);
    await page.goto("html/mypage.html");
    await expect(page.locator("#rank-banner-value")).toHaveText("みんなの順位を見る");
});

test("ロゴ：ログイン画面と左上のメニューは、アプリのアイコンの絵（⛩️ の文字ではない）", async ({ page }) => {
    await seed(page);
    await page.goto("html/login.html");
    const logo = page.locator(".app-logo");
    await expect(logo).toHaveAttribute("src", "../images/icons/icon-192.png");
    expect(await logo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);

    await page.goto("html/map.html");
    await page.click("#hamburger-btn");
    await expect(page.locator(".side-menu-logo img")).toBeVisible();
    await expect(page.locator(".side-menu-logo")).toHaveText("聖地巡礼NAVI");
});

test("左上のメニューからランキングを開ける", async ({ page }) => {
    await seed(page);
    await page.goto("html/map.html");
    await page.click("#hamburger-btn");
    await page.locator("#side-menu a", { hasText: "ランキング" }).click();
    await expect(page).toHaveURL(/ranking\.html/);
});

test("近くの聖地の一覧：写真が無い聖地は、作品の色にピンの印（作品名の1文字目は出さない）。作品名の前に色の点", async ({ page }) => {
    await seed(page);
    await page.goto("html/map.html");
    await page.click("#spot-list-btn");
    const first = page.locator(".spot-list-item").first();
    await expect(first).toBeVisible();
    await expect(first.locator(".spot-list-thumb .spot-list-pin")).toHaveCount(1);
    await expect(first.locator(".spot-list-thumb")).toHaveText("");
    await expect(first.locator(".spot-list-title .spot-list-dot")).toHaveCount(1);
});

test("作品の絞り込み：チェックするとすぐ地図に反映され、何か所出ているか分かる。「閉じる」で閉じる", async ({ page }) => {
    await seed(page);
    await page.goto("html/map.html");
    await page.waitForFunction(() => window.__map && window.__map.loaded());
    const all = await page.locator(".mapboxgl-marker[data-spot-id], .spot-cluster, .spot-dot").count();
    await page.click("#filter-btn");
    await expect(page.locator("#filter-count")).toContainText("すべての聖地");

    const title = bridge.title_name;
    await page.locator(`#anime-list .anime-item[data-title="${title}"] input[type=checkbox]`).check();
    // 閉じなくても、もう絞り込まれている
    await expect(page.locator("#filter-chips .filter-chip")).toHaveCount(1);
    await expect(page.locator("#filter-count")).toContainText("地図に");
    await expect(page.locator("#filter-modal")).toBeVisible();

    await expect(page.locator("#filter-ok")).toHaveText("閉じる");
    await page.click("#filter-ok");
    await expect(page.locator("#filter-modal")).toBeHidden();
    await expect(page.locator("#filter-chips .filter-chip")).toHaveCount(1);
    expect(all).toBeGreaterThan(0);
});

test("共有する画像のタイトルに ⛩️ の文字を使わない（アイコンの絵を描く）", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const source = fs.readFileSync(path.resolve(process.cwd(), "../map画面/js/share-card.js"), "utf8");
    expect(source).not.toContain("⛩️ 聖地巡礼NAVI");
    expect(source).toContain("drawLogo(");
});

test("ルート案内の下のボタンは、アイコンと名前（Googleマップ・保存・共有・圏外用）で1段に並ぶ", async ({ page }) => {
    const station = spotNamed("京阪宇治駅");
    await seed(page);
    await page.goto("html/map.html?route=" + bridge.id + "," + station.id);
    const buttons = page.locator(".route-actions > button");
    await expect(buttons).toHaveCount(4);
    // URL で開いたルートは「保存したルートを開いた」扱いなので「保存済み」になる（長い方の名前でも切れないか確かめる）
    await expect(buttons.locator(".route-action-label")).toHaveText(["Googleマップ", "保存済み", "共有", "圏外用"]);
    const boxes = await buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ y: r.y, right: r.right, h: r.height })));
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
    for (const box of boxes) expect(box.right).toBeLessThanOrEqual(390);
    // 名前が切れていない（「…」にならない）
    const cut = await buttons.locator(".route-action-label").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
    expect(cut).toBe(0);
});

test("作品一覧のカードは低く、スタンプの数は作品名の右に出る", async ({ page }) => {
    await seed(page, { ...MEMBER, data: member() });
    await page.goto("html/works.html");
    const card = page.locator(".work-card", { hasText: bridge.title_name });
    await expect(card.locator(".work-progress-label")).toContainText("スタンプ 0 /");
    const [title, label, box] = await Promise.all([card.locator("h2").boundingBox(), card.locator(".work-progress-label").boundingBox(), card.boundingBox()]);
    expect(label.x).toBeGreaterThan(title.x + title.width - 1);
    expect(box.height).toBeLessThan(100);
});

test("地図のお知らせは、「作品で絞り込み」「一覧」のボタンに重ならない", async ({ page }) => {
    await seed(page);
    await page.goto("html/map.html");
    await page.evaluate(() => window.showToast("テストのお知らせ"));
    const toast = await page.locator("#toast").boundingBox();
    const filter = await page.locator("#filter-btn").boundingBox();
    expect(toast.y).toBeGreaterThanOrEqual(filter.y + filter.height);
});

test("入力例：特定の作品・場所や、決まったパスワードを例にしない", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(process.cwd(), "../map画面");
    const files = ["html/register.html", "html/login.html", "html/newaccount.html", "html/forgot_password.html", "html/information.html", "html/admin.html", "html/map.html", "js/spot-info.js", "js/spot-table.js"];
    for (const file of files) {
        const placeholders = [...fs.readFileSync(path.join(root, file), "utf8").matchAll(/placeholder(?:="|\s*[:=]\s*")([^"]*)"/g)].map((m) => m[1]);
        for (const text of placeholders) {
            expect(text, file).not.toMatch(/宇治|京阪|ユーフォ|ベンチ|君の名は|須賀|seiti555|eupho|real\/s11/);
        }
    }
});
