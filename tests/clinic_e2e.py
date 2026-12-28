"""ことぽすと for 病院（clinic/）の画面テスト。
Supabase の代わりに tests/fixtures/clinic-fake-api.js（メモリの中の窓口）を使う。
  python3 -m http.server 8765 を起動したまま、python3 tests/clinic_e2e.py
"""
import os
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/') + 'clinic/'
FAKE = (ROOT / 'tests/fixtures/clinic-fake-api.js').read_text(encoding='utf-8')
EMOJI_RE = re.compile('[\U0001F300-\U0001FAFF☀-⛿✀-➿⭐⭕⬆↔-⇿]')
results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond or not detail else '  → ' + str(detail)[:300]))


def attach_errors(page, errors, label):
    page.on('pageerror', lambda e: errors.append(f'{label}: {e}'))
    page.on('console', lambda m: errors.append(f'{label}: {m.text}') if m.type == 'error' else None)
    page.on('dialog', lambda d: d.accept())


def ready(page):
    page.wait_for_function('() => !!document.body.dataset.view')


def sign_in(page, email='dr@sotohira.test', password='pass1234'):
    page.fill('input[name=email]', email)
    page.fill('input[name=password]', password)
    page.click('form[data-form=signin] button[type=submit]')


def run(label, ctx_args):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        if isinstance(ctx_args, str):
            dev = dict(p.devices[ctx_args]); dev.pop('default_browser_type', None)
            ctx_args = dev
        tag = label

        # 代わりの窓口なし（設定が空）→ 準備中
        ctx = browser.new_context(**ctx_args, locale='ja-JP', timezone_id='Asia/Tokyo')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'clinic-empty')
        page.goto(BASE); ready(page)
        check(f'[{tag}] 設定が空なら「準備中です」', '準備中です' in page.inner_text('body'))
        check(f'[{tag}] 準備中：JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        ctx.close()

        # お手紙だけの形（既定・ADR-062）：病院だけのメモとエクセルの取り込みを出さない
        ctx = browser.new_context(**ctx_args, locale='ja-JP', timezone_id='Asia/Tokyo')
        ctx.add_init_script(FAKE)
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'clinic-letter')
        page.goto(BASE); ready(page); sign_in(page)
        page.wait_for_function('() => document.body.dataset.view === "patients"')
        check(f'[{tag}] お手紙だけ：メニューに「エクセルから取り込む」がない', page.locator('a[href="#/import"]').count() == 0)
        go(page, '#/import', 'import')
        check(f'[{tag}] お手紙だけ：取り込みの画面は使えない', page.locator('form[data-form=import]').count() == 0 and 'お手紙' in page.inner_text('#app'))
        go(page, '#/patients', 'patients')
        new_patient(page, '試験', '090-1111-2222', 'モモ')
        page.locator('a[href*="/new"]').first.click()
        page.wait_for_selector('form[data-form=visit]')
        vf = page.inner_text('#app')
        check(f'[{tag}] お手紙だけ：診察の画面に「病院だけのメモ」がない', page.locator('textarea[name=clinic_note]').count() == 0 and '病院だけのメモ' not in vf)
        check(f'[{tag}] お手紙だけ：「カルテの代わりには使わない」と書いてある', 'カルテ（診療簿）の代わりには使わず' in vf)
        check(f'[{tag}] お手紙だけ：お手紙の欄はある', page.locator('textarea[name=letter]').count() == 1)
        check(f'[{tag}] お手紙だけ：JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        ctx.close()

        # 代わりの窓口あり（すべての機能：letterOnly=false）
        ctx = browser.new_context(**ctx_args, locale='ja-JP', timezone_id='Asia/Tokyo')
        ctx.add_init_script(FAKE)
        ctx.add_init_script("window.KP_CLINIC_CONFIG = {url: '', anonKey: '', letterOnly: false};")
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'clinic')
        page.goto(BASE); ready(page)
        check(f'[{tag}] ログインの画面', page.locator('form[data-form=signin]').count() == 1)
        sign_in(page, password='wrong')
        page.wait_for_selector('form[data-form=signin] .form-error:not([hidden])')
        check(f'[{tag}] パスワード違いでエラー文', 'メールアドレスかパスワードが違います' in page.inner_text('form[data-form=signin] .form-error'))
        sign_in(page)
        page.wait_for_function('() => document.body.dataset.view === "patients"')
        body = page.inner_text('body')
        check(f'[{tag}] ログインすると患者の一覧', page.locator('.patients').count() == 1)
        check(f'[{tag}] 病院名が見える', '外平動物病院' in body)
        bad = EMOJI_RE.findall(body)
        check(f'[{tag}] 絵文字がない', not bad, ''.join(sorted(set(bad))))
        run_task7(page, tag, errors)
        run_task8(page, tag, errors)
        run_staff(page, tag)
        page.click('[data-action=signOut]')
        page.wait_for_selector('form[data-form=signin]')
        check(f'[{tag}] ログアウトでログインの画面に戻る', page.locator('form[data-form=signin]').count() == 1)
        check(f'[{tag}] JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        ctx.close()
        browser.close()


def share_link(page, payload):
    return page.evaluate("async (p) => location.origin + '/#/view/' + await window.PAWCARE_SHARE.encode(p)", payload)


def fake(page, expr):
    return page.evaluate('() => ' + expr)


def go(page, h, view):
    page.evaluate(f'location.hash = "{h}"')
    page.wait_for_function(f'() => document.body.dataset.view === "{view}" && !document.querySelector("#app .loading")')


def new_patient(page, owner, phone, pet, species='dog'):
    go(page, '#/new-patient', 'patient-form')
    page.fill('form[data-form=patient] [name=owner_name]', owner)
    page.fill('form[data-form=patient] [name=owner_phone]', phone)
    page.fill('form[data-form=patient] [name=pet_name]', pet)
    page.select_option('form[data-form=patient] [name=species]', species)
    page.click('form[data-form=patient] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    return page.evaluate('location.hash.split("/")[2]')


def run_task7(page, tag, errors):
    # 一覧
    new_patient(page, '山田花子', '090-1111-2222', 'ポチ')
    new_patient(page, '山田花子', '09011112222', 'タマ', 'cat')
    new_patient(page, '佐藤一郎', '080-3333-4444', 'ハナ')
    go(page, '#/patients', 'patients')
    page.wait_for_selector('.patients .p-row')
    check(f'[{tag}] 一覧に3行', page.locator('.patients .p-row').count() == 3)
    check(f'[{tag}] 同じ電話の2匹は「2頭」', page.locator('.patients .p-row:has-text("2頭")').count() == 2)
    page.fill('form[data-form=search] [name=q]', 'ぽち'); page.wait_for_timeout(500)
    check(f'[{tag}] 検索「ぽち」で1行', page.locator('.patients .p-row').count() == 1)
    page.fill('form[data-form=search] [name=q]', ''); page.wait_for_timeout(500)

    # QRで受付（リンクを貼り付け）
    key = 'Q' * 42 + 'w'
    kh = page.evaluate("async (k) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))).map(b => b.toString(16).padStart(2, '0')).join('')", key)
    xss = '<img src=x onerror="window.__xss=1">'
    link = share_link(page, {'v': 1, 'c': '2026-12-08T09:00', 'x': 9999999999999, 'p': {'n': 'モカ', 's': 'cat', 'b': '雑種'},
                             'memo': '昨日から食欲がない' + xss, 'l': [['2026-12-07T20:00', 'vomit', '', '2回' + xss]], 'kh': kh})
    go(page, '#/scan', 'scan')
    check(f'[{tag}] 受付にカメラの場所', page.locator('#app video').count() == 1)
    check(f'[{tag}] 受付に「リンクを貼り付け」', 'リンクを貼り付け' in page.inner_text('#app'))
    page.fill('form[data-form=paste] [name=link]', link); page.click('form[data-form=paste] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient-form"')
    check(f'[{tag}] 初めての子は登録のフォーム（名前・種類が入る）', page.input_value('[name=pet_name]') == 'モカ' and page.input_value('[name=species]') == 'cat')
    page.fill('[name=owner_name]', '鈴木'); page.fill('[name=owner_phone]', '070-5555-6666')
    page.click('form[data-form=patient] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    pid = page.evaluate('location.hash.split("/")[2]')
    check(f'[{tag}] 保存すると「つながっています」', 'つながっています' in page.inner_text('#app'))
    imp = page.inner_text('#app .imported') if page.locator('#app .imported').count() else ''
    check(f'[{tag}] 飼い主さんからの記録（問診メモ・直近の記録）', '昨日から食欲がない' in imp and '2回' in imp, imp[:200])
    check(f'[{tag}] リンクの中の <img> は実行されない', page.evaluate('window.__xss') is None and page.locator('#app .imported img').count() == 0)
    check(f'[{tag}] 合鍵のハッシュでつながる', fake(page, f'window.__fake.patients.find(p => p.name === "モカ").post_key_hash') == kh)
    n_before = fake(page, 'window.__fake.patients.length')
    go(page, '#/scan', 'scan')
    page.fill('form[data-form=paste] [name=link]', link); page.click('form[data-form=paste] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    check(f'[{tag}] 同じリンクはその子の画面へ（新しく登録しない）', page.evaluate('location.hash.split("/")[2]') == pid and fake(page, 'window.__fake.patients.length') == n_before)
    # 読み取ったあと「やめる」→ 別の新しい患者さんのフォームに前の子が残らない（レビュー5）
    go(page, '#/scan', 'scan')
    page.fill('form[data-form=paste] [name=link]', share_link(page, {'v': 1, 'c': '2026-12-08T09:00', 'x': 9999999999999, 'p': {'n': 'ルナ', 's': 'cat'}, 'kh': 'b' * 64}))
    page.click('form[data-form=paste] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient-form"')
    page.click('text=やめる'); page.wait_for_function('() => document.body.dataset.view === "patients"')
    go(page, '#/new-patient', 'patient-form')
    check(f'[{tag}] 読み取りを「やめる」と次のフォームに残らない', page.input_value('[name=pet_name]') == '' and 'QRコードから読み取りました' not in page.inner_text('#app'))
    link2 = share_link(page, {'v': 1, 'c': '2026-12-08T09:00', 'x': 9999999999999, 'p': {'n': 'ラテ', 's': 'dog'}, 'memo': 'せきが出る'})
    go(page, '#/scan', 'scan')
    page.fill('form[data-form=paste] [name=link]', link2); page.click('form[data-form=paste] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient-form"')
    page.fill('[name=owner_name]', '高橋'); page.click('form[data-form=patient] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    t = page.inner_text('#app')
    check(f'[{tag}] 合鍵のないリンクはつながらず、要点だけ', 'まだつながっていません' in t and 'せきが出る' in t)

    # 診察を書く（モカ）
    go(page, f'#/visit/{pid}/new', 'visit')
    page.fill('[name=symptom]', '嘔吐')
    page.fill('[name=clinic_note]', '院内だけ：血液検査は次回')
    page.fill('[name=letter]', 'お薬を出しました。吐いたら電話してください')
    page.fill('[name=med_name_0]', '吐き気止め'); page.fill('[name=med_how_0]', '1日1回'); page.fill('[name=med_days_0]', '3')
    page.click('[data-action=addMed]')
    page.fill('[name=med_name_1]', '整腸剤'); page.fill('[name=med_how_1]', '朝晩'); page.fill('[name=med_days_1]', '5')
    page.fill('[name=next_date]', '2026-12-15'); page.fill('[name=next_label]', '再診')
    page.click('form[data-form=visit] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    t = page.inner_text('#app')
    check(f'[{tag}] 診察の記録が出る', '嘔吐' in t and '吐き気止め' in t and '整腸剤' in t)
    go(page, f'#/visit/{pid}/new', 'visit')
    page.click('[data-action=copyMeds]')
    check(f'[{tag}] 前回の薬を同じ内容で書く', page.input_value('[name=med_name_0]') == '吐き気止め' and page.input_value('[name=med_name_1]') == '整腸剤' and page.input_value('[name=med_days_1]') == '5')
    go(page, f'#/patient/{pid}', 'patient')

    # 送る
    page.click('.visit-card >> nth=0 >> [data-action=sendLetter]')
    page.wait_for_selector('.send-confirm')
    cf = page.inner_text('.send-confirm')
    check(f'[{tag}] 送る前の確かめに薬の名前・量・日数', '吐き気止め' in cf and '1日1回' in cf and '3日分' in cf)
    check(f'[{tag}] 確かめに病院だけのメモは出ない', '院内だけ' not in cf)
    page.click('.send-confirm [data-action=confirmSend]')
    page.wait_for_function('() => document.querySelector("#toast") && document.querySelector("#toast").textContent.includes("送りました")')
    posts = fake(page, 'window.__fake.posts')
    check(f'[{tag}] 送ると posts に1件、病院だけのメモは入らない', len(posts) == 1 and '院内だけ' not in str(posts))

    # 訂正
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    page.click('.visit-card >> nth=0 >> [data-action=editVisit]')
    page.wait_for_function('() => document.body.dataset.view === "visit"')
    page.fill('[name=med_days_0]', '4')
    page.click('form[data-form=visit] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    check(f'[{tag}] 直すと「訂正を送る」', page.locator('.visit-card >> nth=0 >> [data-action=sendLetter]:has-text("訂正を送る")').count() == 1)
    page.click('.visit-card >> nth=0 >> [data-action=sendLetter]'); page.wait_for_selector('.send-confirm')
    page.click('.send-confirm [data-action=confirmSend]')
    page.wait_for_function('() => window.__fake && window.__fake.posts.length === 2')
    check(f'[{tag}] 2件目は correction', fake(page, 'window.__fake.posts[1].kind') == 'correction')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    # 送ったあとにつながりが切れた（飼い主が合鍵を作り直した）→ 取り消しは電話で（レビュー4）
    page.evaluate(f'() => {{ const p = window.__fake.patients.find(x => x.id === "{pid}"); window.__saved = p.post_key_hash; p.post_key_hash = null; p.linked_at = null; }}')
    go(page, '#/patients', 'patients'); go(page, f'#/patient/{pid}', 'patient')
    check(f'[{tag}] つながりが切れたら、取り消しは電話で知らせるよう案内', page.locator('[data-action=withdrawLetter]').count() == 0 and 'お電話' in page.inner_text('.visit-card >> nth=0'))
    page.evaluate(f'() => {{ const p = window.__fake.patients.find(x => x.id === "{pid}"); p.post_key_hash = window.__saved; p.linked_at = new Date().toISOString(); }}')
    go(page, '#/patients', 'patients'); go(page, f'#/patient/{pid}', 'patient')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading") && !!document.querySelector("[data-action=withdrawLetter]")')
    page.click('.visit-card >> nth=0 >> [data-action=withdrawLetter]')
    page.wait_for_function('() => window.__fake.posts.length === 3')
    check(f'[{tag}] 取り消しは withdraw', fake(page, 'window.__fake.posts[2].kind') == 'withdraw')

    # 版：もう1回直して、直した履歴（3）
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    page.click('.visit-card >> nth=0 >> [data-action=editVisit]')
    page.wait_for_function('() => document.body.dataset.view === "visit"')
    page.fill('[name=symptom]', '嘔吐・下痢')
    page.click('form[data-form=visit] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    hb = page.locator('.visit-card >> nth=0 >> [data-action=showVersions]')
    check(f'[{tag}] 直した履歴（3）', hb.count() == 1 and '直した履歴（3）' in hb.inner_text())
    hb.click(); page.wait_for_selector('.versions .ver')
    check(f'[{tag}] 履歴を開くと前の内容', page.locator('.versions .ver').count() == 3 and '3日分' in page.inner_text('.versions'))

    # 送れないとき：つながっていない子（ハナ）
    hana = fake(page, 'window.__fake.patients.find(p => p.name === "ハナ").id')
    go(page, f'#/visit/{hana}/new', 'visit')
    page.fill('[name=symptom]', '健診'); page.click('form[data-form=visit] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient" && !document.querySelector("#app .loading")')
    b = page.locator('.visit-card >> nth=0 >> [data-action=sendLetter]')
    check(f'[{tag}] つながっていない子は送れず、理由が出る', b.count() == 1 and b.is_disabled() and '飼い主さんがQRコードを見せるとつながります' in page.inner_text('.visit-card >> nth=0'))
    page.evaluate('() => { window.__fake.clinics.A.verified = false; }')
    go(page, f'#/patient/{pid}', 'patient')
    check(f'[{tag}] 未確認の病院は「運営の確認が済むと送れます」', '運営の確認が済むと送れます' in page.inner_text('#app'))
    page.evaluate('() => { window.__fake.clinics.A.verified = true; }')

    # ネットが切れたとき：入力は消えず、書きかけが残る
    go(page, f'#/visit/{pid}/new', 'visit')
    page.fill('[name=symptom]', '書きかけの症状')
    page.fill('[name=letter]', '書きかけのお手紙')
    page.evaluate('window.__fakeNet = false')
    page.click('form[data-form=visit] button[type=submit]')
    page.wait_for_selector('form[data-form=visit] .form-error:not([hidden])')
    check(f'[{tag}] 圏外で保存→「つながっていません」', 'つながっていません' in page.inner_text('form[data-form=visit] .form-error'))
    check(f'[{tag}] 圏外でも入力は消えない', page.input_value('[name=symptom]') == '書きかけの症状')
    dr = page.evaluate("localStorage.getItem('kotopost.clinic.draft') || ''")
    check(f'[{tag}] 書きかけが端末に残る', '書きかけのお手紙' in dr)
    page.evaluate('window.__fakeNet = true')
    page.reload(); page.wait_for_function('() => document.body.dataset.view === "visit"')
    check(f'[{tag}] 開き直すと書きかけが戻る', page.input_value('[name=symptom]') == '書きかけの症状' and page.input_value('[name=letter]') == '書きかけのお手紙')
    page.click('form[data-form=visit] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patient"')
    check(f'[{tag}] 保存できたら書きかけは消す', page.evaluate("localStorage.getItem('kotopost.clinic.draft')") is None)
    go(page, '#/patients', 'patients')


def run_task8(page, tag, errors):
    # CSV の取り込み（飼い主,電話,ペット,種類）
    csv = '飼い主,電話,ペット,種類\n木村,090-7777-8888,チョコ,犬\n木村,09077778888,"ココア,2号",猫\n"<img src=x onerror=""window.__xss2=1"">",,ルル,うさぎ\n'
    go(page, '#/import', 'import')
    page.set_input_files('form[data-form=import] input[type=file]', files=[{'name': 'kanja.csv', 'mimeType': 'text/csv', 'buffer': csv.encode('utf-8')}])
    page.wait_for_selector('.csv-preview table')
    check(f'[{tag}] CSV の <img> は文字のまま', page.locator('.csv-preview img').count() == 0 and '<img' in page.inner_text('.csv-preview') and page.evaluate('window.__xss2') is None)
    check(f'[{tag}] ダブルクォートの中のカンマを読める', 'ココア,2号' in page.inner_text('.csv-preview'))
    check(f'[{tag}] 列の対応を自動で選ぶ', page.input_value('select[name=map_owner_name]') == '0' and page.input_value('select[name=map_pet_name]') == '2' and page.input_value('select[name=map_owner_phone]') == '1')
    page.select_option('select[name=map_species]', '3')
    n0 = fake(page, 'window.__fake.patients.length')
    page.click('[data-action=runImport]')
    page.wait_for_function('() => document.body.dataset.view === "patients" && !document.querySelector("#app .loading")')
    check(f'[{tag}] 取り込むと一覧に増える', fake(page, 'window.__fake.patients.length') == n0 + 3 and page.locator('.p-row:has-text("チョコ")').count() == 1)
    check(f'[{tag}] 種類は「犬」→dog', fake(page, 'window.__fake.patients.find(p => p.name === "チョコ").species') == 'dog')

    # 院長には「スタッフを招待」
    check(f'[{tag}] 院長には「スタッフを招待」', page.locator('.c-nav [href="#/staff"]').count() == 1)
    go(page, '#/staff', 'staff')
    page.fill('form[data-form=invite] [name=email]', 'new@sotohira.test')
    page.click('form[data-form=invite] button[type=submit]')
    page.wait_for_function('() => window.__fake.invites.length === 1')
    check(f'[{tag}] 招待を送れる', fake(page, 'window.__fake.invites[0].email') == 'new@sotohira.test')

    # 印刷：ナビは隠れ、患者名と来院の記録が見える
    pid = fake(page, 'window.__fake.patients.find(p => p.name === "モカ").id')
    go(page, f'#/patient/{pid}', 'patient')
    page.emulate_media(media='print')
    check(f'[{tag}] 印刷ではナビが隠れる', not page.locator('.c-header').is_visible() and not page.locator('[data-action=editVisit] >> nth=0').is_visible())
    check(f'[{tag}] 印刷で患者名と来院の記録が見える', page.locator('.pt-head h1').is_visible() and page.locator('.visit-card >> nth=0').is_visible())
    page.emulate_media(media='screen')
    go(page, '#/patients', 'patients')


def run_staff(page, tag):
    """スタッフには招待が出ない／招待のリンクから来たらパスワードを決める"""
    page.click('[data-action=signOut]'); page.wait_for_selector('form[data-form=signin]')
    sign_in(page, email='staff@sotohira.test')
    page.wait_for_function('() => document.body.dataset.view === "patients"')
    check(f'[{tag}] スタッフには「スタッフを招待」が出ない', page.locator('.c-nav [href="#/staff"]').count() == 0)
    page.goto('about:blank'); page.goto(BASE + '#access_token=x&type=invite')
    page.wait_for_function('() => document.body.dataset.view === "set-password"')
    page.fill('form[data-form=password] [name=password]', 'newpass99')
    page.fill('form[data-form=password] [name=password2]', 'newpass99')
    page.click('form[data-form=password] button[type=submit]')
    page.wait_for_function('() => document.body.dataset.view === "patients"')
    check(f'[{tag}] 招待から来たらパスワードを決めて使い始める', fake(page, 'window.__fake.passwordSet.length') == 1)


for label, args in [('iPad', 'iPad (gen 7)'), ('PC', {'viewport': {'width': 1280, 'height': 800}})]:
    run(label, args)

fails = [r for r in results if not r[1]]
print(f'\n病院の画面：合計 {len(results)} 件 / 成功 {len(results) - len(fails)} / 失敗 {len(fails)}')
sys.exit(1 if fails else 0)
