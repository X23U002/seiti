// =========================================================
// 1. Firebase の読み込みと設定
// =========================================================
import {
    getApp
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js";

// Firebase の接続（ログイン）は他の画面と共通
// （ブラウザに古い firebase-db.js が残っていても動くよう、前からある getCurrentUser だけを使う）
import { getCurrentUser } from "./firebase-db.js?v=61accae5";

// 作品名と作品ごとの色（スタンプ帳・マイページと共通）
import {
    getTitleColor,
    getTitleName
} from "./title-colors.js?v=62cd810d";

// 何期の何話の場面か（入力された期・話、無ければ説明文から。お気に入り一覧と共通）
// ※ ?v= を付けて、ブラウザに残った古い episode.js を使わないようにする
import { compareEpisodeKeys, formatEpisodeKey, getSpotEpisodeKey, getSpotEpisodeLabel } from "./episode.js?v=9a2ff22f";

// 検索のあいまい比較・作品の略称・HTMLエスケープ
import {
    escapeHTML,
    findAliasTitles,
    normalizeText
} from "./map-text.js?v=2c4e86eb";

// 聖地の画像（GitHub の map画面/images/spots/ に置いたもの）
import { findSpotPhotos, getSpotImageSrc } from "./spot-image.js?v=088f277f";

// 聖地を訪れる人への情報（入れる時間・定休日など）とマナー
import { getVisitInfo } from "./spot-info.js?v=70da01c8";

// おすすめ聖地巡礼ルート
import {
    courseDistance,
    distanceMeters,
    formatCourseLength,
    orderByNearest
} from "./course.js?v=5729311e";

// はじめての人への使い方の説明と、現在地を使ってよいかの確認
import { startOnboarding } from "./onboarding.js?v=f6c278bc";

// AI でつくるマイプラン（おすすめルートの画面の下）
import { refreshMyPlan, setupMyPlan } from "./my-plan.js?v=66abdb21";

// スマホの聖地の詳細パネルを、なぞって閉じる・全画面に広げる
import { enableSheetDrag } from "./sheet-drag.js?v=61204c4c";

// 圏外用の地図（OpenStreetMap の地図を聖地のまわりだけこのサイトに置いたもの。地域ごとに端末に残す）
import { OFFLINE_MAP_STYLE, saveRegionNearSoon, saveTilesAround } from "./offline-map.js?v=c246e304";

// 聖地・おすすめルートの読み込み（他の画面と共通。通信が止められた時の予備の読み方あり）
import {
    loadCourses as fetchCourseList,
    loadSpots,
    readCachedSpots
} from "./public-data.js?v=a56acb17";

// お気に入り・保存したルート
import {
    loadFavorites,
    saveRoute,
    setFavorite
} from "./saved-db.js?v=a41db8ea";

// stampsyori.js（スタンプ獲得の演出）からも同じ色を使う
window.getTitleColor = getTitleColor;

// firebase-db.js が作った Firebase の接続でアクセス解析を付ける
// （広告ブロックなどで読み込めなくても地図は動くよう、別に読み込む）
import("https://www.gstatic.com/firebasejs/12.15.0/firebase-analytics.js")
    .then(function (analytics) {
        analytics.getAnalytics(getApp());
    })
    .catch(function (error) {
        console.warn("アクセス解析を読み込めませんでした:", error);
    });


// =========================================================
// 2. Mapbox の基本設定とUI状態
// =========================================================
mapboxgl.accessToken =
    "pk.eyJ1Ijoia3Vyb211IiwiYSI6ImNtcDBqcGpjNjB3Y2EycnE2a3d6cGhmbG4ifQ.lQ-HQ1PQVvgpxSvj8J_9rA";

let is3D = false;
let spotMarkers = [];
let spots = [];

// stampsyori.jsからスポット一覧を参照できるようにする
window.spots = spots;

let currentSpots = [];
let titleMap = {};
let hoverPopup = null;

// =========================================================
// 作品ごとのピンの色
// データの読み込み順で色が変わらないよう、作品ごとに色を固定する。
// ここに無い作品は、作品名から決まる色（毎回同じ色）になる
// =========================================================
const titleColorMap = {};

// 地図の絵（Mapbox）
const MAP_STYLE = "mapbox://styles/mapbox/standard";

// 圏外の時の地図：Mapbox の地図の絵は決まりで端末に残せないので、端末に残した OpenStreetMap の地図で出す
// （offline-map.js。聖地のまわりだけ。それ以外はうすい地面の色）。聖地のピン・現在地・ルート案内は使える。電波が戻ったら Mapbox に戻す
let isOfflineMapStyle = navigator.onLine === false;
// 地図の絵を一度でも読めたか（読めた後のタイルの通信の失敗では、圏外の地図にしない）
let basemapLoaded = false;

const map = new mapboxgl.Map({
    container: "map",
    style: isOfflineMapStyle ? OFFLINE_MAP_STYLE : MAP_STYLE,
    center: [
        139.7671,
        35.6812
    ],
    zoom: 12,
    pitch: 0,
    bearing: 0,
    minZoom: 6,
    maxZoom: 18,
    // 地名・駅名・お店などの名前を日本語で出す（日本語の名前が無いものは、その土地の言葉で出す）
    language: "ja",
    // 国境などの書き方を日本の見方にする
    worldview: "JP",
    // 漢字・かなは端末の日本語フォントで描く（読みやすく、文字の読み込みも軽い）
    localIdeographFontFamily: "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', Meiryo, sans-serif",
    // 地図のボタンの説明（マウスを置いた時・読み上げ）も日本語にする
    locale: {
        "NavigationControl.ZoomIn": "拡大",
        "NavigationControl.ZoomOut": "縮小",
        "NavigationControl.ResetBearing": "北を上にする",
        "GeolocateControl.FindMyLocation": "現在地を表示",
        "GeolocateControl.LocationNotAvailable": "現在地を取得できません",
        "ScrollZoomBlocker.CtrlMessage": "Ctrl キーを押しながらスクロールで拡大・縮小",
        "ScrollZoomBlocker.CmdMessage": "⌘ キーを押しながらスクロールで拡大・縮小",
        "TouchPanBlocker.Message": "2本の指で地図を動かせます",
        "AttributionControl.ToggleAttribution": "地図の出典",
        "LogoControl.Title": "Mapbox のホームページ",
        "Map.Title": "地図"
    }
});


// ---------- 圏外の時の地図 ----------
function showOfflineMapNote(show) {
    let note = document.getElementById("offline-map-note");
    if (!note && show) {
        note = document.createElement("div");
        note.id = "offline-map-note";
        note.setAttribute("role", "status");
        note.textContent = "📶 圏外のため、残しておいた聖地のまわりの地図を出しています（それ以外の所は出ません）";
        map.getContainer().appendChild(note);
    }
    if (note) note.hidden = !show;
}

function useOfflineMapStyle() {
    if (isOfflineMapStyle) return;
    isOfflineMapStyle = true;
    map.setStyle(OFFLINE_MAP_STYLE);
    showOfflineMapNote(true);
}

showOfflineMapNote(isOfflineMapStyle);

map.on("style.load", function () {
    if (!isOfflineMapStyle) basemapLoaded = true;
});

// 電波がある時に聖地の地域を見たら、その地域の地図を圏外用に裏で残す
map.on("moveend", function () {
    if (!isOfflineMapStyle) {
        saveRegionNearSoon(map);
    }
});

// 地図の絵を読めなかった（圏外など）時は、圏外の地図にする（ピンなどは出したまま）
map.on("error", function () {
    if (!basemapLoaded && navigator.onLine === false) {
        useOfflineMapStyle();
    }
});
window.addEventListener("offline", function () {
    if (!basemapLoaded) useOfflineMapStyle();
});

// 電波が戻ったら、地図の絵を読み直す
window.addEventListener("online", function () {
    if (!isOfflineMapStyle) return;
    isOfflineMapStyle = false;
    showOfflineMapNote(false);
    map.setStyle(MAP_STYLE);
});

// 初期状態（2D）はピッチ変更禁止
map.touchPitch.disable();

// PCの回転は有効
map.dragRotate.enable();

// スマホの2本指回転は有効
map.touchZoomRotate.enableRotation();



map.on("pitch", () => {
    if (
        !is3D &&
        map.getPitch() !== 0
    ) {
        map.setPitch(0);
    }
});

// 北が上で傾いていない時は、方位ボタン（押すと北を上に戻す）を隠す（押しても何も変わらないため。style.css）
function updateNorthUp() {
    map.getContainer().classList.toggle(
        "is-north-up",
        Math.abs(map.getBearing()) < 0.5 && map.getPitch() < 0.5
    );
}

map.on("rotate", updateNorthUp);
map.on("pitch", updateNorthUp);
map.on("load", updateNorthUp);
updateNorthUp();


map.addControl(
    new mapboxgl.NavigationControl(),
    "top-right"
);


// =========================================================
// 現在地コントロール
// =========================================================
const geolocate =
    new mapboxgl.GeolocateControl({
        positionOptions: {
            enableHighAccuracy: true
        },

        trackUserLocation: true,
        showUserHeading: true
    });

map.addControl(
    geolocate,
    "top-right"
);

// stampsyori.jsから現在地コントロールを参照できるようにする
window.geolocate = geolocate;

// 現在地へ動く時の寄り方。2D は前と同じ 15。3D は現在地の3Dキャラクターがよく見えるよう、地図の一番近く（18）まで寄る
// （15 だとキャラクターが小さすぎて、walker-size.js の決まりで見えなくなる）
const GEOLOCATE_ZOOM_2D = 15;
const GEOLOCATE_ZOOM_3D = 18;

// 現在地へ動く時に、地図の傾きを保つ（3D の時は 3D のまま）。
// Mapbox の現在地コントロールは fitBounds で動き、傾きを渡さないと 0（真上から＝2D の見え方）に戻してしまう
// threeD：3D 表示か（切りかえの途中で呼ぶ時は、切りかえた後の表示を渡す）
function keepGeolocatePitch(pitch, threeD) {
    geolocate.options.fitBoundsOptions = Object.assign(
        {},
        geolocate.options.fitBoundsOptions,
        { pitch: pitch, maxZoom: threeD ? GEOLOCATE_ZOOM_3D : GEOLOCATE_ZOOM_2D }
    );
}

// 指で傾きを変えた時も、その傾きのまま現在地へ動く
map.on("pitchend", function () {
    keepGeolocatePitch(map.getPitch(), is3D);
});

// =========================================================
// 3D表示の時だけ使うもの（現在地に歩く3Dキャラクター・立体のピン）
// three.js とキャラクターのモデル（約10MB）は重いので、初めて3D表示にした時に読み込む
// （2D表示のまま使う人は読み込まない。動作テストの map.html?walktest の時は最初から読み込む）
// 読み込みに失敗しても地図は使えるよう、別に読み込む
// =========================================================
let threeDExtrasLoaded = false;

function loadThreeDExtras() {
    if (threeDExtrasLoaded) {
        return;
    }
    threeDExtrasLoaded = true;
    loadWalker();
    loadPin3DLayer();
}

// 現在地に歩く3Dキャラクター（walker.js）
// 読み込んだ walker.js（立体のピンが、キャラクターの前に重ならないようにするのに使う）
let walkerModule = null;

function loadWalker() {
    import("./walker.js?v=2f6bb01e")
        .then(function (walker) {
            walkerModule = walker;
            walker.initWalker(
                map,
                geolocate
            );
        })
        .catch(function (error) {
            console.warn(
                "3Dキャラクターを表示できませんでした:",
                error
            );
        });
}

if (new URLSearchParams(location.search).has("walktest")) {
    loadThreeDExtras();
}


// =========================================================
// 3D表示の時の立体のピン（pin-3d-layer.js・models/Pin_1.glb）
// 3D表示でズーム11以上の時は、聖地のピンを立体のピンにする（押すと回って詳細が開く）
// three.js を読み込めなくても地図は使えるよう、別に読み込む（読めなければ今のピンのまま）
// =========================================================
let pin3DLayer = null;

function loadPin3DLayer() {
    import("./pin-3d-layer.js?v=3bbafe80")
        .then(function (module) {
            pin3DLayer = module.createGLBPinLayer(map, {
                // 輪っかの頭に白い球、角ばった先端のピン。差し替える時は名前も変える（端末に残った古いモデルを使わないように）
                modelUrl: new URL("../models/Pin_1.glb?v=bebf0102", import.meta.url).href,
                is3D: function () {
                    return is3D;
                },
                // キャラクターが写っている所（重なるピンは薄くして、キャラクターを見せる）
                getOccluder: function () {
                    return walkerModule && walkerModule.getWalkerScreenBox
                        ? walkerModule.getWalkerScreenBox(map)
                        : null;
                },
                targetHeightPx: 42
            });
            pin3DLayer.setMarkers(spotMarkers.concat(overlapMarkers));
            pin3DLayer.refreshVisibility();
        })
        .catch(function (error) {
            console.warn(
                "立体のピンを表示できませんでした（今のピンで表示します）:",
                error
            );
        });
}

// 立体のピンを押した時・ズームや移動で見え方が変わった時
map.on("click", function (event) {
    if (pin3DLayer) {
        // 立体のピンを押した印（下の「地図をクリックしたら一覧を閉じる」で、
        // まとめたピンの一覧を開いた同じクリックで閉じてしまわないように）
        event.handledBy3DPin = pin3DLayer.handleClick(event.point);
    }
});

["zoom", "moveend", "style.load"].forEach(function (type) {
    map.on(type, function () {
        if (pin3DLayer) {
            pin3DLayer.refreshVisibility();
        }
    });
});


// =========================================================
// 3. データの取得
// =========================================================
// 作品名が無いスポットは「その他」として扱う
// （色分け・絞り込みのリストと同じ名前にそろえる）


// 聖地の一覧を使えるようにする（色・絞り込み・スタンプ画面にも反映する）
function setSpots(list) {
    spots = [];

    list.forEach(
        function (data) {
            if (!data.coord) {
                return;
            }

            const titleName =
                data.title_name ||
                "その他";

            titleColorMap[
                titleName
            ] =
                getTitleColor(
                    titleName
                );

            spots.push(data);
        }
    );

    currentSpots = spots;

    saveSpotSummary();

    // stampsyori.jsへ最新のスポット一覧を渡す
    window.spots = spots;

    // おすすめルートの一覧を開いていれば、新しい聖地で作り直す
    if (isCourseListOpen()) {
        renderCourseList();
    }

    if (
        typeof window.refreshStampUI ===
        "function"
    ) {
        window.refreshStampUI();
    }
}

// 聖地の読み込みは public-data.js にまとめてある
// （Firestore から8秒以内に読めなければ Web API から読む・読めた聖地を端末に記録する）

// 地図の準備と同時に読み始める（地図の読み込みを待たない）
const latestSpotsPromise =
    loadSpots();

// 前回の聖地があれば、すぐに使えるようにしておく
const cachedSpots =
    readCachedSpots();

if (cachedSpots) {
    setSpots(cachedSpots);
}


// =========================================================
// 作品ごとの聖地の件数と色を端末に記録する
// （マイページの「作品ごとの達成度」で使う）
// =========================================================
function saveSpotSummary() {
    const titles = {};

    spots.forEach(
        function (spot) {
            const title =
                getTitleName(spot);

            if (!titles[title]) {
                titles[title] = {
                    count: 0,
                    color: getTitleColor(title)
                };
            }
            titles[title].count++;
        }
    );

    try {
        localStorage.setItem(
            "seitiSpotSummary",
            JSON.stringify({
                updatedAt: Date.now(),
                total: spots.length,
                titles: titles,
                // スタンプ画面で「まだ集めていない聖地」も並べるための一覧
                spots: spots.map(
                    function (spot) {
                        return {
                            id: spot.id,
                            name: spot.spot_name || "無題のスポット",
                            title: getTitleName(spot),
                            info: spot.spot_info || ""
                        };
                    }
                )
            })
        );
    } catch (error) {
        // 保存できない環境では何もしない
    }
}


// =========================================================
// map.html?spot=スポットID で開いた時は、その聖地へ移動して詳細を開く
// （スタンプ画面の「地図で見る」から使う）。処理した時は true を返す
// =========================================================
function openSpotFromUrl() {
    const spotId =
        new URLSearchParams(
            location.search
        ).get("spot");

    if (!spotId) {
        return false;
    }

    const spot =
        spots.find(
            function (item) {
                return String(item.id) === spotId;
            }
        );

    if (!spot || !spot.coord) {
        return false;
    }

    map.jumpTo({
        center: [
            Number(spot.coord.longitude),
            Number(spot.coord.latitude)
        ],
        zoom: 16
    });

    // ピンが描き直された後に、そのスポットの詳細を開く
    map.once(
        "idle",
        function () {
            openSpotMarker(spotId);
        }
    );

    return true;
}


// =========================================================
// map.html?route=ID,ID,... で開いた時は、そのルートを組み立てて全体を表示する
// （「お気に入り・ルート・履歴」画面の保存したルートから使う）
// =========================================================
function openRouteFromUrl() {
    const params =
        new URLSearchParams(
            location.search
        );
    const param =
        params.get("route");

    if (!param) {
        return false;
    }

    // 名前付き（送られたルート・スタンプ帳の「まだの聖地をルートに入れる」）の時は、その名前で知らせる。
    // order=near の時は、回りやすいよう近い順に並べ直す（送られたルートは送った人の順番のまま）
    const routeName =
        (params.get("name") || "").slice(0, 40);
    let routeIds =
        param.split(",");

    if (params.get("order") === "near") {
        routeIds =
            orderByNearest(
                routeIds
                    .map(
                        function (spotId) {
                            return spots.find(
                                function (spot) {
                                    return String(spot.id) === String(spotId) && spot.coord;
                                }
                            );
                        }
                    )
                    .filter(Boolean)
            ).map(
                function (spot) {
                    return spot.id;
                }
            );
    }

    routeIds
        .forEach(
            function (spotId) {
                window.addSpotToRouteById(
                    spotId,
                    { silent: true }
                );
            }
        );

    if (selectedSpots.length === 0) {
        window.showToast(
            "ルートの聖地が見つかりませんでした",
            "error"
        );
        return false;
    }

    fitRouteBounds();

    if (routeName) {
        window.showToast(
            `「${routeName}」（${selectedSpots.length}か所）をルート案内に入れました`
        );
        return true;
    }

    // 保存したルートを開いたばかりなので「保存済み」にしておく
    lastSavedRouteKey = getRouteKey();
    updateSaveRouteButton();

    window.showToast(
        `保存したルート（${selectedSpots.length}か所）を開きました`
    );

    return true;
}


// =========================================================
// おすすめ聖地巡礼ルート（管理者が作ったもの。course コレクション）
// 地図のメニュー「おすすめルート」と、聖地の詳細の「この聖地を通るおすすめルート」から選ぶと、
// そのままルート案内に入る
// =========================================================
let courses = [];
let coursesLoaded = false;

// 聖地と同じく、Firestore で読めなければ Web API から読む（public-data.js）
async function loadCourses() {
    try {
        courses = await fetchCourseList();
    } catch (error) {
        console.warn("おすすめルートを読み込めませんでした:", error);
        courses = [];
    }
    coursesLoaded = true;

    // 読み込み中に一覧を開いていれば、出し直す
    if (isCourseListOpen()) {
        renderCourseList();
    }

    // 開いている詳細があれば、この聖地を通るルートを出し直す
    document
        .querySelectorAll(".popup-courses")
        .forEach(
            function (container) {
                renderSpotCourses(container, container.dataset.spotId);
            }
        );
}

// 地図の準備や最新の聖地を待たずに読み始める
// （前回の聖地でピンがすぐ出るので、ピンに触る前にメニューから開かれても出せるように）
const coursesReady = loadCourses();

function findSpot(spotId) {
    return spots.find(
        function (item) {
            return String(item.id) === String(spotId);
        }
    );
}

// ルートの聖地（削除された聖地は除く）
function getCourseSpots(course) {
    return course.spot_ids
        .map(findSpot)
        .filter(
            function (spot) {
                return spot && spot.coord;
            }
        );
}

// 「5か所・約2.4km・徒歩 約40分」
function getCourseSummary(course) {
    const courseSpots = getCourseSpots(course);
    return courseSpots.length + "か所・" + formatCourseLength(courseDistance(courseSpots));
}

// 聖地の範囲へ地図を飛ばす時の動き（3D の時は、少し回り込みながら飛ぶ）
// 動きを減らす設定の人には、すぐに切りかえる
function getFlyOptions(options) {
    if (prefersReducedMotion()) {
        return Object.assign({}, options, { duration: 0 });
    }

    return Object.assign(
        { duration: 1400, curve: 1.5, essential: true },
        options,
        is3D ? { bearing: map.getBearing() + 35, pitch: map.getPitch() } : {}
    );
}

// 聖地をまとめて見せる時（作品で絞り込み・ルートなど）の余白。
// 上の検索・絞り込み、右の現在地・2D/3D ボタン、下のルート案内に、ピンが隠れないようにする
function getOverviewPadding() {
    const container = map.getContainer();
    const height = container.clientHeight;
    const width = container.clientWidth;
    const isMobile = window.matchMedia("(max-width: 600px)").matches;
    const panel = document.getElementById("routePanel");
    // 画面下に出ているルート案内の高さ（隠れている時は 0）
    const panelHeight = panel ? panel.getBoundingClientRect().height : 0;

    const padding = isMobile
        ? { top: 140, right: 80, bottom: Math.max(48, panelHeight + 24), left: 32 }
        : { top: 100, right: 100, bottom: 60, left: 80 };

    // 地図が小さい時は、ピンを置ける所が残るように余白を減らす
    const maxVertical = Math.max(0, height - 120);
    if (padding.top + padding.bottom > maxVertical) {
        const scale = maxVertical / (padding.top + padding.bottom);
        padding.top = Math.round(padding.top * scale);
        padding.bottom = Math.round(padding.bottom * scale);
    }
    const maxHorizontal = Math.max(0, width - 120);
    if (padding.left + padding.right > maxHorizontal) {
        const scale = maxHorizontal / (padding.left + padding.right);
        padding.left = Math.round(padding.left * scale);
        padding.right = Math.round(padding.right * scale);
    }
    return padding;
}

// ルート案内に入れたスポットが全部入るように地図を動かす
function fitRouteBounds() {
    const bounds = new mapboxgl.LngLatBounds();
    selectedSpots.forEach(
        function (spot) {
            bounds.extend([
                spot.longitude,
                spot.latitude
            ]);
        }
    );

    map.fitBounds(
        bounds,
        getFlyOptions({
            padding: getOverviewPadding(),
            maxZoom: 16
        })
    );
}

// おすすめルートでルート案内を始める（今のルート案内は入れかわる）
function startCourse(courseId) {
    const course = courses.find(
        function (item) {
            return item.id === courseId;
        }
    );

    if (!course) {
        return;
    }

    startRouteFromSpotIds(course.spot_ids, course.course_name);
}

// 聖地の並び（おすすめルート・AI のマイプラン）でルート案内を始める
function startRouteFromSpotIds(spotIds, routeName) {
    window.clearSelectedSpots();

    spotIds.forEach(
        function (spotId) {
            window.addSpotToRouteById(
                spotId,
                { silent: true }
            );
        }
    );

    if (selectedSpots.length === 0) {
        window.showToast(
            "このルートの聖地が見つかりませんでした",
            "error"
        );
        return;
    }

    // 開いている詳細・メニューを閉じてから、ルート全体を見せる
    spotMarkers.forEach(
        function (marker) {
            const popup = marker.getPopup();
            if (popup && popup.isOpen()) {
                popup.remove();
            }
        }
    );
    window.closeCourses();
    if (document.getElementById("side-menu").classList.contains("open")) {
        window.toggleMenu();
    }

    fitRouteBounds();

    window.showToast(
        `「${routeName}」（${selectedSpots.length}か所）をルート案内に入れました`
    );
}

// マイプランで選べる作品（聖地が2か所以上ある作品。絞り込み中の作品を先に）
function getMyPlanTitles() {
    const counts = {};
    spots.forEach(
        function (spot) {
            const title = getTitleName(spot);
            counts[title] = (counts[title] || 0) + 1;
        }
    );
    return Object.keys(counts)
        .filter(
            function (title) {
                return counts[title] >= 2 && title !== "その他";
            }
        )
        .sort(
            function (a, b) {
                return Number(activeFilter.titles.includes(b)) - Number(activeFilter.titles.includes(a)) ||
                    a.localeCompare(b, "ja");
            }
        );
}

// 地図の準備ができてから（絞り込みの状態を使うので）
function startMyPlan() {
    setupMyPlan({
        getTitles: getMyPlanTitles,
        getDefaultTitle: function () {
            return activeFilter.titles[0] || "";
        },
        getSpotNames: function (title) {
            return spots
                .filter(function (spot) { return getTitleName(spot) === title; })
                .map(function (spot) { return spot.spot_name || ""; })
                .filter(Boolean);
        },
        startPlan: function (plan) {
            startRouteFromSpotIds(
                plan.stops.map(
                    function (stop) {
                        return stop.id;
                    }
                ),
                plan.title
            );
        }
    });
}

// ---------- メニューの「おすすめルート」 ----------
window.openCourses =
    function () {
        if (document.getElementById("side-menu").classList.contains("open")) {
            window.toggleMenu();
        }

        renderCourseList();
        refreshMyPlan();

        document
            .getElementById(
                "course-modal"
            )
            .style
            .display =
                "block";

        document
            .querySelector("#course-modal .filter-header button")
            .focus();
    };

function isCourseListOpen() {
    const modal = document.getElementById("course-modal");
    return Boolean(modal) && modal.style.display === "block";
}

window.closeCourses =
    function () {
        closeSheet(
            document.getElementById(
                "course-modal"
            )
        );
    };

function renderCourseList() {
    const list =
        document.getElementById(
            "course-list"
        );

    list.innerHTML = "";

    const showMessage = function (text) {
        const empty = document.createElement("p");
        empty.className = "course-empty";
        empty.textContent = text;
        list.appendChild(empty);
    };

    if (!coursesLoaded) {
        showMessage("おすすめルートを読み込んでいます…");
        return;
    }

    // 作品で絞り込み中なら、その作品のルートを先に出す
    const ordered = courses.slice().sort(
        function (a, b) {
            return Number(activeFilter.titles.includes(b.title_name)) -
                Number(activeFilter.titles.includes(a.title_name));
        }
    );

    let lastTitle = null;

    ordered.forEach(
        function (course) {
            const courseSpots = getCourseSpots(course);

            if (courseSpots.length === 0) {
                return;
            }

            if (course.title_name !== lastTitle) {
                lastTitle = course.title_name;

                const heading = document.createElement("h3");
                heading.className = "course-work";
                const dot = document.createElement("span");
                dot.className = "course-work-dot";
                dot.style.background = getTitleColor(course.title_name || "その他");
                heading.append(dot, course.title_name || "その他");
                list.appendChild(heading);
            }

            const card = document.createElement("article");
            card.className = "course-card";

            const name = document.createElement("h4");
            name.textContent = course.course_name || "おすすめルート";

            const meta = document.createElement("p");
            meta.className = "course-meta";
            meta.textContent = getCourseSummary(course);

            card.append(name, meta);

            if (course.description) {
                const description = document.createElement("p");
                description.className = "course-description";
                description.textContent = course.description;
                card.appendChild(description);
            }

            const stops = document.createElement("ol");
            stops.className = "course-stops";
            courseSpots.forEach(
                function (spot) {
                    const li = document.createElement("li");
                    li.textContent = spot.spot_name || "無題のスポット";
                    stops.appendChild(li);
                }
            );

            const button = document.createElement("button");
            button.type = "button";
            button.className = "course-start";
            button.dataset.courseId = course.id;
            button.textContent = "このルートで巡る";

            card.append(stops, button);
            list.appendChild(card);
        }
    );

    // ルートが無い・聖地をまだ読み込めていない
    if (!list.querySelector(".course-card")) {
        showMessage(spots.length === 0
            ? "聖地を読み込んでいます…"
            : "まだおすすめルートはありません。");
    }
}

// ---------- 聖地の詳細の「おすすめルート」 ----------
// ピンを押した聖地と同じ作品のおすすめルートを出す。
// この聖地を通るルートは「この聖地を通る」の印を付けて先に並べる
function renderSpotCourses(container, spotId) {
    if (!container) {
        return;
    }

    const spot = findSpot(spotId);
    const titleName = spot ? getTitleName(spot) : "";
    const passes = function (course) {
        return course.spot_ids.map(String).includes(String(spotId));
    };

    const list = courses
        .filter(
            function (course) {
                return (passes(course) || (titleName && course.title_name === titleName)) &&
                    getCourseSpots(course).length > 0;
            }
        )
        .sort(
            function (a, b) {
                return Number(passes(b)) - Number(passes(a));
            }
        );

    container.hidden = list.length === 0;
    container.innerHTML = "";

    if (list.length === 0) {
        return;
    }

    const title = document.createElement("strong");
    title.textContent = titleName
        ? "「" + titleName + "」のおすすめルート"
        : "おすすめルート";
    container.appendChild(title);

    list.forEach(
        function (course) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "popup-course course-start";
            button.dataset.courseId = course.id;

            const head = document.createElement("span");
            head.className = "popup-course-head";

            const name = document.createElement("span");
            name.className = "popup-course-name";
            name.textContent = course.course_name || "おすすめルート";
            head.appendChild(name);

            if (passes(course)) {
                const badge = document.createElement("span");
                badge.className = "popup-course-badge";
                badge.textContent = "この聖地を通る";
                head.appendChild(badge);
            }

            const meta = document.createElement("span");
            meta.className = "popup-course-meta";
            meta.textContent = getCourseSummary(course);

            // 回る順（この聖地は太字）
            const stops = document.createElement("span");
            stops.className = "popup-course-stops";
            getCourseSpots(course).forEach(
                function (item, index) {
                    if (index > 0) {
                        stops.append(" → ");
                    }
                    const stop = document.createElement(
                        String(item.id) === String(spotId) ? "b" : "span"
                    );
                    stop.textContent = item.spot_name || "無題のスポット";
                    stops.appendChild(stop);
                }
            );

            button.append(head, meta, stops);
            container.appendChild(button);
        }
    );
}

// 「このルートで巡る」（メニューと詳細の両方。詳細は何度も作り直されるので、まとめて受け取る）
document.addEventListener(
    "click",
    function (event) {
        const button = event.target.closest(".course-start[data-course-id]");
        if (button) {
            startCourse(button.dataset.courseId);
        }
    }
);

// =========================================================
// map.html?work=作品名 で開いた時は、その作品で絞り込んで聖地が全部見えるようにする
// （作品ページの「地図でこの作品の聖地を見る」から使う）
// =========================================================
function openWorkFromUrl() {
    const work =
        new URLSearchParams(
            location.search
        ).get("work");

    if (!work) {
        return false;
    }

    const workSpots =
        spots.filter(
            function (spot) {
                return getTitleName(spot) === work;
            }
        );

    if (workSpots.length === 0) {
        window.showToast(
            "「" + work + "」の聖地が見つかりませんでした",
            "error"
        );
        return false;
    }

    activeFilter.titles = [work];
    activeFilter.episodes = {};
    activeFilter.keyword = "";
    applyActiveFilter();

    const bounds = new mapboxgl.LngLatBounds();
    workSpots.forEach(
        function (spot) {
            bounds.extend(getSpotLngLat(spot));
        }
    );
    map.fitBounds(
        bounds,
        getFlyOptions({
            padding: getOverviewPadding(),
            maxZoom: 15
        })
    );

    window.showToast(
        "「" + work + "」の聖地（" + workSpots.length + "か所）を表示しています"
    );

    return true;
}


// =========================================================
// 地図上にあるピンから、そのスポットの詳細を開く
// =========================================================
function openSpotMarker(spotId) {
    const target =
        spotMarkers.find(
            function (marker) {
                return marker.getElement().dataset.spotId === String(spotId);
            }
        );
    if (target && target.getPopup() && !target.getPopup().isOpen()) {
        target.togglePopup();
    }
}


// =========================================================
// 別の聖地へ移動して詳細を開く（詳細の「近くの聖地」から使う）
// =========================================================
function goToSpot(spotId) {
    const spot =
        spots.find(
            function (item) {
                return String(item.id) === String(spotId);
            }
        );

    if (!spot || !spot.coord) {
        return;
    }

    // 検索で1か所だけ表示している時などは、移動先のピンが地図に無いので、
    // 絞り込みどおりの表示に戻してから移動する（それでも無ければ移動先を足す）
    const isShown = function () {
        return currentSpots.some(
            function (item) {
                return String(item.id) === String(spot.id);
            }
        );
    };

    if (!isShown()) {
        currentSpots = filterSpots();
        if (!isShown()) {
            currentSpots = currentSpots.concat([spot]);
        }
        drawMarkers(currentSpots);
    }

    // 今開いている詳細を閉じてから移動する
    spotMarkers.forEach(
        function (marker) {
            const popup = marker.getPopup();
            if (popup && popup.isOpen()) {
                popup.remove();
            }
        }
    );

    map.flyTo({
        center: [
            Number(spot.coord.longitude),
            Number(spot.coord.latitude)
        ],
        zoom: Math.max(map.getZoom(), 15),
        // 詳細を開くとピンの位置を合わせ直すので、移動中は余白なしで真ん中へ
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
        duration: prefersReducedMotion() ? 0 : 1200
    });

    // 移動してピンが描き直された後に開く
    map.once(
        "idle",
        function () {
            openSpotMarker(spotId);
        }
    );
}


// 聖地の詳細の「訪れる前に」（管理ページで入力されている項目。何も無ければ出さない）
// 聖地巡礼のマナーは、アプリを開いた時の注意書き（onboarding.js）で伝えるので、ここには出さない
function getVisitInfoHTML(spot) {
    const items = getVisitInfo(spot);
    if (items.length === 0) {
        return "";
    }
    return `
        <section class="popup-section popup-visit" aria-label="訪れる前に">
            <strong>訪れる前に</strong>
            <dl class="popup-visit-list">${items.map(function (item) {
                return `<div class="popup-visit-item${item.key === "caution" ? " is-caution" : ""}">
                    <dt>${escapeHTML(item.label)}</dt><dd>${escapeHTML(item.value)}</dd></div>`;
            }).join("")}</dl>
        </section>
    `;
}

// asLink：押すと作品ページを開き、その話の聖地の一覧を出す（聖地の詳細の札）
function getEpisodeBadgeHTML(spot, asLink) {
    const label =
        getSpotEpisodeLabel(spot);

    if (!label) {
        return "";
    }

    if (asLink) {
        const title = getTitleName(spot);
        const href =
            "work.html?title=" + encodeURIComponent(title) +
            "&ep=" + encodeURIComponent(getSpotEpisodeKey(spot)) +
            "#work-spots-section";
        return `<a class="popup-ep popup-ep-link" href="${escapeHTML(href)}"
            title="「${escapeHTML(title)}」の${escapeHTML(label)}の聖地を作品ページで見る">${escapeHTML(label)}</a>`;
    }

    return `<span class="popup-ep">${escapeHTML(label)}</span>`;
}


// =========================================================
// 2地点の距離（メートル）と、その表示
// =========================================================
// 2地点の距離はおすすめルートと同じ計算（course.js）
const getDistanceMeters = distanceMeters;

function formatDistance(meters) {
    if (meters < 1000) {
        return Math.max(10, Math.round(meters / 10) * 10) + "m";
    }

    return (meters / 1000).toFixed(meters < 10000 ? 1 : 0) + "km";
}


// =========================================================
// スポット詳細の「近くの聖地」
// 同じ作品の聖地を近い順に表示する（遠すぎるものは出さない）
// =========================================================
const NEARBY_MAX_COUNT = 4;
const NEARBY_MAX_METERS = 30000;

function getNearbySpots(spot) {
    if (!spot.coord) {
        return [];
    }

    const titleName = getTitleName(spot);

    return spots
        .filter(
            function (item) {
                return (
                    item.id !== spot.id &&
                    item.coord &&
                    getTitleName(item) === titleName
                );
            }
        )
        .map(
            function (item) {
                return {
                    spot: item,
                    distance: getDistanceMeters(spot.coord, item.coord)
                };
            }
        )
        .filter(
            function (item) {
                return (
                    Number.isFinite(item.distance) &&
                    item.distance <= NEARBY_MAX_METERS
                );
            }
        )
        .sort(
            function (a, b) {
                return a.distance - b.distance;
            }
        )
        .slice(0, NEARBY_MAX_COUNT);
}

function renderNearbySpots(container, spot) {
    if (!container) {
        return;
    }

    const nearby = getNearbySpots(spot);

    container.hidden = nearby.length === 0;

    if (nearby.length === 0) {
        container.innerHTML = "";
        return;
    }

    container.innerHTML = `
        <strong>近くの「${escapeHTML(getTitleName(spot))}」の聖地</strong>
        <ul class="popup-nearby-list">
            ${nearby.map(
                function (item) {
                    const collected =
                        typeof window.hasCollectedStamp === "function" &&
                        window.hasCollectedStamp(item.spot.id);

                    return `
                        <li>
                            <button type="button" class="popup-nearby-item" data-spot-id="${escapeHTML(String(item.spot.id))}">
                                ${getEpisodeBadgeHTML(item.spot)}
                                <span class="popup-nearby-name">${escapeHTML(item.spot.spot_name || "無題のスポット")}</span>
                                ${collected ? '<span class="popup-nearby-done" title="スタンプ獲得済み" aria-label="獲得済み">✓</span>' : ""}
                                <span class="popup-nearby-distance">${formatDistance(item.distance)}</span>
                            </button>
                        </li>
                    `;
                }
            ).join("")}
        </ul>
    `;

    container
        .querySelectorAll(".popup-nearby-item")
        .forEach(
            function (button) {
                button.addEventListener(
                    "click",
                    function () {
                        goToSpot(button.dataset.spotId);
                    }
                );
            }
        );
}


// =========================================================
// スタンプを押した後の「次の聖地」（stampsyori.js のお祝いの画面から使う）
// ルート案内に入っている聖地なら、ルートでその後にある、まだスタンプを押していない聖地。
// そうでなければ、同じ作品のまだの聖地のうち一番近いもの（歩いて行ける距離まで）
// =========================================================
const NEXT_SPOT_MAX_METERS = 5000;

function isSpotCollected(spotId) {
    return (
        typeof window.hasCollectedStamp === "function" &&
        window.hasCollectedStamp(spotId)
    );
}

function findSpotById(spotId) {
    return spots.find(
        function (spot) {
            return String(spot.id) === String(spotId);
        }
    );
}

function getNextPilgrimageSpot(spotId) {
    const here = findSpotById(spotId);
    if (!here || !here.coord) {
        return null;
    }

    const index =
        selectedSpots.findIndex(
            function (item) {
                return String(item.id) === String(spotId);
            }
        );

    if (index !== -1) {
        const nextInRoute =
            selectedSpots
                .slice(index + 1)
                .map(
                    function (item) {
                        return findSpotById(item.id);
                    }
                )
                .find(
                    function (spot) {
                        return spot && spot.coord && !isSpotCollected(spot.id);
                    }
                );

        if (nextInRoute) {
            return {
                spot: nextInRoute,
                distance: getDistanceMeters(here.coord, nextInRoute.coord),
                reason: "route"
            };
        }
    }

    const titleName = getTitleName(here);
    let best = null;

    spots.forEach(
        function (spot) {
            if (
                String(spot.id) === String(spotId) ||
                !spot.coord ||
                getTitleName(spot) !== titleName ||
                isSpotCollected(spot.id)
            ) {
                return;
            }

            const distance = getDistanceMeters(here.coord, spot.coord);
            if (
                Number.isFinite(distance) &&
                distance <= NEXT_SPOT_MAX_METERS &&
                (!best || distance < best.distance)
            ) {
                best = { spot: spot, distance: distance, reason: "nearby" };
            }
        }
    );

    return best;
}

window.getNextPilgrimageSpot =
    function (spotId) {
        const next = getNextPilgrimageSpot(spotId);
        if (!next) {
            return null;
        }

        return {
            id: String(next.spot.id),
            name: next.spot.spot_name || "無題のスポット",
            distanceText: formatDistance(next.distance),
            reason: next.reason,
            latitude: Number(next.spot.coord.latitude),
            longitude: Number(next.spot.coord.longitude)
        };
    };

window.goToSpot = goToSpot;


// =========================================================
// 近くの聖地の一覧（地図の「一覧」ボタンから開く、下から出るシート）
// 現在地（分からなければ地図の真ん中）から近い順に、絞り込みどおりの聖地を並べる
// =========================================================
const SPOT_LIST_MAX = 50;

function getSpotListOrigin() {
    const last = geolocate && geolocate._lastKnownPosition;
    if (last && last.coords) {
        return {
            coord: { latitude: last.coords.latitude, longitude: last.coords.longitude },
            label: "現在地から近い順"
        };
    }

    const center = map.getCenter();
    return {
        coord: { latitude: center.lat, longitude: center.lng },
        label: "地図の真ん中から近い順"
    };
}

function renderSpotList() {
    const list = document.getElementById("spot-list");
    const note = document.getElementById("spot-list-note");
    const origin = getSpotListOrigin();

    const items =
        filterSpots()
            .filter(
                function (spot) {
                    return spot.coord;
                }
            )
            .map(
                function (spot) {
                    return {
                        spot: spot,
                        distance: getDistanceMeters(origin.coord, spot.coord)
                    };
                }
            )
            .filter(
                function (item) {
                    return Number.isFinite(item.distance);
                }
            )
            .sort(
                function (a, b) {
                    return a.distance - b.distance;
                }
            )
            .slice(0, SPOT_LIST_MAX);

    note.textContent =
        origin.label +
        (items.length >= SPOT_LIST_MAX
            ? `（近い ${SPOT_LIST_MAX} か所）`
            : `（${items.length}か所）`) +
        (activeFilter.titles.length || activeFilter.keyword ? "・絞り込み中の作品だけ" : "");

    if (items.length === 0) {
        list.innerHTML = '<li class="course-empty">表示できる聖地がありません</li>';
        return;
    }

    list.innerHTML =
        items.map(
            function (item) {
                const spot = item.spot;
                const title = getTitleName(spot);
                const color = titleColorMap[title] || getTitleColor(title);
                const image = getSpotImageSrc(spot.image_url);
                const episode = getSpotEpisodeLabel(spot);

                return `
                    <li>
                        <button type="button" class="spot-list-item" data-spot-id="${escapeHTML(String(spot.id))}">
                            <span class="spot-list-thumb" style="background:${escapeHTML(color)};" aria-hidden="true">
                                <svg class="spot-list-pin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-7.2 7-12.5A7 7 0 0 0 5 9.5C5 14.8 12 22 12 22z"/><circle cx="12" cy="9.5" r="2.5"/></svg>
                                ${image ? `<img src="${escapeHTML(image)}" alt="" loading="lazy" onerror="this.remove()">` : ""}
                            </span>
                            <span class="spot-list-body">
                                <span class="spot-list-name">${escapeHTML(spot.spot_name || "無題のスポット")}</span>
                                <span class="spot-list-meta">
                                    <span class="spot-list-title"><span class="spot-list-dot" style="background:${escapeHTML(color)};" aria-hidden="true"></span>${escapeHTML(title)}</span>
                                    ${episode ? `<span class="popup-ep">${escapeHTML(episode)}</span>` : ""}
                                </span>
                            </span>
                            <span class="spot-list-side">
                                <span class="spot-list-distance">${formatDistance(item.distance)}</span>
                                ${isSpotCollected(spot.id) ? '<span class="spot-list-done" aria-label="スタンプ獲得済み">✓ 獲得済み</span>' : ""}
                            </span>
                        </button>
                    </li>
                `;
            }
        ).join("");
}

window.openSpotList =
    function () {
        if (document.getElementById("side-menu").classList.contains("open")) {
            window.toggleMenu();
        }

        renderSpotList();

        const sheet = document.getElementById("spot-list-modal");
        sheet.style.display = "block";
        sheet.scrollTop = 0;
        sheet.querySelector(".filter-header button").focus();
    };

window.closeSpotList =
    function () {
        closeSheet(
            document.getElementById("spot-list-modal")
        );
    };

document
    .getElementById("spot-list")
    .addEventListener(
        "click",
        function (event) {
            const item = event.target.closest(".spot-list-item");
            if (!item) {
                return;
            }

            document.getElementById("spot-list-modal").style.display = "none";
            goToSpot(item.dataset.spotId);
        }
    );


// =========================================================
// お気に入り（ハート）
// ログインしている人だけ使える。DB（favorite）に保存する
// =========================================================
const HEART_ICON =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';

const SHARE_ICON =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/></svg>';

const favoriteIds = new Set();

function syncFavoriteButtons(root) {
    (root || document)
        .querySelectorAll(".popup-fav")
        .forEach(
            function (button) {
                button.setAttribute(
                    "aria-pressed",
                    String(favoriteIds.has(button.dataset.spotId))
                );
            }
        );
}

// ログインしていればお気に入りを読み込む（失敗しても地図はそのまま使える）
async function loadFavoriteIds() {
    try {
        const favorites = await loadFavorites();
        (favorites || []).forEach(
            function (item) {
                favoriteIds.add(item.spotId);
            }
        );
        syncFavoriteButtons();
    } catch (error) {
        console.warn("お気に入りを読み込めませんでした:", error);
    }
}

// お気に入りにした時、ハートがポンとはじけて、小さなハートが散る（style.css）
function burstHeart(button) {
    if (prefersReducedMotion()) {
        return;
    }

    button.classList.remove("is-burst");
    void button.offsetWidth;
    button.classList.add("is-burst");

    for (let i = 0; i < 6; i++) {
        const heart = document.createElement("span");
        heart.className = "heart-particle";
        heart.setAttribute("aria-hidden", "true");
        heart.textContent = "♥";
        heart.style.setProperty("--heart-angle", (i * 60 - 150) + "deg");
        button.appendChild(heart);
    }

    setTimeout(
        function () {
            button.classList.remove("is-burst");
            button.querySelectorAll(".heart-particle").forEach(function (heart) {
                heart.remove();
            });
        },
        700
    );
}

// ログインが必要な機能を押された時：「ログインする」ボタン付きで知らせ、
// ログインしたら back（地図のアドレス）へ戻ってくる（login.js の next）
function showLoginPrompt(message, back) {
    window.showToast(message, "", {
        label: "ログインする",
        href: "login.html?next=" + encodeURIComponent(back)
    });
}

async function toggleFavorite(button) {
    const spotId = button.dataset.spotId;

    if (!(await getCurrentUser())) {
        showLoginPrompt(
            "お気に入りはログインすると使えます",
            "map.html?spot=" + encodeURIComponent(spotId)
        );
        return;
    }

    const on = !favoriteIds.has(spotId);

    // 先に見た目を変えて、保存できなかったら戻す
    if (on) {
        favoriteIds.add(spotId);
    } else {
        favoriteIds.delete(spotId);
    }
    syncFavoriteButtons();
    button.disabled = true;

    if (on) {
        burstHeart(button);
    }

    try {
        await setFavorite(spotId, on);
        window.showToast(
            on
                ? "お気に入りに追加しました"
                : "お気に入りから外しました"
        );
    } catch (error) {
        console.error("お気に入りを保存できませんでした:", error);

        if (on) {
            favoriteIds.delete(spotId);
        } else {
            favoriteIds.add(spotId);
        }
        syncFavoriteButtons();

        window.showToast(
            "お気に入りを保存できませんでした",
            "error"
        );
    } finally {
        button.disabled = false;
    }
}


// =========================================================
// 共有
// スマホでは共有メニュー（LINE など）を開き、使えない時はリンクをコピーする。
// リンクを開くと、地図でその聖地の詳細が開く（map.html?spot=ID）
// =========================================================
function getSpotShareURL(spotId) {
    const url = new URL("map.html", location.href);
    url.searchParams.set("spot", spotId);
    return url.href;
}

async function shareSpot(spotId) {
    const spot =
        spots.find(
            function (item) {
                return String(item.id) === String(spotId);
            }
        );

    if (!spot) {
        return;
    }

    const url = getSpotShareURL(spot.id);
    const text =
        `「${getTitleName(spot)}」の聖地「${spot.spot_name || "無題のスポット"}」`;

    if (navigator.share) {
        try {
            await navigator.share({
                title: spot.spot_name || "聖地巡礼NAVI",
                text: text,
                url: url
            });
            return;
        } catch (error) {
            // 共有メニューを閉じただけの時は何もしない
            if (error && error.name === "AbortError") {
                return;
            }
        }
    }

    try {
        await navigator.clipboard.writeText(text + "\n" + url);
        window.showToast("リンクをコピーしました");
    } catch (error) {
        window.prompt("このリンクをコピーしてください", url);
    }
}

// 詳細の中のハート・共有ボタン（詳細は何度も作り直されるので、まとめて受け取る）
document.addEventListener(
    "click",
    function (event) {
        const favoriteButton = event.target.closest(".popup-fav");
        if (favoriteButton) {
            toggleFavorite(favoriteButton);
            return;
        }

        const shareButton = event.target.closest(".popup-share");
        if (shareButton) {
            shareSpot(shareButton.dataset.spotId);
        }
    }
);


// =========================================================
// ピンを押した時のカメラ
// ピンを中心にして、地図をゆっくり1周させる（3D表示なら斜めから見下ろす）。
// 地図を触ったり詳細を閉じたりしたら止める。
// 「視差効果を減らす」設定の端末では回さない
// =========================================================
const ORBIT_DEGREES_PER_SECOND = 8;

let orbitFrame = null;
let orbitToken = 0;

function prefersReducedMotion() {
    return window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    ).matches;
}

function stopOrbit() {
    orbitToken++;

    if (orbitFrame) {
        cancelAnimationFrame(orbitFrame);
        orbitFrame = null;
    }

    setOrbiting(false);
}

// 回転中かどうか（smoothMarker で使う）
let isOrbiting = false;

function setOrbiting(orbiting) {
    isOrbiting = orbiting;
}

// Mapbox はピンの位置を毎回整数の画素に丸めるので、ゆっくり回すと
// 他のピンが1pxずつカクカク動いて震えて見える。
// 回転中だけは丸める前の位置で描いて、なめらかに動かす。
// （Mapbox の内部の仕組みを使うので、無い版では何もしない＝今までどおり）
function smoothMarker(marker) {
    const updateDOM = marker._updateDOM;

    if (typeof updateDOM !== "function" || typeof marker._lngLat === "undefined") {
        return;
    }

    marker._updateDOM = function () {
        if (isOrbiting && this._map && this._lngLat) {
            this._pos = this._map.project(this._lngLat, this._altitude);
        }

        return updateDOM.apply(this, arguments);
    };
}

// 詳細に隠れないよう、ピンを見えている部分の真ん中に置く
// スマホ：詳細が画面下半分を覆うので上寄り／広い画面：詳細が左に出るので右寄り
const SPOT_PANEL_SPACE = 440 + 16 * 2; // 左の詳細パネルの幅＋余白（style.css と合わせる）

function getSpotPadding() {
    const isMobile =
        window.matchMedia(
            "(max-width: 600px)"
        ).matches;

    const container = map.getContainer();

    const padding = {
        top: 0,
        right: 0,
        bottom: isMobile ? Math.round(container.clientHeight * 0.5) : 0,
        left: isMobile ? 0 : Math.min(SPOT_PANEL_SPACE, Math.round(container.clientWidth * 0.5))
    };

    // 地図の中心が 327.5px のような半端な位置だと、回転中にピンが
    // 1px ずつ左右に行ったり来たりして震えて見える（Mapbox がピンの位置を整数に丸めるため）。
    // 中心がちょうど整数の位置になるよう 1px だけ調整する
    if ((container.clientWidth - padding.left - padding.right) % 2 === 1) {
        padding.right += 1;
    }
    if ((container.clientHeight - padding.top - padding.bottom) % 2 === 1) {
        padding.bottom += 1;
    }

    return padding;
}

function focusSpotCamera(longitude, latitude) {
    stopOrbit();

    const token = orbitToken;
    const reduced = prefersReducedMotion();

    // ズームは変えない（変えるとピンが描き直されて詳細が閉じてしまうため）
    map.easeTo({
        center: [
            longitude,
            latitude
        ],
        pitch: is3D ? 60 : 0,
        padding: getSpotPadding(),
        duration: reduced ? 0 : 900
    });

    if (reduced) {
        return;
    }

    map.once(
        "moveend",
        function () {
            if (token !== orbitToken) {
                return;
            }

            const startBearing = map.getBearing();
            let turned = 0;
            let last = performance.now();

            function step(now) {
                if (token !== orbitToken) {
                    return;
                }

                turned += (now - last) / 1000 * ORBIT_DEGREES_PER_SECOND;
                last = now;

                // 1周したら元の向きで止める
                if (turned >= 360) {
                    map.setBearing(startBearing);
                    orbitFrame = null;
                    setOrbiting(false);
                    return;
                }

                map.setBearing(startBearing + turned);
                orbitFrame = requestAnimationFrame(step);
            }

            setOrbiting(true);
            orbitFrame = requestAnimationFrame(step);
        }
    );
}

// 地図を触ったら回転を止める
["mousedown", "touchstart", "wheel"].forEach(
    function (type) {
        map.on(type, stopOrbit);
    }
);

map.on(
    "movestart",
    function (event) {
        if (event.originalEvent) {
            stopOrbit();
        }
    }
);

geolocate.on("trackuserlocationstart", stopOrbit);


// =========================================================
// ルート案内の聖地に近づいたら知らせる（地図を開いている間だけ）
// 同じ聖地では1回だけ。ルートから外した聖地は、また入れたら知らせる
// =========================================================
const NEAR_ROUTE_SPOT_METERS = 150;
const notifiedNearSpotIds = new Set();

// ルートの聖地に「着いた」とする距離（スタンプが取れる距離と同じ）と、着いた聖地
const ARRIVED_ROUTE_SPOT_METERS = 50;
const routeReachedIds = new Set();

// ルートの聖地に着いた：3Dキャラクターを跳ねさせ（walker.js）、そこまでの区間を塗る
function markRouteSpotReached(spotId) {
    const id = String(spotId);
    if (routeReachedIds.has(id)) {
        return;
    }
    routeReachedIds.add(id);
    window.dispatchEvent(new CustomEvent("seiti:spot-arrived", { detail: { spotId: id } }));
    updateRouteProgress(true);
}

// スタンプを取った聖地も、着いたことにする（stampsyori.js が知らせる）
window.addEventListener("seiti:stamp-collected", function (event) {
    const id = event.detail && event.detail.spotId;
    if (id && selectedSpots.some(function (spot) { return String(spot.id) === id; })) {
        routeReachedIds.add(id);
        updateRouteProgress(true);
    }

    // ランキングの自分の数もすぐ更新する（スタンプ帳などを開くのを待たない）
    import("./ranking-db.js?v=5aa706e4")
        .then(function (ranking) {
            return ranking.syncMyRankingWithSpots(spots);
        })
        .catch(function (error) {
            console.warn("ランキングを更新できませんでした:", error);
        });
});

// ルート案内をたたんだ時の1行（「次：宇治橋・あと約350m」）。
// 次は、ルートの順でまだスタンプを押していない聖地。距離は現在地が分かる時だけ
function updateRouteNext() {
    const label = document.getElementById("route-next");
    if (!label) {
        return;
    }

    const next = selectedSpots.find(
        function (spot) {
            return !isSpotCollected(spot.id);
        }
    );

    if (!next) {
        label.textContent = selectedSpots.length > 0 ? "全部回りました" : "";
        return;
    }

    const last = geolocate && geolocate._lastKnownPosition;
    const meters =
        last && last.coords
            ? getDistanceMeters(
                { latitude: last.coords.latitude, longitude: last.coords.longitude },
                next
            )
            : NaN;

    label.textContent =
        "次：" + next.name +
        (Number.isFinite(meters) ? "・あと約" + formatDistance(meters) : "");
}

window.updateRouteNext = updateRouteNext;

geolocate.on(
    "geolocate",
    function (event) {
        const here = {
            latitude: event.coords.latitude,
            longitude: event.coords.longitude
        };

        updateRouteNext();

        // ルートの聖地に着いたら（50m 以内）、キャラクターが跳ねて、そこまでの区間を塗る
        selectedSpots.forEach(function (spot) {
            if (getDistanceMeters(here, spot) <= ARRIVED_ROUTE_SPOT_METERS) {
                markRouteSpotReached(spot.id);
            }
        });

        // ルートから外した聖地は、また知らせられるようにする
        const routeIds = new Set(
            selectedSpots.map(function (spot) {
                return String(spot.id);
            })
        );
        notifiedNearSpotIds.forEach(function (id) {
            if (!routeIds.has(id)) {
                notifiedNearSpotIds.delete(id);
            }
        });

        // ルートの順に、まだ知らせていない近くの聖地を探す
        const near = selectedSpots.find(function (spot) {
            return !notifiedNearSpotIds.has(String(spot.id)) &&
                getDistanceMeters(here, spot) <= NEAR_ROUTE_SPOT_METERS;
        });
        if (!near) {
            return;
        }

        notifiedNearSpotIds.add(String(near.id));
        const meters = Math.round(getDistanceMeters(here, near) / 10) * 10;
        window.showToast(
            `もうすぐ「${near.name}」です（あと約${Math.max(10, meters)}m）`,
            "",
            {
                label: "詳細を見る",
                onClick: function () {
                    goToSpot(near.id);
                }
            }
        );

        if (!prefersReducedMotion() && typeof navigator.vibrate === "function") {
            try {
                navigator.vibrate([60, 40, 60]);
            } catch (error) {
                // 震わせられない端末では何もしない
            }
        }
    }
);


// =========================================================
// ポップアップの「ルートに追加」ボタン
// ルートに入っている間は「追加済み」にして押せなくする
// =========================================================
const ROUTE_ADD_ICON =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

const ROUTE_ADDED_ICON =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17L4 12"/></svg>';

function getRouteButtonHTML(isInRoute) {
    return isInRoute
        ? ROUTE_ADDED_ICON + "追加済み"
        : ROUTE_ADD_ICON + "ルートに追加";
}

function setRouteButtonState(button, isInRoute) {
    button.disabled = isInRoute;
    button.innerHTML = getRouteButtonHTML(isInRoute);
}

// 画面にある「ルートに追加」ボタンを、今のルートに合わせる
function syncRouteButtons(root) {
    (root || document)
        .querySelectorAll(
            '[id^="route-btn-"]'
        )
        .forEach(
            function (button) {
                const spotId =
                    button.id.slice(
                        "route-btn-".length
                    );

                setRouteButtonState(
                    button,
                    selectedSpots.some(
                        function (item) {
                            return String(item.id) === spotId;
                        }
                    )
                );
            }
        );
}


// =========================================================
// スポット詳細のポップアップ
// スマホでは画面下からせり上がるパネルとして表示する（見た目は style.css）。
// パネルにピンが隠れないよう、開いた時にピンを画面の上寄りへ動かす
// =========================================================
// 詳細を開いているピンに印を付ける。
// Mapbox は霧（遠くをかすませる効果）の濃さに合わせてピンと詳細を半透明にするが、
// 画面に固定した詳細パネルや選んだピンまで薄くなって読みにくくなるため、
// この印が付いたピンは style.css で不透明のままにする
function setSelectedMarker(spotId, selected) {
    document
        .querySelectorAll(
            `.mapboxgl-marker[data-spot-id="${CSS.escape(String(spotId))}"]`
        )
        .forEach(
            function (element) {
                element.classList.toggle("is-selected", selected);
            }
        );

    // 詳細を開いている間は、ほかのピンを少し薄くして、見ているピンを目立たせる（style.css）
    map.getContainer().classList.toggle(
        "has-selected",
        Boolean(document.querySelector(".mapboxgl-marker.is-selected"))
    );

    // まとめたピンの中の聖地なら、まとめたピンを「詳細を開いているピン」として目立たせる（まとめはくずさない）
    markSelectedOverlapPins();

    // 3D表示の立体のピンも、同じように強調し直す（pin-3d-layer.js）
    if (pin3DLayer) {
        pin3DLayer.render();
        map.triggerRepaint();
    }
}

// buildHTML：詳細の中身を作る関数。全部のピンの詳細を先に作ると、
// 登録した画像を全部読み込んでしまって重いので、初めて開いた時に作る
function createSpotPopup(buildHTML, data, longitude, latitude) {
    let built = false;
    const popup =
        new mapboxgl.Popup({
            offset: 25
        }).setHTML(
            '<div class="popup-card"></div>'
        );

    popup.on(
        "open",
        function () {
            if (!built) {
                built = true;
                popup.setHTML(
                    buildHTML()
                );
            }

            // 閉じている間にルートやお気に入りが変わっていることがあるので合わせ直す
            syncRouteButtons(
                popup.getElement()
            );
            syncFavoriteButtons(
                popup.getElement()
            );

            // スマホでは、なぞって閉じる・全画面に広げる
            enableSheetDrag(popup);

            // 写真が2枚以上あれば、横にすべらせて見るギャラリーにする
            setupPhotoGallery(popup.getElement().querySelector(".popup-image"));

            // 近くの聖地は開いた時に作る（スタンプの✓も最新にするため）
            renderNearbySpots(
                popup.getElement().querySelector(".popup-nearby"),
                data
            );

            renderSpotCourses(
                popup.getElement().querySelector(".popup-courses"),
                data.id
            );

            setSelectedMarker(data.id, true);

            focusSpotCamera(
                longitude,
                latitude
            );
        }
    );

    popup.on(
        "close",
        function () {
            stopOrbit();
            setSelectedMarker(data.id, false);

            // 開いている詳細が無くなったら、地図の中心を元に戻す
            // （「近くの聖地」で別の聖地へ移動中の時は、その移動を止めてしまうので戻さない）
            setTimeout(
                function () {
                    if (
                        !document.querySelector(".mapboxgl-popup .popup-card") &&
                        !map.isMoving()
                    ) {
                        map.easeTo({
                            padding: { top: 0, right: 0, bottom: 0, left: 0 },
                            duration: prefersReducedMotion() ? 0 : 300
                        });
                    }
                },
                0
            );
        }
    );

    return popup;
}


// =========================================================
// ズームアウトした時のまとめピン
// 画面上で近いピン同士（CLUSTER_RADIUS_PX 以内）を1つにまとめ、
// 作品の色の輪（作品ごとの割合）と件数で表す。押すと、まとめた聖地が見える所まで拡大する
// =========================================================
const CLUSTER_RADIUS_PX = 48;

function getSpotLngLat(spot) {
    const longitude = Number(spot.coord?.longitude);
    const latitude = Number(spot.coord?.latitude);

    return Number.isFinite(longitude) && Number.isFinite(latitude)
        ? [longitude, latitude]
        : null;
}

// 画面上の位置で近いものからまとめる（件数が少ないので、全部の組み合わせを調べる）
function clusterSpots(list) {
    const clusters = [];

    list.forEach(
        function (spot) {
            const lngLat = getSpotLngLat(spot);
            if (!lngLat) {
                return;
            }

            const point = map.project(lngLat);
            const near = clusters.find(
                function (cluster) {
                    return Math.hypot(cluster.x - point.x, cluster.y - point.y) <= CLUSTER_RADIUS_PX;
                }
            );

            if (near) {
                near.spots.push(spot);
                // まとめた中心は、入っている聖地の平均の位置
                near.x += (point.x - near.x) / near.spots.length;
                near.y += (point.y - near.y) / near.spots.length;
            } else {
                clusters.push({ x: point.x, y: point.y, spots: [spot] });
            }
        }
    );

    return clusters.map(
        function (cluster) {
            return cluster.spots;
        }
    );
}

// まとめた聖地の真ん中（緯度・経度の平均）
function getGroupCenter(group) {
    let longitude = 0;
    let latitude = 0;

    group.forEach(
        function (spot) {
            const lngLat = getSpotLngLat(spot);
            longitude += lngLat[0];
            latitude += lngLat[1];
        }
    );

    return [longitude / group.length, latitude / group.length];
}

// 作品の色の輪（作品ごとの件数の割合で区切る）
function getClusterRing(group) {
    const counts = {};
    group.forEach(
        function (spot) {
            const title = getTitleName(spot);
            counts[title] = (counts[title] || 0) + 1;
        }
    );

    const titles = Object.keys(counts).sort(
        function (a, b) {
            return counts[b] - counts[a];
        }
    );

    let start = 0;
    const stops = titles.map(
        function (title) {
            const end = start + counts[title] / group.length * 360;
            const color = titleColorMap[title] || getTitleColor(title);
            const stop = `${color} ${start}deg ${end}deg`;
            start = end;
            return stop;
        }
    );

    return { gradient: `conic-gradient(${stops.join(", ")})`, titles: titles };
}

// まとめた聖地が全部見える所まで拡大する（個別のピンが出るズーム11以上にする）
function zoomToGroup(group) {
    const bounds = new mapboxgl.LngLatBounds();
    group.forEach(
        function (spot) {
            bounds.extend(getSpotLngLat(spot));
        }
    );

    const camera = map.cameraForBounds(bounds, { padding: getOverviewPadding(), maxZoom: 15 });
    map.easeTo({
        center: camera ? camera.center : bounds.getCenter(),
        zoom: Math.max(11, camera ? camera.zoom : 11),
        duration: prefersReducedMotion() ? 0 : 700
    });
}

// 押した時・Enter／Space で同じ動きをさせる
function onActivate(element, handler) {
    element.addEventListener("click", handler);
    element.addEventListener(
        "keydown",
        function (event) {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handler();
            }
        }
    );
}

// 2か所以上：作品の色の輪と件数
function createClusterMarker(group) {
    const ring = getClusterRing(group);

    const element = document.createElement("div");
    element.className = "spot-cluster";
    element.setAttribute("role", "button");
    element.tabIndex = 0;

    // 件数が多いほど少し大きく（32〜52px）
    const size = Math.round(32 + Math.min(20, Math.log2(group.length) * 5));
    element.style.width = size + "px";
    element.style.height = size + "px";
    element.style.background = ring.gradient;

    const count = document.createElement("span");
    count.className = "spot-cluster-count";
    count.textContent = group.length;
    element.appendChild(count);

    const label =
        ring.titles.slice(0, 3).join("・") +
        (ring.titles.length > 3 ? " ほか" : "") +
        `の聖地 ${group.length}か所（押すと拡大）`;
    element.setAttribute("aria-label", label);
    element.title = label;

    onActivate(
        element,
        function () {
            zoomToGroup(group);
        }
    );

    return new mapboxgl.Marker(element)
        .setLngLat(getGroupCenter(group))
        .addTo(map);
}

// 1か所だけ：作品の色の小さな点（押すと拡大して詳細を開く）
function createSingleDotMarker(spot) {
    const lngLat = getSpotLngLat(spot);
    if (!lngLat) {
        return null;
    }

    const title = getTitleName(spot);

    const element = document.createElement("div");
    element.className = "spot-dot";
    element.setAttribute("role", "button");
    element.tabIndex = 0;
    element.style.background = titleColorMap[title] || getTitleColor(title);

    const label = `${spot.spot_name || "無題のスポット"}（${title}）`;
    element.setAttribute("aria-label", label + "（押すと拡大）");
    element.title = label;

    onActivate(
        element,
        function () {
            goToSpot(spot.id);
        }
    );

    return new mapboxgl.Marker(element)
        .setLngLat(lngLat)
        .addTo(map);
}


// =========================================================
// マーカー描画
// =========================================================
// ピンの出し方（ズームによって変わる）と、最後に描いた一覧
// ズームしても出し方も一覧も同じなら、描き直さない（開いている詳細が閉じないように）
function getMarkerMode() {
    const zoom = map.getZoom();
    if (zoom <= 7) return "group3";
    if (zoom <= 10) return "group4";
    return "spots";
}

let drawnMarkerMode = null;
let drawnMarkerList = null;

// 作品名の1文字目（「【推しの子】」なら「推」。近くの聖地の一覧で、写真が無い時に使う）
function getTitleInitial(title) {
    const name = String(title || "").replace(/^[【「『（(\[〔\s]+/, "");
    return Array.from(name)[0] || "";
}

// 一度出したピン（初めて出す時だけ、上から落ちてくる動きを付ける。ズームや絞り込みで描き直しても繰り返さない）
const droppedPinIds = new Set();

function drawMarkers(list) {
    drawnMarkerMode = getMarkerMode();
    drawnMarkerList = list;

    // 初めて出すピンを、少しずつずらして落とす
    let dropCount = 0;

    spotMarkers.forEach(
        function (spotMarker) {
            spotMarker.remove();
        }
    );

    spotMarkers = [];

    // 重なったピンのまとめも作り直す
    clearOverlapGroups();

    const zoom =
        map.getZoom();


    // =====================================================
    // ズーム10以下はスポットをまとめて表示
    // =====================================================
    if (zoom <= 10) {
        clusterSpots(list).forEach(
            function (group) {
                const marker =
                    group.length === 1
                        ? createSingleDotMarker(group[0])
                        : createClusterMarker(group);

                if (marker) {
                    spotMarkers.push(marker);
                }
            }
        );

        // まとめて表示している間は、立体のピンは出さない
        if (pin3DLayer) {
            pin3DLayer.setMarkers(spotMarkers);
        }

        return;
    }


    // =====================================================
    // ズーム11以上は個別スポットを表示
    // =====================================================
    list.forEach(
        function (data) {
            const longitude =
                Number(
                    data.coord
                        ?.longitude
                );

            const latitude =
                Number(
                    data.coord
                        ?.latitude
                );

            if (
                !Number.isFinite(
                    longitude
                ) ||
                !Number.isFinite(
                    latitude
                )
            ) {
                return;
            }

            const titleName =
                getTitleName(data);

            const spotName =
                data.spot_name ||
                "無題のスポット";

            // 画像が無いスポットは image_url が "no_image"（古いデータは "not_image"）
            const imageSrc =
                getSpotImageSrc(data.image_url);

            const titleColor =
                titleColorMap[
                    titleName
                ] ||
                "#0b3c5d";

            // 公式サイトのURL（http/httpsの時だけボタンを表示する）
            const titleURL =
                /^https?:\/\//i.test(
                    data.title_url || ""
                )
                    ? data.title_url
                    : "";

            const homeButtonHTML =
                titleURL
                    ? `
                        <a
                            href="${escapeHTML(titleURL)}"
                            target="_blank"
                            rel="noopener noreferrer"
                            class="popup-home"
                            aria-label="作品の公式サイトを開く"
                            title="作品の公式サイト"
                        >
                            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
                        </a>
                    `
                    : "";


            // 詳細の中身は、初めて開いた時に作る（画像も開くまで読み込まない。createSpotPopup）
            const buildPopupHTML = function () {
                // =============================================
                // stampsyori.jsからスタンプ取得ボタンを受け取る
                // =============================================
                const stampHTML =
                    typeof window
                        .getStampPopupHTML ===
                    "function"

                        ? window
                            .getStampPopupHTML(
                                data
                            )

                        : "";


                // =============================================
                // ポップアップ
                // =============================================
                // ルートに追加済みなら、描き直した後も「追加済み」のままにする
                const isInRoute =
                    selectedSpots.some(
                        function (item) {
                            return item.id === data.id;
                        }
                    );
                return `
                    <div class="popup-card">

                        <div class="popup-meta">
                            <a
                                class="popup-title"
                                style="background:${titleColor};"
                                href="work.html?title=${encodeURIComponent(titleName)}"
                                title="「${escapeHTML(titleName)}」の作品ページを開く"
                            >
                                ${escapeHTML(titleName)}
                            </a>
                            ${getEpisodeBadgeHTML(data, true)}
                            <div class="popup-actions">
                                <button
                                    type="button"
                                    class="popup-icon-btn popup-fav"
                                    data-spot-id="${escapeHTML(String(data.id))}"
                                    aria-pressed="${favoriteIds.has(String(data.id))}"
                                    aria-label="お気に入り"
                                    title="お気に入り"
                                >
                                    ${HEART_ICON}
                                </button>
                                <button
                                    type="button"
                                    class="popup-icon-btn popup-share"
                                    data-spot-id="${escapeHTML(String(data.id))}"
                                    aria-label="この聖地を共有"
                                    title="共有"
                                >
                                    ${SHARE_ICON}
                                </button>
                            </div>
                        </div>

                        <h2 class="popup-spot">
                            ${escapeHTML(spotName)}
                        </h2>

                        <div class="popup-section">
                            <strong>
                                登場シーン
                            </strong>

                            <p>
                                ${escapeHTML(
                                    data.scene ||
                                    data.spot_info ||
                                    "情報がありません"
                                )}
                            </p>
                        </div>

                        ${imageSrc
                            ? `<div class="popup-image">
                                <img
                                    src="${escapeHTML(imageSrc)}"
                                    alt="スポット画像"
                                    onerror="this.parentNode.classList.add('no-image')"
                                >
                            </div>`
                            : '<div class="popup-image no-image"></div>'}

                        <!-- 訪れる前に（入れる時間・定休日・料金・アクセス・注意。入力がある時だけ） -->
                        ${getVisitInfoHTML(data)}

                        <!-- この作品のおすすめルート（開いた時に作る） -->
                        <div class="popup-section popup-courses" data-spot-id="${escapeHTML(String(data.id))}" hidden></div>

                        <!-- 近くの聖地（開いた時に作る） -->
                        <div class="popup-section popup-nearby" hidden></div>

                        <!-- よく使うボタン（スタンプ・ルートに追加）は、下までスクロールしなくても押せるよう、
                             詳細の一番下に固定する（style.css の .popup-action-bar） -->
                        <div class="popup-action-bar">

                            <!-- スタンプ取得ボタン -->
                            ${stampHTML}

                            <div class="popup-buttons">

                                ${homeButtonHTML}

                                <button
                                    type="button"
                                    id="route-btn-${data.id}"
                                    onclick="addSpotToRouteById('${data.id}')"
                                    ${isInRoute ? "disabled" : ""}
                                >
                                    ${getRouteButtonHTML(isInRoute)}
                                </button>

                            </div>

                        </div>

                    </div>
                `;
            };


            const spotMarker =
                new mapboxgl.Marker({
                    color:
                        titleColor
                })
                    .setLngLat([
                        longitude,
                        latitude
                    ])
                    .setPopup(
                        createSpotPopup(
                            buildPopupHTML,
                            data,
                            longitude,
                            latitude
                        )
                    )
                    .addTo(map);


            // 回転中に震えないようにする
            smoothMarker(spotMarker);

            // stampsyori.jsがマーカーを判別するために必要
            spotMarker
                .getElement()
                .dataset
                .spotId =
                    String(data.id);

            // 立体のピンの色（作品の色）
            spotMarker
                .getElement()
                .dataset
                .pinColor =
                    titleColor;

            // 読み上げでは、どの作品の聖地か分かるようにする
            spotMarker
                .getElement()
                .setAttribute(
                    "aria-label",
                    titleName + "の聖地"
                );

            if (!droppedPinIds.has(String(data.id))) {
                droppedPinIds.add(String(data.id));
                const element = spotMarker.getElement();
                element.classList.add("pin-drop");
                element.style.setProperty(
                    "--pin-delay",
                    Math.min(dropCount * 18, 600) + "ms"
                );
                dropCount++;
                element.addEventListener(
                    "animationend",
                    function () {
                        element.classList.remove("pin-drop");
                    },
                    { once: true }
                );
            }


            if (
                typeof window
                    .hasCollectedStamp ===
                    "function" &&
                window.hasCollectedStamp(
                    data.id
                )
            ) {
                spotMarker
                    .getElement()
                    .classList
                    .add(
                        "stamp-completed-marker"
                    );
            }


            spotMarkers.push(
                spotMarker
            );
        }
    );

    showRouteOrderOnMarkers();

    // 画面の上で重なったピンを1つにまとめる（3D表示の立体のピンにも、ここで今のピンを渡す）
    updateOverlapGroups(true);
}

// ルート案内に入れた聖地のピンに、回る順番の番号を出す（入れかえ・削除のたびに付け直す）
function showRouteOrderOnMarkers() {
    document.querySelectorAll(".route-order-badge").forEach(function (badge) {
        badge.remove();
    });

    const orderById = new Map();
    selectedSpots.forEach(function (spot, index) {
        if (!orderById.has(String(spot.id))) orderById.set(String(spot.id), index + 1);
    });

    spotMarkers.forEach(function (marker) {
        const element = marker.getElement();
        const order = orderById.get(element.dataset.spotId);
        if (!order) return;

        const badge = document.createElement("span");
        badge.className = "route-order-badge";
        badge.textContent = String(order);
        badge.setAttribute("aria-hidden", "true");
        element.appendChild(badge);
    });
}


// =========================================================
// 地図の上ですぐ近く（OVERLAP_METERS 以内）にあって、ピンが重なってしまう聖地を、1つのピンにまとめる
// ・ズームしても、まとめ方は変わらない（地図の上の距離で決める）
// ・作品の色で縦に塗り分ける（4作品までは全部の色。5作品以上は、聖地の多い3作品＋その他の灰色）
// ・右上に、まとめた聖地の数を出す。押すと「この場所の聖地」の一覧から選ぶ
// ・中の聖地の詳細を開いている間は、まとめたピンを目立たせる（まとめはくずさない）
// 1か所ずつのピンは消さずに隠すだけにする（開いている詳細やスタンプ・ルートの印がそのまま使えるように）
// =========================================================
const OVERLAP_METERS = 50;
const OVERLAP_MAX_COLORS = 4;
const OVERLAP_OTHER_COLOR = "#78909C";
const PIN_PATH =
    "M27,13.5 C27,19.07 20.25,27 14.75,34.5 C14.02,35.5 12.98,35.5 12.25,34.5 " +
    "C6.75,27 0,19.22 0,13.5 C0,6.04 6.04,0 13.5,0 C20.96,0 27,6.04 27,13.5 Z";

let overlapMarkers = [];
let overlapSignature = "";
let overlapGradientId = 0;

function clearOverlapGroups() {
    overlapMarkers.forEach(function (marker) {
        marker.remove();
    });
    overlapMarkers = [];
    overlapSignature = "";
}

// まとめたピンの色（作品の色。多い順。5作品以上は多い3作品＋灰色）
function getOverlapColors(group) {
    const counts = new Map();
    group.forEach(function (spot) {
        const title = getTitleName(spot);
        counts.set(title, (counts.get(title) || 0) + 1);
    });
    const titles = Array.from(counts.keys()).sort(function (a, b) {
        return counts.get(b) - counts.get(a) || a.localeCompare(b, "ja");
    });
    const colors = titles.map(function (title) {
        return titleColorMap[title] || getTitleColor(title);
    });
    return {
        titles: titles,
        colors: colors.length > OVERLAP_MAX_COLORS
            ? colors.slice(0, OVERLAP_MAX_COLORS - 1).concat(OVERLAP_OTHER_COLOR)
            : colors
    };
}

function createOverlapMarker(group, lngLat) {
    const { titles, colors } = getOverlapColors(group);
    const gradient = "overlap-pin-" + (++overlapGradientId);
    const width = 100 / colors.length;
    const stops = colors.map(function (color, index) {
        return `<stop offset="${index * width}%" stop-color="${color}"/>` +
            `<stop offset="${(index + 1) * width}%" stop-color="${color}"/>`;
    }).join("");

    const element = document.createElement("div");
    element.className = "overlap-pin";
    element.setAttribute("role", "button");
    element.tabIndex = 0;
    element.innerHTML =
        `<svg viewBox="0 0 27 41" width="27" height="41" aria-hidden="true">` +
        `<defs><linearGradient id="${gradient}" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient></defs>` +
        `<ellipse cx="13.5" cy="37" rx="7" ry="2.5" fill="rgba(0,0,0,.2)"/>` +
        `<path d="${PIN_PATH}" fill="url(#${gradient})" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>` +
        `<circle cx="13.5" cy="13.5" r="5.5" fill="#fff"/></svg>` +
        `<span class="overlap-pin-count">${group.length}</span>`;

    const ids = group.map(function (spot) { return String(spot.id); }).sort();
    element.dataset.groupKey = "group:" + ids.join(",");
    element.dataset.pinColors = colors.join(",");
    // 立体のピンは、1色だけ（同じ作品の聖地だけのまとめ）の時はこの色で塗る（無いと紺色になってしまう）
    element.dataset.pinColor = colors[0];

    const label =
        titles.slice(0, 3).join("・") + (titles.length > 3 ? " ほか" : "") +
        `の聖地 ${group.length}か所（同じ場所にあります。押すと一覧から選べます）`;
    element.setAttribute("aria-label", label);
    element.title = label;

    onActivate(element, function () {
        openOverlapGroup(group, lngLat);
    });

    return new mapboxgl.Marker({ element: element, anchor: "bottom" })
        .setLngLat(lngLat)
        .addTo(map);
}

// 詳細を開いている聖地が入っている、まとめたピンに印を付ける（1か所ずつのピンと同じく is-selected）
function markSelectedOverlapPins() {
    const selectedIds = new Set(
        Array.from(document.querySelectorAll(".mapboxgl-marker.is-selected[data-spot-id]"))
            .map(function (element) { return element.dataset.spotId; })
    );
    overlapMarkers.forEach(function (marker) {
        const element = marker.getElement();
        const ids = element.dataset.groupKey.replace(/^group:/, "").split(",");
        element.classList.toggle("is-selected", ids.some(function (id) { return selectedIds.has(id); }));
    });
    map.getContainer().classList.toggle(
        "has-selected",
        Boolean(document.querySelector(".mapboxgl-marker.is-selected"))
    );
}

// 押した時：「この場所の聖地」の一覧から選ぶ
function openOverlapGroup(group, lngLat) {
    showOverlapList(group, lngLat);
}

// 同じ所にある聖地を選ぶ一覧（押すとその聖地の詳細を開く）
function showOverlapList(group, lngLat) {
    if (hoverPopup) {
        hoverPopup.remove();
    }

    const box = document.createElement("div");
    box.className = "overlap-list";

    const heading = document.createElement("p");
    heading.className = "overlap-list-title";
    heading.textContent = `この場所の聖地（${group.length}か所）`;
    box.appendChild(heading);

    group.forEach(function (spot) {
        const title = getTitleName(spot);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "overlap-list-item";

        const dot = document.createElement("span");
        dot.className = "overlap-list-dot";
        dot.style.background = titleColorMap[title] || getTitleColor(title);

        const name = document.createElement("span");
        name.className = "overlap-list-name";
        name.textContent = spot.spot_name || "無題のスポット";

        const work = document.createElement("span");
        work.className = "overlap-list-work";
        work.textContent = title;

        button.append(dot, name, work);
        button.addEventListener("click", function () {
            if (hoverPopup) {
                hoverPopup.remove();
                hoverPopup = null;
            }
            openSpotMarker(spot.id);
        });
        box.appendChild(button);
    });

    // ピンを押した同じクリックで閉じないよう、地図を押した時に閉じるのは「地図をクリックしたら…」の処理に任せる
    hoverPopup = new mapboxgl.Popup({ offset: 30, maxWidth: "280px", className: "overlap-list-popup", closeOnClick: false })
        .setLngLat(lngLat)
        .setDOMContent(box)
        .addTo(map);
}

// 今の見え方で重なっているピンを調べて、まとめ直す（地図を動かし終わった時・詳細を開け閉めした時）
// force：ピンを描き直した後（まとめ方が同じでも 3D のピンに渡し直す）
function updateOverlapGroups(force) {
    if (drawnMarkerMode !== "spots") {
        clearOverlapGroups();
        if (pin3DLayer && force) {
            pin3DLayer.setMarkers(spotMarkers);
        }
        return;
    }

    const spotById = new Map(currentSpots.map(function (spot) { return [String(spot.id), spot]; }));

    // 詳細を開いているピンもまとめたままにする（開くたびにまとめがくずれて、ピンが重なって見えないように）
    const candidates = [];
    spotMarkers.forEach(function (marker) {
        const element = marker.getElement();
        const spot = spotById.get(element.dataset.spotId);
        if (!spot) {
            return;
        }
        candidates.push({ marker: marker, spot: spot, lngLat: marker.getLngLat() });
    });

    // 地図の上で OVERLAP_METERS 以内の聖地どうしをつなぎ、つながった聖地を1つにまとめる
    const groups = [];
    const groupOf = new Map();
    candidates.forEach(function (item, index) {
        for (let other = 0; other < index; other++) {
            const near = getDistanceMeters(
                { latitude: item.lngLat.lat, longitude: item.lngLat.lng },
                { latitude: candidates[other].lngLat.lat, longitude: candidates[other].lngLat.lng }
            ) <= OVERLAP_METERS;
            if (!near) {
                continue;
            }
            const mine = groupOf.get(index);
            const theirs = groupOf.get(other);
            if (mine && mine !== theirs) {
                // 2つのまとまりをつなぐ
                theirs.items.forEach(function (member) {
                    mine.items.push(member);
                    groupOf.set(candidates.indexOf(member), mine);
                });
                groups.splice(groups.indexOf(theirs), 1);
            } else if (!mine) {
                theirs.items.push(item);
                groupOf.set(index, theirs);
            }
        }
        if (!groupOf.has(index)) {
            const group = { items: [item] };
            groups.push(group);
            groupOf.set(index, group);
        }
    });
    const overlapping = groups.filter(function (group) { return group.items.length > 1; });

    const signature = overlapping.map(function (group) {
        return group.items.map(function (item) { return item.spot.id; }).sort().join(",");
    }).sort().join("|");
    if (signature === overlapSignature && !force) {
        return;
    }

    clearOverlapGroups();
    overlapSignature = signature;

    const hidden = new Set();
    overlapping.forEach(function (group) {
        const spotsInGroup = group.items.map(function (item) { return item.spot; });
        // まとめた聖地の真ん中に置く
        const center = new mapboxgl.LngLat(
            group.items.reduce(function (sum, item) { return sum + item.lngLat.lng; }, 0) / group.items.length,
            group.items.reduce(function (sum, item) { return sum + item.lngLat.lat; }, 0) / group.items.length
        );
        overlapMarkers.push(createOverlapMarker(spotsInGroup, center));
        group.items.forEach(function (item) {
            hidden.add(item.marker);
        });
    });

    spotMarkers.forEach(function (marker) {
        const element = marker.getElement();
        const isHidden = hidden.has(marker);
        element.classList.toggle("is-overlapped", isHidden);
        if (isHidden) {
            // 隠したピンは落ちてくる動きが終わらないので、印を外しておく
            element.classList.remove("pin-drop");
            element.dataset.overlapped = "1";
        } else {
            delete element.dataset.overlapped;
        }
    });

    markSelectedOverlapPins();

    if (pin3DLayer) {
        pin3DLayer.setMarkers(spotMarkers.concat(overlapMarkers));
    }
}


// =========================================================
// ズーム後にマーカーを描き直す
// =========================================================
map.on(
    "zoomend",
    function () {
        if (hoverPopup) {
            hoverPopup.remove();
            hoverPopup = null;
        }

        // 1か所ずつのピンを出している間は、ズームしてもピンは同じなので描き直さない
        // （描き直すと、開いている詳細が閉じて、どのピンを見ていたか分からなくなる）
        if (
            getMarkerMode() === "spots" &&
            drawnMarkerMode === "spots" &&
            drawnMarkerList === currentSpots
        ) {
            return;
        }

        drawMarkers(
            currentSpots
        );
    }
);


// =========================================================
// 地図をクリックしたらグループポップアップを閉じる
// =========================================================
map.on(
    "click",
    function (event) {
        // 3D の立体のピンを押した時は、ピン（.mapboxgl-marker）ではなく地図を押したことになるので、
        // 上の処理で開いた一覧を閉じない
        if (event.handledBy3DPin) {
            return;
        }

        if (
            !event.originalEvent
                .target
                .closest(
                    ".mapboxgl-marker"
                )
        ) {
            if (hoverPopup) {
                hoverPopup.remove();
                hoverPopup = null;
            }
        }
    }
);


// =========================================================
// 4. カスタム検索機能
// =========================================================
function searchCustomSpots(query) {
    const keyword =
        normalizeText(query);
    if (!keyword) {
        return [];
    }

    // 略称で入力された時の作品名
    const aliasTitles =
        findAliasTitles(keyword);

    const matches =
        spots.filter(
            function (spot) {
                const spotName =
                    normalizeText(
                        spot.spot_name
                    );

                const titleName =
                    normalizeText(
                        getTitleName(
                            spot
                        )
                    );

                const spotInfo =
                    normalizeText(
                        spot.spot_info
                    );

                return (
                    spotName.includes(
                        keyword
                    ) ||
                    titleName.includes(
                        keyword
                    ) ||
                    spotInfo.includes(
                        keyword
                    ) ||
                    aliasTitles.includes(
                        titleName
                    )
                );
            }
        );

    return matches.map(
        function (spot) {
            const title =
                getTitleName(
                    spot
                );

            const spotName =
                spot.spot_name ||
                title ||
                "無題のスポット";

            return {
                type: "Feature",

                geometry: {
                    type: "Point",

                    coordinates: [
                        Number(
                            spot.coord
                                ?.longitude
                        ),

                        Number(
                            spot.coord
                                ?.latitude
                        )
                    ]
                },

                place_name:
                    `🌟 ${spotName} (作品: ${title})`,

                properties: {
                    isCustomSpot: true,
                    id: spot.id
                }
            };
        }
    );
}


// =========================================================
// 検索ボックス
// =========================================================
function initializeSearchBox() {
    const container =
        document.getElementById(
            "search-container"
        );

    if (!container) {
        return;
    }

    container.innerHTML = "";

    const geocoder =
        new MapboxGeocoder({
            accessToken:
                mapboxgl.accessToken,

            mapboxgl:
                mapboxgl,

            marker:
                true,

            // スマホの幅でも切れずに読める長さにする
            placeholder:
                "聖地・駅・住所で検索",

            localGeocoder:
                searchCustomSpots,
            localGeocoderOnly:
                false,
            // 住所・地名の検索は日本国内・日本語に絞り、
            // 今見ている場所の近くを優先する
            countries:
                "jp",
            language:
                "ja",
            // 候補の最大件数（聖地が多い作品でも多めに出るように。指定できる最大は10）
            limit:
                10,
            proximity: {
                longitude: map.getCenter().lng,
                latitude: map.getCenter().lat
            }
        });

    // 地図を動かしたら「近く」の基準も更新する
    map.on(
        "moveend",
        function () {
            const center =
                map.getCenter();
            geocoder.setProximity({
                longitude: center.lng,
                latitude: center.lat
            });
        }
    );

    // 聖地が1件も見つからない時は知らせる（入力が止まってから1回だけ）
    let noSpotTimer = null;
    geocoder.on(
        "results",
        function (event) {
            clearTimeout(noSpotTimer);
            const input =
                container.querySelector("input");
            const query =
                input ? input.value.trim() : "";
            if (
                normalizeText(query).length < 2 ||
                searchCustomSpots(query).length > 0
            ) {
                return;
            }
            noSpotTimer =
                setTimeout(
                    function () {
                        if (typeof window.showToast === "function") {
                            window.showToast(
                                `「${query}」に該当する聖地はありません（住所・地名の候補を表示しています）`,
                                "error"
                            );
                        }
                    },
                    800
                );
        }
    );

    container.appendChild(
        geocoder.onAdd(map)
    );

    // 入力を消すボタンの説明（読み上げ）も日本語にする
    container
        .querySelectorAll(".mapboxgl-ctrl-geocoder--button")
        .forEach(
            function (button) {
                button.setAttribute("aria-label", "入力を消す");
            }
        );


    geocoder.on(
        "result",
        function (event) {
            const feature =
                event.result;

            if (
                feature.properties &&
                feature.properties
                    .isCustomSpot
            ) {
                const selectedSpot =
                    spots.find(
                        function (spot) {
                            return (
                                spot.id ===
                                feature
                                    .properties
                                    .id
                            );
                        }
                    );

                if (selectedSpot) {
                    currentSpots = [
                        selectedSpot
                    ];

                    drawMarkers(
                        currentSpots
                    );

                    if (
                        geocoder.mapMarker
                    ) {
                        geocoder
                            .mapMarker
                            .remove();
                    }

                    // 地図の移動（ズーム）が終わるとピンが描き直されて
                    // 先に開いた吹き出しが消えるため、移動と描画が終わってから開く。
                    // 地図の絵を全部読み終わる（idle）まで待つと、電波が弱い時になかなか開かないので、
                    // 移動が終わって少ししたら、読み終わっていなくても開く
                    const openSelectedPopup =
                        function () {
                            if (
                                spotMarkers
                                    .length > 0 &&
                                spotMarkers[0].getPopup() &&
                                !spotMarkers[0].getPopup().isOpen()
                            ) {
                                spotMarkers[0]
                                    .togglePopup();
                            }
                        };

                    setTimeout(
                        function () {
                            map.once(
                                "idle",
                                openSelectedPopup
                            );

                            if (map.isMoving()) {
                                map.once(
                                    "moveend",
                                    function () {
                                        setTimeout(openSelectedPopup, 300);
                                    }
                                );
                            } else {
                                // 動きを減らす設定などで、移動がもう終わっている時
                                setTimeout(openSelectedPopup, 300);
                            }
                        },
                        100
                    );
                }
            } else {
                applyActiveFilter();
            }
        }
    );


    geocoder.on(
        "clear",
        function () {
            applyActiveFilter();
        }
    );
}


// =========================================================
// 地図読み込み
// =========================================================
// 地図の準備ができたら1回だけ動かす。
// 圏外の地図ではタイルが読めないと地図が描き直されず、"load" が来ないことがあるので、
// 準備ができるまで描き直しを頼み、読み込めていれば動かす
let mapReadyHandled = false;
function onMapReady(handler) {
    let timer = null;
    const run = function () {
        if (mapReadyHandled) return;
        mapReadyHandled = true;
        clearInterval(timer);
        handler();
    };
    map.on("load", run);
    timer = setInterval(function () {
        if (map.loaded()) {
            run();
        } else {
            map.triggerRepaint();
        }
    }, 500);
}

onMapReady(
    async function () {
        // 検索バー表示（聖地の読み込みを待たずに出す。聖地の候補は読み込めた分から出る）
        try {
            initializeSearchBox();
        } catch (error) {
            console.error(
                "検索バーの表示に失敗:",
                error
            );
        }


        // 前回の聖地があれば、すぐにピンを出す
        if (cachedSpots) {
            try {
                applyActiveFilter();
            } catch (error) {
                console.error(
                    "ピンの描画に失敗:",
                    error
                );
            }
        }


        // 最新の聖地を待つ（遅い時はお知らせする）
        const slowTimer =
            setTimeout(
                function () {
                    window.showToast(
                        "聖地を読み込んでいます…"
                    );
                },
                cachedSpots ? 15000 : 3000
            );

        try {
            const latest =
                await latestSpotsPromise;

            setSpots(latest);
        } catch (error) {
            console.error(
                "データの読み込みに失敗:",
                error
            );

            if (!cachedSpots) {
                window.showToast(
                    "聖地を読み込めませんでした。通信状況を確認して、ページを開き直してください",
                    "error"
                );
            }
        }

        clearTimeout(slowTimer);


        // ピン描画（絞り込み中ならそれに合わせる）
        try {
            applyActiveFilter();
        } catch (error) {
            console.error(
                "ピンの描画に失敗:",
                error
            );
        }


        // ログインしていればお気に入りを読み込む（待たずに進める）
        loadFavoriteIds();

        // AI でつくるマイプラン（おすすめルートの画面の下）
        startMyPlan();

        // おすすめルートを読み込む（待たずに進める）。
        // 作品ページの「このルートで巡る」（map.html?course=ID）から来た時は、読み込めたらそのルートを始める
        coursesReady.then(
            function () {
                const courseId =
                    new URLSearchParams(location.search).get("course");
                if (courseId) {
                    startCourse(courseId);
                }
            }
        );

        // URLで聖地やルートが指定されていれば、そこを表示する
        // （その時は現在地へカメラが動かないよう、現在地の自動取得はしない）
        let openedSpot = false;
        try {
            openedSpot =
                openRouteFromUrl() ||
                openWorkFromUrl() ||
                openSpotFromUrl() ||
                new URLSearchParams(location.search).has("course");
        } catch (error) {
            console.warn(
                "指定された聖地を開けませんでした:",
                error
            );
        }

        // 現在地取得（許可済みならすぐ取る。まだなら、使い方の説明や理由を出してから聞く。onboarding.js）
        // 聖地を指定して開いた時は、地図がその聖地から動かないよう、現在地へは動かさない
        startOnboarding(
            function () {
                try {
                    geolocate.trigger();
                } catch (error) {
                    console.warn(
                        "現在地の取得に失敗:",
                        error
                    );
                }
            },
            !openedSpot
        );
    }
);


// =========================================================
// 5. UIイベントとその他の操作
// =========================================================
// ※ 以前あった「長押しでピンを立てる」処理は、立てたピンをどこでも使っておらず
//   スマホで地図を長押しすると謎のピンが出るだけだったので削除した

// =========================================================
// サイドメニュー
// =========================================================
window.toggleMenu =
    function () {
        document
            .getElementById(
                "side-menu"
            )
            .classList
            .toggle(
                "open"
            );

        document
            .getElementById(
                "hamburger-btn"
            )
            .classList
            .toggle(
                "active"
            );
    };


// =========================================================
// 2D・3D切り替え
// =========================================================
window.toggleView =
    function () {
        const button =
            document.getElementById(
                "toggle-view-btn"
            );

        stopOrbit();

        if (!is3D) {
            map.touchPitch.enable();

            // 傾ける前に 3D にしておく（2D の間は傾きを 0 に戻す決まりなので、先に傾くと戻されてしまう）
            is3D = true;

            map.easeTo({
                pitch: 70,
                bearing: -20,
                duration: 1500
            });
            // 傾け終わる前に現在地ボタンを押しても 3D のまま動く
            keepGeolocatePitch(70, true);

            button.classList.add(
                "mode3d"
            );

            // 3Dの時だけ、遠くのピンを霧でかすませる（style.css）
            map.getContainer().classList.add("is-3d");
            button.setAttribute(
                "aria-pressed",
                "true"
            );

            show3DHintOnce();

            // 3D表示の時だけ使うもの（キャラクター・立体のピン）を、初めての時に読み込む
            loadThreeDExtras();

            // 2D と 3D でピンの大きさが違うので、重なりのまとめ方を合わせ直す
            updateOverlapGroups(true);

            if (pin3DLayer) {
                pin3DLayer.refreshVisibility();
            }
        } else {
            map.touchPitch.disable();

            map.setPitch(0);

            map.easeTo({
                pitch: 0,
                bearing: 0,
                duration: 1500
            });
            keepGeolocatePitch(0, false);

            button.classList.remove(
                "mode3d"
            );

            map.getContainer().classList.remove("is-3d");
            button.setAttribute(
                "aria-pressed",
                "false"
            );

            is3D = false;

            // 2D と 3D でピンの大きさが違うので、重なりのまとめ方を合わせ直す
            updateOverlapGroups(true);

            if (pin3DLayer) {
                pin3DLayer.refreshVisibility();
            }
        }
    };


// =========================================================
// 3D の向き・角度の変え方を、初めて 3D にした時だけ知らせる
// （ボタンを増やすと画面がごちゃつくので、指やマウスでの変え方を伝える）
// =========================================================
const HINT_3D_KEY = "seiti3DHintShown";

function show3DHintOnce() {
    try {
        if (localStorage.getItem(HINT_3D_KEY)) {
            return;
        }
        localStorage.setItem(HINT_3D_KEY, "1");
    } catch (error) {
        // 覚えておけない環境では、毎回出さないよう何もしない
        return;
    }

    // 指で触る端末（スマホ・タブレット）と、マウスの端末（パソコン）で、操作の書き方を変える
    const touch = window.matchMedia("(pointer: coarse)").matches;
    window.showToast(
        touch
            ? "2本指でひねると向き、上下になぞると角度が変わります"
            : "右クリックしたまま動かすと、向きと角度が変わります"
    );
}

// =========================================================
// 現在地ボタン
// =========================================================
window.moveToCurrentLocation =
    function () {
        geolocate.trigger();
    };


// =========================================================
// 6. アニメで絞り込み
// =========================================================

// 今かかっている絞り込み（チェックした作品名と、入力したキーワード）
// episodes：作品名 → 選んだ話の目印（episode.js の getSpotEpisodeKey）。無い・空ならその作品の全部
const activeFilter = {
    titles: [],
    episodes: {},
    keyword: ""
};

// 作品で選んだ話に入る聖地か（話を選んでいなければ全部）
function matchesEpisodeFilter(spot, title) {
    const keys = activeFilter.episodes[title];
    return !keys || keys.length === 0 || keys.includes(getSpotEpisodeKey(spot));
}

// 札に出す、選んだ話（「1期 EP3・EP5」。選んでいなければ空文字）
function getEpisodeFilterText(title) {
    const keys = activeFilter.episodes[title] || [];
    if (keys.length === 0) return "";
    if (keys.length > 3) return keys.length + "話分";
    return keys.slice().sort(compareEpisodeKeys).map(formatEpisodeKey).join("・");
}

// 絞り込みの条件に合うスポットを返す（条件が無ければ全件）
function filterSpots() {
    const keyword =
        normalizeText(
            activeFilter.keyword
        );

    if (
        keyword === "" &&
        activeFilter.titles.length === 0
    ) {
        return spots;
    }

    return spots.filter(
        function (spot) {
            const rawTitle =
                getTitleName(spot);

            const isMatchKeyword =
                keyword !== "" &&
                normalizeText(rawTitle).includes(keyword);

            const isMatchCheck =
                activeFilter.titles.includes(rawTitle) &&
                matchesEpisodeFilter(spot, rawTitle);

            return isMatchKeyword || isMatchCheck;
        }
    );
}

// 絞り込みを地図に反映する
function applyActiveFilter() {
    currentSpots =
        filterSpots();

    drawMarkers(
        currentSpots
    );

    renderFilterChips();
}

// 検索バーの下に「絞り込み中の作品」の札を並べる（× で1つずつ外せる）
function renderFilterChips() {
    const area =
        document.getElementById(
            "filter-chips"
        );

    if (!area) {
        return;
    }

    area.innerHTML = "";

    activeFilter.titles.forEach(
        function (title) {
            area.appendChild(
                createFilterChip(
                    title,
                    getTitleColor(title),
                    function () {
                        activeFilter.titles =
                            activeFilter.titles.filter(
                                function (item) {
                                    return item !== title;
                                }
                            );
                        delete activeFilter.episodes[title];
                        applyActiveFilter();
                    },
                    getEpisodeFilterText(title)
                )
            );
        }
    );

    if (activeFilter.keyword) {
        area.appendChild(
            createFilterChip(
                `「${activeFilter.keyword}」`,
                null,
                function () {
                    activeFilter.keyword = "";
                    applyActiveFilter();
                }
            )
        );
    }

    // 絞り込み中はボタンの色を変えて分かるようにする
    document
        .getElementById(
            "filter-btn"
        )
        ?.classList
        .toggle(
            "is-active",
            area.children.length > 0
        );
}

// detail：作品名のあとに付ける選んだ話（長い作品名は省略しても、こちらは必ず見せる）
function createFilterChip(label, color, onRemove, detail) {
    const chip =
        document.createElement(
            "button"
        );
    chip.type = "button";
    chip.className = "filter-chip";
    chip.setAttribute(
        "aria-label",
        `${label}${detail ? " " + detail : ""} の絞り込みを解除`
    );

    if (color) {
        const dot =
            document.createElement(
                "span"
            );
        dot.className = "color-dot";
        dot.style.background = color;
        chip.appendChild(dot);
    }

    const name =
        document.createElement(
            "span"
        );
    name.className = "chip-label";
    name.textContent = label;
    chip.appendChild(name);

    if (detail) {
        const episodes =
            document.createElement(
                "span"
            );
        episodes.className = "chip-detail";
        episodes.textContent = detail;
        chip.appendChild(episodes);
    }

    const cross =
        document.createElement(
            "span"
        );
    cross.className = "chip-x";
    cross.setAttribute(
        "aria-hidden",
        "true"
    );
    cross.textContent = "×";
    chip.appendChild(cross);

    chip.onclick = onRemove;
    return chip;
}

// 絞り込み画面の作品一覧（ピンの色と件数つき）
function populateAnimeList() {
    const listContainer =
        document.getElementById(
            "anime-list"
        );

    if (!listContainer) {
        return;
    }

    listContainer.innerHTML = "";

    Object.keys(
        titleColorMap
    ).forEach(
        function (title) {
            if (!title) {
                return;
            }

            const label =
                document.createElement(
                    "label"
                );

            const checkbox =
                document.createElement(
                    "input"
                );
            checkbox.type = "checkbox";
            checkbox.value = title;
            // 今絞り込んでいる作品にはチェックを付けておく
            checkbox.checked =
                activeFilter.titles.includes(title);
            // チェックしたら、すぐ地図に反映する
            checkbox.addEventListener("change", applyFilterLive);

            // ピンと同じ色の丸（凡例）
            const dot =
                document.createElement(
                    "span"
                );
            dot.className = "color-dot";
            dot.style.background =
                getTitleColor(title);

            const name =
                document.createElement(
                    "span"
                );
            name.className = "anime-name";
            name.textContent = title;

            const count =
                document.createElement(
                    "span"
                );
            count.className = "anime-count";
            count.textContent =
                spots.filter(
                    function (spot) {
                        return getTitleName(spot) === title;
                    }
                ).length + "件";

            label.append(
                checkbox,
                dot,
                name,
                count
            );

            const item =
                document.createElement(
                    "div"
                );
            item.className = "anime-item";
            item.dataset.title = title;
            item.appendChild(label);

            // 作品にチェックを付けると、何期の何話かでも選べる
            const episodePanel =
                createEpisodePanel(title);
            if (episodePanel) {
                episodePanel.hidden = !checkbox.checked;
                checkbox.addEventListener(
                    "change",
                    function () {
                        episodePanel.hidden = !checkbox.checked;
                    }
                );
                item.appendChild(episodePanel);
            }

            listContainer.appendChild(
                item
            );
        }
    );
}

// 作品の話の選択欄（話が2つ以上分かる作品だけ。押すと選ぶ・もう一度押すと外す）
function createEpisodePanel(title) {
    const counts = {};
    spots.forEach(
        function (spot) {
            if (getTitleName(spot) !== title) {
                return;
            }
            const key = getSpotEpisodeKey(spot);
            counts[key] = (counts[key] || 0) + 1;
        }
    );

    const keys = Object.keys(counts).sort(compareEpisodeKeys);
    const known = keys.filter(
        function (key) {
            return key !== "";
        }
    );
    if (known.length < 2) {
        return null;
    }

    const selected = activeFilter.episodes[title] || [];

    const panel =
        document.createElement(
            "div"
        );
    panel.className = "episode-filter";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", title + " の話で絞り込む");

    const hint =
        document.createElement(
            "p"
        );
    hint.className = "episode-filter-hint";
    hint.textContent = "話で絞り込む（選ばなければ全部）";
    panel.appendChild(hint);

    keys.forEach(
        function (key) {
            const option =
                document.createElement(
                    "button"
                );
            option.type = "button";
            option.className = "episode-option";
            option.dataset.key = key;
            option.setAttribute(
                "aria-pressed",
                String(selected.includes(key))
            );
            option.textContent =
                formatEpisodeKey(key) + "（" + counts[key] + "）";
            option.onclick = function () {
                option.setAttribute(
                    "aria-pressed",
                    String(option.getAttribute("aria-pressed") !== "true")
                );
                applyFilterLive();
            };
            panel.appendChild(option);
        }
    );

    return panel;
}

// =========================================================
// 絞り込み画面を開く
// =========================================================
window.openFilter =
    function () {
        populateAnimeList();

        const searchInput =
            document.getElementById(
                "anime-search"
            );

        // 今の絞り込みの状態を表示しておく
        searchInput.value =
            activeFilter.keyword;

        searchInput.onkeydown =
            function (event) {
                if (
                    event.key ===
                    "Enter"
                ) {
                    event.preventDefault();
                    window.applyFilter();
                }
            };

        window.searchAnime();
        updateFilterCount();

        document
            .getElementById(
                "filter-modal"
            )
            .style
            .display =
                "block";
    };

// =========================================================
// 絞り込み画面を閉じる
// =========================================================
window.closeFilter =
    function () {
        closeSheet(
            document.getElementById(
                "filter-modal"
            )
        );
    };

// 下から出るシート（絞り込み・おすすめルート）を、下へ引っ込めてから閉じる（style.css の is-closing）
// 動きを減らす設定の人には、すぐ閉じる
function closeSheet(sheet) {
    if (!sheet || sheet.style.display === "none") {
        return;
    }

    if (prefersReducedMotion()) {
        sheet.style.display = "none";
        return;
    }

    sheet.classList.add("is-closing");
    setTimeout(
        function () {
            sheet.classList.remove("is-closing");
            sheet.style.display = "none";
        },
        200
    );
}


// =========================================================
// 作品検索（絞り込み画面の一覧を、入力した作品名で絞る）
// =========================================================
window.searchAnime =
    function () {
        const keyword =
            normalizeText(
                document.getElementById(
                    "anime-search"
                ).value
            );

        document
            .querySelectorAll(
                "#anime-list .anime-item"
            )
            .forEach(
                function (item) {
                    const title =
                        normalizeText(
                            item.dataset.title
                        );

                    item.hidden =
                        !title.includes(keyword);
                }
            );
    };

// =========================================================
// 絞り込み適用
// =========================================================
window.applyFilter =
    function () {
        // 閉じる前に、今の選び方をもう一度反映する（1件も無い時は閉じずに知らせる）
        if (!applyFilterLive()) {
            window.showToast(
                "条件に合うスポットは見つかりませんでした",
                "error"
            );
            return;
        }

        window.closeFilter();
        fitFilteredSpots();
    };

// 絞り込み画面で選んだ作品・話・検索の言葉を、activeFilter に入れる
function readFilterForm() {
    activeFilter.keyword =
        document
            .getElementById(
                "anime-search"
            )
            .value
            .trim();

    activeFilter.titles =
        Array.from(
            document.querySelectorAll(
                "#anime-list input[type='checkbox']:checked"
            )
        ).map(
            function (checkbox) {
                return checkbox.value;
            }
        );

    // チェックした作品ごとに、選んだ話
    activeFilter.episodes = {};
    document
        .querySelectorAll(
            "#anime-list .anime-item"
        )
        .forEach(
            function (item) {
                const title = item.dataset.title;
                if (!activeFilter.titles.includes(title)) {
                    return;
                }
                const keys = Array.from(
                    item.querySelectorAll(
                        ".episode-option[aria-pressed='true']"
                    )
                ).map(
                    function (option) {
                        return option.dataset.key;
                    }
                );
                if (keys.length > 0) {
                    activeFilter.episodes[title] = keys;
                }
            }
        );
}

// 選んだらすぐ地図に反映する（「閉じる」を押すまで待たない）。
// 1件も無くなる時は地図はそのままにして、絞り込み画面に知らせる。反映できたら true
function applyFilterLive() {
    const previous = {
        titles: activeFilter.titles.slice(),
        episodes: activeFilter.episodes,
        keyword: activeFilter.keyword
    };

    readFilterForm();

    const count = filterSpots().length;
    const status = document.getElementById("filter-count");

    if (count === 0) {
        activeFilter.titles = previous.titles;
        activeFilter.episodes = previous.episodes;
        activeFilter.keyword = previous.keyword;
        if (status) {
            status.textContent = "条件に合う聖地がありません（地図はそのままです）";
            status.classList.add("is-empty");
        }
        return false;
    }

    applyActiveFilter();
    updateFilterCount();
    return true;
}

// 作品名を入力している間は、打ち終わるのを少し待ってから反映する
let filterLiveTimer = null;
window.scheduleFilterLive = function () {
    clearTimeout(filterLiveTimer);
    filterLiveTimer = setTimeout(applyFilterLive, 300);
};

// 絞り込み画面の「地図に○か所を表示中」
function updateFilterCount() {
    const status = document.getElementById("filter-count");
    if (!status) {
        return;
    }
    const filtered = activeFilter.titles.length || activeFilter.keyword;
    status.classList.remove("is-empty");
    status.textContent = filtered
        ? "地図に " + currentSpots.length + "か所を表示中"
        : "すべての聖地（" + spots.length + "か所）を表示中";
}

// 絞り込んだ聖地が全部見えるように地図を動かす
function fitFilteredSpots() {
    if (currentSpots.length === 0 || currentSpots === spots) {
        return;
    }

    const bounds = new mapboxgl.LngLatBounds();
    currentSpots.forEach(
        function (spot) {
            bounds.extend([Number(spot.coord.longitude), Number(spot.coord.latitude)]);
        }
    );
    map.fitBounds(
        bounds,
        getFlyOptions({
            padding: getOverviewPadding(),
            maxZoom: 15
        })
    );
}

// =========================================================
// 絞り込みリセット
// =========================================================
window.resetFilter =
    function () {
        document.getElementById(
            "anime-search"
        ).value = "";

        document
            .querySelectorAll(
                "#anime-list input[type='checkbox']"
            )
            .forEach(
                function (checkbox) {
                    checkbox.checked = false;
                }
            );

        document
            .querySelectorAll(
                "#anime-list .episode-option"
            )
            .forEach(
                function (option) {
                    option.setAttribute("aria-pressed", "false");
                }
            );

        document
            .querySelectorAll(
                "#anime-list .episode-filter"
            )
            .forEach(
                function (panel) {
                    panel.hidden = true;
                }
            );

        window.searchAnime();

        activeFilter.titles = [];
        activeFilter.episodes = {};
        activeFilter.keyword = "";
        applyActiveFilter();
        updateFilterCount();
    };

// =========================================================
// 7. 経路案内
// =========================================================
const selectedSpots = [];

window.selectedSpots =
    selectedSpots;


// IDを使ってルートへ追加
window.addSpotToRouteById =
    function (spotId, options) {
        // silent：保存したルートを開く時など、1件ごとのお知らせを出さない
        const silent =
            Boolean(options && options.silent);

        const spot =
            spots.find(
                function (item) {
                    return (
                        String(item.id) ===
                        String(spotId)
                    );
                }
            );

        if (
            !spot ||
            !spot.coord
        ) {
            if (silent) {
                return;
            }

            window.showToast(
                "スポットデータが見つかりません",
                "error"
            );

            return;
        }

        const latitude =
            Number(
                spot.coord.latitude
            );

        const longitude =
            Number(
                spot.coord.longitude
            );

        if (
            selectedSpots.some(
                function (item) {
                    return (
                        item.id ===
                        spot.id
                    );
                }
            )
        ) {
            if (!silent) {
                window.showToast(
                    "この場所はすでにルートに追加されています",
                    "error"
                );
            }

            return;
        }

        selectedSpots.push({
            id: spot.id,

            name:
                spot.spot_name ||
                getTitleName(spot) ||
                "無題のスポット",

            latitude:
                latitude,

            longitude:
                longitude
        });

        document
            .getElementById(
                "routePanel"
            )
            .style
            .display =
                "flex";

        updateRouteList();

        syncRouteButtons();

        if (!silent) {
            window.showToast(
                `「${selectedSpots[selectedSpots.length - 1].name}」をルートに追加しました`
            );
        }

        // 道に沿ったルートを出している時は、足した聖地も入れて作り直す
        if (isMapboxRouteActive) {
            generateMapboxRoute();
        }

    };


// =========================================================
// ルートから1件削除
// =========================================================
window.removeSpotFromRoute =
    function (spotId) {
        const index =
            selectedSpots.findIndex(
                function (spot) {
                    return (
                        spot.id ===
                        spotId
                    );
                }
            );

        if (index !== -1) {
            selectedSpots.splice(
                index,
                1
            );
            // 道に沿ったルートを出している時は、残りの聖地で作り直す（無くなったら解除）
            if (isMapboxRouteActive) {
                if (selectedSpots.length >= 1) {
                    generateMapboxRoute();
                } else {
                    unsetMapboxRoute(false);
                }
            }

            updateRouteList();
            syncRouteButtons();

            if (
                selectedSpots.length ===
                0
            ) {
                document
                    .getElementById(
                        "routePanel"
                    )
                    .style
                    .display =
                        "none";
            }
        }
    };


// =========================================================
// ルートを全削除
// =========================================================
// ---------- 消したルートを元に戻す ----------
// 消す前のルート（聖地の並びと、道に沿ったルートを出していたか）
function snapshotRoute() {
    return {
        spots: selectedSpots.map(function (spot) {
            return Object.assign({}, spot);
        }),
        active: isMapboxRouteActive
    };
}

function restoreRoute(snapshot) {
    selectedSpots.length = 0;
    snapshot.spots.forEach(function (spot) {
        selectedSpots.push(spot);
    });

    document.getElementById("routePanel").style.display =
        selectedSpots.length > 0 ? "flex" : "none";
    updateRouteList();
    syncRouteButtons();

    // 道に沿ったルートを出していたら、作り直す
    if (snapshot.active && selectedSpots.length > 0) {
        generateMapboxRoute();
    }

    window.showToast("元に戻しました");
}

// ルート案内の「全削除」・「×」は、押し間違えても戻せるように「元に戻す」を出す
function removeWithUndo(message, remove) {
    const snapshot = snapshotRoute();
    if (snapshot.spots.length === 0) {
        return;
    }
    remove();
    window.showToast(message, "", {
        label: "元に戻す",
        onClick: function () {
            restoreRoute(snapshot);
        }
    });
}

window.clearSelectedSpots =
    function () {
        unsetMapboxRoute(false);

        selectedSpots.length = 0;

        updateRouteList();
        syncRouteButtons();

        document
            .getElementById(
                "routePanel"
            )
            .style
            .display =
                "none";
    };


// =========================================================
// ルート一覧更新
// =========================================================
function updateRouteList() {
    const routeList =
        document.getElementById(
            "routeList"
        );

    if (!routeList) {
        return;
    }

    routeList.innerHTML = "";

    // ピンの回る順番の番号と、回る順に結ぶ線
    showRouteOrderOnMarkers();
    updateRoutePreview();

    // パネルの見出しに件数を表示
    const routeCount =
        document.getElementById(
            "route-count"
        );
    if (routeCount) {
        routeCount.textContent =
            selectedSpots.length;
    }

    // ルートが変わったら「保存」を押せるようにする
    updateSaveRouteButton();

    // たたんだ時の「次：○○」
    updateRouteNext();

    if (
        selectedSpots.length === 0
    ) {
        routeList.innerHTML =
            '<p class="route-empty">行きたい場所はありません</p>';

        return;
    }

    selectedSpots.forEach(
        function (spot, index) {
            // 前の聖地（1か所目は現在地）からの行き方。現在地から出発しない時は、1か所目の上に「現在地から出発する」を出す
            routeList.appendChild(
                index === 0 && !routeFromCurrent
                    ? createRouteOriginAdd()
                    : createRouteLeg(
                        selectedSpots[index - 1] || null,
                        spot
                    )
            );

            const routeItem =
                document.createElement(
                    "div"
                );

            routeItem.className =
                "routeItem";

            routeItem.dataset.index =
                index;

            // 並べ替えのつまみ（ドラッグで動かす。スマホのタッチでも動く）。
            // キーボードでは、つまみを選んで ↑↓ キーで1つずつ動かす
            const handle =
                document.createElement(
                    "button"
                );

            handle.type =
                "button";

            handle.className =
                "route-handle";

            handle.textContent =
                "⠿";

            handle.title =
                "つまんで動かすと順番を変えられます";

            handle.setAttribute(
                "aria-label",
                `「${spot.name}」の順番を変える（上下の矢印キーで動かせます）`
            );

            handle.addEventListener(
                "pointerdown",
                startRouteDrag
            );

            handle.addEventListener(
                "keydown",
                function (event) {
                    const step =
                        event.key === "ArrowUp" ? -1
                            : event.key === "ArrowDown" ? 1
                                : 0;
                    const toIndex = index + step;
                    if (!step || toIndex < 0 || toIndex >= selectedSpots.length) {
                        return;
                    }
                    event.preventDefault();
                    window.moveRouteSpot(index, toIndex);
                    // 続けて動かせるように、動かした先のつまみを選んだままにする
                    const moved = document.querySelector(
                        `#routeList .routeItem[data-index="${toIndex}"] .route-handle`
                    );
                    if (moved) {
                        moved.focus();
                    }
                }
            );

            const nameSpan =
                document.createElement(
                    "span"
                );

            nameSpan.className =
                "route-name";

            nameSpan.textContent =
                `${index + 1}. ${spot.name}`;

            const removeButton =
                document.createElement(
                    "button"
                );

            removeButton.type =
                "button";

            removeButton.className =
                "route-remove";

            removeButton.textContent =
                "×";

            removeButton.setAttribute(
                "aria-label",
                `「${spot.name}」をルートから外す`
            );

            removeButton.onclick =
                function () {
                    removeWithUndo(
                        `「${spot.name}」をルートから外しました`,
                        function () {
                            window.removeSpotFromRoute(
                                spot.id
                            );
                        }
                    );
                };

            routeItem.appendChild(
                handle
            );

            routeItem.appendChild(
                nameSpan
            );

            routeItem.appendChild(
                removeButton
            );

            routeList.appendChild(
                routeItem
            );
        }
    );
}


// =========================================================
// ルートの区間（前の聖地 → この聖地）
// 徒歩の目安と、電車・バスで行く時の「Googleマップで乗換案内」ボタン
// （Googleマップは電車のモードだと経由地を使えないので、区間ごとに開く）
// =========================================================

// これより遠い区間は、電車で行くのをすすめる
const TRANSIT_SUGGEST_METERS = 2000;

// 「地図上にルートを生成」で Mapbox から返ってきた、区間ごとの実際の道のりと時間
// キーは「前の聖地のID>次の聖地のID」（現在地からの区間は「current>次の聖地のID」）、値は { distance: メートル, duration: 秒 }
// （ルートを解除したら消す。並べ替えて区間が変わったら、その区間は目安に戻る）
const mapboxRouteLegs = new Map();

// 生成したルートの区間ごとの色（1→2、2→3…の順に使い、足りなければくり返す）
const ROUTE_LEG_COLORS = ["#1e88e5", "#43a047", "#fb8c00", "#8e24aa", "#e53935", "#00897b", "#6d4c41", "#3949ab"];

function routeLegColor(index) {
    return ROUTE_LEG_COLORS[index % ROUTE_LEG_COLORS.length];
}

function routeLegKey(from, to) {
    return (from ? String(from.id) : "current") + ">" + String(to.id);
}

// 「57分」「1時間」「27時間48分」（1時間以上は時間と分で出す）
function formatMinutes(minutes) {
    const total = Math.max(1, Math.round(minutes));
    if (total < 60) return total + "分";
    const rest = total % 60;
    return Math.floor(total / 60) + "時間" + (rest ? rest + "分" : "");
}

function formatWalk(walkMeters, minutes) {
    return {
        distanceText: walkMeters < 1000
            ? "約" + Math.round(walkMeters / 10) * 10 + "m"
            : "約" + (walkMeters / 1000).toFixed(1) + "km",
        timeText: formatMinutes(minutes)
    };
}

// 道は直線より長いので 1.3 倍、歩く速さは分速 80m として目安を出す
function estimateWalk(meters) {
    const walkMeters = meters * 1.3;
    return formatWalk(walkMeters, walkMeters / 80);
}

// Googleマップの乗換案内のURL（from が無ければ現在地から）
function buildTransitUrl(from, to) {
    let url =
        "https://www.google.com/maps/dir/?api=1" +
        `&destination=${encodeURIComponent(`${to.latitude},${to.longitude}`)}`;

    if (from) {
        url += `&origin=${encodeURIComponent(`${from.latitude},${from.longitude}`)}`;
    }

    return url + "&travelmode=transit";
}

function createRouteLeg(from, to) {
    const leg =
        document.createElement(
            "div"
        );

    leg.className =
        "route-leg";

    const info =
        document.createElement(
            "span"
        );

    info.className =
        "route-leg-info";

    let isFar = false;

    if (from) {
        const meters =
            getDistanceMeters(from, to);

        // ルートを生成してあれば、その実際の道のりと時間（画面下に出る合計と同じ）。
        // 無ければ直線から出した目安
        const actual =
            mapboxRouteLegs.get(routeLegKey(from, to));
        const walk =
            actual
                ? formatWalk(actual.distance, actual.duration / 60)
                : estimateWalk(meters);

        isFar =
            meters >= TRANSIT_SUGGEST_METERS;

        if (actual) {
            leg.classList.add("has-route-color");
            leg.style.setProperty("--leg-color", actual.color);
        }

        const notes = [];
        if (!actual) notes.push("目安");
        if (isFar) notes.push("電車がおすすめ");

        info.textContent =
            `徒歩 ${walk.distanceText}・${walk.timeText}` +
            (notes.length > 0 ? "（" + notes.join("・") + "）" : "");
    } else {
        // 現在地から生成したルートなら、その道のりと時間も出す
        const actual =
            mapboxRouteLegs.get(routeLegKey(null, to));

        if (actual) {
            const walk = formatWalk(actual.distance, actual.duration / 60);
            leg.classList.add("has-route-color");
            leg.style.setProperty("--leg-color", actual.color);
            info.textContent =
                `現在地から 徒歩 ${walk.distanceText}・${walk.timeText}`;
        } else {
            info.textContent =
                "現在地から";
        }
    }

    const transit =
        document.createElement(
            "a"
        );

    transit.className =
        "route-leg-transit" +
        (isFar ? " is-recommended" : "");

    transit.href =
        buildTransitUrl(from, to);

    transit.target =
        "_blank";

    transit.rel =
        "noopener";

    transit.textContent =
        "🚃 電車で";

    transit.setAttribute(
        "aria-label",
        `「${to.name}」まで${from ? `「${from.name}」から` : "現在地から"}電車・バスで行く（Googleマップの乗換案内を開く）`
    );

    leg.append(
        info,
        transit
    );

    // 現在地からの区間は × で外せる（1か所目から出発する）
    if (!from) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "route-origin-remove";
        remove.textContent = "×";
        remove.title = "現在地からの出発を外す";
        remove.setAttribute("aria-label", "現在地からの出発を外す（1か所目から出発する）");
        remove.addEventListener("click", function () {
            setRouteFromCurrent(false);
        });
        leg.append(remove);
    }

    return leg;
}

// 現在地から出発しない時に、1か所目の上に出す「＋ 現在地から出発する」
function createRouteOriginAdd() {
    const row = document.createElement("div");
    row.className = "route-leg route-origin-off";

    const add = document.createElement("button");
    add.type = "button";
    add.className = "route-origin-add";
    add.textContent = "＋ 現在地から出発する";
    add.addEventListener("click", function () {
        setRouteFromCurrent(true);
    });

    row.append(add);
    return row;
}

// =========================================================
// ルートを現在地から出発するか（ルート案内の「現在地から」の × で外せる。端末に覚えておく）
// 外すと、1か所目から出発する（地図の道順・Googleマップの案内も）
// =========================================================
const ROUTE_FROM_CURRENT_KEY = "seitiRouteFromCurrent";

let routeFromCurrent = (function () {
    try {
        return localStorage.getItem(ROUTE_FROM_CURRENT_KEY) !== "0";
    } catch (error) {
        return true;
    }
})();

function setRouteFromCurrent(on) {
    routeFromCurrent = on;
    try {
        if (on) {
            localStorage.removeItem(ROUTE_FROM_CURRENT_KEY);
        } else {
            localStorage.setItem(ROUTE_FROM_CURRENT_KEY, "0");
        }
    } catch (error) {
        // 覚えておけない環境では、開いている間だけ変える
    }

    updateRouteList();

    // 道順を地図に出していれば、出発地を変えて出し直す
    if (isMapboxRouteActive) {
        generateMapboxRoute();
    }

    window.showToast(on ? "現在地から出発します" : "1か所目から出発します");
}


// =========================================================
// ルートの順番を入れ替える
// 順番変更後、Mapboxのルートを再生成する
// =========================================================
window.moveRouteSpot =
    function (fromIndex, toIndex) {
        if (
            fromIndex === toIndex ||
            toIndex < 0 ||
            toIndex >= selectedSpots.length
        ) {
            return;
        }

        const moved =
            selectedSpots.splice(
                fromIndex,
                1
            )[0];

        selectedSpots.splice(
            toIndex,
            0,
            moved
        );

        // ルート案内リストを更新
        updateRouteList();

        // Mapboxのルート表示中なら、変更後の順番で再生成
        if (isMapboxRouteActive) {
            generateMapboxRoute();
        }
    };


// ドラッグ中の項目を、指（マウス）の位置に合わせて一覧の中で動かす
function startRouteDrag(event) {
    const item =
        event.currentTarget.closest(
            ".routeItem"
        );

    const routeList =
        document.getElementById(
            "routeList"
        );

    const fromIndex =
        Number(
            item.dataset.index
        );

    event.preventDefault();

    item.classList.add(
        "dragging"
    );

    // 並べ替え中は区間の表示を隠す（離すと描き直す）
    routeList.classList.add(
        "is-dragging"
    );

    function onMove(moveEvent) {
        const siblings =
            Array.from(
                routeList.querySelectorAll(
                    ".routeItem:not(.dragging)"
                )
            );

        // 指より下にある最初の項目の手前へ入れる
        const next =
            siblings.find(
                function (sibling) {
                    const rect =
                        sibling.getBoundingClientRect();

                    return (
                        moveEvent.clientY <
                        rect.top + rect.height / 2
                    );
                }
            );

        routeList.insertBefore(
            item,
            next || null
        );

        // 一覧の端に来たら自動でスクロールする
        const listRect =
            routeList.getBoundingClientRect();

        if (moveEvent.clientY < listRect.top + 24) {
            routeList.scrollTop -= 8;
        } else if (moveEvent.clientY > listRect.bottom - 24) {
            routeList.scrollTop += 8;
        }
    }

    function onEnd() {
        document.removeEventListener(
            "pointermove",
            onMove
        );

        document.removeEventListener(
            "pointerup",
            onEnd
        );

        document.removeEventListener(
            "pointercancel",
            onEnd
        );

        const toIndex =
            Array.from(
                routeList.querySelectorAll(
                    ".routeItem"
                )
            ).indexOf(
                item
            );

        item.classList.remove(
            "dragging"
        );

        routeList.classList.remove(
            "is-dragging"
        );

        if (toIndex === fromIndex) {
            updateRouteList();
        } else {
            window.moveRouteSpot(
                fromIndex,
                toIndex
            );
        }
    }

    document.addEventListener(
        "pointermove",
        onMove
    );

    document.addEventListener(
        "pointerup",
        onEnd
    );

    document.addEventListener(
        "pointercancel",
        onEnd
    );
}

// 案内ルートの記録はアカウントごとに分けて端末に置く（ログインしていない時は「guest」）
// ※ 以前は全員で1つ（googleMapsRouteHistory）だったため、同じ端末で別のアカウントに
//   ログインすると、その人の案内が見えていた。だれの案内か分からないので、残っていれば消す
// Googleマップは押した時にすぐ開く（待つと新しいタブを開けない）ので、ログインしている人は先に調べておく
let routeHistoryUid = null;
getCurrentUser().then(function (user) {
    routeHistoryUid = user ? user.uid : null;
}).catch(function () {
    routeHistoryUid = null;
});

function getRouteHistoryKey() {
    try {
        localStorage.removeItem("googleMapsRouteHistory");
    } catch (error) {
        // 消せない環境では何もしない
    }
    return "googleMapsRouteHistory:" + (routeHistoryUid || "guest");
}

// =========================================================
// Googleマップへ渡す＋ルート情報をローカルに保存
// =========================================================
window.openGoogleMapsRoute = function () {

    if (selectedSpots.length === 0) {
        window.showToast(
            "行きたい場所を追加してください",
            "error"
        );

        return;
    }

    const locations = selectedSpots.map(
        function (spot) {
            return `${spot.latitude},${spot.longitude}`;
        }
    );

    const destination =
        locations[locations.length - 1];

    // 現在地から出発しない時（2か所以上）は、1か所目を出発地にする。それ以外は Googleマップが現在地から出発する
    const origin =
        !routeFromCurrent && locations.length >= 2
            ? locations[0]
            : null;

    const waypoints = locations
        .slice(origin ? 1 : 0, -1)
        .join("|");

    let url =
        "https://www.google.com/maps/dir/?" +
        "api=1" +
        (origin ? `&origin=${encodeURIComponent(origin)}` : "") +
        `&destination=${encodeURIComponent(destination)}`;

    if (waypoints) {
        url +=
            `&waypoints=${encodeURIComponent(waypoints)}`;
    }

    url += "&travelmode=walking";


    // =====================================================
    // ルート情報をローカルに保存
    // =====================================================
    const routeData = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,

        // 保存日時
        savedAt: new Date().toISOString(),

        // 選択したスポット情報
        spots: selectedSpots.map(
            function (spot) {
                return { ...spot };
            }
        ),

        // 目的地・経由地
        destination: destination,
        waypoints: locations.slice(0, -1),

        // 移動方法
        travelMode: "walking",

        // GoogleマップのURL
        googleMapsUrl: url
    };

    try {
        const history = JSON.parse(
            localStorage.getItem(getRouteHistoryKey()) || "[]"
        );

        // 新しい履歴を先頭に追加
        const updatedHistory = Array.isArray(history)
            ? history
            : [];

        updatedHistory.unshift(routeData);

        // 増えすぎないよう、新しいものから50件までにする
        localStorage.setItem(
            getRouteHistoryKey(),
            JSON.stringify(updatedHistory.slice(0, 50))
        );

    } catch (error) {
        console.error(
            "ルート履歴の保存に失敗しました",
            error
        );
    }


    // =====================================================
    // Googleマップを開く
    // =====================================================
    window.open(url, "_blank");
};

// =========================================================
// Mapboxでルートを生成して地図上に表示
// ルート案内のスポットを上から順に通る
// =========================================================

const MAPBOX_ROUTE_SOURCE_ID = "selected-spots-route";
const MAPBOX_ROUTE_LAYER_ID = "selected-spots-route-line";
const MAPBOX_ROUTE_ARROW_LAYER_ID = "selected-spots-route-arrow";
const MAPBOX_ROUTE_ARROW_IMAGE = "selected-spots-route-arrow";

// 歩き終えた区間（ルートの聖地に着いた・スタンプを取った所まで）を、太くはっきり塗る線
const MAPBOX_ROUTE_DONE_SOURCE_ID = "selected-spots-route-done";
const MAPBOX_ROUTE_DONE_LAYER_ID = "selected-spots-route-done-line";
// 道順を出した時の回る地点（現在地 → 1か所目 → …）と区間ごとの線
let mapboxRoutePoints = [];
let mapboxRouteLegFeatures = [];
// 今の塗った区間（同じなら描き直さない）
let routeDoneKey = "";

// 着いた聖地まで、区間を塗る（animate：新しく塗る時は1番目から伸ばして描く）
function updateRouteProgress(animate) {
    if (!map.getSource(MAPBOX_ROUTE_DONE_SOURCE_ID)) {
        return;
    }
    const done = isMapboxRouteActive
        ? mapboxRouteLegFeatures.filter(function (feature) {
            const to = mapboxRoutePoints[feature.properties.index + 1];
            return to && routeReachedIds.has(String(to.id));
        })
        : [];
    const key = done.map(function (feature) { return feature.properties.index; }).join(",");
    if (key === routeDoneKey) {
        return;
    }
    routeDoneKey = key;
    setRouteLine(MAPBOX_ROUTE_DONE_SOURCE_ID, done, animate);
    map.getContainer().dataset.routeDone = key;
}

// 「地図上にルートを生成」を押す前の、回る順に聖地を結ぶ線（道に沿った線。読めない間は直線）
const ROUTE_PREVIEW_SOURCE_ID = "selected-spots-preview";
const ROUTE_PREVIEW_LAYER_ID = "selected-spots-preview-line";
const ROUTE_PREVIEW_ARROW_LAYER_ID = "selected-spots-preview-arrow";

// 進む向きの矢印（右向きの「›」。白い矢印に濃い縁取り）
function createRouteArrowImage() {
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    context.lineCap = "round";
    context.lineJoin = "round";
    const draw = function (color, width) {
        context.strokeStyle = color;
        context.lineWidth = width;
        context.beginPath();
        context.moveTo(10, 7);
        context.lineTo(22, 16);
        context.lineTo(10, 25);
        context.stroke();
    };
    draw("rgba(0, 0, 0, .55)", 8);
    draw("#ffffff", 4);
    return context.getImageData(0, 0, size, size);
}

// ルート表示状態
let isMapboxRouteActive = false;
let mapboxRouteSpotIds = new Set();
// 何回目のルート生成か（順番を続けて入れ替えた時、古い答えで線を描かないため）
let mapboxRouteRequest = 0;

// ルート表示中は、ルートに含まれるスポットだけを表示
function applyMapboxRouteSpotVisibility() {
    const filteredSpots = filterSpots();

    currentSpots = isMapboxRouteActive
        ? filteredSpots.filter(function (spot) {
            return mapboxRouteSpotIds.has(String(spot.id));
        })
        : filteredSpots;

    drawMarkers(currentSpots);
}

// ルート生成・解除ボタンの表示を更新
function updateMapboxRouteButtons() {
    const generateButton = document.getElementById(
        "generate-mapbox-route"
    );

    const clearButton = document.getElementById(
        "clear-mapbox-route"
    );

    if (generateButton) {
        generateButton.textContent = isMapboxRouteActive
            ? "道順を消す"
            : "🚶 道順を地図に出す";

        generateButton.disabled = false;
        generateButton.setAttribute(
            "aria-pressed",
            String(isMapboxRouteActive)
        );
    }

    if (clearButton) {
        clearButton.hidden = !isMapboxRouteActive;
    }
}

// Mapboxルートを解除
function unsetMapboxRoute(showMessage = true) {
    // 頼んでいる途中のルートがあれば、届いても使わない（消した後に線が残らないように）
    mapboxRouteRequest++;
    isMapboxRouteActive = false;
    mapboxRouteSpotIds.clear();
    mapboxRouteLegs.clear();
    updateRouteList();

    clearMapboxRoute();
    applyMapboxRouteSpotVisibility();
    updateMapboxRouteButtons();

    if (showMessage) {
        window.showToast("道順を消しました");
    }
}

// ---------- 線を、始まりから回る順に伸ばして描く ----------
const routeLineAnimations = {};

// 2点の間の長さ（線を伸ばす割合を決めるだけなので、平面の近似でよい）
function lineSegmentLength(from, to) {
    const dx = (to[0] - from[0]) * Math.cos(from[1] * Math.PI / 180);
    const dy = to[1] - from[1];
    return Math.hypot(dx, dy);
}

function lineLength(coordinates) {
    let total = 0;
    for (let i = 1; i < coordinates.length; i++) {
        total += lineSegmentLength(coordinates[i - 1], coordinates[i]);
    }
    return total;
}

// features（回る順）を、始まりから length の長さまでで切る
function sliceRouteLines(features, lengths, length) {
    const result = [];
    let remaining = length;

    for (let i = 0; i < features.length && remaining > 0; i++) {
        if (remaining >= lengths[i]) {
            result.push(features[i]);
            remaining -= lengths[i];
            continue;
        }

        const coordinates = features[i].geometry.coordinates;
        const partial = [coordinates[0]];
        for (let j = 1; j < coordinates.length && remaining > 0; j++) {
            const segment = lineSegmentLength(coordinates[j - 1], coordinates[j]);
            if (segment <= remaining) {
                partial.push(coordinates[j]);
                remaining -= segment;
            } else {
                const ratio = remaining / segment;
                partial.push([
                    coordinates[j - 1][0] + (coordinates[j][0] - coordinates[j - 1][0]) * ratio,
                    coordinates[j - 1][1] + (coordinates[j][1] - coordinates[j - 1][1]) * ratio
                ]);
                remaining = 0;
            }
        }
        if (partial.length >= 2) {
            result.push(Object.assign({}, features[i], {
                geometry: { type: "LineString", coordinates: partial }
            }));
        }
        remaining = 0;
    }

    return result;
}

// 線の source に features を入れる。animate なら始まりから伸ばして描く（動きを減らす設定の人にはすぐ全部）
function setRouteLine(sourceId, features, animate) {
    cancelAnimationFrame(routeLineAnimations[sourceId]);

    const source = map.getSource(sourceId);
    if (!source) {
        return;
    }

    const full = { type: "FeatureCollection", features: features };
    const lengths = features.map(function (feature) {
        return lineLength(feature.geometry.coordinates);
    });
    const total = lengths.reduce(function (sum, value) { return sum + value; }, 0);

    if (!animate || prefersReducedMotion() || total === 0) {
        source.setData(full);
        return;
    }

    // 区間が多いほど少し長く（最長 1.8 秒）
    const duration = Math.min(1800, 700 + features.length * 250);
    const startTime = performance.now();

    const frame = function (now) {
        const progress = Math.min(1, (now - startTime) / duration);
        if (progress >= 1) {
            source.setData(full);
            return;
        }
        const eased = 1 - Math.pow(1 - progress, 3);
        source.setData({
            type: "FeatureCollection",
            features: sliceRouteLines(features, lengths, total * eased)
        });
        routeLineAnimations[sourceId] = requestAnimationFrame(frame);
    };

    source.setData({ type: "FeatureCollection", features: [] });
    routeLineAnimations[sourceId] = requestAnimationFrame(frame);
}

// 回る順に結ぶ線の道のり（聖地の並び → 道に沿った線の座標）。同じ並びでは頼み直さない
const routePreviewCache = new Map();
let routePreviewTimer = null;
// 今描いている線の聖地の並び（同じなら描き直さない）
let routePreviewShownKey = "";

function getRoutePreviewKey() {
    return selectedSpots.map(function (spot) {
        return `${spot.longitude},${spot.latitude}`;
    }).join(";");
}

// ルート案内の聖地を回る順に、道に沿った線で結ぶ（道に沿ったルートを出している間は出さない）
// 並びが変わったら線を消して道のりを頼み、届いたら1番目から伸ばして描く。頼めなかった時は直線で結ぶ
function updateRoutePreview() {
    setupMapboxRouteLayer();
    if (!map.getSource(ROUTE_PREVIEW_SOURCE_ID)) {
        return;
    }

    if (isMapboxRouteActive || selectedSpots.length < 2) {
        clearTimeout(routePreviewTimer);
        routePreviewShownKey = "";
        setRouteLine(ROUTE_PREVIEW_SOURCE_ID, [], false);
        return;
    }

    const coordinates = getRoutePreviewKey();
    if (coordinates === routePreviewShownKey) {
        return;
    }

    clearTimeout(routePreviewTimer);

    const draw = function (line) {
        routePreviewShownKey = coordinates;
        setRouteLine(
            ROUTE_PREVIEW_SOURCE_ID,
            [{
                type: "Feature",
                properties: {},
                geometry: { type: "LineString", coordinates: line }
            }],
            true
        );
    };

    if (routePreviewCache.has(coordinates)) {
        draw(routePreviewCache.get(coordinates));
        return;
    }

    routePreviewShownKey = "";
    setRouteLine(ROUTE_PREVIEW_SOURCE_ID, [], false);

    const straight = selectedSpots.map(function (spot) {
        return [Number(spot.longitude), Number(spot.latitude)];
    });

    // 待っている間に並びが変わっていなければ描く
    const stillCurrent = function () {
        return getRoutePreviewKey() === coordinates && !isMapboxRouteActive;
    };

    // 続けて聖地を入れた時に何度も頼まないよう、少し待ってから頼む
    routePreviewTimer = setTimeout(async function () {
        let line = null;
        try {
            const data = await fetchWalkingRoute(coordinates, false);
            line = data.code === "Ok" && data.routes && data.routes[0] &&
                data.routes[0].geometry && data.routes[0].geometry.coordinates;
        } catch (error) {
            console.warn("回る順に結ぶ道のりを読めませんでした（直線で出します）:", error);
        }

        if (line && line.length >= 2) {
            routePreviewCache.set(coordinates, line);
        }
        if (stillCurrent()) {
            draw(line && line.length >= 2 ? line : straight);
        }
    }, 400);
}

// ルートの線を地図に登録
function setupMapboxRouteLayer() {
    if (!map.isStyleLoaded()) {
        return;
    }

    if (!map.getSource(ROUTE_PREVIEW_SOURCE_ID)) {
        // 地図のスタイルを読み直した時は、線を描き直す
        routePreviewShownKey = "";
        map.addSource(ROUTE_PREVIEW_SOURCE_ID, {
            type: "geojson",
            data: {
                type: "FeatureCollection",
                features: []
            }
        });
    }

    // すでに存在する場合は重複登録しない
    if (!map.getSource(MAPBOX_ROUTE_SOURCE_ID)) {
        map.addSource(MAPBOX_ROUTE_SOURCE_ID, {
            type: "geojson",
            data: {
                type: "FeatureCollection",
                features: []
            }
        });
    }

    if (!map.getSource(MAPBOX_ROUTE_DONE_SOURCE_ID)) {
        routeDoneKey = "";
        map.addSource(MAPBOX_ROUTE_DONE_SOURCE_ID, {
            type: "geojson",
            data: {
                type: "FeatureCollection",
                features: []
            }
        });
    }

    // 進む向きの矢印の画像
    if (!map.hasImage(MAPBOX_ROUTE_ARROW_IMAGE)) {
        map.addImage(MAPBOX_ROUTE_ARROW_IMAGE, createRouteArrowImage());
    }

    if (!map.getLayer(ROUTE_PREVIEW_LAYER_ID)) {
        map.addLayer({
            id: ROUTE_PREVIEW_LAYER_ID,
            type: "line",
            source: ROUTE_PREVIEW_SOURCE_ID,
            layout: {
                "line-join": "round",
                "line-cap": "round"
            },
            paint: {
                "line-color": "#1976D2",
                "line-width": 4,
                "line-opacity": 0.7
            }
        });
    }

    if (!map.getLayer(ROUTE_PREVIEW_ARROW_LAYER_ID)) {
        map.addLayer({
            id: ROUTE_PREVIEW_ARROW_LAYER_ID,
            type: "symbol",
            source: ROUTE_PREVIEW_SOURCE_ID,
            layout: {
                "symbol-placement": "line",
                "symbol-spacing": 90,
                "icon-image": MAPBOX_ROUTE_ARROW_IMAGE,
                "icon-size": 0.45,
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
                "icon-rotation-alignment": "map"
            }
        });
    }

    if (!map.getLayer(MAPBOX_ROUTE_LAYER_ID)) {
        map.addLayer({
            id: MAPBOX_ROUTE_LAYER_ID,
            type: "line",
            source: MAPBOX_ROUTE_SOURCE_ID,
            layout: {
                "line-join": "round",
                "line-cap": "round"
            },
            paint: {
                // 区間ごとの色（1→2、2→3…）
                "line-color": ["coalesce", ["get", "color"], "#1976D2"],
                "line-width": 5,
                "line-opacity": 0.9,
                // 進む向きの右側に少しずらす（行きと帰りで同じ道を通っても重ならない）
                "line-offset": 3
            }
        });
    }

    // 歩き終えた区間：同じ色で太く、白い縁を付けて塗る（道順の線の上、矢印の下）
    if (!map.getLayer(MAPBOX_ROUTE_DONE_LAYER_ID)) {
        map.addLayer({
            id: MAPBOX_ROUTE_DONE_LAYER_ID,
            type: "line",
            source: MAPBOX_ROUTE_DONE_SOURCE_ID,
            layout: {
                "line-join": "round",
                "line-cap": "round"
            },
            paint: {
                "line-color": ["coalesce", ["get", "color"], "#1976D2"],
                "line-width": 9,
                "line-opacity": 1,
                "line-offset": 3
            }
        });
    }

    if (!map.getLayer(MAPBOX_ROUTE_ARROW_LAYER_ID)) {
        map.addLayer({
            id: MAPBOX_ROUTE_ARROW_LAYER_ID,
            type: "symbol",
            source: MAPBOX_ROUTE_SOURCE_ID,
            layout: {
                "symbol-placement": "line",
                "symbol-spacing": 70,
                "icon-image": MAPBOX_ROUTE_ARROW_IMAGE,
                "icon-size": 0.5,
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
                "icon-rotation-alignment": "map",
                // 線と同じだけ右にずらす（矢印の画像の「下」が進む向きの右）
                "icon-offset": [0, 6]
            }
        });
    }
}

// 生成済みルートを消す
function clearMapboxRoute() {
    setRouteLine(MAPBOX_ROUTE_SOURCE_ID, [], false);
    mapboxRouteLegFeatures = [];
    mapboxRoutePoints = [];
    routeDoneKey = "";
    setRouteLine(MAPBOX_ROUTE_DONE_SOURCE_ID, [], false);
    map.getContainer().dataset.routeDone = "";
}

// Mapbox Directions API に、聖地を順に通る徒歩の道のりを頼む（coordinates は「経度,緯度;経度,緯度…」）
// withSteps：区間の中の道のり（steps）も受け取る（回る順に結ぶ線だけなら要らない）
async function fetchWalkingRoute(coordinates, withSteps) {
    const url =
        "https://api.mapbox.com/directions/v5/mapbox/walking/" +
        coordinates +
        "?geometries=geojson" +
        "&overview=full" +
        // 区間ごとに線を分けて色を変えるため、区間の中の道のり（steps）も受け取る
        // （船の区間かどうかも steps で分かる）
        "&steps=" + (withSteps ? "true" : "false") +
        "&access_token=" +
        encodeURIComponent(mapboxgl.accessToken);

    // 徒歩でも、川や海の近くでは渡し船の航路を使うことがあるので、船を除いて頼む
    // （船を使わないと行けない区間があって断られた時は、除かずに頼み直す）
    let response = await fetch(url + "&exclude=ferry");
    if (response.status === 422) {
        response = await fetch(url);
    }

    if (!response.ok) {
        throw new Error(
            `Directions API エラー: ${response.status}`
        );
    }

    return response.json();
}

// 現在地から歩くルートにする距離の上限（これより1か所目が遠ければ、1か所目から作る）
const ROUTE_ORIGIN_MAX_METERS = 20000;

// ルートの出発地にする現在地（取れなければ null。地図の現在地ボタンで取った位置を先に使う）
function getRouteOrigin() {
    const last = geolocate && geolocate._lastKnownPosition;
    if (last && last.coords) {
        return Promise.resolve({ latitude: last.coords.latitude, longitude: last.coords.longitude });
    }
    if (!navigator.geolocation) {
        return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
        navigator.geolocation.getCurrentPosition(
            function (position) {
                resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude });
            },
            function () {
                resolve(null);
            },
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
        );
    });
}

// Mapbox Directions APIでルートを生成
async function generateMapboxRoute() {
    const button = document.getElementById(
        "generate-mapbox-route"
    );

    if (selectedSpots.length === 0) {
        window.showToast(
            "行きたい場所を追加してください",
            "error"
        );
        return;
    }

    const request = ++mapboxRouteRequest;

    // 座標が有効なスポットだけを使う
    const routeSpots = selectedSpots.filter(function (spot) {
        return (
            Number.isFinite(Number(spot.longitude)) &&
            Number.isFinite(Number(spot.latitude)) &&
            Number(spot.longitude) >= -180 &&
            Number(spot.longitude) <= 180 &&
            Number(spot.latitude) >= -90 &&
            Number(spot.latitude) <= 90
        );
    });

    if (routeSpots.length !== selectedSpots.length) {
        window.showToast(
            "座標が正しくないスポットがあります",
            "error"
        );
        return;
    }

    const originalText = button.textContent;

    button.disabled = true;
    button.textContent = "道順を調べています…";

    try {
        // 現在地から歩くルートにする（外している・取れない・1か所目から遠すぎる時は、1か所目から作る）
        const position = routeFromCurrent ? await getRouteOrigin() : null;
        if (request !== mapboxRouteRequest) {
            return;
        }
        const origin =
            position &&
            getDistanceMeters(position, routeSpots[0]) <= ROUTE_ORIGIN_MAX_METERS
                ? { id: "current", name: "現在地", latitude: position.latitude, longitude: position.longitude }
                : null;

        if (!origin && routeSpots.length < 2) {
            // 前に作ったルートが出ていれば消す（消した聖地を通るルートを残さない）
            if (isMapboxRouteActive) {
                unsetMapboxRoute(false);
            }
            window.showToast(
                !routeFromCurrent
                    ? "1か所だけでは道順を作れません。2か所以上追加するか、「現在地から出発する」を押してください"
                    : position
                        ? "現在地から遠いため、ルートを作れません。2か所以上追加してください"
                        : "現在地を取得できないため、ルートを作れません。2か所以上追加してください",
                "error"
            );
            return;
        }

        // 回る地点（現在地 → 1か所目 → 2か所目…）
        const routePoints = origin ? [origin].concat(routeSpots) : routeSpots;

        // 地図のスタイル読み込みが終わるまで待つ
        if (!map.isStyleLoaded()) {
            await new Promise(function (resolve) {
                map.once("idle", resolve);
            });
        }

        setupMapboxRouteLayer();

        // ルート案内リストの順番をそのまま使用
        // Mapboxの座標形式は「経度,緯度」
        const coordinates = routePoints.map(function (spot) {
            return `${spot.longitude},${spot.latitude}`;
        }).join(";");

        const data = await fetchWalkingRoute(coordinates, true);

        // 待っている間に、もっと新しい順番で頼み直していれば、この答えは使わない
        if (request !== mapboxRouteRequest) {
            return;
        }

        if (
            data.code !== "Ok" ||
            !data.routes ||
            data.routes.length === 0
        ) {
            throw new Error(
                data.message || "ルートが見つかりませんでした"
            );
        }

        const route = data.routes[0];

        // それでも船の区間が残った時（橋やトンネルが無い）は、出来上がりの知らせに書き添える
        const usesFerry = (route.legs || []).some(function (leg) {
            return (leg.steps || []).some(function (step) { return step.mode === "ferry"; });
        });

        // 道路に沿った経路を、区間ごとに色を変えて地図上の線として表示
        const legFeatures = (route.legs || []).map(function (leg, index) {
            const coordinates = [];
            (leg.steps || []).forEach(function (step) {
                ((step.geometry && step.geometry.coordinates) || []).forEach(function (coord) {
                    const last = coordinates[coordinates.length - 1];
                    if (!last || last[0] !== coord[0] || last[1] !== coord[1]) coordinates.push(coord);
                });
            });
            return {
                type: "Feature",
                properties: { index: index, color: routeLegColor(index) },
                geometry: { type: "LineString", coordinates: coordinates }
            };
        }).filter(function (feature) {
            return feature.geometry.coordinates.length >= 2;
        });

        // 1番目の聖地から順に、線を伸ばして描く
        setRouteLine(
            MAPBOX_ROUTE_SOURCE_ID,
            // 区間に分けられなかった時は、全体を1本の線で出す
            legFeatures.length > 0
                ? legFeatures
                : [{ type: "Feature", properties: { index: 0 }, geometry: route.geometry }],
            true
        );

        isMapboxRouteActive = true;

        // 着いた聖地まで区間を塗る（もう着いている所があれば、すぐ塗る）
        mapboxRoutePoints = routePoints;
        mapboxRouteLegFeatures = legFeatures;
        routeDoneKey = "";
        updateRouteProgress(false);

        mapboxRouteSpotIds = new Set(
            routeSpots.map(function (spot) {
                return String(spot.id);
            })
        );

        applyMapboxRouteSpotVisibility();
        updateMapboxRouteButtons();

        // 全スポットが画面に収まるよう地図を調整
        const bounds = new mapboxgl.LngLatBounds();

        route.geometry.coordinates.forEach(function (coord) {
            bounds.extend(coord);
        });

        map.fitBounds(bounds, {
            padding: getOverviewPadding(),
            maxZoom: 16,
            duration: 800
        });

        // 区間ごとの道のりと時間を、ルート案内の区間の表示に使う
        mapboxRouteLegs.clear();
        (route.legs || []).forEach(function (leg, index) {
            // 現在地からの区間は from を null にする（ルート案内の「現在地から」の区間）
            const from = origin && index === 0 ? null : routePoints[index];
            const to = routePoints[index + 1];
            if (to) {
                mapboxRouteLegs.set(routeLegKey(from, to), {
                    distance: leg.distance,
                    duration: leg.duration,
                    color: routeLegColor(index)
                });
            }
        });
        updateRouteList();

        const distanceKm = (route.distance / 1000).toFixed(1);

        window.showToast(
            `${origin ? "現在地からの" : ""}道順を出しました（約${distanceKm}km・徒歩約${formatMinutes(route.duration / 60)}）` +
            (usesFerry ? "。歩いて渡れない所があるため、船の区間を含みます" : "")
        );

    } catch (error) {
        console.error("ルート生成に失敗しました:", error);

        window.showToast(
            "道順を調べられませんでした。通信状態やスポットの座標を確認してください",
            "error"
        );

    } finally {
        // 新しい頼み直しを待っている間は、ボタンをそのままにする
        if (request === mapboxRouteRequest) {
            button.disabled = false;
            updateMapboxRouteButtons();
        }
    }
}

// ルート生成・解除ボタンのクリック処理
document
    .getElementById("generate-mapbox-route")
    ?.addEventListener("click", function () {
        if (isMapboxRouteActive) {
            unsetMapboxRoute();
        } else {
            generateMapboxRoute();
        }
    });



// 地図のスタイルが切り替わった場合にも線を再登録する
map.on("style.load", function () {
    setupMapboxRouteLayer();
    updateRoutePreview();
    // 歩き終えた区間も描き直す
    routeDoneKey = "";
    updateRouteProgress(false);
});

// =========================================================
// HTML読み込み後に経路ボタンを接続
// =========================================================
// type="module" はHTML読み込み後に実行されるので、待たずにそのまま接続できる
document
    .getElementById(
        "open-google-route"
    )
    ?.addEventListener(
        "click",
        window.openGoogleMapsRoute
    );

document
    .getElementById(
        "clear-route"
    )
    ?.addEventListener(
        "click",
        function () {
            removeWithUndo(
                "ルートを全削除しました",
                window.clearSelectedSpots
            );
        }
    );


// =========================================================
// ルートを保存する（DBの root）
// 保存したルートは「お気に入り・ルート・履歴」画面から開ける
// =========================================================
let lastSavedRouteKey = "";
let isSavingRoute = false;

function getRouteKey() {
    return selectedSpots
        .map(
            function (spot) {
                return spot.id;
            }
        )
        .join(",");
}

// =========================================================
// ルートを人に送る（map.html?route=ID,ID&name=名前 のリンク。開いた人の地図に同じ順番で入る）
// =========================================================
function getRouteShareName() {
    const titles =
        [...new Set(
            selectedSpots.map(
                function (item) {
                    const spot = findSpotById(item.id);
                    return spot ? getTitleName(spot) : "";
                }
            )
        )].filter(Boolean);

    return titles.length === 1
        ? `「${titles[0]}」の巡礼ルート`
        : "聖地巡礼ルート";
}

function getRouteShareURL(name) {
    const url = new URL("map.html", location.href);
    url.searchParams.set("route", getRouteKey());
    url.searchParams.set("name", name);
    return url.href;
}

async function shareRoute() {
    if (selectedSpots.length === 0) {
        return;
    }

    const name = getRouteShareName();
    const url = getRouteShareURL(name);
    const text =
        `${name}（${selectedSpots.length}か所：` +
        selectedSpots.map(function (item) { return item.name; }).join("→") +
        "）";

    if (navigator.share) {
        try {
            await navigator.share({ title: name, text: text, url: url });
            return;
        } catch (error) {
            // 共有メニューを閉じただけの時は何もしない
            if (error && error.name === "AbortError") {
                return;
            }
        }
    }

    try {
        await navigator.clipboard.writeText(text + "\n" + url);
        window.showToast("ルートのリンクをコピーしました。LINE などに貼って送れます");
    } catch (error) {
        window.prompt("このリンクをコピーしてください", url);
    }
}

document
    .getElementById(
        "share-route"
    )
    ?.addEventListener(
        "click",
        shareRoute
    );

// 出かける前に、ルートの聖地のまわりの地図を圏外用に端末に残す（offline-map.js）
document
    .getElementById("save-route-map")
    ?.addEventListener("click", async function () {
        const button = this;
        if (selectedSpots.length === 0) {
            return;
        }
        if (navigator.onLine === false) {
            window.showToast("圏外のため、地図を保存できません。電波のある所で押してください", "error");
            return;
        }
        button.disabled = true;
        window.showToast("圏外用に、ルートの周りの地図を保存しています…");
        let lastShown = 0;
        try {
            const result = await saveTilesAround(selectedSpots, function (done, total) {
                // 進み具合は、ときどき知らせる
                if (done === total || Date.now() - lastShown > 800) {
                    lastShown = Date.now();
                    window.showToast("地図を保存しています… " + done + " / " + total);
                }
            });
            window.showToast(
                result.regions === 0
                    ? "このルートのまわりの地図は、まだ用意していません"
                    : result.saved > 0
                        ? "ルートの周りの地図を保存しました。圏外でも地図が出ます"
                        : "ルートの周りの地図は、もう保存してあります",
                result.regions === 0 ? "error" : ""
            );
        } catch (error) {
            console.error("地図を保存できませんでした:", error);
            window.showToast("地図を保存できませんでした", "error");
        } finally {
            button.disabled = false;
        }
    });

// 今のルートを保存済みなら「保存済み」にする
function updateSaveRouteButton() {
    const button =
        document.getElementById(
            "save-route"
        );

    if (!button) {
        return;
    }

    const saved =
        selectedSpots.length > 0 &&
        getRouteKey() === lastSavedRouteKey;

    button.disabled = saved || isSavingRoute;
    // アイコンはそのまま、下の名前だけ変える
    const label = button.querySelector(".route-action-label") || button;
    label.textContent =
        isSavingRoute
            ? "保存中…"
            : saved
                ? "保存済み"
                : "保存";
}

document
    .getElementById(
        "save-route"
    )
    ?.addEventListener(
        "click",
        async function () {
            if (selectedSpots.length === 0) {
                return;
            }

            if (!(await getCurrentUser())) {
                // ログインしたら、同じルートで地図に戻る（map.html?route=）
                showLoginPrompt(
                    "ルートの保存はログインすると使えます",
                    "map.html?route=" + encodeURIComponent(getRouteKey())
                );
                return;
            }

            const key = getRouteKey();
            isSavingRoute = true;
            updateSaveRouteButton();

            try {
                await saveRoute(
                    selectedSpots.map(
                        function (spot) {
                            return spot.id;
                        }
                    )
                );
                lastSavedRouteKey = key;
                window.showToast(
                    "ルートを保存しました（マイページから開けます）"
                );
            } catch (error) {
                console.error("ルートを保存できませんでした:", error);
                window.showToast(
                    "ルートを保存できませんでした",
                    "error"
                );
            } finally {
                isSavingRoute = false;
                updateSaveRouteButton();
            }
        }
    );
// ==========================================
// デバッグ：マウスがある場所の座標を記録
// ==========================================
window.debugStampMousePosition = null;

map.on(
    "mousemove",

    function (event) {
        window.debugStampMousePosition = {
            latitude:
                event.lngLat.lat,

            longitude:
                event.lngLat.lng
        };
    }
);

// ==========================================
// 聖地の写真が2枚以上ある時：横にすべらせて見るギャラリー（何枚目か・点で分かる）
// 2枚目からは 1枚目の名前に (2)・(3)… を付けて置く（spot-image.js の findSpotPhotos）
// ==========================================
async function setupPhotoGallery(box) {
    if (!box || box.classList.contains("no-image") || box.dataset.gallery) return;
    const first = box.querySelector("img");
    if (!first) return;
    box.dataset.gallery = "checking";

    const photos = await findSpotPhotos(first.getAttribute("src"));
    if (photos.length < 2 || !box.isConnected || box.classList.contains("no-image")) {
        box.dataset.gallery = "single";
        return;
    }
    box.dataset.gallery = String(photos.length);
    box.classList.add("is-gallery");

    const track = document.createElement("div");
    track.className = "popup-gallery";
    track.setAttribute("aria-label", "聖地の写真（" + photos.length + "枚。横にすべらせて見られます）");
    photos.forEach(function (src, index) {
        const image = document.createElement("img");
        image.src = src;
        image.alt = "スポット画像（" + (index + 1) + " / " + photos.length + "）";
        image.dataset.index = String(index);
        if (index > 0) image.loading = "lazy";
        track.appendChild(image);
    });
    first.replaceWith(track);

    // 何枚目か（1 / 5）と、押すとその写真へ移る点
    const count = document.createElement("span");
    count.className = "popup-gallery-count";
    const dots = document.createElement("div");
    dots.className = "popup-gallery-dots";
    photos.forEach(function (_, index) {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "popup-gallery-dot";
        dot.setAttribute("aria-label", (index + 1) + "枚目の写真");
        dot.addEventListener("click", function (event) {
            event.stopPropagation();
            track.scrollTo({ left: index * track.clientWidth, behavior: prefersReducedMotion() ? "auto" : "smooth" });
        });
        dots.appendChild(dot);
    });
    box.append(count, dots);

    const show = function () {
        const index = Math.max(0, Math.min(photos.length - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
        count.textContent = (index + 1) + " / " + photos.length;
        dots.querySelectorAll(".popup-gallery-dot").forEach(function (dot, i) {
            dot.setAttribute("aria-current", String(i === index));
        });
    };
    track.addEventListener("scroll", show, { passive: true });
    show();
}

// ==========================================
// 聖地の詳細の画像を押すと、画面いっぱいに大きく見る（写真が何枚もあれば、‹ › ・なぞる・矢印キーで移る）
// ==========================================
function openImageViewer(srcs, startIndex, alt) {
    const list = Array.isArray(srcs) ? srcs : [srcs];
    let index = Math.max(0, Math.min(list.length - 1, startIndex || 0));

    const viewer = document.createElement("div");
    viewer.className = "image-viewer";
    viewer.setAttribute("role", "dialog");
    viewer.setAttribute("aria-modal", "true");
    viewer.setAttribute("aria-label", "画像を大きく表示");

    const image = document.createElement("img");
    image.alt = alt || "";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "image-viewer-close";
    close.setAttribute("aria-label", "閉じる");
    close.textContent = "×";
    viewer.append(image, close);

    let count = null;
    const move = function (step) {
        index = (index + step + list.length) % list.length;
        show();
    };
    if (list.length > 1) {
        [["image-viewer-prev", "前の写真", "‹", -1], ["image-viewer-next", "次の写真", "›", 1]].forEach(function (item) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = item[0];
            button.setAttribute("aria-label", item[1]);
            button.textContent = item[2];
            button.addEventListener("click", function (event) {
                event.stopPropagation();
                move(item[3]);
            });
            viewer.appendChild(button);
        });
        count = document.createElement("span");
        count.className = "image-viewer-count";
        viewer.appendChild(count);

        // 横になぞって移る
        let startX = null;
        viewer.addEventListener("touchstart", function (event) {
            startX = event.touches[0].clientX;
        }, { passive: true });
        viewer.addEventListener("touchend", function (event) {
            if (startX === null) return;
            const dx = event.changedTouches[0].clientX - startX;
            startX = null;
            if (Math.abs(dx) > 40) {
                viewer.dataset.swiped = "1";
                move(dx < 0 ? 1 : -1);
            }
        });
    }

    function show() {
        image.src = list[index];
        if (count) count.textContent = (index + 1) + " / " + list.length;
    }
    show();

    function onKey(event) {
        if (event.key === "Escape") closeViewer();
        if (list.length > 1 && event.key === "ArrowRight") move(1);
        if (list.length > 1 && event.key === "ArrowLeft") move(-1);
    }
    function closeViewer() {
        viewer.remove();
        document.removeEventListener("keydown", onKey);
    }
    viewer.addEventListener("click", function () {
        // なぞって写真を移った時は閉じない
        if (viewer.dataset.swiped) {
            delete viewer.dataset.swiped;
            return;
        }
        closeViewer();
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(viewer);
    close.focus();
}

document.addEventListener("click", function (event) {
    const image = event.target.closest(".popup-image:not(.no-image) img");
    if (!image) return;
    const gallery = image.closest(".popup-gallery");
    if (gallery) {
        const srcs = Array.from(gallery.querySelectorAll("img")).map(function (item) { return item.currentSrc || item.src; });
        openImageViewer(srcs, Number(image.dataset.index) || 0, image.alt);
    } else {
        openImageViewer(image.currentSrc || image.src, 0, image.alt);
    }
});
