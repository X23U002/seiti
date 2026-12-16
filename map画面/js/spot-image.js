// ==========================================
// 聖地の画像（地図の詳細・管理ページで共通）
// 画像は GitHub のこのリポジトリの map画面/images/spots/ に、作品ごとのフォルダに分けて置く。
//   例：eupho/eupho_s0701.jpg（響け！ユーフォニアムの s0701）
// 使えるのは現地で撮った写真など、使ってよい写真だけ。アニメの場面の画像は著作権上使わない
// （images/spots/anime/ を指していても表示しない）。
// spot の image_url には「images/spots/eupho/eupho_s0701.jpg」のように保存する（画像なしは "no_image"）。
// https:// から始まるURLが入っていれば、そのまま使う
// ==========================================

// 画像を置くフォルダ（map画面/ から見た場所）
export const SPOT_IMAGE_DIR = "images/spots/";

// 画像が無い時の値（古いデータは "not_image" や空文字）。
// アニメの場面の画像（images/spots/anime/）も、著作権上使わないので「画像なし」と同じに扱う
function isNoImage(value) {
    return !value || value === "no_image" || value === "not_image" ||
        /(^|\/)images\/spots\/anime\//.test(String(value));
}

// 管理ページで入力された値を、保存する形にする
// ・フォルダ/ファイル名（eupho/eupho_s0701.jpg） → images/spots/eupho/eupho_s0701.jpg
// ・ファイル名だけ（s11.jpg）             → images/spots/s11.jpg
// ・GitHub の画像ページのURL               → images/spots/ujibashi.jpg
// ・map画面/images/spots/… や ../images/… → images/spots/…
// ・それ以外の https:// のURL              → そのまま
// ・空欄                                   → no_image
export function normalizeSpotImage(input) {
    let value = String(input || "").trim();

    if (isNoImage(value)) {
        return "no_image";
    }

    // GitHub の画像ページ（…/blob/main/map画面/images/spots/a.jpg）や
    // 生データ（raw.githubusercontent.com/…）のURLは、リポジトリの中の場所にする
    const github = value.match(/^https:\/\/(?:github\.com\/[^/]+\/[^/]+\/(?:blob|raw)|raw\.githubusercontent\.com\/[^/]+\/[^/]+)\/[^/]+\/(.+)$/);
    if (github) {
        value = decodeURIComponent(github[1]);
    } else if (/^https?:\/\//i.test(value)) {
        return value;
    }

    value = value
        .replace(/^(\.\.?\/)+/, "")
        .replace(/^\/+/, "")
        .replace(/^map画面\//, "");

    // 「eupho/eupho_s0701.jpg」やファイル名だけなら、画像のフォルダの中にあるものとする
    if (!value.startsWith("images/")) {
        value = SPOT_IMAGE_DIR + value;
    }

    return value;
}

// 表示に使うURL（画像が無ければ空文字）
// html/ の中のページから見た場所にする（地図・管理ページはどちらも html/ にある）
export function getSpotImageSrc(imageUrl) {
    if (isNoImage(imageUrl)) {
        return "";
    }

    if (/^https?:\/\//i.test(imageUrl)) {
        return imageUrl;
    }

    return "../" + encodeURI(String(imageUrl).replace(/^\/+/, ""));
}

// ---------- 1つの聖地に複数の写真 ----------
// 2枚目からは、1枚目と同じ名前に (2)・(3)… を付けて同じフォルダに置く
//   例：tomozaki/tomozaki_s2816.jpg → tomozaki_s2816(2).jpg・tomozaki_s2816(3).jpg …
// かっこの前の空白（Windows で複製すると付く「tomozaki_s2816 (2).jpg」）や全角のかっこでもよい。
// 写真の名前は、写真の一覧 images/spots/photos.json（{ "tomozaki/tomozaki_s2816.jpg": ["tomozaki/tomozaki_s2816(2).jpg", …] }）で知る。
// 無いファイルを読みに行って確かめると、ブラウザに 404 のエラーが出るため。
// 一覧は tools/update_photo_list.py が作る（main に写真を追加すると GitHub Actions が自動で作り直す）
export const MAX_SPOT_PHOTOS = 10;
export const PHOTO_LIST_URL = "../" + SPOT_IMAGE_DIR + "photos.json";

// 1枚目の画像の URL（getSpotImageSrc の値）から、n 枚目の URL を作る（作れなければ空文字）
export function numberedPhotoSrc(src, number) {
    const match = /^(.*?)(\.[A-Za-z0-9]+)$/.exec(String(src || ""));
    if (!match || /^https?:\/\//i.test(src)) return "";
    return match[1] + "(" + number + ")" + match[2];
}

let photoList = null;

// 写真の一覧を1回だけ読む（読めなければ空。その時は1枚目だけを出す）
function loadPhotoList() {
    if (!photoList) {
        photoList = fetch(PHOTO_LIST_URL)
            .then(function (response) { return response.ok ? response.json() : {}; })
            .then(function (list) { return list && typeof list === "object" ? list : {}; })
            .catch(function () { return {}; });
    }
    return photoList;
}

// getSpotImageSrc の値（../images/spots/tomozaki/a.jpg）→ 一覧での名前（tomozaki/a.jpg）
function photoKey(src) {
    let path = String(src || "").replace(/^(\.\.\/)+/, "");
    try {
        path = decodeURI(path);
    } catch (error) {
        // そのまま使う
    }
    return path.startsWith(SPOT_IMAGE_DIR) ? path.slice(SPOT_IMAGE_DIR.length) : "";
}

// 1枚目を含めた、その聖地の写真の URL の一覧（1枚目しか無ければ [src]）
export async function findSpotPhotos(src) {
    if (!src) return [];
    const key = photoKey(src);
    if (!key || /^https?:\/\//i.test(src)) return [src];

    const entry = (await loadPhotoList())[key];
    const list = [src];
    if (Array.isArray(entry)) {
        // 2枚目からの写真の場所（images/spots/ から）。名前に空白があってもよいように、1枚目と同じく URL にする
        entry.slice(0, MAX_SPOT_PHOTOS - 1).forEach(function (path) {
            if (typeof path === "string" && path) list.push(getSpotImageSrc(SPOT_IMAGE_DIR + path));
        });
        return list;
    }
    // 前の形（枚数だけ）の一覧でも出せるようにする
    const count = Math.min(MAX_SPOT_PHOTOS, Number(entry) || 1);
    for (let number = 2; number <= count; number++) {
        const next = numberedPhotoSrc(src, number);
        if (next) list.push(next);
    }
    return list;
}
