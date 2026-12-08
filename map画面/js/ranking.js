// ==========================================
// ランキング画面（ranking.html）
// 回った聖地の数の多い順に、上位 RANKING_SHOW 人を出す。自分の順位は上のカードと一覧の強調で示す
// 「すべての作品」か、作品ごとに切りかえられる（ranking.html?title=作品名 でも開ける）
// ==========================================
import { getCurrentUser } from "./firebase-db.js?v=61accae5";
import { loadStampBook } from "./stamp-db.js?v=36bf5607";
import { loadRanking, rankEntries, syncMyRanking } from "./ranking-db.js?v=5aa706e4";
import { getTitleColor } from "./title-colors.js?v=62cd810d";

const RANKING_SHOW = 100;
const MEDALS = { 1: "🥇", 2: "🥈", 3: "🥉" };

const select = document.getElementById("ranking-title");
const list = document.getElementById("ranking-list");
const loading = document.getElementById("ranking-loading");
const empty = document.getElementById("ranking-empty");
const myCard = document.getElementById("my-rank");

let entries = [];
let myId = null;

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[character];
    });
}

function rowHTML(row) {
    const isMe = row.id === myId;
    const medal = MEDALS[row.rank];
    return `
        <li class="ranking-item${isMe ? " is-me" : ""}${medal ? " is-top" : ""}" data-user-id="${escapeHTML(row.id)}" data-rank="${row.rank}">
            <span class="ranking-rank" aria-label="${row.rank}位">${medal || row.rank}</span>
            <span class="ranking-icon" aria-hidden="true">${escapeHTML(row.icon)}</span>
            <span class="ranking-name">${escapeHTML(row.user_name)}${isMe ? '<span class="ranking-me">あなた</span>' : ""}</span>
            <span class="ranking-score"><strong>${row.score}</strong>か所</span>
        </li>`;
}

function render() {
    const title = select.value;
    const ranked = rankEntries(entries, title);
    const mine = ranked.find(function (row) { return row.id === myId; });

    // 自分の順位
    if (myId) {
        myCard.hidden = false;
        if (mine) {
            myCard.innerHTML =
                `<p class="my-rank-label">${title ? escapeHTML(title) + "での" : ""}あなたの順位</p>` +
                `<p class="my-rank-value"><strong>${mine.rank}</strong>位 <span>/ ${ranked.length}人</span></p>` +
                `<p class="my-rank-sub">${mine.score}か所の聖地でスタンプを取りました</p>`;
        } else {
            myCard.innerHTML =
                `<p class="my-rank-label">${title ? escapeHTML(title) + "での" : ""}あなたの順位</p>` +
                `<p class="my-rank-sub">まだランキングに載っていません。${title ? "この作品の" : ""}聖地でスタンプを取ると載ります</p>` +
                `<a href="map.html" class="btn btn-primary">地図で聖地を探す</a>`;
        }
    }

    if (!ranked.length) {
        list.hidden = true;
        empty.hidden = false;
        document.getElementById("ranking-empty-text").textContent = title
            ? "「" + title + "」のランキングに載っている人はまだいません"
            : "まだランキングに載っている人がいません";
        document.getElementById("ranking-empty-sub").textContent = "聖地でスタンプを取ると、ランキングに載ります";
        return;
    }

    empty.hidden = true;
    list.hidden = false;
    const top = ranked.slice(0, RANKING_SHOW);
    let html = top.map(rowHTML).join("");
    // 上位に入っていない時は、最後に自分を出す
    if (mine && !top.includes(mine)) {
        html += '<li class="ranking-gap" aria-hidden="true">⋮</li>' + rowHTML(mine);
    }
    list.innerHTML = html;
}

// 作品の選択肢（ランキングに出てくる作品。人数の多い順）
function fillTitles() {
    const people = {};
    entries.forEach(function (row) {
        Object.keys(row.title_counts).forEach(function (title) {
            if (Number(row.title_counts[title]) > 0) people[title] = (people[title] || 0) + 1;
        });
    });
    const wanted = new URLSearchParams(location.search).get("title") || "";
    const titles = Object.keys(people).sort(function (a, b) {
        return people[b] - people[a] || a.localeCompare(b, "ja");
    });
    if (wanted && !titles.includes(wanted)) titles.push(wanted);
    titles.forEach(function (title) {
        const option = document.createElement("option");
        option.value = title;
        option.textContent = title;
        option.style.color = getTitleColor(title);
        select.appendChild(option);
    });
    select.value = wanted;
}

function showError() {
    loading.hidden = true;
    list.hidden = true;
    empty.hidden = false;
    document.getElementById("ranking-empty-text").textContent = "ランキングを読み込めませんでした";
    document.getElementById("ranking-empty-sub").textContent = "通信状況を確認して、ページを開き直してください";
}

async function start() {
    const user = await getCurrentUser();
    myId = user ? user.uid : null;

    if (!myId) {
        myCard.hidden = false;
        myCard.innerHTML =
            '<p class="my-rank-sub">ログインしてスタンプを集めると、あなたもランキングに載ります</p>' +
            '<a href="login.html?next=ranking.html" class="btn btn-primary">ログイン</a>';
    } else {
        // 自分の数を最新にしてから読む（失敗しても、ほかの人のランキングは出す）
        try {
            const book = await loadStampBook();
            await syncMyRanking(book.stamps);
        } catch (error) {
            console.warn("自分のランキングを更新できませんでした:", error);
        }
    }

    try {
        entries = await loadRanking();
    } catch (error) {
        console.error("ランキングを読み込めませんでした:", error);
        showError();
        return;
    }

    loading.hidden = true;
    fillTitles();
    render();
}

select.addEventListener("change", function () {
    const url = new URL(location.href);
    if (select.value) url.searchParams.set("title", select.value);
    else url.searchParams.delete("title");
    history.replaceState(null, "", url);
    render();
});

start();
