#!/usr/bin/env bash
# 公開前チェック：過去に起きた「<の欠落」「&lt;へのエスケープ」「途中で切れたファイル」を検出する
set -euo pipefail
cd "$(dirname "$0")/.."
fail=0
first=$(head -c 15 index.html)
if [ "$first" != "<!DOCTYPE html>" ]; then echo "NG: index.html が <!DOCTYPE html> で始まっていません: '$first'"; fail=1; fi
if grep -q '&lt;\(!DOCTYPE\|html\|head\|body\|script\|div\)' index.html; then echo "NG: index.html にエスケープされたタグ(&lt;)があります"; fail=1; fi
grep -q '</html>' index.html || { echo "NG: index.html が </html> で終わっていません（途中で切れている可能性）"; fail=1; }
for f in js/*.js sw.js; do node --check "$f" || { echo "NG: $f 構文エラー"; fail=1; }; done
python3 -c "import json;json.load(open('manifest.webmanifest'))" || { echo "NG: manifest JSON不正"; fail=1; }
python3 tests/html_check.py index.html || fail=1
for f in index.html css/style.css js/data.js js/app.js; do
  size=$(wc -c < "$f"); [ "$size" -gt 1000 ] || { echo "NG: $f が小さすぎます(${size}B)"; fail=1; }
done
# 病院の画面（clinic/）は端末に残さない（Service Worker のキャッシュから外す）
grep -q "/clinic/" sw.js || { echo "NG: sw.js が clinic/ をキャッシュから外していません"; fail=1; }
# 公開する設定は、病院とのつながりを切ったまま
grep -q "clinicLink: false" js/cloud-config.js || { echo "NG: js/cloud-config.js の clinicLink が false ではありません"; fail=1; }
# 病院の画面の試験（python3 -m http.server 8765 が動いているとき）
if curl -s -o /dev/null http://localhost:8765/clinic/; then python3 tests/clinic_e2e.py > /tmp/kp-clinic-e2e.log 2>&1 && tail -1 /tmp/kp-clinic-e2e.log || { tail -20 /tmp/kp-clinic-e2e.log; echo "NG: 病院の画面の試験が不合格"; fail=1; }
else echo "SKIP: 8765番のサーバーが動いていないため、病院の画面の試験は飛ばしました"; fi
# 病院側のデータベースの試験（Postgres がなければ SKIP）
bash supabase/tests/run.sh || { echo "NG: 病院側DBの試験が不合格"; fail=1; }
[ $fail -eq 0 ] && echo "OK: 静的チェックはすべて合格" || exit 1
