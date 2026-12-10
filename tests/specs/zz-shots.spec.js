import fs from "node:fs";
import path from "node:path";
import { test, expect, seed, PROFILE } from "../helpers.js";
const OUT = "/tmp/claude-0/s/216148169201/scratchpad/shots/";
const spot = JSON.parse(fs.readFileSync("/tmp/claude-0/s/216148169201/scratchpad/realspots.json", "utf8"));
for (const id of Object.keys(spot)) if (spot[id].title_name === "FJB") delete spot[id];
const THREE = "/tmp/claude-0/s/216148169201/scratchpad/three/package";
const M = { user: "uid2", users: { "p@x.jp": { uid: "uid2", password: "password1" } } };
const st = (id, d) => ({ user_id: { __ref: "user/uid2" }, spot_id: { __ref: "spot/" + id }, time_stamp: { __ts: Date.UTC(2026, 10, d) }, position: spot[id].coord });
const stamp = {}; ["s2801", "s2816", "s2814", "s2803", "s0201", "s0205", "s0217", "s2811"].forEach((id, i) => { if (spot[id]) stamp["st" + i] = st(id, i + 1); });
const other = (n, i, c, t) => ({ user_name: n, icon: i, spot_count: c, title_counts: t, updated_at: { __ts: 1 } });
const ranking = { u1: other("聖地ハンター", "🦊", 42, { "弱キャラ友崎君": 12 }), u3: other("川崎ロック", "🐻", 17, { "ガールズバンドクライ": 15 }), u4: other("週末巡礼", "🐸", 9, {}), u5: other("はじめて巡礼", "🐱", 3, {}) };
const data = { spot, user: { uid2: PROFILE("巡礼者", "p@x.jp") }, stamp, ranking };
test.use({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, geolocation: { latitude: 35.9064, longitude: 139.6226, accuracy: 10 }, permissions: ["geolocation"] });
async function real(page) {
  await page.context().route(/api\.mapbox\.com\/(styles|v4|fonts|raster|models|3dtiles|map-sessions|tiles)/, (r) => r.continue());
  await page.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\/(.*)/, (route) => {
    const rel = route.request().url().replace(/.*\/npm\/three@[^/]+\//, "").split("?")[0];
    const file = path.join(THREE, rel);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ status: 200, contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" }, body: fs.readFileSync(file) });
  });
  await page.addInitScript(() => { window.SEITI_AI_PLAN_ENDPOINT = "https://ai-plan.test/plan"; });
}
const ready = (page) => page.waitForFunction(() => window.__map && window.__map.loaded(), null, { timeout: 60000 });
const shot = async (page, n, wait = 2500) => { await page.waitForTimeout(wait); await page.screenshot({ path: OUT + n + ".png" }); };
test("shots", async ({ page }) => {
  test.setTimeout(300000);
  await real(page);
  await seed(page, { ...M, data, local: { seitiOnboarded: "1" } });
  // 1 地図（東京〜川崎。いろいろな作品のピン）
  await page.goto("html/map.html"); await ready(page);
  await page.evaluate(() => window.__map.jumpTo({ center: [139.70, 35.64], zoom: 11.2 })); await shot(page, "map", 5000);
  // 2 詳細（写真が5枚）
  await page.goto("html/map.html?spot=s2816"); await ready(page); await shot(page, "detail", 5000);
  // 3 ルート
  await page.goto("html/map.html?route=s2801,s2811,s2816"); await ready(page); await shot(page, "route", 5000);
  // 4 AI マイプラン
  await page.goto("html/map.html"); await ready(page);
  await expect.poll(() => page.locator("#my-plan-title option").count(), { timeout: 20000 }).toBeGreaterThan(1);
  await page.evaluate(() => window.openCourses()); await page.selectOption("#my-plan-title", "ガールズバンドクライ"); await shot(page, "ai", 2500);
  // 5 スタンプ帳
  await page.goto("html/stamp.html"); await shot(page, "stamp", 3000);
  // 6 ランキング
  await page.goto("html/ranking.html"); await expect(page.locator("#ranking-list .ranking-item").first()).toBeVisible(); await shot(page, "ranking", 1500);
  // 7 作品ページ
  await page.goto("html/work.html?title=" + encodeURIComponent("弱キャラ友崎君")); await shot(page, "work", 3000);
  // 8 3D
  await page.goto("html/map.html"); await ready(page);
  await page.click("#toggle-view-btn");
  await page.evaluate(() => window.__map.jumpTo({ center: [139.6226, 35.9064], zoom: 17.2, bearing: -30 }));
  await page.locator("#map.walker-active").waitFor({ timeout: 40000 }).catch(() => {});
  await shot(page, "3d", 8000);
});
