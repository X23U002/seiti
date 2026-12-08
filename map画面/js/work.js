// ==========================================
// 作品ページ（work.html?title=作品名）
// その作品の説明・聖地（話数の順）・おすすめルート・スタンプの進み具合・公式サイトを出す。
// 「地図で見る」「このルートで巡る」は地図画面を開いて、その状態にする
// ==========================================
import { getTitleColor, getTitleName } from "./title-colors.js?v=62cd810d";
import { compareEpisodeKeys, formatEpisodeKey, getSpotEpisodeKey, getSpotEpisodeLabel, parseEpisode } from "./episode.js?v=9a2ff22f";
import { getSpotImageSrc } from "./spot-image.js?v=088f277f";
import { courseDistance, formatCourseLength } from "./course.js?v=5729311e";
import { loadCourses, loadMyStampCounts, loadSpots, loadWorkDescriptions, readCachedSpots } from "./public-data.js?v=a56acb17";

const title = new URLSearchParams(location.search).get("title") || "";

// 聖地一覧で選んでいる話（episode.js の getSpotEpisodeKey。null ならすべて）
// 地図の聖地の詳細の話の札から来た時は work.html?title=…&ep=1-3 で選んだ状態にする
// （話数の分からない聖地は ep=- ）
const EP_UNKNOWN = "-";
let selectedEpisode = (function () {
    const ep = new URLSearchParams(location.search).get("ep");
    if (ep === null) return null;
    return ep === EP_UNKNOWN ? "" : ep;
})();

// 話を選び直した時に、一覧を作り直すための今のデータ
let shownSpots = [];
let shownStampCounts = null;

function showNotice(icon, text, link) {
    const notice = document.getElementById("work-notice");
    notice.innerHTML = "";
    notice.classList.remove("is-loading");
    notice.removeAttribute("role");
    notice.removeAttribute("aria-label");
    const iconEl = document.createElement("div");
    iconEl.className = "empty-state-icon";
    iconEl.textContent = icon;
    const p = document.createElement("p");
    p.textContent = text;
    notice.append(iconEl, p);
    if (link) {
        const a = document.createElement("a");
        a.className = "btn btn-primary";
        a.href = link.href;
        a.textContent = link.text;
        notice.appendChild(a);
    }
    notice.hidden = false;
    document.getElementById("work-main").hidden = true;
}

function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

// 何期の何話か（入力されていればそれ、無ければ説明文から）。並べ替えに使う
function episodeOrder(spot) {
    const season = Number(spot.season) || 0;
    const episode = Number(spot.episode) || 0;
    const parsed = (season || episode) ? { season: season, episode: episode, special: "" } : parseEpisode(spot.spot_info);

    // 話数の分からない聖地は最後
    if (!parsed.season && !parsed.episode) {
        return [9999, 9999, parsed.special ? 0 : 1];
    }
    return [parsed.season || 1, parsed.episode || 999, 0];
}

function compareEpisode(a, b) {
    const x = episodeOrder(a);
    const y = episodeOrder(b);
    for (let i = 0; i < x.length; i++) {
        if (x[i] !== y[i]) return x[i] - y[i];
    }
    return (a.spot_name || "").localeCompare(b.spot_name || "", "ja");
}

function renderHero(spots, stampCounts) {
    const color = getTitleColor(title);
    document.title = title + " - 聖地巡礼NAVI";
    document.getElementById("work-hero").style.setProperty("--work-color", color);
    document.getElementById("work-title").textContent = title;
    document.getElementById("work-meta").textContent = "聖地 " + spots.length + "か所";
    document.getElementById("work-map").href = "map.html?work=" + encodeURIComponent(title);

    const official = spots.map(function (spot) { return spot.title_url; })
        .find(function (url) { return /^https?:\/\//i.test(url || ""); });
    const officialLink = document.getElementById("work-official");
    officialLink.hidden = !official;
    if (official) officialLink.href = official;

    const progress = document.getElementById("work-progress");
    const label = document.getElementById("work-progress-label");
    if (stampCounts) {
        const got = spots.filter(function (spot) { return stampCounts[spot.id]; }).length;
        // バーは 0 から伸ばし、数はカウントアップする（work.css・common.js）
        requestAnimationFrame(function () {
            document.getElementById("work-progress-bar").style.width = Math.round(got / spots.length * 100) + "%";
        });
        if (!label.querySelector(".work-progress-got")) {
            label.textContent = "スタンプ ";
            const count = el("span", "work-progress-got", "0");
            label.append(count, el("span", "work-progress-total"));
        }
        countUp(label.querySelector(".work-progress-got"), got);
        label.querySelector(".work-progress-total").textContent =
            " / " + spots.length + (got === spots.length ? "　コンプリート！" : "");
        progress.hidden = false;
        label.hidden = false;
    } else {
        progress.hidden = true;
        label.hidden = true;
    }
}

// 作品の説明（無ければ出さない）
function renderDescription(descriptions) {
    const description = document.getElementById("work-description");
    const text = descriptions && descriptions[title];
    description.textContent = text || "";
    description.hidden = !text;
}

function renderRoutes(courses, spotById) {
    const routes = courses.filter(function (course) { return course.title_name === title; });
    const section = document.getElementById("route-section");
    const list = document.getElementById("work-routes");
    list.innerHTML = "";
    section.hidden = routes.length === 0;

    routes.forEach(function (course) {
        const courseSpots = course.spot_ids.map(function (id) { return spotById[id]; }).filter(Boolean);
        if (courseSpots.length === 0) return;

        const li = el("li", "card work-route");
        li.appendChild(el("h3", "", course.course_name || "おすすめルート"));
        li.appendChild(el("p", "work-meta", courseSpots.length + "か所・" + formatCourseLength(courseDistance(courseSpots))));
        if (course.description) li.appendChild(el("p", "work-route-description", course.description));

        const stops = el("ol", "work-route-stops");
        courseSpots.forEach(function (spot) { stops.appendChild(el("li", "", spot.spot_name || "無題のスポット")); });
        li.appendChild(stops);

        const start = el("a", "btn btn-primary", "このルートで巡る");
        start.href = "map.html?course=" + encodeURIComponent(course.id);
        li.appendChild(start);

        list.appendChild(li);
    });
}

// 札は「期」ごとにまとめる（1話ずつだと、1か所だけの札がたくさん並んで選びにくいため）
// 「1-3」（1期 EP3）→「s1」（1期）。劇場版・最終話などと、話数不明はそのまま
function seasonGroup(key) {
    const match = /^(\d+)-\d+$/.exec(key);
    return match ? "s" + match[1] : key;
}

function formatGroup(key) {
    if (/^s\d+$/.test(key)) {
        const season = Number(key.slice(1));
        return season > 0 ? season + "期" : "本編";
    }
    return formatEpisodeKey(key);
}

// 選んでいる札に入る聖地か（期の札、または地図の話の札から来た時の1話）
function matchesEpisode(spot) {
    if (selectedEpisode === null) return true;
    const key = getSpotEpisodeKey(spot);
    return /^s\d+$/.test(selectedEpisode) ? seasonGroup(key) === selectedEpisode : key === selectedEpisode;
}

function compareGroups(a, b) {
    const toKey = function (group) { return /^s\d+$/.test(group) ? group.slice(1) + "-0" : group; };
    return compareEpisodeKeys(toKey(a), toKey(b));
}

// 期の札（「すべて」「1期（5）」「2期（3）」「話数不明（4）」…）。分けられる作品だけ出す
function renderEpisodeChips(spots) {
    const area = document.getElementById("work-episodes");
    const counts = {};
    const episodeCounts = {};
    spots.forEach(function (spot) {
        const key = getSpotEpisodeKey(spot);
        const group = seasonGroup(key);
        counts[group] = (counts[group] || 0) + 1;
        episodeCounts[key] = (episodeCounts[key] || 0) + 1;
    });
    const groups = Object.keys(counts).sort(compareGroups);

    // 選んでいた札がもう無ければ、すべてに戻す
    if (selectedEpisode !== null && !counts[selectedEpisode] && !episodeCounts[selectedEpisode]) selectedEpisode = null;
    // 地図の話の札から来た時の1話（期の札とは別に、選んだ札として出す）
    const single = selectedEpisode !== null && !counts[selectedEpisode] ? selectedEpisode : null;

    area.innerHTML = "";
    area.hidden = groups.length < 2 && single === null;
    if (area.hidden) {
        selectedEpisode = null;
        return;
    }

    const addChip = function (key, label) {
        const chip = el("button", "work-episode", label);
        chip.type = "button";
        chip.setAttribute("aria-pressed", String(key === selectedEpisode));
        chip.addEventListener("click", function () {
            selectEpisode(key);
        });
        area.appendChild(chip);
    };

    addChip(null, "すべて（" + spots.length + "）");
    if (single !== null) addChip(single, formatEpisodeKey(single) + "（" + episodeCounts[single] + "）");
    groups.forEach(function (group) {
        addChip(group, formatGroup(group) + "（" + counts[group] + "）");
    });
}

// 話を選び直す（アドレスも合わせて、戻る・共有でも同じ表示にする）
function selectEpisode(key) {
    selectedEpisode = key;
    const params = new URLSearchParams(location.search);
    if (key === null) {
        params.delete("ep");
    } else {
        params.set("ep", key === "" ? EP_UNKNOWN : key);
    }
    history.replaceState(null, "", "?" + params.toString() + "#work-spots-section");
    renderSpots(shownSpots, shownStampCounts);
}

function renderSpots(spots, stampCounts) {
    shownSpots = spots;
    shownStampCounts = stampCounts;
    renderEpisodeChips(spots);

    const list = document.getElementById("work-spots");
    list.innerHTML = "";

    document.getElementById("work-spots-note").textContent = selectedEpisode === null
        ? "（話数の順）"
        : "（" + formatGroup(selectedEpisode) + "）";

    spots.slice().sort(compareEpisode).filter(matchesEpisode).forEach(function (spot) {
        const li = el("li", "card work-spot");

        const imageSrc = getSpotImageSrc(spot.image_url);
        if (imageSrc) {
            const img = el("img", "work-spot-image");
            img.src = imageSrc;
            img.alt = "";
            img.loading = "lazy";
            img.onerror = function () { img.remove(); };
            li.appendChild(img);
        }

        const head = el("div", "work-spot-head");
        const episode = getSpotEpisodeLabel(spot);
        if (episode) head.appendChild(el("span", "work-ep", episode));
        // カード全体を押すと地図でその聖地を開く（名前のリンクをカードいっぱいに広げる。work.css）
        const name = el("h3", "");
        const link = el("a", "work-spot-link", spot.spot_name || "無題のスポット");
        link.href = "map.html?spot=" + encodeURIComponent(spot.id);
        link.setAttribute("aria-label", (spot.spot_name || "無題のスポット") + "を地図で見る");
        name.appendChild(link);
        head.appendChild(name);
        if (stampCounts && stampCounts[spot.id]) {
            const done = el("span", "work-done", "✓ 獲得" + (stampCounts[spot.id] > 1 ? " ×" + stampCounts[spot.id] : ""));
            head.appendChild(done);
        }
        const go = el("span", "work-spot-go", "地図 ›");
        go.setAttribute("aria-hidden", "true");
        head.appendChild(go);
        li.appendChild(head);

        if (spot.spot_info) {
            // 長い説明は3行までにして、押すと全部出す（work.css）
            const info = el("p", "work-spot-info", spot.spot_info);
            info.addEventListener("click", function () {
                info.classList.toggle("is-open");
            });
            li.appendChild(info);
        }

        list.appendChild(li);
    });
}

function render(allSpots, courses, stampCounts) {
    const spots = allSpots.filter(function (spot) { return getTitleName(spot) === title; });
    if (spots.length === 0) {
        showNotice("🔍", "「" + title + "」の聖地は見つかりませんでした。", { href: "works.html", text: "作品一覧へ" });
        return false;
    }

    const spotById = {};
    allSpots.forEach(function (spot) { spotById[spot.id] = spot; });

    renderHero(spots, stampCounts);
    renderRoutes(courses, spotById);
    renderSpots(spots, stampCounts);

    document.getElementById("work-notice").hidden = true;
    document.getElementById("work-main").hidden = false;
    return true;
}

(async function init() {
    if (!title) {
        showNotice("🔍", "作品が指定されていません。", { href: "works.html", text: "作品一覧へ" });
        return;
    }

    // 地図で前に読み込んだ聖地があれば、すぐに出す
    const cached = readCachedSpots();
    const shownFromCache = cached ? render(cached, [], null) : false;

    // 作品の説明は、聖地を待たずに出す（読めなければ出さない）
    loadWorkDescriptions()
        .then(renderDescription)
        .catch(function (error) {
            console.warn("作品の説明を読み込めませんでした:", error);
        });

    const [spots, courses, counts] = await Promise.all([
        loadSpots().catch(function (error) {
            console.error("聖地を読み込めませんでした:", error);
            return null;
        }),
        loadCourses().catch(function () { return []; }),
        loadMyStampCounts().catch(function () { return null; })
    ]);

    if (!spots) {
        if (!shownFromCache) showNotice("⚠️", "読み込めませんでした。通信状況を確認して、開き直してください。");
        return;
    }

    render(spots, courses, counts);

    // 地図の話の札から来た時は、聖地一覧まで送る
    if (location.hash === "#work-spots-section") {
        document.getElementById("work-spots-section").scrollIntoView({ block: "start" });
    }
})();
