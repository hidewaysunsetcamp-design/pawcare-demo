# 公開・更新・切り戻しの手順書と、障害時の連絡の流れ（runbook）

- 作成：システム管理（sysadmin）／2026-12-06（main v1.31.0 をもとに作り直し）
- 対象：https://kotopost.jp/ （サービス名「ことぽすと」。リポジトリ名・保存キー `pawcare.v1`・キャッシュ名 `pawcare-…` は互換のため PAWCARE のまま。ADR-020）
- この文書は「手順」と「今日の点検結果」をまとめたもの。**決めるのはEP**。設定の変更・DNS・push・main への反映は、下の「2-3」のルールに従う。

---

## 前回版からの訂正（2026-12-06 同日）

前回版は、作業用PCが古いブランチ `refactor/split-app-js`（v1.11.0 系）のまま作ったため、構成の説明が実物と違っていた。いまは PC を最新の main（v1.31.0、公開中）に切り替えて確認し直した。

| 前回の書き方 | 訂正 |
|---|---|
| 構成は `js/app/` の19ファイル（分割版） | **main は分割していない**。画面とデータ処理は `js/app.js` 1つ。ほかに `js/pages.js`・`account.js`・`ai.js`・`backup.js`・`icons.js`・`motion.js`・`triage.js` など。分割版は main に入っていない |
| 正の作業ルールは分割版の CLAUDE.md | **main の `CLAUDE.md` と `docs/HANDOFF.md` が正**。リリース時は `js/app.js` の `APP_VERSION` と `sw.js` の `CACHE` を**同じ番号**に上げる |
| 公開前チェックは `verify.sh` だけ | main のルールでは `bash tests/verify.sh` に加えて `python3 tests/e2e.py`（画面のテスト）も**全件合格**が条件 |
| 公開中は v1.30.0 | 現在は **v1.31.0**（`sw.js` の `CACHE`、`APP_VERSION` とも 1.31.0。2026-12-06 02:05 GMT 更新） |
| 前回の4つの指摘 | main で再点検した結果は「1. 前回の指摘の再点検」のとおり（3つは今も残り、1つは「原因の場所」を訂正） |

---

## 0. いまの構成（2026-12-06、main v1.31.0 を見て確認）

| 項目 | 実際のようす | 確かめ方 |
|---|---|---|
| 画面の公開 | GitHub Pages。`main` ブランチの一番上のフォルダをそのまま配信（ビルドなし） | 応答ヘッダー `Server: GitHub.com` |
| 版の番号 | `sw.js` の `CACHE = 'pawcare-v1.31.0'`／`js/app.js` の `APP_VERSION = '1.31.0'`（main・公開中とも一致） | `curl https://kotopost.jp/sw.js` |
| 独自ドメイン | `CNAME` ファイル（中身 `kotopost.jp`）あり。DNS はお名前.com（ネームサーバー `01〜04.dnsv.jp`）。`www` は `kotopost.jp` へ転送（301）。旧 `github.io/pawcare-demo/` も転送 | `nslookup -type=NS kotopost.jp` |
| ドメインの期限 | **2027-11-30**、自動更新オン（出典：`docs/ops/custom-domain.md`・`docs/HANDOFF.md`。お名前.com の画面での直接確認はまだ） | お名前.com Navi（EP） |
| HTTPS（鍵マーク） | 証明書あり（Let's Encrypt、有効期限 **2027-02-18**。GitHub が自動更新） | `openssl s_client` |
| HTTP → HTTPS の自動転送 | **されていない**（問題1） | `curl -I http://kotopost.jp/` |
| ブラウザのキャッシュ | GitHub Pages は `Cache-Control: max-age=600`（最大10分は古い版が見えることがある） | 応答ヘッダー |
| オフライン用の保存（Service Worker＝`sw.js`） | ネットワーク優先。圏外のときだけ保存済みの版を表示。`CACHE` の名前が変わると古い保存を消す。**https でしか登録されない**（`js/app.js` 3940行付近） | `sw.js` |
| 小さなサーバー（`server/`） | Cloudflare Workers＋D1（データベース）。ログイン（メールのリンク）・プランの確認・AI・暗号化したバックアップの預かり（ADR-032/033）。健康の記録そのものは置かない設計。**まだ本番に出ていない**（問題3） | `server/wrangler.toml`、`docs/billing/SETUP.md` |
| 外への通信（画面から） | ①Google Fonts（`fonts.googleapis.com`／`fonts.gstatic.com`、開くたび）②`api.kotopost.jp`（ログイン・AI・バックアップを使ったときだけ）③Google の地図検索・カレンダー（押したときだけ開くリンク）。広告・解析・追跡のスクリプトはなし（ADR-012） | `index.html`・`js/*.js` 内の `https://` |
| 確認のしかた | `bash tests/verify.sh`（JS の文法・HTML の破損・manifest）＋`python3 tests/e2e.py`（画面のテスト。`python3 -m http.server 8765` を起動したまま） | main の `CLAUDE.md` |
| 本番の動作確認の宿題 | `docs/tasks/T01-live-check.md` は「状態：未着手」。中の URL が旧 github.io のまま | — |

---

## 1. 前回の指摘の再点検（main で）

| # | 指摘 | 今日の結果 | 状態 |
|---|---|---|---|
| 1 | http のまま開ける | `http://kotopost.jp/` は **200（転送されない）**。`http://www.kotopost.jp/` と旧 github.io は **http**://kotopost.jp/ へ転送。`docs/HANDOFF.md` でも「残り：オーナーが Enforce HTTPS にチェック」のまま | **残っている** |
| 2 | 古いブランチ | `refactor/split-app-js` は v1.10〜11 ごろの main から分かれたもの。HANDOFF 2.5 に「そのまま取り込まないこと」と明記済み。さらに、この PC の最新コミット **b53ee60（UIの見直し：文字の大きさ設定・緊急時の割り込み停止 など）は GitHub に送られておらず、main にも入っていない**（GitHub 側の同名ブランチは1つ前の 5b63356 まで） | **残っている**（b53ee60 はこのPCにしかない。PCが壊れると消える） |
| 3 | `api.kotopost.jp` が無い | 今も**名前が引けない**（`Non-existent domain`）。`server/wrangler.toml` の本番ドメイン設定は「Cloudflare に kotopost.jp を載せてから有効にする」とコメントのまま、データベースIDも未記入。`docs/billing/SETUP.md` の手順 8〜9（api.kotopost.jp の割り当て・`/v1/health` の確認）が未実施と見られる。画面側は通信に失敗しても止まらない作り（`js/ai.js` は「offline」として扱う）。ログイン・申し込みの入口は `js/pages.js` の事業者情報が入るまで出さない歯止めあり（ADR-032）。AI・バックアップの入口が公開画面でどう見えるかは**未確認**（T01 で確認する） | **残っている** |
| 4 | `verify.sh` が NG | main でも同じく `Python NG: manifest JSON不正` で止まる。**原因はこの PC に Python が入っていないこと**（Windows のストア案内が代わりに動く）。node で読むと manifest は正しい。JS の文法チェック（node）は全ファイル通過。HTML の検査と `e2e.py` は**この PC では実行できない** | **残っている**（コードの問題ではなく PC の準備の問題） |

### ほかに気づいたこと
- main の `CLAUDE.md` に「確認がすべて合格した改善は、オーナーの承認を待たずにマージして公開してよい（2026-12-01 オーナー指示）」とある。一方、システム管理の決まりは「push・main への反映は EP の了承後」。**どちらに合わせるかを EP に決めてもらう**（EPに決めてほしいこと 3）。
- `docs/HANDOFF.md` の最終更新は 2026-11-20（v1.16.0）で、v1.31.0 の今とずれている（公開アドレスの記載も旧 github.io）。

---

## 2. 公開・更新の手順（ふだんの更新）

公開＝`main` に変更が入ること。**main に入った瞬間に本番が変わる**（数分で反映）。

### 2-1. 作業前
1. 最新の main を取り込む：`git switch main` → `git pull`（クラウド側の Claude も同じリポジトリを更新している）
2. 作業用ブランチを作る：`git switch -c feat/なにをするか`
3. 変更する。**GitHub の Web エディタで直接ファイルを書き換えない**（2026年11月に index.html が壊れた原因。README「障害記録」）。

### 2-2. push する前（毎回必ず）
1. `js/app.js` の `APP_VERSION` と `sw.js` の `CACHE` を**同じ番号に上げる**（例：1.31.0 → 1.32.0）。
   - **下げない・同じにしない**。`CACHE` は「古い保存を消す」合図なので、上げ忘れると古い画面が残る原因になる。
   - 新しいファイル（JS・画像）を足したら `sw.js` の `ASSETS` にも足す。
2. `bash tests/verify.sh` → 最後に「OK: 静的チェックはすべて合格」。
3. `python3 -m http.server 8765` を起動したまま `python3 tests/e2e.py` → 全件合格。
4. 目でも確認：`http://localhost:8765/#/demo`（サンプルデータ入り）でホーム・記録・体調が心配（問診）・緊急時・設定を一周。
5. 問診・緊急時・AI の文言を変えたときは、病名・治療・緊急度の判定を言っていないか読む（獣医師法17条、ADR-006/007）。医療の文言の変更は公開前に EP の確認が要る（main の CLAUDE.md）。
- **この PC には Python が無いので 2〜4 が今はできない**。Python を入れるまで、この PC からは公開しない（クラウド側の Claude か、Python のある環境で確認する）。

### 2-3. 反映
1. ブランチを push → GitHub で Pull Request（本文に「何を変えたか・どう確かめたか・決めてほしいこと」を日本語で）。
2. 反映の承認：今の main の CLAUDE.md では「確認が全部合格した改善は承認なしでマージ可。ただし課金・大きな仕様変更・医療の文言は EP の確認後」。**公開前後の期間の扱いは EP の決定待ち**（9章の3）。決まるまでは、システム管理としては EP の了承を取ってから Merge する。
3. DNS・独自ドメイン・Enforce HTTPS・Cloudflare の設定変更は、**必ず EP の了承後**。
4. 公開したら「3. 公開後の確認」をして、何を変えたかを日本語で報告する。

### 2-4. サーバー（`server/`、api.kotopost.jp）の公開
- まだ一度も本番に出ていない。手順は `docs/billing/SETUP.md`（Cloudflare・Stripe・Resend の登録、`wrangler deploy`、api.kotopost.jp の割り当て、`/v1/health` で `{"ok":true}`）。
- 登録・支払い・鍵（APIキー等）の入力は EP が行う。**鍵・パスワードはファイルや文書に書かない**（Cloudflare の「シークレット」にだけ入れる）。
- 出したあとの点検は 6章に「api の点検」として追加する。

---

## 3. 公開後の確認（反映から10〜15分後）

| # | 確認すること | 合格の目安 |
|---|---|---|
| 1 | `curl -s https://kotopost.jp/sw.js \| grep "CACHE ="` | 今回上げた番号 |
| 2 | `curl -s https://kotopost.jp/js/app.js \| grep -m1 "APP_VERSION ="` | 1 と同じ番号 |
| 3 | `curl -s https://kotopost.jp/ \| head -c 15` | `<!DOCTYPE html>`（壊れていない） |
| 4 | スマホで https://kotopost.jp/ を開く／設定画面のバージョン表示 | 鍵マークあり・ホームが出る・番号が新しい |
| 5 | https://kotopost.jp/#/demo | サンプルデータ入りで各画面が開ける。うちの子の絵が欠けていない |
| 6 | オフライン（一度開いたあと機内モードで再読み込み。ホーム画面に追加したアプリからも） | 画面が出る（ログイン・AI・バックアップは使えなくてよい） |
| 7 | 緊急時（`#/emergency`）・問診メモ・病院への共有リンク（`#/view/...`）・もしもカード（`#/card/...`） | 開ける。文言が意図どおり |
| 8 | パソコンのブラウザの開発者ツール →「ネットワーク」と「コンソール」 | 通信先が 0章の一覧から増えていない。赤いエラーがない |

詳しい確認（iPhone 13・Pixel 7 の画面サイズ、E2E を本番に向けて実行）は `docs/tasks/T01-live-check.md`。URL は kotopost.jp に読み替える。

---

## 4. 切り戻し（前の版に戻す）

**基本**：履歴を消さず、「元に戻す変更」を新しく積む（`git revert`）。`git push --force`（履歴の上書き）は使わない。

### 4-1. 戻す判断の目安
- 画面が真っ白・開けない・緊急時や問診や電話ボタンが出ない → **すぐ戻す**（EP に連絡しながら並行して準備。反映は EP の了承後。EP と連絡がつかないときの扱いは事前に決めておく）
- 一部のボタンが効かない程度 → EP に「戻す／直して出す」の選択肢と、おすすめを出す

### 4-2. 手順
1. 原因の変更を探す：`git fetch origin` → `git log --oneline -10 origin/main`
2. 戻す用のブランチ：`git switch -c revert/YYYYMMDD origin/main`
3. 戻す：
   - Pull Request の Merge で入ったもの：`git revert -m 1 <マージのコミット番号>`（例：v1.31.0 なら 1934268）
   - 普通のコミット：`git revert <コミット番号>`
   - GitHub の画面の、マージ済み Pull Request の「Revert」ボタンでも同じ（EP でも操作できる）
4. **`APP_VERSION` と `CACHE` を、さらに新しい番号に上げる**（例：1.32.0 を戻すなら 1.32.1）。前の番号に戻すと古い保存が消えない。
5. `verify.sh`・`e2e.py` 全件合格 → push → Pull Request → EP の了承 → Merge。
6. 「3. 公開後の確認」をもう一度。

### 4-3. サーバー（api.kotopost.jp）を出したあとの切り戻し
- Cloudflare の画面の「デプロイ」一覧から前の版に戻せる（ロールバック）。データベース（D1）の形を変えた更新は、戻すと読めなくなることがあるので、**形を変える更新は事前に EP に知らせる**。

### 4-4. 利用者のデータについて（障害対応で必ず確認・必ず伝える）
- 記録は**利用者の端末の中（ブラウザの保存領域）にしかない**。運営には届いておらず、**こちらで復旧することはできない**。
- 画面のコードを戻しても、利用者の記録は消えない（保存場所 `pawcare.v1` は同じ）。ただし新しい版で保存の形を変えていた場合、古い版で読めないことがある → **保存の形を変える更新は、戻したときに読めるかを公開前に確かめる**。
- クラウドバックアップ（ADR-033）は端末で合言葉から暗号にして預けるもの。**運営は中身を読めず、合言葉を忘れた人の復元もできない**（そもそも api.kotopost.jp はまだ動いていない）。
- 利用者へのお願いはいつも同じ：「設定 → バックアップを書き出す」で手元にファイルを残してもらう。
- **http と https、旧 github.io アドレスと kotopost.jp は、ブラウザにとって別の保存場所**。「データが消えた」という問い合わせは、まず「いつもと違うアドレス（http:// や旧アドレス）で開いていないか」を確認する。

---

## 5. 障害時の流れ

```
検知 → EPへ連絡 → 告知文の依頼 → 切り戻し（または修正） → 確認 → 記録
```

| 段階 | 誰が | やること | めやす |
|---|---|---|---|
| 1. 検知 | sysadmin（問い合わせなら customer-support から） | 何が・いつから・どの端末で起きているか。「3. 公開後の確認」の 1〜6 を実行 | 気づいてから15分以内 |
| 2. EPへ連絡 | sysadmin → program-manager 経由で EP（急ぎは直接） | 下の「連絡の型」で。**その日のうちに**（docs/team/README.md） | 確認後すぐ |
| 3. 告知文 | pr-lead（お知らせ・SNS の下書き）、customer-support（問い合わせへの返答の型） | 下書きまで。**送る・投稿するのは EP** | EP が必要と判断したら |
| 4. 切り戻し・修正 | sysadmin | 「4. 切り戻し」。反映は EP の了承後 | — |
| 5. 確認 | sysadmin | 「3. 公開後の確認」をすべて | 反映から15分後 |
| 6. 記録 | sysadmin | `docs/team/ops/incidents/YYYY-MM-DD-短い名前.md`。再発防止は README「障害記録」にも1行 | 収まってから2日以内 |

### EP への連絡の型（コピーして使う）
```
【障害】ことぽすと（kotopost.jp）
・何が：（例）ホームが真っ白で開けない
・いつから：12/○ ○時ごろ（v1.○○.○ の公開のあと）
・範囲：全員／iPhoneだけ／一部の画面だけ
・利用者の記録：端末の中にあり消えていない見込み（こちらからは復旧できない）
・おすすめ：前の版に戻す（約20分）
・決めてほしいこと：戻してよいか、お知らせを出すか
```

### 告知文で必ず入れること（pr-lead・customer-support に依頼するとき伝える）
- 何が使えないか、いつ直る見込みか（分からなければ「分かりしだい」）
- 「記録はお使いの端末の中にあり、運営には届いていません。そのためこちらで復元することはできません。念のため、設定の『バックアップを書き出す』で保存をお願いします」
- 体調の相談には答えない。「心配なときは、かかりつけの動物病院にご連絡ください」とだけ書く（病名・緊急度の判定はしない。ADR-006/007）
- おわび・補償の約束は EP が決める

---

## 6. 定期点検（公開直後は毎週月曜、落ち着いたら月1回）

| 点検 | やり方 | 合格の目安 |
|---|---|---|
| HTTPS | `curl -I http://kotopost.jp/` | `301` で https へ転送（今は未対応＝問題1） |
| 証明書の期限 | `echo \| openssl s_client -servername kotopost.jp -connect kotopost.jp:443 2>/dev/null \| openssl x509 -noout -dates` | 期限まで30日以上（今は 2027-02-18） |
| ドメインの期限 | お名前.com Navi（EP） | 期限 2027-11-30／自動更新オン／支払いカードの期限切れなし |
| 独自ドメイン設定 | GitHub Settings → Pages で `kotopost.jp`・「DNS check successful」。main に `CNAME` が残っているか。「Verified domains」に kotopost.jp があるか（乗っ取り防止） | すべてあり |
| 古いキャッシュ | 公開中と main の `CACHE`・`APP_VERSION` が一致。ホーム画面アプリでも新しい番号 | 一致 |
| 外への通信 | 開発者ツールのネットワーク、または `grep -rhoE "https?://[a-zA-Z0-9.-]+" index.html js/*.js \| sort \| uniq -c` | 0章の一覧から増えていない。広告・解析・追跡スクリプトなし（ADR-012） |
| api（出したあと） | `https://api.kotopost.jp/v1/health` | `{"ok":true}` |
| 確認ツール | `verify.sh`・`e2e.py` | 全件合格 |

---

## 7. 記録の残し方

更新・切り戻し・障害のたびに `docs/team/ops/log.md` に1件ずつ追記（障害は `incidents/` にも）。

```
- 日時：2026-12-○○ ○○:○○
- 種類：更新／切り戻し／障害
- 版：v1.○○.○（コミット ○○○○○○○）
- verify.sh／e2e.py：OK／NG（理由）
- 公開後の確認：1〜8 の結果
- EPの了承：○月○日 ○時（どこで）
```

---

## 8. 今日の点検結果（2026-12-06、main 1934268＝v1.31.0）

### `bash tests/verify.sh`
```
Python NG: manifest JSON不正
Python exit=1
```
- JS の文法チェック（node、`js/*.js` と `sw.js`）は全ファイル通過。
- 「manifest JSON不正」は **Python 未導入のため**。node で読み直すと manifest は正しい。
- HTML の検査（`tests/html_check.py`）と `tests/e2e.py` は **この PC では実行できず、合格は確認できていない**。

### 公開サイトの読み取り確認（curl・nslookup・openssl）
| 確認 | 結果 |
|---|---|
| https://kotopost.jp/ | 200・Server: GitHub.com・最終更新 2026-12-06 02:05 GMT・`Cache-Control: max-age=600` |
| http://kotopost.jp/ | **200（https へ転送されない）** |
| https://www.kotopost.jp/ ／ http://www.kotopost.jp/ | 301 → https://kotopost.jp/ ／ 301 → **http**://kotopost.jp/ |
| 旧 github.io アドレス | 301 → **http**://kotopost.jp/ |
| 証明書 | Let's Encrypt、2026-11-20〜2027-02-18 |
| 公開中の版 | `CACHE` pawcare-v1.31.0／`APP_VERSION` 1.31.0（main と一致） |
| ネームサーバー | 01〜04.dnsv.jp（お名前.com） |
| api.kotopost.jp | **存在しない（Non-existent domain）** |
| 画面の外部読み込み | fonts.googleapis.com・fonts.gstatic.com（＋押したときだけ google.com・calendar.google.com、使ったときだけ api.kotopost.jp） |
| ドメイン期限 | 2027-11-30（出典：`docs/ops/custom-domain.md`。お名前.com の画面では未確認） |
| ブランチ | このPCの `refactor/split-app-js` の b53ee60 は GitHub 未送信・main 未反映 |

### 次にやること（システム管理）
- Python をこの PC に入れて（無料）、`verify.sh`・`e2e.py` を main で全件実行し直す。
- `docs/tasks/T01-live-check.md`（本番の動作確認）を kotopost.jp で実施（AI・バックアップの入口の見え方もここで確認）。
- api.kotopost.jp を出したら、6章に api の点検を加える。

---

## 9. EPに決めてほしいこと（おすすめ一択）

1. **「Enforce HTTPS」を今日オンにする**
   - 理由：公開前の今なら、http で記録している利用者はほぼいない（仮説）。後からだと「http で付けた記録が https で見えない」問い合わせになる。http ではオフラインも効かない。操作は GitHub → Settings → Pages のチェック1つで、数分で反映。費用なし。
2. **公開日は「サーバーなしの版」で出し、ログイン・AI・バックアップの入口は「準備中」と表示する**（api.kotopost.jp の公開は別の日に、`docs/billing/SETUP.md` の手順で）
   - 理由：api.kotopost.jp は今は存在せず、Cloudflare・Stripe・Resend の登録や審査に数日かかる。命に関わる機能（記録・緊急時・QR・もしもカード）はサーバーなしで動く。動かない入口を見せると、公開日の問い合わせとおわびが増える。入口の見え方の確認と表示の変更は開発担当への依頼になる。
3. **公開日の前後2週間は、main への反映をすべて EP の了承後にする**（CLAUDE.md の「確認が合格したら承認なしで公開してよい」を、この期間だけ止める）
   - 理由：この PC では確認ツールが今は動かず、クラウド側と PC 側の2か所から main が更新される。公開直後の不具合は信頼に直結する。了承は「PR を見て OK と返すだけ」の負担。あわせて、このPCにしかない b53ee60 は捨てずに GitHub へ控えとして送る（main には入れない）ことを、この了承の中で決めてほしい。
