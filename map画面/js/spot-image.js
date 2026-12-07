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
// 置いてある分だけ、順に読めるか確かめて見つける（途中の番号が無ければそこまで）
export const MAX_SPOT_PHOTOS = 10;

// 1枚目の画像の URL（getSpotImageSrc の値）から、n 枚目の URL を作る（作れなければ空文字）
export function numberedPhotoSrc(src, number) {
    const match = /^(.*?)(\.[A-Za-z0-9]+)$/.exec(String(src || ""));
    if (!match || /^https?:\/\//i.test(src)) return "";
    return match[1] + "(" + number + ")" + match[2];
}

const photoLists = new Map();

function canLoad(src) {
    return new Promise(function (resolve) {
        const image = new Image();
        image.onload = function () { resolve(true); };
        image.onerror = function () { resolve(false); };
        image.src = src;
    });
}

// 1枚目を含めた、その聖地の写真の URL の一覧（1枚目しか無ければ [src]）
export function findSpotPhotos(src) {
    if (!src) return Promise.resolve([]);
    if (!photoLists.has(src)) {
        photoLists.set(src, (async function () {
            const list = [src];
            for (let number = 2; number <= MAX_SPOT_PHOTOS; number++) {
                const next = numberedPhotoSrc(src, number);
                if (!next || !(await canLoad(next))) break;
                list.push(next);
            }
            return list;
        })());
    }
    return photoLists.get(src);
}
