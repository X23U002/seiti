// ==========================================
// ランキング（回った聖地の数の多い順）
// ranking コレクション：1人1件（ドキュメントID はユーザーID）。誰でも読め、本人だけが書ける
//   { user_name: ニックネーム, icon: アイコン（絵文字）,
//     spot_count: スタンプを取った聖地の数（同じ聖地は1つと数える）,
//     title_counts: { 作品名: その作品でスタンプを取った聖地の数 }, updated_at: 書いた時刻 }
// スタンプ（stamp）は本人しか読めないので、本人がスタンプ帳・マイページ・ランキングを開いた時に、
// 自分のスタンプから数え直して書く（数が変わった時・名前やアイコンが変わった時だけ）
// ==========================================
import {
    doc,
    serverTimestamp,
    setDoc
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";

import { db, getCurrentUser } from "./firebase-db.js?v=61accae5";
import { fetchCollection, getOneDoc, queryMine } from "./public-data.js?v=a56acb17";
import { getTitleName } from "./title-colors.js?v=62cd810d";

export const RANKING_COLLECTION = "ranking";
export const RANKING_ICON_DEFAULT = "👤";

const SENT_KEY_PREFIX = "seitiRankingSent:";

// 端末に保存したプロフィール（mypage.js の seitiProfile。アイコンは端末にだけある）
function readLocalProfile() {
    try {
        return JSON.parse(localStorage.getItem("seitiProfile")) || {};
    } catch (error) {
        return {};
    }
}

// スタンプ帳のスタンプ（stamp-db.js の loadStampBook の stamps）から、ランキングの数を作る
export function countForRanking(stamps) {
    const titleCounts = {};
    (stamps || []).forEach(function (stamp) {
        const title = stamp.anime || "その他";
        titleCounts[title] = (titleCounts[title] || 0) + 1;
    });
    return { spot_count: (stamps || []).length, title_counts: titleCounts };
}

// 自分のランキングを書く（変わっていなければ書かない）。書いた・同じだった時は書いた内容を返す
// name を渡さなければ、DB のニックネーム → 端末のプロフィール → メールアドレスの@より前 の順で決める
export async function syncMyRanking(stamps, options) {
    const user = await getCurrentUser();
    if (!user || !Array.isArray(stamps)) return null;
    options = options || {};

    const profile = readLocalProfile();
    let name = options.name || "";
    if (!name) {
        try {
            const data = await getOneDoc("user", user.uid);
            name = (data && data.user_name) || "";
        } catch (error) {
            name = "";
        }
    }
    name = String(name || profile.name || (user.email || "").split("@")[0] || "巡礼者").trim().slice(0, 20) || "巡礼者";
    const icon = String(options.icon || profile.icon || RANKING_ICON_DEFAULT).slice(0, 8);

    const counts = countForRanking(stamps);
    const entry = { user_name: name, icon: icon, spot_count: counts.spot_count, title_counts: counts.title_counts };

    const key = SENT_KEY_PREFIX + user.uid;
    const signature = JSON.stringify(entry);
    try {
        if (!options.force && localStorage.getItem(key) === signature) return entry;
    } catch (error) {
        // 保存できない環境では毎回書く
    }

    await setDoc(doc(db, RANKING_COLLECTION, user.uid), Object.assign({}, entry, { updated_at: serverTimestamp() }));
    try {
        localStorage.setItem(key, signature);
    } catch (error) {
        // 保存できない環境では何もしない
    }
    return entry;
}

// 地図でスタンプを取った直後に使う：自分のスタンプを読み直し、地図が読んだ聖地の一覧（spots）と合わせて数え、書く
// （スタンプ帳のように聖地の一覧まで読み直さない。削除された聖地のスタンプは数えない）
export async function syncMyRankingWithSpots(spots) {
    const user = await getCurrentUser();
    if (!user || !Array.isArray(spots) || !spots.length) return null;

    const spotById = new Map(spots.map(function (spot) { return [String(spot.id), spot]; }));
    const seen = new Set();
    const stamps = [];
    (await queryMine("stamp")).forEach(function (stampDoc) {
        const spotId = stampDoc.data().spot_id && String(stampDoc.data().spot_id.id);
        const spot = spotId && spotById.get(spotId);
        if (!spot || seen.has(spotId)) return;
        seen.add(spotId);
        stamps.push({ id: spotId, anime: getTitleName(spot) });
    });
    return syncMyRanking(stamps);
}

// 全員のランキングを読む（[{ id, user_name, icon, spot_count, title_counts }]）
export async function loadRanking() {
    const list = await fetchCollection(RANKING_COLLECTION);
    return list
        .filter(function (row) { return row && typeof row.user_name === "string"; })
        .map(function (row) {
            return {
                id: row.id,
                user_name: row.user_name,
                icon: typeof row.icon === "string" && row.icon ? row.icon : RANKING_ICON_DEFAULT,
                spot_count: Number(row.spot_count) || 0,
                title_counts: row.title_counts && typeof row.title_counts === "object" ? row.title_counts : {}
            };
        });
}

// 数の多い順に並べ、順位を付ける（同じ数は同じ順位。0 の人は出さない）
// title を渡すと、その作品の数で並べる
export function rankEntries(list, title) {
    const scored = list
        .map(function (row) {
            const score = title ? Number(row.title_counts[title]) || 0 : row.spot_count;
            return Object.assign({}, row, { score: score });
        })
        .filter(function (row) { return row.score > 0; })
        .sort(function (a, b) {
            return b.score - a.score || a.user_name.localeCompare(b.user_name, "ja");
        });

    let rank = 0;
    let previous = null;
    scored.forEach(function (row, index) {
        if (row.score !== previous) {
            rank = index + 1;
            previous = row.score;
        }
        row.rank = rank;
    });
    return scored;
}
