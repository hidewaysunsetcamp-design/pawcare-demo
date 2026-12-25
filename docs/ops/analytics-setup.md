# 開いた人数を数える：Cloudflare の設定（オーナーの操作・約5分・無料）

状態：**完了（2026-12-25・v2.16.1）**。トークンは js/analytics.js に入れてある。数字は Cloudflare の「Web Analytics」で見る。

1. https://dash.cloudflare.com/ にログイン（サーバーで使っているアカウントでよい。なければ無料で作る）。
2. 左のメニュー「Analytics & Logs」→「Web Analytics」→「Add a site」。
3. 「Hostname」に `kotopost.jp` と入れて「Done」。
4. 表示される「JS Snippet」の中の `"token": "（英数字）"` の英数字をコピーして、Claude に渡す。
   - この値は公開してよいもの（ページに書かれて誰でも見られる）。パスワードではない。
5. Claude が `js/analytics.js` の `TOKEN` に入れて公開する。数字は翌日ごろから「Web Analytics」の画面に出る。

見られる数字：1日に開かれた回数・訪問者数（目安）・どのページか・どこから来たか（LINE・Instagram・検索など）・端末の種類・国。
