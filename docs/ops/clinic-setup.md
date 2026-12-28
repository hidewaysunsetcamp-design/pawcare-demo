# ことぽすと for 病院 を動かす手順（運営用）

> **2026-12-08 オーナー決定：Supabase は有料プラン（Pro）にする。試しは 2027年1月はじめ（`docs/tasks/T06-clinic-trial.md`）。** 1 の登録のあと「Billing」で Pro にしてから、本物の記録を入れる。
>
> **⚠ 本物の患者さんの記録を入れる前に、Pro になっていることを確かめること。**
> Supabase の無料の枠では、自動の控え（バックアップ）が取られません。本物の患者さんの記録を入れるので、
> 本番の記録を入れる前に「有料プラン（Pro・月25ドル〜、毎日の控えあり）にする」か「別の控えの方法」を決めて、オーナーの了解を取る（CLAUDE.md「必ず守ること」7）。
> それまでは、試し用のメールアドレスと、作り話の患者さんだけで使ってもらう。

設計：`docs/superpowers/specs/2026-12-08-clinic-side-design.md`／決めたこと：`docs/DECISIONS.md` ADR-043

---

## 0. 全体の形

| もの | 置き場所 | 役目 |
|---|---|---|
| 病院の画面 | `clinic/`（GitHub Pages、`https://kotopost.jp/clinic/`） | 受付・診察室の iPad やパソコンで開く |
| データベース | Supabase（東京） | 飼い主さんへのお手紙と、そのための診察の記録（カルテの代わりにはしない：ADR-062） |
| スタッフの招待 | Supabase Edge Function `invite-staff` | 院長がスタッフを招待する |
| 飼い主のアプリ | `js/postbox.js`・`js/cloud-config.js` | お手紙を受け取る（`clinicLink` が `true` のときだけ） |

病院の記録は、データベースの関数を通してしか読み書きできません（表を直接は読めない）。
誰が・いつ・何を見たか／書いたかは `audit_log` に残ります。記録は上書きせず、直すたびに新しい版が残ります。

---

## 1. Supabase に登録する（無料の枠）

1. https://supabase.com で、運営用のアカウントを作る。
2. 「New project」で作る。
   - Region：**Northeast Asia (Tokyo)**
   - Database Password：長いものを作り、運営のパスワード帳に保管する（画面やチャットに貼らない）。
3. できたら「Project Settings → API」で、次の2つを控える。
   - Project URL（`https://xxxx.supabase.co`）
   - `anon` `public` の鍵（公開してよい鍵）
   - **`service_role` の鍵は秘密。** どのファイルにも書かない。

## 2. 表と関数を入れる

1. Supabase の「SQL Editor」を開く。
2. `supabase/migrations/0001_clinic.sql` の中身を全部貼り付けて「Run」。
3. エラーが出ないことを確かめる。

> 手元で試すとき：`bash supabase/tests/run.sh`（Postgres 16 があれば、同じ SQL を一時的なデータベースで試して `DB TESTS OK` と出る）。

## 3. ログインの設定

「Authentication → Providers → Email」：
- Email を有効にする。
- 「Allow new users to sign up」（だれでも登録）は**オフ**にする（招待した人だけ）。

「Authentication → URL Configuration」：
- Site URL：`https://kotopost.jp/clinic/`
- Redirect URLs に `https://kotopost.jp/clinic/` を足す。

## 4. スタッフの招待の仕組み（Edge Function）を出す

パソコンに Supabase の道具（Supabase CLI）を入れて、リポジトリのフォルダで：

```bash
supabase login
supabase link --project-ref <プロジェクトのID>
supabase secrets set CLINIC_ORIGIN=https://kotopost.jp
supabase functions deploy invite-staff
```

`SUPABASE_URL`・`SUPABASE_ANON_KEY`・`SUPABASE_SERVICE_ROLE_KEY` は Supabase が自動で入れます（自分では書かない）。

## 5. 病院と院長を作る（外平先生の病院から）

1. 「Authentication → Users → Invite user」で、院長のメールアドレスを招待する。
2. 「SQL Editor」で `supabase/admin/create_clinic.sql` を開き、病院の名前と院長のメールアドレスを書きかえて実行する。
   - `verified`（運営が確かめた病院）＝はい、`free_until`（無料の期限）＝登録日から1年 で作られます。
   - 無料を延ばすとき：`update clinics set free_until = '2028-12-31' where name = '外平動物病院';`
3. 院長に届いた招待メールのリンクを開くと、`clinic/` で「パスワードを決める」画面が出ます。決めたら使い始められます。
4. スタッフは、院長が画面の「スタッフを招待」から招待します。

## 6. 病院の画面と飼い主のアプリをつなぐ

1. `clinic/js/config.js` に Project URL と anon 鍵を入れる。
   ```js
   window.KP_CLINIC_CONFIG = { url: 'https://xxxx.supabase.co', anonKey: 'eyJ...' };
   ```
2. 飼い主のアプリ側は `js/cloud-config.js`：
   ```js
   window.PAWCARE_CLOUD = { url: 'https://xxxx.supabase.co', anonKey: 'eyJ...', clinicLink: false };
   ```
   **`clinicLink` は、外平先生の病院での試しが終わるまで `false` のまま。** `true` にすると、すべての飼い主さんの共有画面に「病院とつながる」が出ます（オーナーに確認してから）。
3. `clinic/index.html` の `connect-src` が `https://*.supabase.co` を許していることを確かめる（そのままでよい）。

## 7. 試し用のアドレスで使ってもらう

- 外平先生の病院には、まず**試し用のメールアドレスと、作り話の患者さん**で使ってもらう。
- 試すこと：エクセル（CSV）の取り込み → QRで受付 → 診察を書く → お手紙を送る → 飼い主のアプリ（`clinicLink: true` にした試し用の端末）で届く → 訂正・取り消し → 印刷。
- 本物の患者さんの記録を入れるのは、冒頭の「控え」の件をオーナーと決めてから。

## 8. 困ったとき

| こと | すること |
|---|---|
| 病院の画面が「準備中です」のまま | `clinic/js/config.js` の url・anonKey が空。6 を見る |
| 「この病院のメンバーとして登録されていません」 | `clinic_members` にその人がいない。院長から招待し直す |
| 「運営の確認が済むと送れます」 | `clinics.verified` が false。運営が確かめてから `update clinics set verified = true where id = ...` |
| 飼い主さんに届かない | その子が「つながっています」になっているか（飼い主さんが「病院とつながる」を入れたQRを見せたか）。飼い主のアプリの `clinicLink` が true か |
| 見た記録を調べたい | `select * from audit_log where clinic_id = ... order by at desc;` |
