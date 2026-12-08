# 病院側（ことぽすと for 病院）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 外平先生の病院がエクセルの代わりに使える病院側の画面（カルテ）と、先生の「お手紙」を飼い主のアプリに届ける仕組みを作る。

**Architecture:** データは Supabase（Postgres・東京）。病院の画面からの読み書きは、すべて Postgres の関数（RPC）を通す。関数は監査の記録（見た・直した）と、版を残す保存を自分で行う。表には行ごとの権限（RLS）もかけ、直接の読み書きは閉じる。飼い主のアプリはログインなしのまま、ペットごとの「ポストの合鍵」で、匿名の RPC（`post_fetch`／`post_ack`）からお手紙を取り込む。病院の画面は `clinic/` に置く。飼い主のアプリとは別の静的ページで、ビルドの道具は使わない。

**Tech Stack:** PostgreSQL 16（ローカルの試験は `/usr/lib/postgresql/16/bin`）、Supabase（Auth・PostgREST・RLS）、`@supabase/supabase-js` の UMD 版（`clinic/js/vendor/` に置く）、`jsqr`（QRの読み取り。`clinic/js/vendor/` に置く）、素の JavaScript、Playwright（Python）。

**Spec:** `docs/superpowers/specs/2026-12-08-clinic-side-design.md`

## Global Constraints

- 目標は「飼い主の不安と、医師の負担を少なくする」。入力は、エクセルより増やさない。
- 画面に出す文字は、すべて `esc()` を通す（`clinic/` でも同じ名前の関数を使う）。外から来たデータ（QRのリンク・CSV・サーバーの返事）は、必ず検証してから使う。
- 飼い主のアプリでは、データの保存は `commit(mutator)` を通す。
- 飼い主のアプリは、先生のお手紙を**書かれたまま**表示する。言い換え・要約・解釈・AI はしない。病院の画面にも、病名の候補を出す機能は入れない。
- 「病院だけのメモ」（`clinic_note`）は、どの経路でも `posts` に入れない。飼い主のアプリにも届けない。
- 病院の記録（来院・お手紙・薬）は、上書きも削除もしない。直すたびに新しい版を足す。「消す」は `deleted_at` を入れるだけ。
- 病院のスタッフが読めるのは、自分の病院の行だけ。
- お手紙を送れるのは `clinics.verified = true` の病院だけ。誰でも登録できる入口は作らない。病院は運営が SQL で作る。
- 飼い主のアプリの病院連携は、切り替えスイッチで隠す。`window.PAWCARE_CLOUD = { url, anonKey, clinicLink }` の `url`・`anonKey` があり、かつ `clinicLink === true` のときだけ動く。公開する `js/cloud-config.js` では `clinicLink: false` にする。
- 緊急時・QRの要点・問診メモ・もしもカードは、サーバーなしで今までどおり動く。
- 「データは他の端末と同期されない」案内は消さない。お手紙の受け取りは同期ではない、と書き添える。
- ポストの合鍵は `^[A-Za-z0-9_-]{43}$`（32バイトの乱数を base64url にしたもの）。サーバーには SHA-256 の16進（`^[0-9a-f]{64}$`）だけを置く。
- 新しく足した飼い主アプリ側のファイルは `sw.js` の一覧に入れる。リリースで `APP_VERSION` と `sw.js` のキャッシュ名を同じ番号に上げる（このリリースは `2.3.0`）。`clinic/` は Service Worker の対象にしない（つながっているときだけ使える画面）。
- Supabase の有料プランは使わない。費用のかかる操作は、すべてオーナーの確認のあとに回す。

## Review Focus

1. **QRのリンクの中の合鍵 `k` が壊れている・長すぎる・別の形**：飼い主の要点は今までどおり表示し、合鍵だけを捨てる（つながりは作らない）。→ Task 1 のテスト。
2. **同じ飼い主（同じ電話番号）の2匹目をQRで登録する**：飼い主は1人のまま、ペットが2匹になる（頭数が2と出る）。→ Task 3 のテスト。
3. **お手紙を送ったあと、先生が薬の日数を直して送り直す**：飼い主のアプリでは「訂正されました」と出て前の内容も見られる。すでに作った服薬の予定があれば、直すかどうか聞かれる。→ Task 5 のテスト。
4. **飼い主が合鍵を作り直したあとに、病院がお手紙を送る**：送れない（つながりが切れている）と病院の画面に出る。古い合鍵では何も読めない。→ Task 3・5 のテスト。
5. **ネットが切れているときに病院で「保存」を押す**：書きかけは端末（`localStorage` の `kotopost.clinic.draft`）に残り、つながったときに書き直せる。消えない。→ Task 7 のテスト。

---

## ファイルの地図

| ファイル | 役目 |
|---|---|
| `js/sharecodec.js`（新） | 共有リンクの中身の作成・読み取り・検証（`app.js` から切り出す）。合鍵 `k` を足す |
| `js/cloud-config.js`（新） | `window.PAWCARE_CLOUD`（url・anonKey・clinicLink） |
| `js/postbox.js`（新） | 飼い主側のポスト：合鍵を作る・ハッシュ・`post_fetch`／`post_ack` の呼び出し |
| `js/app.js`（変更） | QRに合鍵を入れる選択・お手紙の取り込みと表示・「入れる」・合鍵の作り直し |
| `supabase/migrations/0001_clinic.sql`（新） | 表・RLS・関数 |
| `supabase/tests/00_stub.sql`（新） | ローカル試験用の `auth` スキーマと役割の代わり |
| `supabase/tests/*.sql`・`supabase/tests/run.sh`（新） | DBの試験（ローカルの Postgres で実行） |
| `supabase/admin/create_clinic.sql`（新） | 運営が病院と院長を作る手順 |
| `supabase/functions/invite-staff/index.ts`（新） | 院長がスタッフを招待する（Supabase Edge Function） |
| `clinic/index.html`・`clinic/css/clinic.css`・`clinic/js/clinic.js`（新） | 病院の画面 |
| `clinic/js/api.js`（新） | 病院の画面が使う RPC の窓口（Supabase 版） |
| `tests/fixtures/clinic-fake-api.js`（新） | 画面の試験用の、メモリの中だけで動く同じ窓口 |
| `tests/clinic_e2e.py`（新） | 病院の画面の試験 |
| `tests/e2e.py`（変更） | 飼い主側の受け取りの試験を足す |
| `tests/verify.sh`（変更） | DBの試験と病院の画面の試験も呼ぶ |

---

### Task 1: 共有リンクの中身を `js/sharecodec.js` に切り出し、合鍵 `k` を足す

**Files:**
- Create: `js/sharecodec.js`
- Modify: `js/app.js`（`b64urlEncode`〜`decodePayload`（1860〜1895行あたり）と `sanitizeShared`（2038行）を削除し、新しいファイルの関数を呼ぶ）、`index.html`（`js/app.js` の前に読み込む）、`sw.js`（一覧に足す）
- Test: `tests/e2e.py`（`run_v2` の末尾に足す）

**Interfaces:**
- Produces: `window.PAWCARE_SHARE = { encode(obj) -> Promise<string>, decode(str) -> Promise<object|null>, sanitize(raw) -> object|null, KEY_RE }`。`sanitize` は今の `sanitizeShared` と同じ形を返し、`k` を足す（`KEY_RE` に合えばその文字列、合わなければ `''`）。`rs` も足す（`raw.rs === true` のときだけ `true`、ほかは `false`）。

- [ ] **Step 1: 試験を書く**（`run_v2` に追加）

```python
# 合鍵 k は形が正しいときだけ残る。要点の表示は k に関係なく出る
ok = page.evaluate("async () => { const S = window.PAWCARE_SHARE; const k = 'A'.repeat(43); const s = await S.encode({v:1,c:'2026-12-01T10:00',x:Date.now()+3600e3,p:{n:'ポチ'},k:k}); const r = S.sanitize(await S.decode(s)); return r.k === k && r.p.n === 'ポチ'; }")
check(f'[{tag}] v2.3 共有リンクに合鍵が入る', ok)
bad = page.evaluate("async () => { const S = window.PAWCARE_SHARE; return ['<img>', 'A'.repeat(44), 123, null].map(k => S.sanitize({p:{n:'x'},k:k}).k); }")
check(f'[{tag}] v2.3 形の違う合鍵は捨てる', bad == ['', '', '', ''], str(bad))
rs = page.evaluate("() => [true, 'true', 1, undefined].map(v => window.PAWCARE_SHARE.sanitize({p:{n:'x'}, rs:v}).rs)")
check(f'[{tag}] v2.3 研究の同意の印は true のときだけ', rs == [True, False, False, False], str(rs))
```

- [ ] **Step 2: `E2E_ONLY=v2 python3 tests/e2e.py` を実行し、上の2件が FAIL することを確かめる**（`PAWCARE_SHARE` がない）
- [ ] **Step 3: `js/sharecodec.js` を作り、`app.js` をそれに切り替える**（関数の中身はそのまま移す。`KEY_RE = /^[A-Za-z0-9_-]{43}$/`）
- [ ] **Step 4: `bash tests/verify.sh` と `python3 tests/e2e.py` を実行し、全件 PASS を確かめる**（共有・取り込み・XSS の既存の試験がそのまま通ること）
- [ ] **Step 5: コミット** `refactor: 共有リンクの中身を sharecodec.js に切り出し、合鍵 k を受け付ける`

---

### Task 2: DBの表と権限、ローカルの試験の仕組み

**Files:**
- Create: `supabase/migrations/0001_clinic.sql`（この Task では表と RLS まで）、`supabase/tests/00_stub.sql`、`supabase/tests/10_tables.sql`、`supabase/tests/run.sh`
- Modify: `tests/verify.sh`（最後に `bash supabase/tests/run.sh` を呼ぶ。Postgres がない環境では「SKIP」と出して合格扱い）

**Interfaces:**
- Produces（表。主キーはすべて `uuid default gen_random_uuid()`）：
  - `clinics(id, name text not null, verified bool not null default false, created_at timestamptz default now(), free_until date, research_consent_at timestamptz)`（研究への協力の、病院の同意。設計書6章。最初の版は欄だけ）
  - `clinic_members(clinic_id → clinics, user_id uuid, role text check (role in ('director','staff')), primary key (clinic_id, user_id))`
  - `owners(id, clinic_id, name text not null, phone text, email text, created_at, deleted_at timestamptz)`、`unique (clinic_id, phone)`（phone が null でないとき）
  - `patients(id, clinic_id, owner_id → owners, name text not null, species text, breed text, birthday date, sex text, post_key_hash text check (post_key_hash ~ '^[0-9a-f]{64}$'), linked_at timestamptz, imported jsonb, owner_research_consent_at timestamptz, created_at, deleted_at)`（`owner_research_consent_at` は飼い主の同意（ADR-021）。設計書6章。最初の版は記録するだけで、外には出さない）
  - `visits(id, clinic_id, patient_id → patients, created_at, deleted_at, current_version int not null default 1)`
  - `visit_versions(visit_id → visits, version int, data jsonb not null, edited_by uuid not null, edited_at timestamptz default now(), primary key (visit_id, version))`。`data` は `{date, symptom, clinic_note, letter, meds:[{name,how,days}], next_date, next_label}`
  - `posts(seq bigint generated always as identity primary key, key_hash text not null, clinic_id, visit_id, kind text check (kind in ('letter','correction','withdraw')), body jsonb not null, verified bool not null, sent_at timestamptz default now(), acked_at timestamptz)`
  - `audit_log(id bigint identity, clinic_id, user_id uuid, action text, target text, at timestamptz default now())`
  - ヘルパー `app.my_clinic() returns uuid`（`auth.uid()` の病院。複数なら最初の1つ）、`app.my_role() returns text`
  - すべての表で RLS を有効にし、`authenticated` と `anon` に直接の SELECT／INSERT／UPDATE／DELETE は許さない（ポリシーなし＝拒否）。読み書きは Task 3 以降の関数だけ。
- `00_stub.sql`：`auth` スキーマ、`auth.users(id uuid primary key, email text)`、`auth.uid()`（`current_setting('request.jwt.claim.sub', true)::uuid`）、役割 `anon`・`authenticated`・`service_role`、`create extension pgcrypto`。
- `run.sh`：一時ディレクトリで `initdb`→`pg_ctl start`（ポート 54329、ソケットはその一時ディレクトリ）→ `00_stub.sql`→`migrations/*.sql`→`tests/[1-9]*.sql` を `psql -v ON_ERROR_STOP=1` で順に流す → 停止・削除。各試験ファイルは `DO $$ ... ASSERT ... $$` で書き、失敗すると止まる。最後に `DB TESTS OK` と出す。

- [ ] **Step 1: 試験 `10_tables.sql` を書く**：病院A・Bと、それぞれのスタッフ（`auth.users` に2人）を `service_role` で作る。`set role authenticated; set request.jwt.claim.sub = <Aのスタッフ>` の状態で、`select count(*) from patients`・`insert into owners ...` が権限エラーになることを `ASSERT`（例外を捕まえて確かめる）。`app.my_clinic()` が A を返すことを `ASSERT`。
- [ ] **Step 2: `bash supabase/tests/run.sh` を実行し、FAIL を確かめる**（表がない）
- [ ] **Step 3: `0001_clinic.sql` に表・RLS・ヘルパーを書く**
- [ ] **Step 4: `bash supabase/tests/run.sh` を実行し、`DB TESTS OK` を確かめる**
- [ ] **Step 5: コミット** `feat(db): 病院側の表と権限（直接の読み書きは閉じる）`

---

### Task 3: 患者の登録・一覧・QRでのつながり（DBの関数）

**Files:**
- Modify: `supabase/migrations/0001_clinic.sql`
- Create: `supabase/tests/20_patients.sql`

**Interfaces:**
- Produces（すべて `security definer`、`set search_path = public, app`。先頭で `app.my_clinic()` が null なら例外 `not a clinic member`。`authenticated` にだけ EXECUTE を与える）：
  - `clinic_me() returns json`：`{clinic_id, clinic_name, verified, role}`
  - `clinic_patient_upsert(p json) returns uuid`：`p = {patient_id?, owner:{name, phone?, email?}, pet:{name, species?, breed?, birthday?, sex?}}`。同じ病院で同じ `phone` の飼い主がいれば、その飼い主にペットを足す。`patient_id` があれば更新。名前が空なら例外。監査に `('patient_save', patient_id)`。
  - `clinic_patients(q text default '') returns table(patient_id uuid, owner_id uuid, owner_name text, owner_phone text, pet_name text, species text, owner_pet_count int, last_visit date, last_symptom text, last_meds text, linked bool)`：`q` は飼い主名・ペット名・電話の部分一致（大文字小文字を区別しない）。削除済みは出さない。`last_*` は最新の版の値。`last_meds` は薬の名前を「、」でつないだもの。監査に `('list', q)`。
  - `clinic_patient_get(pid uuid) returns json`：`{patient, owner, visits:[{visit_id, version, date, symptom, clinic_note, letter, meds, next_date, next_label, sent:{kind, sent_at}|null, versions:int}]}`（新しい順）。他の病院の `pid` なら例外。監査に `('view', pid)`。
  - `clinic_link_key(pid uuid, key_hash text, summary json) returns void`：`key_hash` の形が違えば例外。`patients.post_key_hash`・`linked_at`・`imported = summary` を入れる。`summary->>'rs' = 'true'` なら `owner_research_consent_at = now()`、そうでなければ null。同じ病院の別のペットに同じ `key_hash` があれば、そちらは外す。監査に `('link', pid)`。
  - `clinic_find_by_key(key_hash text) returns uuid`：この病院でその合鍵につながるペット（なければ null）。

- [ ] **Step 1: 試験 `20_patients.sql` を書く**（Aのスタッフとして）：
  - 同じ電話 `090-1111-2222` で2匹を `clinic_patient_upsert` → `clinic_patients('')` の2行とも `owner_pet_count = 2`、`owners` は1行（Review Focus 2）
  - `clinic_patients('ぽち')` がペット名「ポチ」に当たる。
  - Bのスタッフで A の `pid` に `clinic_patient_get` → 例外。
  - `clinic_link_key(pid, 'xyz', '{}')` → 例外。正しい64桁 → `clinic_find_by_key` がその `pid` を返す。
  - 同じ合鍵を別のペットに `clinic_link_key` → 前のペットの `post_key_hash` が null。
  - `audit_log` に `view`・`list`・`link` が残る。
- [ ] **Step 2: `bash supabase/tests/run.sh` → FAIL を確かめる**
- [ ] **Step 3: 関数を `0001_clinic.sql` に書く**
- [ ] **Step 4: `bash supabase/tests/run.sh` → `DB TESTS OK`**
- [ ] **Step 5: コミット** `feat(db): 患者の登録・検索・QRの合鍵でのつながり（監査つき）`

---

### Task 4: 来院の記録（版を残す）とお手紙（DBの関数）

**Files:**
- Modify: `supabase/migrations/0001_clinic.sql`
- Create: `supabase/tests/30_visits.sql`

**Interfaces:**
- Produces（Task 3 と同じ決まりで作る）：
  - `clinic_visit_save(v json) returns json`：`v = {visit_id?, patient_id, date, symptom, clinic_note, letter, meds:[{name, how, days}], next_date?, next_label?}`。新規なら `visits` と版1。既存なら `version = current_version + 1` の行を足し、`current_version` を上げる。返り値は `{visit_id, version}`。文字数の上限（symptom 200・clinic_note 4000・letter 4000・薬の名前 60・飲ませ方 100・days 1〜365・薬は20件まで）を超えたら例外。
  - `clinic_visit_delete(visit_id uuid) returns void`：`deleted_at = now()` を入れるだけ。監査 `('delete', visit_id)`。
  - `clinic_letter_send(visit_id uuid) returns json`：
    - 病院が `verified = false` なら例外 `clinic not verified`。
    - ペットに `post_key_hash` がなければ例外 `not linked`。
    - その来院で `posts` がまだなければ `kind = 'letter'`。あれば、前回送った版と今の版が違うときだけ `kind = 'correction'`（同じなら例外 `nothing changed`）。
    - `body = {visit_ref: visit_id, version, clinic_name, date, symptom, letter, meds, next_date, next_label}`。**`clinic_note` は入れない。**
    - 返り値は `{seq, kind}`。監査 `('send', visit_id)`。
  - `clinic_letter_withdraw(visit_id uuid) returns json`：送ったことがある来院だけ。`kind = 'withdraw'`、`body = {visit_ref, clinic_name}`。
  - `post_fetch(key text, after bigint default 0) returns table(seq bigint, kind text, verified bool, sent_at timestamptz, body jsonb)`：`key` が `^[A-Za-z0-9_-]{43}$` でなければ0行。`encode(digest(key,'sha256'),'hex')` に一致し、`seq > after` の行を古い順に返す。**`anon` に EXECUTE を与える。**
  - `post_ack(key text, upto bigint) returns void`：一致する `seq <= upto` に `acked_at` を入れる。`anon` に EXECUTE を与える。

- [ ] **Step 1: 試験 `30_visits.sql` を書く**：
  - 保存 → 直して保存 → `visit_versions` が2行、`clinic_patient_get` の `versions = 2`、最新の内容が見える。
  - 未確認の病院（`verified = false`）で `clinic_letter_send` → 例外。`verified = true` にして送る → `kind = 'letter'`、`body` に `clinic_note` のキーがない（`NOT (body ? 'clinic_note')`）。
  - 内容を変えずに再送 → 例外。薬の日数を変えて再送 → `kind = 'correction'`（Review Focus 3）。
  - `anon` の役割で `post_fetch(<正しい合鍵>, 0)` → 2行。別の合鍵では0行。`'<script>'` では0行。
  - `clinic_link_key` で合鍵を付け替えたあと（飼い主の作り直し）に送る → 古い合鍵の `post_fetch` は増えない（Review Focus 4）。
  - `clinic_visit_delete` のあとも `visit_versions` の行は残る（`count(*)` が変わらない）。`clinic_patients` の `last_*` からは消える。
- [ ] **Step 2: `bash supabase/tests/run.sh` → FAIL**
- [ ] **Step 3: 関数を書く**
- [ ] **Step 4: `bash supabase/tests/run.sh` → `DB TESTS OK`**
- [ ] **Step 5: コミット** `feat(db): 来院の記録（版を残す）とお手紙の送信・訂正・取り消し`

---

### Task 5: 飼い主のアプリでお手紙を受け取る（スイッチの裏）

**Files:**
- Create: `js/cloud-config.js`（`window.PAWCARE_CLOUD = window.PAWCARE_CLOUD || { url: '', anonKey: '', clinicLink: false }`）、`js/postbox.js`
- Modify: `js/app.js`、`index.html`（`cloud-config.js`・`postbox.js` を `app.js` の前に）、`sw.js`、`css/v2.css`
- Test: `tests/e2e.py`（新しい関数 `run_post(device_name)` を足し、`ONLY` が `''` または `'post'` のときに回す）

**Interfaces:**
- Consumes: Task 1 の `PAWCARE_SHARE`（`k`）、Task 4 の `post_fetch`／`post_ack`（PostgREST：`POST {url}/rest/v1/rpc/post_fetch`、ヘッダ `apikey` と `Authorization: Bearer {anonKey}`、本文 `{"key":..., "after":...}`）
- Produces:
  - `window.PAWCARE_POST = { enabled() -> bool, newKey() -> string, fetch(key, after) -> Promise<Array<{seq, kind, verified, sent_at, body}>>, ack(key, upto) -> Promise<void> }`
  - 飼い主のDB：`pet.postKey`（合鍵）・`pet.postSeq`（取り込み済みの最後の `seq`）。`normalizeDb` は、合鍵の形が違えば消し、`postSeq` は0以上の整数に直す。
  - 受診の記録に `visit.clinic = { ref, verified, status: 'ok'|'corrected'|'withdrawn', history: [以前の {letter, meds, next_date}] }`。`hospital: 'other'`・`hospitalName = body.clinic_name`・`reason = body.symptom`・`vetSaid = body.letter`・`meds`・`nextDate = body.next_date` に写す。`normalizeDb` は `visit.clinic` を検証する（文字列の長さ・`status` の値）。

- [ ] **Step 1: 試験を書く**（`run_post`。`page.add_init_script` で `window.PAWCARE_CLOUD = {url:'https://test.supabase.co', anonKey:'anon', clinicLink:true}`。`page.route('**/rest/v1/rpc/post_fetch', ...)` で返事を作り、`post_ack` は 204）
  - スイッチが切れているとき（`clinicLink:false`）は、共有のシートに「病院とつながる」が出ず、`post_fetch` も呼ばれない。
  - 入っているときは、共有のシートに `input[name=postLink]` があり、最初からチェックが入っている。作ったリンクの中身（`PAWCARE_SHARE.decode`）に `k` があり、`pet.postKey` と同じ。チェックを外すと `k` が入らない。
  - `post_fetch` が `kind:'letter'`（`verified:true`、`clinic_name:'外平動物病院'`、`letter:'<b>2日分</b>のお薬を出しました'`、`meds:[{name:'整腸剤',how:'朝晩',days:2}]`、`next_date:'2026-12-20'`）を返す → 開き直すと受診の記録に1件増え、「病院から」の印と「外平動物病院」が出る。`<b>` は文字のまま（`#app b` が0）。`post_ack` が `upto` = その `seq` で呼ばれる。
  - その記録の「入れる」（`data-action=medReminderFromVisit`）で服薬の予定のシートが開き、件名が「整腸剤」。
  - 続けて `kind:'correction'`（`days:3`）→「訂正されました」と出て、前の内容（2日分）が見られる。服薬の予定をすでに作っていれば「予定も直しますか」が出る（Review Focus 3）。
  - `kind:'withdraw'` →「取り消されました」と出る。記録は消えない。
  - `verified:false` の手紙は取り込まない（記録が増えない）。
  - `post_fetch` が 500 を返す・ネットが切れる → 画面は変わらず、JSのエラーも出ない。
  - 設定の「病院とのつながりを作り直す」→ `pet.postKey` が変わり、`postSeq` が0になる。
  - 「データは他の端末と同期されない」の文が設定に残り、「病院からのお手紙を受け取ることは同期ではありません」が足されている。
- [ ] **Step 2: `E2E_ONLY=post python3 tests/e2e.py` → FAIL を確かめる**
- [ ] **Step 3: `js/postbox.js` と `js/cloud-config.js` を作る**（`newKey` は `crypto.getRandomValues` の32バイトを base64url にする。`fetch` は 5秒で打ち切り、失敗は空の配列）
- [ ] **Step 4: `app.js` を変える**
  - 共有のシートに、スイッチが入っているときだけ「病院とつながる（先生からのお手紙が届きます）」を出す。
  - `createShare` で、チェックがあれば `payload.k = pet.postKey`（なければ `newKey()` で作って `commit`）を入れる。あわせて、研究への協力に同意している（`db.settings.research.agreed` が真で、版が今の `RESEARCH_TERMS_V`）ときだけ `payload.rs = true` を入れる（Task 1 の `sanitize` は `rs` を真偽値として通す）。
  - 起動時と `visibilitychange`（見えたとき）に、合鍵のある各ペットで `fetch(key, postSeq)` を呼ぶ。
    - 取り込みは `commit` の中で行う。`verified:false` は捨てる。
    - `visit_ref` が同じ記録があれば、訂正・取り消しとして扱う。
    - 最後に `ack` を呼ぶ。
  - 受診の記録の表示に、病院からの印・訂正／取り消しの表示・前の内容・「入れる」を足す（文字はすべて `esc()`）。
  - 設定に「病院とのつながりを作り直す」を足す。
  - 同期されない旨の文に、一文を足す。
- [ ] **Step 5: `E2E_ONLY=post python3 tests/e2e.py` → 全件 PASS。続けて `python3 tests/e2e.py` で全件 PASS を確かめる**
- [ ] **Step 6: コミット** `feat: 病院からのお手紙を受け取る（ポストの合鍵・スイッチの裏）`

---

### Task 6: 病院の画面の土台（ログイン・窓口・準備中）

**Files:**
- Create: `clinic/index.html`、`clinic/css/clinic.css`、`clinic/js/config.js`（`window.KP_CLINIC_CONFIG = { url: '', anonKey: '' }`）、`clinic/js/api.js`、`clinic/js/clinic.js`、`clinic/js/vendor/supabase.js`（`npm pack @supabase/supabase-js` の `dist/umd/supabase.js`。版をファイルの先頭のコメントに書く）、`tests/fixtures/clinic-fake-api.js`、`tests/clinic_e2e.py`
- Modify: `tests/verify.sh`（`python3 tests/clinic_e2e.py` を呼ぶ）

**Interfaces:**
- Produces: 画面が使う窓口 `window.PAWCARE_CLINIC_API`。どの関数も Promise を返し、失敗は `Error(message)` で投げる。
  - `signIn(email, password)`、`signOut()`、`session() -> {email}|null`
  - `me()`、`patients(q)`、`patientGet(pid)`、`patientUpsert(p)`、`linkKey(pid, keyHash, summary)`、`findByKey(keyHash)`、`visitSave(v)`、`visitDelete(id)`、`letterSend(id)`、`letterWithdraw(id)`、`importRows(rows)`（Task 8）
  - RPC 名との対応は Task 3・4 のとおり。`api.js` は `supabase.createClient(url, anonKey)` で作る。
  - `clinic.js` は `window.PAWCARE_CLINIC_API`（試験の代わりの窓口が先に入っていればそれ）を使う。なければ `config` から `api.js` の窓口を作る。`config.url` が空なら「準備中です」の画面だけを出す。
  - `clinic.js` は `esc(s)` を持つ（飼い主のアプリと同じ置き換え）。
- 試験の代わりの窓口は、`tests/fixtures/clinic-fake-api.js` をメモリの中の配列で実装する。版を残す・`clinic_note` を送らない・`verified` で送信を止める・別の病院は見えない、の決まりは本物と同じにする。`window.__fakeNet = false` で、すべての呼び出しが `Error('offline')` になる。

- [ ] **Step 1: 試験を書く**（`tests/clinic_e2e.py`。iPad の大きさ（`devices['iPad (gen 7)']`）とパソコン（1280×800）の2つで回す）
  - 代わりの窓口なしで開く →「準備中です」が出て、JSのエラーなし。
  - 代わりの窓口ありで開く → ログインの画面。パスワード違いでエラー文。正しいとき患者の一覧が出て、病院名が見える。
  - ログアウトでログインの画面に戻る。
  - 画面の文字に絵文字がない（`tests/e2e.py` の `EMOJI_RE` と同じ式）。
- [ ] **Step 2: `python3 tests/clinic_e2e.py` → FAIL**
- [ ] **Step 3: 土台を作る**（見た目は飼い主のアプリの v2 にそろえる。色・角丸・文字は `css/v2.css` の値を `clinic.css` に写す。アイコンは `js/icons.js` を読み込んで使う）
- [ ] **Step 4: `python3 tests/clinic_e2e.py` → PASS**
- [ ] **Step 5: コミット** `feat(clinic): 病院の画面の土台（ログイン・準備中・窓口）`

---

### Task 7: 患者の一覧・QRで受付・診察を書く・お手紙を送る（病院の画面）

**Files:**
- Modify: `clinic/js/clinic.js`、`clinic/css/clinic.css`、`clinic/index.html`
- Create: `clinic/js/vendor/jsqr.js`（`npm pack jsqr` の `dist/jsQR.js`。版をファイルの先頭のコメントに書く）
- Modify: `index.html` から読む `js/sharecodec.js` を `clinic/index.html` からも読む（`../js/sharecodec.js`）
- Test: `tests/clinic_e2e.py`

**Interfaces:**
- Consumes: Task 6 の窓口、Task 1 の `PAWCARE_SHARE.decode/sanitize`
- Produces: 画面の場所（ハッシュ）`#/patients`、`#/patient/{pid}`、`#/visit/{pid}/{visit_id|new}`、`#/scan`

- [ ] **Step 1: 試験を書く**
  - **一覧**：3匹を登録 → 一覧に3行。検索「ぽち」で1行。同じ電話の2匹は「2頭」と出る。各行に前回の日付・症状・薬。
  - **QRで受付**：
    - 飼い主のアプリの共有リンク（`k` 入り。試験の中で `PAWCARE_SHARE.encode` で作る）を「リンクを貼り付け」に入れる。
    - 初めての子なら、登録のフォームに名前・種類が入った状態で出る。保存すると「つながっています」の印。
    - 同じリンクをもう一度貼る → 新しく登録せずに、その子の記録の画面へ行く。
    - 要点（問診メモ・直近の記録）が、その子の画面の「飼い主さんからの記録」に出る。リンクの中の文字は `esc` され、`<img>` が実行されない。
    - `k` のないリンクでは「つながり」はできず、要点だけ取り込む。
  - **診察を書く**：
    - 症状・病院だけのメモ・お手紙・薬2つ・次回を入れて保存 → 記録に出る。
    - 「前回の薬を同じ内容で書く」→ 薬の欄に前回の2つが入る。
  - **送る**：
    - 「飼い主に送る」→ 確かめの表示に薬の名前・量・日数が出る → 送る → 「送りました」。
    - 代わりの窓口の `posts` に1件あり、病院だけのメモの文字が含まれない。
  - **訂正**：日数を直して保存 → 「訂正を送る」が出る → 送る → `posts` の2件目が `correction`。
  - **取り消し**：「取り消しを送る」→ `withdraw`。
  - **送れないとき**：
    - つながっていない子では「送る」が押せず、理由（「飼い主さんがQRを見せるとつながります」）が出る。
    - 未確認の病院では「運営の確認が済むと送れます」と出る。
  - **版**：2回直した記録に「直した履歴（3）」があり、開くと前の内容が見える。
  - **ネットが切れたとき**（`window.__fakeNet = false`）：「保存」→「つながっていません」が出て、入力は消えない。`localStorage['kotopost.clinic.draft']` に残る。開き直すと書きかけが戻る（Review Focus 5）。
  - **カメラ**：`#/scan` に、カメラの映像の場所と「リンクを貼り付け」の両方がある。カメラが使えないときは、貼り付けだけを案内する。
- [ ] **Step 2: `python3 tests/clinic_e2e.py` → FAIL**
- [ ] **Step 3: 画面を作る**
  - QRは `jsQR` で `getUserMedia` の映像から読む。読めた文字が `#/view/` を含むリンクなら、`PAWCARE_SHARE.decode`→`sanitize` を通す。
  - 合鍵は `crypto.subtle.digest('SHA-256')` で16進にしてから `findByKey`／`linkKey` に渡す。合鍵そのものはサーバーに送らない。
- [ ] **Step 4: `python3 tests/clinic_e2e.py` → PASS**
- [ ] **Step 5: コミット** `feat(clinic): 患者の一覧・QRで受付・診察を書く・お手紙を送る`

---

### Task 8: 印刷・エクセル（CSV）の取り込み・スタッフの招待・運営の手順

**Files:**
- Modify: `supabase/migrations/0001_clinic.sql`（`clinic_import(rows json) returns int`）、`clinic/js/clinic.js`、`clinic/css/clinic.css`（`@media print`）
- Create: `supabase/tests/40_import.sql`、`supabase/functions/invite-staff/index.ts`、`supabase/admin/create_clinic.sql`、`docs/ops/clinic-setup.md`
- Test: `tests/clinic_e2e.py`

**Interfaces:**
- Produces:
  - `clinic_import(rows json) returns int`
    - `rows = [{owner_name, owner_phone?, pet_name, species?, birthday?, note?}]`、1回1000行まで。
    - 同じ電話の飼い主はまとめる。`note` があれば、来院の記録の版1として「取り込み時のメモ」（`symptom = '取り込み'`、`clinic_note = note`、`date = 取り込んだ日`）に入れる。
    - 返り値は登録したペットの数。監査 `('import', 行数)`。
  - Edge Function `invite-staff`
    - `POST {email, role}`。呼んだ人が、その病院の `director` でなければ 403。
    - `auth.admin.inviteUserByEmail` で招待し、`clinic_members` に足す。`role` は `staff` だけ受け付ける。
  - `create_clinic.sql`：運営が病院（`verified`・`free_until = 登録日 + 1年`）と院長を作る手順（`\set` で病院名・院長のメールを入れる）。

- [ ] **Step 1: 試験を書く**
  - `40_import.sql`：3行（うち2行が同じ電話）→ 返り値3、`owners` 2行。1001行 → 例外。名前が空の行 → 例外で、1行も入らない。
  - `clinic_e2e.py`
    - CSV（`飼い主,電話,ペット,種類` の4列）を選ぶ → 列の対応を画面で選ぶ → 取り込む → 一覧に増える。
    - CSV の中の `<img>` は文字のまま。
    - 院長には「スタッフを招待」が出て、スタッフには出ない。
    - 印刷（`page.emulate_media(media='print')`）では、ナビゲーションが隠れ、患者名と来院の記録が見える。
- [ ] **Step 2: `bash supabase/tests/run.sh` と `python3 tests/clinic_e2e.py` → FAIL**
- [ ] **Step 3: 実装する**
  - CSV は、ダブルクォートと改行を含む欄を読めるようにする。文字コードは UTF-8 とする。Shift_JIS は `TextDecoder('shift_jis')` で試し、文字化けの見本を画面に出して選ばせる。
- [ ] **Step 4: 両方の試験 → PASS**
- [ ] **Step 5: `docs/ops/clinic-setup.md` を書く**
  - Supabase の登録（無料の枠・東京）→ `0001_clinic.sql` の流し方 → Edge Function の出し方 → `create_clinic.sql` → `clinic/js/config.js` に url・anonKey を入れる → 試し用のアドレスで外平先生の病院に使ってもらう。
  - 「本物の患者の記録を入れる前に、有料プランか別の控えの方法をオーナーに確認する」を目立つように書く。
- [ ] **Step 6: コミット** `feat(clinic): 印刷・CSVの取り込み・スタッフの招待・運営の手順`

---

### Task 9: 決まりの記録とリリース

**Files:**
- Modify: `docs/DECISIONS.md`（ADR-043）、`docs/HANDOFF.md`、`js/app.js`（`APP_VERSION = '2.3.0'`）、`sw.js`（`pawcare-v2.3.0`）、`docs/superpowers/specs/2026-12-08-clinic-side-design.md`（状態を「採用」に）

- [ ] **Step 1: ADR-043 を書く**：ADR-003・005・011 の見直し、病院側を作ること、登録から1年無料、Supabase、カルテとして使う（版を残す・監査）、外平先生の病院から（招待のみ・確認済みの病院だけ送れる）、スイッチの裏で出す、有料プランは本番の前に再確認。
- [ ] **Step 2: `bash tests/verify.sh`（DBの試験・病院の画面の試験を含む）と `python3 tests/e2e.py` を実行し、全件 PASS を確かめる**
- [ ] **Step 3: 公開する `js/cloud-config.js` が `clinicLink: false` のままであることを確かめる**（`grep -n "clinicLink: false" js/cloud-config.js` が1行）
- [ ] **Step 4: コミット・プルリクエスト・本体への取り込み**（CLAUDE.md の手順。飼い主のアプリの見た目は変わらないことを本文に書く）
