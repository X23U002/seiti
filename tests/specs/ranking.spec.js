// ランキング（回った聖地の数の多い順）
import { test, expect, seed, withSpots, readStore, PROFILE, spotNamed } from "../helpers.js";

const bridge = spotNamed("宇治橋");
const station = spotNamed("京阪宇治駅");
const EUPHO = bridge.title_name;
const MEMBER = { user: "uid2", users: { "p@x.jp": { uid: "uid2", password: "password1" } } };

const stampAt = (spot, day) => ({ user_id: { __ref: "user/uid2" }, spot_id: { __ref: "spot/" + spot.id }, time_stamp: { __ts: Date.UTC(2026, 10, day) }, position: spot.coord });
const other = (name, icon, count, titles) => ({ user_name: name, icon: icon, spot_count: count, title_counts: titles, updated_at: { __ts: Date.UTC(2026, 10, 1) } });

// 巡礼者（uid2）は宇治橋で2回・京阪宇治駅で1回スタンプを取った（2か所）。ほかに3人がランキングにいる
const data = () => withSpots({
    user: { uid2: PROFILE("巡礼者", "p@x.jp") },
    stamp: { a: stampAt(bridge, 1), b: stampAt(bridge, 2), c: stampAt(station, 3) },
    ranking: {
        u1: other("たくさん回る人", "🦊", 10, { [EUPHO]: 1, "ゆるキャン△": 9 }),
        u3: other("同じ数の人", "🐻", 2, { [EUPHO]: 2 }),
        u4: other("ひとつだけ", "🐸", 1, { "ゆるキャン△": 1 })
    }
});

const rows = (page) => page.locator("#ranking-list .ranking-item");

test("ランキング：開くと自分の数（回った聖地の数）が書かれ、多い順に順位が付く。同じ数は同じ順位", async ({ page }) => {
    await seed(page, { ...MEMBER, data: data() });
    await page.goto("html/ranking.html");

    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).locator(".ranking-name")).toHaveText(["たくさん回る人", "巡礼者あなた", "同じ数の人", "ひとつだけ"]);
    await expect(rows(page).locator(".ranking-rank")).toHaveText(["🥇", "🥈", "🥈", "4"]);
    await expect(rows(page).nth(1)).toHaveClass(/is-me/);
    await expect(rows(page).nth(1).locator(".ranking-score")).toHaveText("2か所");
    await expect(page.locator("#my-rank")).toContainText("2位");
    await expect(page.locator("#my-rank")).toContainText("/ 4人");

    // 自分の数は、同じ聖地を何回取っても1か所と数える。名前は DB のニックネーム
    const saved = (await readStore(page)).ranking.uid2;
    expect(saved).toMatchObject({ user_name: "巡礼者", icon: "👤", spot_count: 2, title_counts: { [EUPHO]: 2 } });
});

test("ランキング：作品ごとに切りかえられる（その作品で回った聖地の数で並べる）", async ({ page }) => {
    await seed(page, { ...MEMBER, data: data() });
    await page.goto("html/ranking.html");
    await expect(rows(page)).toHaveCount(4);

    await page.selectOption("#ranking-title", "ゆるキャン△");
    await expect(page).toHaveURL(/title=/);
    await expect(rows(page).locator(".ranking-name")).toHaveText(["たくさん回る人", "ひとつだけ"]);
    await expect(page.locator("#my-rank")).toContainText("まだランキングに載っていません");

    await page.selectOption("#ranking-title", EUPHO);
    await expect(rows(page).locator(".ranking-name")).toHaveText(["巡礼者あなた", "同じ数の人", "たくさん回る人"]);
    await expect(rows(page).locator(".ranking-rank")).toHaveText(["🥇", "🥇", "🥉"]);

    // URL の作品で開ける
    await page.reload();
    await expect(page.locator("#ranking-title")).toHaveValue(EUPHO);
    await expect(rows(page)).toHaveCount(3);
});

test("ランキング：ログインしていなくても見られ、ログインの案内が出る（自分の数は書かない）", async ({ page }) => {
    await seed(page, { data: data() });
    await page.goto("html/ranking.html");
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator("#my-rank")).toContainText("ログイン");
    await expect(page.locator("#my-rank a")).toHaveAttribute("href", "login.html?next=ranking.html");
    expect((await readStore(page)).ranking.uid2).toBeUndefined();
});

test("ランキング：まだだれもいない時は、その旨を出す", async ({ page }) => {
    await seed(page, { data: withSpots({}) });
    await page.goto("html/ranking.html");
    await expect(page.locator("#ranking-empty")).toBeVisible();
    await expect(page.locator("#ranking-empty")).toContainText("まだランキングに載っている人がいません");
});

test("ランキング：スタンプ帳・マイページを開くと自分の数が更新され、マイページで名前やアイコンを変えるとランキングにも出る", async ({ page }) => {
    await seed(page, { ...MEMBER, data: data() });
    await page.goto("html/stamp.html");
    await expect.poll(async () => ((await readStore(page)).ranking || {}).uid2?.spot_count).toBe(2);

    await page.goto("html/mypage.html");
    await page.locator("#menu-list, .menu-list").getByText("ランキング").waitFor();
    await page.locator(".edit-profile-btn").click();
    await page.fill("#edit-name-input", "あたらしい名前");
    await page.locator(".icon-option", { hasText: "🐱" }).click();
    await page.click("#save-profile-btn");
    await expect(page.locator("#current-name")).toHaveText("あたらしい名前");
    await expect.poll(async () => (await readStore(page)).ranking.uid2.user_name).toBe("あたらしい名前");
    expect((await readStore(page)).ranking.uid2.icon).toBe("🐱");

    // マイページの「ランキング」から開ける
    await page.locator(".menu-item", { hasText: "ランキング" }).click();
    await expect(page).toHaveURL(/ranking\.html/);
    await expect(page.locator("#ranking-list .is-me .ranking-name")).toContainText("あたらしい名前");
    await expect(page.locator("#ranking-list .is-me .ranking-icon")).toHaveText("🐱");
    // 下のタブはマイページが選ばれている
    await expect(page.locator(".tab-bar [aria-current=page]")).toContainText("マイページ");
});

test("ランキング：地図でスタンプを取ると、すぐ自分の数が更新される（スタンプ帳などを開かなくても）", async ({ page }) => {
    // 今までは宇治橋の2回だけ（1か所）。ランキングにもそう書いてある
    const start = data();
    start.stamp = { a: stampAt(bridge, 1), b: stampAt(bridge, 2) };
    start.ranking.uid2 = other("巡礼者", "👤", 1, { [EUPHO]: 1 });
    await seed(page, { ...MEMBER, data: start });
    await page.goto("html/map.html?spot=" + station.id);
    await expect(page.locator(".popup-card .stamp-button")).toBeVisible();

    await page.evaluate((id) => window.setStampTestLocation(id, 10), station.id);
    await page.evaluate((id) => window.collectStamp(id), station.id);
    await expect.poll(async () => (await readStore(page)).ranking.uid2.spot_count).toBe(2);
    expect((await readStore(page)).ranking.uid2.title_counts).toEqual({ [EUPHO]: 2 });

    // ランキングを開くと、もう2か所になっている
    await page.goto("html/ranking.html");
    await expect(page.locator("#ranking-list .is-me .ranking-score")).toHaveText("2か所");
});
