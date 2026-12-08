// ==========================================
// ニックネームをDB（user/{ユーザーID} の user_name）から読む・保存する
// ==========================================
import {
    doc,
    setDoc
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";

import { db, getCurrentUser } from "./firebase-db.js?v=61accae5";
// 広告ブロックなどで Firestore の通信が止められても読めるよう、予備の読み方がある読み込みを使う
import { getOneDoc } from "./public-data.js?v=5183f404";

// 登録されているニックネーム（見つからなければ null）
export async function loadUserName(userId) {
    const data = await getOneDoc("user", userId);
    return data ? data.user_name || null : null;
}

// ニックネームを変更する
// Firestore のルールでは、user は user_name・mail_address・icon_image_url の3つ「だけ」が「全部」そろっている必要がある。
// 登録の時に保存に失敗した人や、項目が足りない・余分な項目がある古いデータだと、user_name だけを書きかえても断られる。
// そこで、今のデータを読んで3つの項目をそろえてから、まるごと保存する（データが無い人は新しく作る）
export async function saveUserName(userId, name) {
    let current = null;
    try {
        current = await getOneDoc("user", userId);
    } catch (error) {
        current = null;
    }
    current = current || {};

    let mail = typeof current.mail_address === "string" ? current.mail_address : "";
    if (!mail) {
        const user = await getCurrentUser();
        mail = (user && user.email) || "";
    }

    await setDoc(doc(db, "user", userId), {
        user_name: name,
        mail_address: mail,
        icon_image_url: typeof current.icon_image_url === "string" ? current.icon_image_url : "no_image"
    });
}
