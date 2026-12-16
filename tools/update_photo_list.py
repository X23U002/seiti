#!/usr/bin/env python3
"""聖地の写真の一覧（map画面/images/spots/photos.json）を作り直す

1つの聖地に写真が2枚以上ある時は、2枚目から 1枚目と同じ名前に (2)・(3)… を付けて同じフォルダに置く。
  例：tomozaki/tomozaki_s2816.jpg → tomozaki_s2816(2).jpg・tomozaki_s2816(3).jpg …
かっこの前の空白（Windows でファイルを複製すると付く「tomozaki_s2816 (2).jpg」）や、全角のかっこ（２）でもよい。
アプリはこの一覧を見て写真の名前を知る（無いファイルを読みに行かないので、404 のエラーが出ない）。

一覧は { "1枚目の場所（images/spots/ から）": ["2枚目の場所", "3枚目の場所", …] } で、2枚以上ある写真だけを入れる。
番号は 2 から順に数え、途中の番号が無ければそこまでにする（アプリでの表示と同じ）。

使い方：
  python3 tools/update_photo_list.py          一覧を作り直す
  python3 tools/update_photo_list.py --check  一覧が最新か確かめるだけ（古ければ 1 で終わる）

main に写真を追加すると、GitHub Actions（.github/workflows/update-photo-list.yml）が自動で作り直す。
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPOTS = ROOT / "map画面" / "images" / "spots"
LIST = SPOTS / "photos.json"
MAX_PHOTOS = 10  # spot-image.js の MAX_SPOT_PHOTOS と同じ
IMAGE = re.compile(r"\.(jpe?g|png|webp|gif)$", re.IGNORECASE)
# 2枚目からの名前：「名前(2).jpg」「名前 (2).jpg」「名前（2）.jpg」など（空白・全角は何個でも）
NUMBERED = re.compile(r"^(?P<stem>.+?)[ 　]*[(（](?P<number>[0-9０-９]+)[)）](?P<ext>\.[A-Za-z0-9]+)$")


def to_int(text):
    return int(text.translate(str.maketrans("０１２３４５６７８９", "0123456789")))


def build():
    files = sorted(p.relative_to(SPOTS).as_posix() for p in SPOTS.rglob("*") if p.is_file() and IMAGE.search(p.name))
    # 2枚目からの写真を「1枚目の名前・拡張子（大文字・小文字は区別しない）」ごとに番号で集める
    numbered = {}
    for name in files:
        match = NUMBERED.match(name)
        if match:
            key = (match["stem"] + match["ext"]).lower()
            numbered.setdefault(key, {}).setdefault(to_int(match["number"]), name)
    photos = {}
    for first in files:
        if NUMBERED.match(first):
            continue
        found = numbered.get(first.lower(), {})
        extra = []
        for number in range(2, MAX_PHOTOS + 1):
            if number not in found:
                break
            extra.append(found[number])
        if extra:
            photos[first] = extra
    return photos


def render(photos):
    return json.dumps(photos, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def main():
    text = render(build())
    current = LIST.read_text(encoding="utf-8") if LIST.exists() else ""
    if "--check" in sys.argv:
        if current != text:
            print("聖地の写真の一覧（photos.json）が古くなっています。python3 tools/update_photo_list.py を実行してください。")
            sys.exit(1)
        print("聖地の写真の一覧（photos.json）は最新です。")
        return
    if current != text:
        LIST.write_text(text, encoding="utf-8")
        print("聖地の写真の一覧（photos.json）を更新しました。")
    else:
        print("聖地の写真の一覧（photos.json）は最新です。")


if __name__ == "__main__":
    main()
