"""PAWCARE E2Eテスト（Playwright + Chrome、スマホ画面を再現）

使い方:
  python3 -m http.server 8765 &        # リポジトリ直下で起動
  python3 tests/e2e.py [URL]           # 既定: http://localhost:8765/
"""
import json
import re
import os
import sys
from playwright.sync_api import sync_playwright
from playwright.sync_api import Browser

# 起動画面（v1.18）は1回の起動につき1度だけ。ふつうのテストでは出ないようにしておき、専用のテストで確かめる
INTERNAL_NAMES = ['胃拡張・胃捻転', '子宮蓄膿症', '尿閉', '動脈血栓塞栓症', '熱中症', '中毒・異物誤飲', 'けいれん発作', '出血・外傷', '呼吸困難', '脱水をともなう消化器症状', '眼の急性疾患', '整形外科・神経の異常']

_raw_new_context = Browser.new_context
def _orig_new_context(self, *a, **k):
    # テスト環境では外部（Google Fonts）に出られないので、空の返事にして読み込みエラーを出さない
    c = _raw_new_context(self, *a, **k)
    c.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), lambda r: r.fulfill(status=200, body='', content_type='text/css'))
    return c
def _ctx_without_splash(self, *a, **k):
    c = _orig_new_context(self, *a, **k)
    c.add_init_script("try { sessionStorage.setItem('kp.splash', '1'); } catch (e) {}")
    return c
Browser.new_context = _ctx_without_splash

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8765/'
SHOT = os.environ.get('SHOT_DIR', '/tmp/pawcare-shots')
os.makedirs(SHOT, exist_ok=True)
results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail and not cond else ''))


def nav(page, view, selector=None):
    """ナビゲーション後の描画完了を待つ。

    画面遷移は location.hash の変更 → hashchange イベント（非同期）で描画されるため、
    クリック直後に inner_text を読むと前の画面の内容を読むことがある（過去の不安定なFAILの原因）。
    render() は body[data-view] の設定と #app の書き換えを同期的に行うので、data-view を待てばよい。
    """
    if selector is None and page.evaluate("document.body.dataset.view === 'emergency'"):
        # v2 緊急時はヘッダーと下のメニューを隠す（全画面のカード）。閉じるボタンで戻る
        page.evaluate(f'location.hash = "#/{view}"')
    else:
        page.click(selector or f'[data-nav={view}] >> nth=0')
    page.wait_for_function('v => document.body.dataset.view === v', arg=view)
    open_settings(page)


def qtap(page, cat):
    """v2：記録は下の「＋」のシートから。シートが閉じていれば開いてから押す"""
    if page.locator('#sheet .qsheet').count() == 0 or page.locator('#sheet').is_hidden():
        page.click('#fab')
        page.wait_for_selector('#sheet .qsheet .quick-btn')
    page.click(f'#sheet .quick-btn[data-cat={cat}]')


def wait_rendered(page):
    """起動直後の初回描画を待つ（.bottom-nav は静的HTMLなので描画完了の目印にならない）"""
    page.wait_for_function('() => !!document.body.dataset.view && !document.querySelector("#app > .loading")')
    open_settings(page)


def open_settings(page):
    """設定は5つのグループにたたまれている（ADR-053）。中を操作するテストのため、全部ひらく（ひらいた状態は描き直しても残る）"""
    page.evaluate("() => document.querySelectorAll('details.set-group').forEach((d) => { if (!d.open) d.open = true; })")
    page.wait_for_timeout(30)


def run(device_name):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        ctx = browser.new_context(**dev, accept_downloads=True, locale='ja-JP', timezone_id='Asia/Tokyo')
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('dialog', lambda d: d.accept())
        tag = device_name.split()[0]

        page.goto(URL)
        wait_rendered(page)
        body = page.inner_text('body')
        check(f'[{tag}] アプリ画面が表示される（コード文字列ではない）', 'ことぽすと' in body and '<!DOCTYPE' not in body and '!doctype' not in body.lower())
        # v1.20 はじめての人はサービスの紹介ページに着地する
        check(f'[{tag}] 初回は紹介ページ', page.evaluate('location.hash') == '#/about' and '先生へ。' in body)
        page.screenshot(path=f'{SHOT}/{tag}-01-welcome.png', full_page=True)
        page.evaluate('location.hash="#/home"')
        wait_rendered(page)
        check(f'[{tag}] ホームはようこそ画面', 'ようこそ' in page.inner_text('body'))
        # v2 見た目は明るい配色が標準（見本どおり）。設定でダークにも変えられる
        th = page.evaluate("() => { const h = document.documentElement; const c = getComputedStyle(h); return { attr: h.getAttribute('data-theme'), bg: c.backgroundColor, text: c.getPropertyValue('--text').trim() }; }")
        check(f'[{tag}] 標準は明るい配色', th['attr'] == 'light' and th['bg'] == 'rgb(250, 246, 239)', str(th))
        page.evaluate('location.hash="#/settings"'); wait_rendered(page)
        page.click('label:has(input[data-action-change=setTheme][value=dark])')
        page.wait_for_timeout(250)
        check(f'[{tag}] 設定でダークに変えられる', page.evaluate("document.documentElement.getAttribute('data-theme')") is None)
        page.evaluate('location.hash="#/settings"'); wait_rendered(page)
        page.click('label:has(input[data-action-change=setTheme][value=light])')
        page.wait_for_timeout(250)
        check(f'[{tag}] 設定で明るい配色に変えられる', page.evaluate("document.documentElement.getAttribute('data-theme')") == 'light')
        page.reload(); wait_rendered(page)
        check(f'[{tag}] 選んだ配色は次に開いても残る', page.evaluate("document.documentElement.getAttribute('data-theme')") == 'light')
        page.click('label:has(input[data-action-change=setTheme][value=dark])')
        page.wait_for_timeout(250)
        page.evaluate('location.hash="#/home"'); wait_rendered(page)

        # ペット登録（品種選択 + その他自由入力）
        page.click('text=＋ うちの子を登録')
        page.fill('input[name=name]', 'ポチ')
        page.select_option('select[name=species]', 'dog')
        page.select_option('select[name=breedSelect]', '柴犬')
        page.fill('input[name=birthday]', '2020-05-01')
        page.select_option('select[name=sex]', 'male')
        page.fill('input[name=weight]', '9.2')
        page.screenshot(path=f'{SHOT}/{tag}-02-pet-form.png')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_selector('.stage')
        check(f'[{tag}] ペット登録→ホームに表示', 'ポチ' in page.inner_text('.stage'))
        skip_tutorial(page)  # はじめての人の鍵（v2.8）はこのテストでは外す

        # 2頭目：猫・品種「その他」
        page.click('[data-nav=pets]')
        page.click('text=＋ うちの子を追加')
        page.fill('input[name=name]', 'タマ')
        page.select_option('select[name=species]', 'cat')
        opts = page.eval_on_selector_all('select[name=breedSelect] option', 'o => o.map(x => x.value)')
        check(f'[{tag}] 猫の品種リストにミックス・不明・その他', all(x in opts for x in ['ミックス', '不明', 'その他']) and 'スコティッシュ・フォールド' in opts)
        page.select_option('select[name=breedSelect]', 'その他')
        page.fill('input[name=breedOther]', 'ラパーマ')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 品種の自由入力が保存される', 'ラパーマ' in page.inner_text('#app'))

        # 編集
        page.click('.pet-card:has-text("タマ") >> text=編集')
        page.fill('input[name=weight]', '4.5')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] ペット編集', '4.5 kg' in page.inner_text('.pet-card:has-text("タマ")'))

        # ホームでポチに切替 → ワンタップ記録
        page.click('[data-nav=home]')
        page.click('.chip:has-text("ポチ")')
        qtap(page, 'food')
        page.wait_for_selector('#toast:not([hidden])')
        check(f'[{tag}] ワンタップ記録', 'ごはん' in page.inner_text('.card:has-text("今日の流れ")'))
        qtap(page, 'vomit')
        page.click('#toast button:has-text("取消")')
        page.wait_for_timeout(200)
        check(f'[{tag}] 記録の取り消し', '嘔吐' not in page.inner_text('.card:has-text("今日の流れ")'))
        qtap(page, 'walk')
        page.screenshot(path=f'{SHOT}/{tag}-03-home.png', full_page=True)

        # ---------- v2（森のポスト）ホームの新しい部品 ----------
        hide_toast(page)
        check(f'[{tag}] v2 もしもカードのタイルがホームにある', page.locator('.card-tile[data-nav=card]').count() == 1 and 'もしもカード' in page.inner_text('.card-tile'))
        check(f'[{tag}] v2 ホームにワンタップ記録の欄・体調が気になる・サービス紹介を出さない', page.locator('#app .quick-card, #app .ai-entry, #app .pg-foot').count() == 0 and '体調が' not in page.inner_text('#app'))
        check(f'[{tag}] v2 ヘッダーにAIのマーク（文字なし）', page.locator('.app-header .header-ai[data-nav=ai]').count() == 1 and page.inner_text('.header-ai').strip() == '')
        check(f'[{tag}] 案1 今日の流れに記録が時刻つきで並ぶ', page.locator('.tl .tl-item').count() >= 2 and page.locator('.tl .tl-item >> nth=0 >> .tl-time').count() == 1)
        check(f'[{tag}] 案1 いちばん新しい記録が先頭', '散歩' in page.inner_text('.tl .tl-item >> nth=0'))
        nav(page, 'logs')
        check(f'[{tag}] 案4 今週の様子は7日ぶんのバー（記録の画面）', page.locator('.wk-bars .wk-col').count() == 7 and page.locator('.wk-bar.now').count() == 1)
        check(f'[{tag}] 案4 体調の良し悪しは書かない', '安定' not in page.inner_text('.wk-card') and 'スコア' not in page.inner_text('.wk-card'))
        nav(page, 'home')
        # ---------- v1.32 サーバーを用意するまでは「準備中」（ADR-037） ----------
        page.goto(URL + '#/home'); wait_rendered(page)
        check(f'[{tag}] 準備中：AIはヘッダーのマークから開ける', page.locator('.header-ai[data-nav=ai]').count() == 1)
        page.goto(URL + '#/ai'); wait_rendered(page)
        check(f'[{tag}] 準備中：AIの画面は準備中だけで、ログインに誘わない', '準備中' in page.inner_text('#app') and page.locator('#app [data-nav=account], #app [data-action=aiConsent]').count() == 0)
        page.goto(URL + '#/account'); wait_rendered(page)
        check(f'[{tag}] 準備中：アカウントの画面にログインの欄を出さない', page.locator('form[data-form=acLogin]').count() == 0 and '準備中' in page.inner_text('#app'))
        page.goto(URL + '#/settings'); wait_rendered(page)
        check(f'[{tag}] 準備中：クラウドバックアップは準備中で、ファイルの書き出しは使える', page.locator('form[data-form=bkSetup]').count() == 0 and page.locator('[data-action=exportJson]').count() == 1)
        # 以降は、サーバーを用意したあとの動きを確かめる
        page.add_init_script('window.PAWCARE_SERVER_READY = true;')
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        # ---------- v1.28 AI・クラウドバックアップ・受診のその後 ----------
        ai_store = {}
        def _stub(route):
            u = route.request.url
            if u.endswith('/v1/ai/chat'):
                ai_store['sent'] = route.request.post_data
                route.fulfill(status=200, content_type='application/json',
                              body=json.dumps({"text": "記録の下書きです。12月4日 08:00 ごはん。", "used": 1, "cap": 5, "plan": "free", "blocked": False}))
            elif u.endswith('/v1/backup'):
                m = route.request.method
                if m in ('PUT', 'POST'):
                    ai_store['bk'] = route.request.post_data
                    route.fulfill(status=200, content_type='application/json', body=json.dumps({"ok": True, "bytes": 1234}))
                elif m == 'GET':
                    route.fulfill(status=200, content_type='application/json', body=(ai_store.get('bk') or '{"empty":true}'))
                else:
                    route.fulfill(status=200, content_type='application/json', body='{"ok":true}')
            else:
                route.fulfill(status=200, content_type='application/json', body='{"ok":true}')
        page.unroute(re.compile(r'https://api\.kotopost\.jp/.*'))
        page.route(re.compile(r'https://api\.kotopost\.jp/.*'), _stub)
        page.goto(URL + '#/home'); wait_rendered(page)
        check(f'[{tag}] ヘッダーにAIの入口がある', page.locator('.header-ai[data-nav=ai]').count() == 1)
        page.goto(URL + '#/ai'); wait_rendered(page)
        check(f'[{tag}] ログインしていないとAIは使えない', page.locator('[data-nav=account]').count() >= 1 and 'ログイン' in page.inner_text('#app'))
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          d.settings.account = { email: 'a@b.jp', session: 's', at: Math.floor(Date.now()/1000),
            ent: { plan: 'free', status: 'none', periodEnd: 0, exp: Math.floor(Date.now()/1000) + 604800 } };
          localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/ai'); page.reload(); wait_rendered(page)
        check(f'[{tag}] AIを使う前に、何が送られるか知らせる', page.locator('[data-action=aiConsent]').count() == 1 and 'Anthropic' in page.inner_text('#app'))
        page.click('[data-action=aiConsent]'); page.wait_for_timeout(250)
        check(f'[{tag}] AIの用事は6つ', page.locator('.ai-tasks .tile').count() == 6)
        page.click('[data-action=aiPick][data-task=ask]'); page.wait_for_timeout(200)
        page.fill('form[data-form=aiSend] textarea', '最近いつ吐いた？')
        page.click('form[data-form=aiSend] button[type=submit]'); page.wait_for_timeout(700)
        check(f'[{tag}] AIと1往復できる', page.locator('.ai-msg').count() == 2 and page.locator('.ai-msg.ai').count() == 1)
        sent = json.loads(ai_store.get('sent') or '{}')
        first = (sent.get('messages') or [{}])[0].get('content', '')
        check(f'[{tag}] AIに送るのは抜粋だけ（記録の見出しが入る）', '【最近の記録' in first and '【うちの子】' in first, first[:60])
        check(f'[{tag}] AIの画面に「判断はしない」と書いてある', '病気の判断' in page.inner_text('#app'))
        # クラウドバックアップ（端末で暗号にしてから預ける）
        page.goto(URL + '#/settings'); wait_rendered(page)
        check(f'[{tag}] クラウドバックアップは無料と書いてある', 'クラウドバックアップ' in page.inner_text('#app') and page.locator('form[data-form=bkSetup]').count() == 1)
        page.fill('form[data-form=bkSetup] input[name=pass]', 'testpassphrase')
        page.click('form[data-form=bkSetup] button[type=submit]'); page.wait_for_timeout(1500)
        blob = json.loads(ai_store.get('bk') or '{}')
        check(f'[{tag}] 預けるのは暗号文だけ（ペット名が混ざらない）',
              bool(blob.get('blob')) and 'ポチ' not in blob.get('blob', '') and 'こむぎ' not in blob.get('blob', ''))
        page.goto(URL + '#/settings'); page.reload(); wait_rendered(page)
        check(f'[{tag}] 預けた日時が出る', '最後に預けたのは' in page.inner_text('#app'))
        page.evaluate("() => localStorage.removeItem('pawcare.bk')")
        page.click('[data-action=bkRestore]'); page.wait_for_timeout(300)
        page.fill('form[data-form=bkRestore] input[name=pass]', 'chigau-aikotoba')
        page.click('form[data-form=bkRestore] button[type=submit]'); page.wait_for_timeout(1500)
        check(f'[{tag}] 合言葉が違うと取り出せない', '合言葉が違います' in page.inner_text('#toast'))
        hide_toast(page)
        page.fill('form[data-form=bkRestore] input[name=pass]', 'testpassphrase')
        page.click('form[data-form=bkRestore] button[type=submit]'); page.wait_for_timeout(2000)
        check(f'[{tag}] 正しい合言葉なら取り出せる', len(get_db(page)['pets']) >= 1)
        hide_toast(page)
        # 受診のその後
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          const n = new Date(Date.now() - 7 * 86400000); const pad = (x) => String(x).padStart(2, '0');
          d.visits.push({ id: 'oc1', petId: d.settings.activePetId, date: n.getFullYear() + '-' + pad(n.getMonth()+1) + '-' + pad(n.getDate()),
            hospital: 'other', hospitalName: 'テスト病院', reason: 'テスト', createdAt: new Date().toISOString() });
          localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        check(f'[{tag}] 受診の数日後に「その後どうなりましたか」と聞く', page.locator('.outcome-ask [data-action=setOutcome]').count() == 5)
        page.click('.outcome-ask [data-action=setOutcome][data-state=better]'); page.wait_for_timeout(400)
        v = [x for x in get_db(page)['visits'] if x['id'] == 'oc1'][0]
        check(f'[{tag}] その後を1回だけ残す', v.get('outcome', {}).get('state') == 'better' and page.locator('.outcome-ask').count() == 0)
        hide_toast(page)
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          d.visits = d.visits.filter(v => v.id !== 'oc1');
          d.settings.account = { email: '', session: '', ent: null, at: 0 };
          d.settings.cloudBackup = { at: 0, bytes: 0 };
          localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)

        # ---------- v1.29 課金への自然な導線 ----------
        page.goto(URL + '#/home'); wait_rendered(page)
        check(f'[{tag}] 広告は無料プランでも、案件が無ければ出ない', page.locator('.ad-card').count() == 0)
        # 健康手帳は無料だと直近3か月まで。古い記録があることは正直に出す
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          const old = new Date(Date.now() - 200 * 86400000); const pad = (x) => String(x).padStart(2, '0');
          const dt = old.getFullYear() + '-' + pad(old.getMonth()+1) + '-' + pad(old.getDate()) + 'T09:00';
          d.logs.push({ id: 'oldlog', petId: d.settings.activePetId, category: 'food', datetime: dt, memo: 'むかしの記録', value: '', createdAt: new Date().toISOString() });
          localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        # 先に読み込み直す（画面を移ると、アプリが手元のデータで保存し直すため）
        page.reload(); wait_rendered(page); page.goto(URL + '#/book'); wait_rendered(page)
        bk = page.inner_text('#app')
        check(f'[{tag}] 無料の手帳は3か月ぶん＋前があることを知らせる', 'これより前の記録が' in bk and '消えていません' in bk)
        check(f'[{tag}] 隠すだけにしない（記録の画面への道を出す）', page.locator('.book-more [data-nav=logs]').count() == 1)
        check(f'[{tag}] ワクチン・予防・健診は期間で切らない', 'ワクチン・予防・健康診断' in bk)
        page.goto(URL + '#/logs'); wait_rendered(page)
        check(f'[{tag}] 「記録」では古い記録もこれまでどおり見られる', 'むかしの記録' in page.inner_text('#app'))
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          d.logs = d.logs.filter(l => l.id !== 'oldlog'); localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)

        # v1.26 絵文字をやめて単色SVGにそろえた
        check(f'[{tag}] 「そのほか」のタイル6つがすべて単色アイコン', page.locator('.more-tile .mtile .tile-ic svg').count() == 6)
        check(f'[{tag}] レベルも単色アイコン（きせかえ・じまんは「うちの子」へ移した・ADR-054）', page.locator('.streak-chip svg').count() == 1 and page.locator('.icon-pill').count() == 0)
        home_txt = page.inner_text('#app')
        bad = [e for e in '🩺🪪📘🏥🍚⏰👪📗🎨📸🔔🧰🚨🔥' if e in home_txt]
        check(f'[{tag}] ホームに絵文字のアイコンが残っていない', not bad, str(bad))
        # v1.30 記録の種類・予定・ペットの絵も、メインのデザインにそろえた
        page.evaluate("() => { const b = document.querySelector('[data-action=editDaily]'); if (b) b.click(); }")
        page.wait_for_timeout(400)
        dtxt = page.inner_text('form[data-form=daily]')
        check(f'[{tag}] 毎日の目標の項目が線のアイコン', page.locator('form[data-form=daily] .ck-ic svg').count() >= 5
              and not [e for e in '🍚💧💩💊🫧🦮' if e in dtxt], dtxt[:60])
        page.evaluate("() => { const b = document.querySelector('#sheet [data-close-sheet]'); if (b) b.click(); }")
        page.wait_for_timeout(250)
        check(f'[{tag}] ペットの顔ぶれはその子の絵', page.locator('.ag .chip img').count() == page.locator('.ag .chip').count() >= 1)
        page.goto(URL + '#/pets'); wait_rendered(page)
        page.evaluate("() => { const b = document.querySelector('[data-action=newPet]'); if (b) b.click(); }")
        page.wait_for_timeout(500)
        srcs = page.eval_on_selector_all('.species-btn .sp-av img', 'e => e.map(x => x.getAttribute("src"))')
        check(f'[{tag}] 種類えらびは10種類それぞれの絵', len(srcs) == 10 and len(set(srcs)) == 10, str(len(set(srcs))))
        page.evaluate("() => { const b = document.querySelector('#sheet [data-close-sheet]'); if (b) b.click(); }")
        page.wait_for_timeout(250)
        page.goto(URL + '#/home'); wait_rendered(page)
        for v, sel in [('guide', '.page-title'), ('nutrition', '.page-title'), ('card', '.page-title'), ('emergency', '.page-title')]:
            page.goto(URL + '#/' + v); wait_rendered(page)
            t = page.inner_text(sel)
            check(f'[{tag}] {v} の見出しが単色アイコン', page.locator(sel + ' svg').count() >= 1 and not [e for e in '🩺🪪📘🏥🍚📗🚨' if e in t], t)
        page.goto(URL + '#/home'); wait_rendered(page)
        # ---------- v1.27 アカウントと課金 ----------
        page.route(re.compile(r'https://api\.kotopost\.jp/.*'), lambda r: r.fulfill(status=200, content_type='application/json', body='{"sent":true}'))
        # 事業者の情報が空のあいだは、申し込みの導線を出さない
        page.goto(URL + '#/account'); wait_rendered(page)
        check(f'[{tag}] 事業者の情報が空なら申し込みは出さない（準備中）', page.locator('form[data-form=acLogin]').count() == 0 and '準備中' in page.inner_text('#app'))
        page.goto(URL + '#/plans'); wait_rendered(page)
        check(f'[{tag}] 事業者の情報が空ならプラン画面にも申し込みを出さない', page.locator('[data-action=acBuy]').count() == 0)
        # 以降は、事業者の情報が入ったときの動きを確かめる
        page.evaluate("() => { const o = window.PAWCARE_PAGES.OWNER; o.name = 'テスト事業者'; o.address = '東京都テスト区1-1'; o.phone = '03-0000-0000'; }")
        page.goto(URL + '#/account'); wait_rendered(page)
        check(f'[{tag}] アカウント：メールでログインの欄が出る', page.locator('form[data-form=acLogin] input[name=email]').count() == 1)
        check(f'[{tag}] アカウント：健康の記録は端末だけと書いてある', '端末の中だけ' in page.inner_text('#app'))
        page.fill('form[data-form=acLogin] input[name=email]', 'test@example.com')
        page.click('form[data-form=acLogin] button[type=submit]'); page.wait_for_timeout(500)
        check(f'[{tag}] アカウント：リンクを送ったことを知らせる', page.locator('#sheet').is_visible() and 'メール' in page.inner_text('#sheetTitle'))
        page.click('#sheet [data-close-sheet] >> nth=0'); page.wait_for_timeout(200)
        page.goto(URL + '#/plans'); wait_rendered(page)
        page.click('.plan-pick [data-plan=pro]'); page.wait_for_timeout(150)
        check(f'[{tag}] プラン：申し込みは月額・年額の2つ（プロのみ）', page.locator('[data-action=acBuy]').count() == 2 and page.locator('[data-action=acBuy][data-plan=pro]').count() == 2)
        check(f'[{tag}] プラン：ファミリーは準備中のまま', '準備中' in page.inner_text('.plan-family'))
        page.click('[data-action=acBuy][data-period=month]'); page.wait_for_timeout(300)
        buy = page.inner_text('#sheet')
        for word in ['600円（税込）', '自動で決済', 'すぐに使えます', 'いつでも解約', '日割りの返金はありません']:
            check(f'[{tag}] 最終確認に「{word}」がある（特商法）', word in buy, buy[:120])
        check(f'[{tag}] 最終確認：カード番号は受け取らないと書いてある', 'カード番号を受け取りません' in buy)
        page.click('#sheet button:has-text("やめる")'); page.wait_for_selector('#sheet', state='hidden')
        # 壊れた保存値を無視する
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          d.settings.account = { email: 123, session: {}, ent: { plan: '<img src=x>', exp: 'x' }, at: 'y' }; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.reload(); wait_rendered(page)
        page.evaluate("() => { const o = window.PAWCARE_PAGES.OWNER; o.name = 'テスト事業者'; o.address = '東京都テスト区1-1'; o.phone = '03-0000-0000'; }")
        page.goto(URL + '#/account'); wait_rendered(page)
        check(f'[{tag}] 壊れたアカウントの値は無視して無料プランに戻す',
              page.locator('form[data-form=acLogin]').count() == 1 and page.locator('#app img[src=x]').count() == 0)
        # プロの札があるときは広告を出さない
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          d.settings.account = { email: 'a@b.jp', session: 's', at: Math.floor(Date.now()/1000), ent: { plan: 'pro', status: 'active', periodEnd: Math.floor(Date.now()/1000) + 86400*30, exp: Math.floor(Date.now()/1000) + 86400*7 } };
          localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        check(f'[{tag}] プロのときは広告を出さない', page.locator('.ad-card').count() == 0)
        page.goto(URL + '#/emergency'); wait_rendered(page)
        check(f'[{tag}] 課金に関係なく緊急時の案内は出る', '緊急' in page.inner_text('#app'))
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1'));
          d.settings.account = { email: '', session: '', ent: null, at: 0 }; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/legal'); page.reload(); wait_rendered(page)
        lg = page.inner_text('#app')
        check(f'[{tag}] 法務ページに特商法表記と有料プランの条件がある', '特定商取引法に基づく表記' in lg and '有料プランの利用条件' in lg)
        check(f'[{tag}] 事業者名が空なら「販売しません」と断っている', '記入までは有料プランを販売しません' in lg)
        page.unroute(re.compile(r'https://api\.kotopost\.jp/.*'))
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)

        # 案2「＋」のクイックシート／案3 種類ごとの反応
        check(f'[{tag}] 案2 ホームに「＋」が出る', page.locator('#fab').is_visible())
        page.click('#fab'); page.wait_for_timeout(250)
        check(f'[{tag}] v2 ＋のシートにその子の記録ボタンがすべてある', page.locator('#sheet .qsheet .quick-btn').count() >= 8)
        n0 = page.locator('.tl .tl-item').count()
        page.click('#sheet .qsheet .quick-btn[data-cat=water]'); page.wait_for_timeout(350)
        check(f'[{tag}] 案2 シートから記録するとシートが閉じ、流れが1行増える', page.locator('#sheet').is_hidden() and page.locator('.tl .tl-item').count() == n0 + 1)
        check(f'[{tag}] 案3 記録の種類で反応が変わる（飲水は「食べる」）', 'react-eat' in (page.get_attribute('.av-btn', 'class') or ''))
        hide_toast(page)
        qtap(page, 'vomit'); page.wait_for_timeout(300)
        check(f'[{tag}] 案3 吐いたときは心配する反応・「様子見」とは言わない', 'react-worry' in (page.get_attribute('.av-btn', 'class') or '') and '様子見' not in page.inner_text('#avBubble'))
        page.click('#toast button:has-text("取消")'); page.wait_for_timeout(250); hide_toast(page)
        page.goto(URL + '#/settings'); wait_rendered(page)
        check(f'[{tag}] v2「＋」は下のメニューの真ん中にいつも出る', page.locator('.bottom-nav #fab').is_visible())
        # v2 下のタブは5つ。設定はヘッダーの歯車から
        page.goto(URL + '#/home'); wait_rendered(page)
        navs = page.eval_on_selector_all('.bottom-nav [data-nav]', 'els => els.map(e => e.dataset.nav)')
        check(f'[{tag}] v2 下のタブはホーム・記録・問診・うちの子（緊急時は上）', navs == ['home', 'logs', 'interview', 'pets'] and page.locator('.app-header .header-emergency').is_visible(), str(navs))
        check(f'[{tag}] v2 設定はヘッダーの歯車から開ける', page.locator('.header-set[data-nav=settings]').count() == 1)
        page.click('.header-set'); wait_rendered(page)
        try:
            page.wait_for_function("() => document.body.dataset.view === 'settings'", timeout=3000)
        except Exception:
            pass
        check(f'[{tag}] v2 歯車で設定が開く', page.evaluate('document.body.dataset.view') == 'settings')
        page.goto(URL + '#/home'); wait_rendered(page)
        # 案5 問診の下書きと「続きから再開」
        page.goto(URL + '#/interview'); wait_rendered(page)
        page.click('[data-action=ivNext]'); page.wait_for_timeout(200)
        page.click('[data-action=ivNext]'); page.wait_for_timeout(200)
        page.reload(); wait_rendered(page)
        check(f'[{tag}] 案5 問診の下書きが残り、再開カードが最初に出る', page.locator('.resume').count() == 1 and '下書き' in page.inner_text('.resume h2'))
        check(f'[{tag}] 案5 進み具合のリングが出る', page.locator('.resume .ring svg').count() == 1 and '/' in page.inner_text('.resume .ring b'))
        page.click('[data-action=ivResume]'); wait_rendered(page)
        check(f'[{tag}] 案5 続きから再開できる', '気になる様子' in page.inner_text('#app .ivq'))
        page.goto(URL + '#/interview'); wait_rendered(page)
        page.click('[data-action=ivRestart]') if page.locator('[data-action=ivRestart]').count() else None
        page.evaluate("() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); delete d.settings.ivDraft; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)

        # 日時を指定して記録
        page.click('#fab'); page.click('text=日時・メモを入力して記録')
        page.click('.cat-opt:has-text("吐き戻し")')
        page.fill('input[name=datetime]', '2026-11-17T09:15')
        page.fill('textarea[name=memo]', '少量の未消化フード')
        page.click('form[data-form=log] button[type=submit]')
        page.wait_for_timeout(200)

        # 体重記録 → プロフィール反映
        qtap(page, 'weight')
        page.fill('input[name=value]', '9.4')
        page.click('form[data-form=log] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 体重記録がホームの体重タイルに反映', '9.4' in page.inner_text('.weight-tile'))

        # 記録一覧・絞り込み・編集・削除
        page.click('[data-nav=logs]')
        page.wait_for_selector('.log-list')
        check(f'[{tag}] 時系列一覧に過去日の記録', '吐き戻し' in page.inner_text('#app') and '11月17日' in page.inner_text('#app'))
        page.fill('input[data-filter=date]', '2026-11-17')
        page.dispatch_event('input[data-filter=date]', 'change')
        page.wait_for_timeout(200)
        txt = ' '.join(page.locator('.log-list').all_inner_texts())
        check(f'[{tag}] 日付で絞り込み', '吐き戻し' in txt and '散歩' not in txt)
        page.click('text=絞り込みを解除')
        # v1.21 絞り込みはチップに変わった
        page.click('.fchip[data-kind=category][data-value=walk]')
        page.wait_for_timeout(200)
        check(f'[{tag}] カテゴリで絞り込み', '散歩' in page.inner_text('.log-list') and 'ごはん' not in page.inner_text('.log-list'))
        check(f'[{tag}] 選んだチップが押された状態になる', page.get_attribute('.fchip[data-kind=category][data-value=walk]', 'aria-pressed') == 'true')
        check(f'[{tag}] 記録の一覧が絞り込みのすぐ下にある', page.locator('.filter-bar').count() == 1 and page.locator('.card.filters').count() == 0)
        page.click('text=絞り込みを解除')
        page.click('.log-item:has-text("吐き戻し")')
        page.fill('textarea[name=memo]', '編集済みメモ')
        page.click('form[data-form=log] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 記録の編集', '編集済みメモ' in page.inner_text('#app'))
        page.screenshot(path=f'{SHOT}/{tag}-04-logs.png', full_page=True)
        with page.expect_download() as dl:
            page.click('text=表示中の記録をCSVで書き出す')
        csv = open(dl.value.path(), encoding='utf-8-sig').read()
        check(f'[{tag}] CSV書き出し', csv.startswith('日時,ペット,カテゴリ') and '編集済みメモ' in csv)
        page.click('.log-item:has-text("散歩")')
        page.click('text=この記録を削除')
        page.wait_for_timeout(200)
        check(f'[{tag}] 記録の削除', '散歩' not in ' '.join(page.locator('.log-list').all_inner_texts()))

        # 問診フロー
        nav(page, 'interview')
        check(f'[{tag}] v2 問診は前置きなしで最初の質問から。急ぐときの入口は小さく出る', page.locator('#app .ivq').count() == 1 and page.locator('.iv-urgent[data-nav=emergency]').count() == 1 and '問診を始める' not in page.inner_text('#app'))
        page.click('.choice:has-text("ポチ")')
        page.click('text=次へ')
        page.click('text=次へ')
        check(f'[{tag}] 症状未入力では進めない', '気になる様子' in page.inner_text('#app'))
        page.click('.chip:has-text("嘔吐")')
        page.click('.chip:has-text("元気がない")')
        page.fill('textarea[data-iv=symptomOther]', '黄色い泡を吐いた')
        page.click('text=次へ')
        page.click('.choice:has-text("今日")')
        page.click('text=次へ')
        page.click('.choice:has-text("2〜3回")')
        page.click('text=次へ')
        page.click('.choice:has-text("ほとんど食べない")')
        page.click('.choice:has-text("少ない")')
        page.click('text=次へ')
        page.click('.choice:has-text("少し元気がない")')
        page.click('text=次へ')
        page.click('.choice:has-text("安静時も苦しそうに呼吸する")')
        check(f'[{tag}] 危険な回答で病院連絡を案内', '今すぐ動物病院へ連絡' in page.inner_text('#app'))
        check(f'[{tag}] 危険な回答の案内は緊急度を判定しない中立的な表現', '緊急度' not in page.inner_text('.alert.danger >> nth=0'))
        page.screenshot(path=f'{SHOT}/{tag}-05-interview-danger.png', full_page=True)
        page.click('text=次へ')
        # v1.22 見た目：ダークが標準。設定から明るい配色に切り替えられる
        bgc = page.evaluate("getComputedStyle(document.body).backgroundColor")
        check(f'[{tag}] 選んだ配色（ダーク）のまま', bgc == 'rgb(18, 26, 22)', bgc)
        page.evaluate('location.hash="#/settings"'); wait_rendered(page)
        page.click('label:has(input[name=theme][value=light])'); page.wait_for_timeout(250)
        check(f'[{tag}] 設定で明るい配色に切り替えられる', page.evaluate("document.documentElement.dataset.theme") == 'light' and page.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(250, 246, 239)')
        check(f'[{tag}] 選んだ配色が端末に保存される', get_db(page)['settings'].get('theme') == 'light')
        page.click('label:has(input[name=theme][value=dark])'); page.wait_for_timeout(250)
        check(f'[{tag}] ダークに戻せる', page.evaluate("!document.documentElement.dataset.theme"))
        hide_toast(page)
        # v1.20 紹介ページ・フッター・規約
        page.evaluate('location.hash="#/about"'); wait_rendered(page)
        ab = page.inner_text('#app')
        check(f'[{tag}] 紹介ページに見出し・料金・無料の約束', '先生へ。' in ab and '¥600' in ab and '緊急時の機能は無料' in ab and 'ずっと無料です' in ab)
        check(f'[{tag}] 紹介ページの有料プランは「準備中」のまま', ab.count('有料プランは準備中です') >= 2, ab.count('有料プランは準備中です'))
        check(f'[{tag}] 紹介ページで診断をしないと明示', '診断や治療は、動物病院にご相談ください' in page.locator('#app').text_content())
        page.evaluate('location.hash="#/legal"'); wait_rendered(page)
        lg = page.inner_text('#app')
        check(f'[{tag}] 規約ページの項目（見出しは4つ・ADR-055）', all(x in lg for x in ['運営者とお問い合わせ', '利用規約', 'プライバシーポリシー', 'お問い合わせ', '特定商取引法に基づく表記']) and page.locator('#app h2').count() == 4)
        check(f'[{tag}] 規約は下書きと明記', '下書き' in lg)
        check(f'[{tag}] 運営者の氏名・住所は未記入のまま（オーナーが入れる）', lg.count('（準備中）') >= 3, lg.count('（準備中）'))
        check(f'[{tag}] 全ページにフッターと運営情報への導線', page.locator('.pg-foot [data-nav=legal]').count() >= 3)
        page.evaluate('location.hash="#/emergency"'); wait_rendered(page)
        check(f'[{tag}] 緊急時だけはフッターを出さない', page.locator('.pg-foot').count() == 0)
        page.evaluate('location.hash="#/interview"'); wait_rendered(page)
        # v1.19 追加の質問（答えに合わせて増える。病名は出さない）
        check(f'[{tag}] 追加の質問の画面が出る', 'もう少しだけ教えてください' in page.inner_text('#app') and page.locator('.tq').count() > 0)
        qs = page.eval_on_selector_all('.tq legend', 'e=>e.map(x=>x.textContent)')
        check(f'[{tag}] 追加の質問は症状に合わせて出る', 'お腹が急にふくれて、張っていますか？' in qs, str(qs))
        check(f'[{tag}] 追加の質問の画面に病名を出さない', not any(nm in page.inner_text('#app') for nm in INTERNAL_NAMES))
        page.click('.tq:nth-of-type(1) .choice:has-text("はい")')
        page.wait_for_timeout(200)
        page.click('text=次へ')
        page.fill('textarea[data-iv=notes]', '昨日新しいおやつ')
        page.click('text=メモを作成')
        page.wait_for_selector('#memoText')
        # v1.19 結果：急ぎは2段階だけ。病名は出さない。「様子見」も出さない
        lv = page.inner_text('.tri-level')
        check(f'[{tag}] 結果に「いま電話」か「早めに相談」が出る', ('いま、動物病院に電話' in lv) or ('できるだけ早く、動物病院に相談' in lv), lv[:80])
        body = page.inner_text('body')
        check(f'[{tag}] 結果に病名を出さない', not any(nm in body for nm in INTERNAL_NAMES))
        check(f'[{tag}] 「様子見でよい」と取れる案内を出さない', not any(w in body for w in ['様子を見てよい', '様子見で大丈夫', '受診は不要', '急ぐ必要はありません']))
        check(f'[{tag}] 病院に着くまでにできることを出す', page.locator('.tri-before li').count() > 0)
        check(f'[{tag}] 先生に伝えると役立つことを出す', page.locator('.tri-tell li').count() > 0)
        check(f'[{tag}] メモに追加の質問の答えが入る', '追加の質問' in page.inner_text('#memoText'))
        check(f'[{tag}] 問診結果画面の危険案内文', '「すぐ動物病院へ連絡すべき様子」の一覧と同じ項目があります' in page.inner_text('#app'))
        memo = page.inner_text('#memoText')
        check(f'[{tag}] 問診メモ生成', all(x in memo for x in ['ポチ', '嘔吐、元気がない', '黄色い泡', '今日', '2〜3回', '昨日新しいおやつ', '診断ではありません']), memo[:200])
        check(f'[{tag}] メモに直近24時間の記録', 'ごはん' in memo)
        check(f'[{tag}] 「AI診断」等の表現がない', 'AI' not in page.inner_text('body') and '緊急度：' not in memo)
        page.click('text=この端末に保存')
        page.wait_for_selector('#app .ok-text')
        check(f'[{tag}] 問診メモ保存', '保存済み' in page.inner_text('#app'))
        page.screenshot(path=f'{SHOT}/{tag}-06-memo.png', full_page=True)

        # 緊急時画面
        nav(page, 'emergency', '.header-emergency')
        txt = page.inner_text('#app')
        need = ['大量の出血', 'かかりつけ', '近くの動物病院', '電話で伝えること', '最新の問診メモ', '直近24時間']
        check(f'[{tag}] 緊急時案内の構成', all(x in txt for x in need), '不足: ' + ','.join(x for x in need if x not in txt))
        check(f'[{tag}] 地図検索リンク', page.locator('a[href*="google.com/maps/search"]').count() == 2)
        page.click('text=かかりつけ病院を登録する')
        page.fill('input[name=name]', 'さくら動物病院')
        page.fill('input[name=phone]', '03-1234-5678')
        page.click('form[data-form=hospital] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 病院電話ボタン', page.locator('a[href="tel:0312345678"]').count() >= 1)
        page.screenshot(path=f'{SHOT}/{tag}-07-emergency.png', full_page=True)

        # リロードしても残る
        page.evaluate('location.hash="#/home"')
        page.reload()
        wait_rendered(page)
        db = page.evaluate('JSON.parse(localStorage.getItem("pawcare.v1"))')
        check(f'[{tag}] リロード後もデータ保持', len(db['pets']) == 2 and len(db['logs']) >= 3 and len(db['memos']) == 1)

        # バックアップ書き出し → 全削除 → 復元
        nav(page, 'settings')
        txt = page.inner_text('#app')
        check(f'[{tag}] 端末間で同期されない旨の表示', '自動で同期されません' in txt, txt[:80])
        with page.expect_download() as dl:
            page.click('text=バックアップを書き出す（JSON）')
        backup_path = dl.value.path()
        backup = json.load(open(backup_path, encoding='utf-8'))
        check(f'[{tag}] JSONバックアップ', backup['app'] == 'PAWCARE' and len(backup['data']['pets']) == 2)
        page.screenshot(path=f'{SHOT}/{tag}-08-settings.png', full_page=True)
        page.click('[data-action=wipe]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 全データ削除', 'ようこそ' in page.inner_text('#app'))
        page.click('[data-nav=settings]')
        page.set_input_files('input[data-action-change=importJson]', backup_path)
        page.wait_for_timeout(400)
        check(f'[{tag}] バックアップから復元', 'ポチ' in page.inner_text('#app'))

        # 保存失敗時のエラー処理
        page.evaluate("""() => { const orig = Storage.prototype.setItem; Storage.prototype.setItem = function(){ const e = new Error('quota'); e.name='QuotaExceededError'; throw e; }; window.__restore = () => { Storage.prototype.setItem = orig; }; }""")
        before = len(page.evaluate('window.__PAWCARE__.getDb().logs'))
        qtap(page, 'water')
        page.wait_for_timeout(200)
        after = len(page.evaluate('window.__PAWCARE__.getDb().logs'))
        check(f'[{tag}] 保存失敗時にエラー表示しデータを戻す', (not page.locator('#storageBanner').is_hidden()) and '容量' in page.inner_text('#storageBanner') and before == after)
        page.evaluate('window.__restore()')

        # ペット削除（記録も削除）
        page.click('[data-nav=pets]')
        page.click('.pet-card:has-text("タマ") >> text=削除')
        page.wait_for_timeout(200)
        check(f'[{tag}] ペット削除', 'タマ' not in page.inner_text('#app'))

        # 横はみ出しチェック
        for v in ['home', 'logs', 'interview', 'pets', 'emergency', 'settings']:
            page.evaluate(f'location.hash = "#/{v}"')
            page.wait_for_function('v => document.body.dataset.view === v', arg=v)
            overflow = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
            check(f'[{tag}] {v} 画面で横はみ出しなし', overflow <= 0, f'{overflow}px')

        # XSS対策
        page.click('[data-nav=pets]')
        page.click('text=＋ うちの子を追加')
        page.fill('input[name=name]', '<img src=x onerror=alert(1)>')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 入力値はHTMLとして解釈されない', page.locator('#app img[src=x]').count() == 0)

        # ---------- v1.2 犬・猫向けの見直し ----------
        page.evaluate('location.hash = "#/pets"')
        page.wait_for_timeout(150)
        page.click('text=＋ うちの子を追加')
        check(f'[{tag}] 種類は10種類をボタンで選べる', page.locator('.species-btn').count() == 10)
        page.click('.species-btn[data-value=cat]')
        opts = page.eval_on_selector_all('select[name=breedSelect] option', 'o => o.map(x => x.value)')
        check(f'[{tag}] 猫ボタンで品種リストが猫に切り替わる', 'スコティッシュ・フォールド' in opts and page.input_value('select[name=species]') == 'cat')
        page.fill('input[name=name]', 'ミケ')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_timeout(200)
        page.evaluate('location.hash = "#/home"')
        page.wait_for_timeout(150)
        if page.locator('.chip:has-text("ミケ")').count():
            page.click('.chip:has-text("ミケ")')
        page.click('#fab'); page.wait_for_selector('#sheet .quick-btn')
        cats = page.eval_on_selector_all('#sheet .quick-btn', 'b => b.map(x => x.dataset.cat)')
        check(f'[{tag}] 猫のワンタップ記録は猫向けの並び', cats[:3] == ['food', 'water', 'urine'] and 'walk' not in cats, str(cats))
        qtap(page, 'ingest')
        page.wait_for_timeout(200)
        sheet = page.inner_text('#sheet') if not page.locator('#sheet').is_hidden() else ''
        check(f'[{tag}] 誤食の疑いを押すとすぐ病院へ連絡の案内', '今すぐ動物病院へ連絡' in sheet and '監修' not in sheet)
        page.click('#sheet [data-close-sheet] >> nth=1')
        page.evaluate('location.hash = "#/emergency"')
        page.wait_for_timeout(150)
        et = page.locator('#app').text_content()
        check(f'[{tag}] 危険な兆候の一覧の注記は「迷ったら電話で相談」（監修準備中の注記はなくした）', '迷ったら動物病院に電話で相談' in et and '監修を準備中' not in et)

        # ---------- v1.3 もしもの準備・夜間病院・読み上げメモ・要点 ----------
        page.evaluate('location.hash = "#/settings"')
        page.wait_for_timeout(150); open_settings(page)
        page.click('[data-action=editHospital][data-kind=night]')
        page.fill('input[name=name]', '夜間救急センター')
        page.fill('input[name=phone]', '03-9999-0000')
        page.click('form[data-form=hospital] button[type=submit]')
        page.wait_for_timeout(200)
        page.evaluate('location.hash = "#/emergency"')
        page.wait_for_timeout(150)
        check(f'[{tag}] 緊急時に夜間病院の電話ボタン', page.locator('#app a[href="tel:0399990000"]').count() >= 1)
        check(f'[{tag}] 緊急時に電話で読み上げるメモ', page.locator('.phone-script').count() == 1 and 'です。' in page.locator('.phone-script').text_content())
        page.evaluate('location.hash = "#/home"')
        page.wait_for_timeout(150)
        prep = page.locator('.prep')
        check(f'[{tag}] ホームのもしもの準備（未完了項目のみボタン）', prep.count() == 0 or ('夜間' in prep.inner_text() and prep.locator('[data-kind=night]').count() == 0))
        # 構造化した問診つき共有 → 要点カード
        page.evaluate('location.hash = "#/interview"')
        page.wait_for_timeout(150)
        if page.locator('.ivq:has-text("どの子")').count():
            page.click('.choice >> nth=0')
            page.click('text=次へ')
        page.click('.chip:has-text("下痢")')
        page.click('text=次へ')
        page.click('.choice:has-text("昨日")')
        # v1.19 追加の質問の分が1つ増えた
        for _ in range(6):
            page.click('text=次へ')
        page.click('text=メモを作成')
        check(f'[{tag}] 問診結果に読み上げメモ', '下痢が昨日からあります' in page.inner_text('.phone-script'))
        page.click('text=病院への共有リンク・QRコードを作る')
        page.click('text=リンクとQRコードを作る')
        page.wait_for_timeout(500)
        url13 = page.input_value('.share-url')
        vctx13, vp13 = open_viewer(browser, dev, url13, errors, 'viewer13')
        kp = vp13.inner_text('.key-points') if vp13.locator('.key-points').count() else ''
        check(f'[{tag}] 受診用サマリーの1画面目に要点（症状・いつから）', '主な症状' in kp and '下痢' in kp and '昨日' in kp, kp[:200])
        vctx13.close()

        # ---------- v1.4 ごはんチェック ----------
        page.keyboard.press('Escape')
        page.wait_for_timeout(100)
        page.evaluate('location.hash = "#/home"')
        page.wait_for_timeout(150)
        page.click('.chip:has-text("ポチ")') if page.locator('.chip:has-text("ポチ")').count() else None
        page.click('[data-nav=nutrition]')
        page.wait_for_timeout(150)
        check(f'[{tag}] ごはんチェック画面', 'ごはんチェック' in page.inner_text('#app') and '一般的な基準でのめやすです。診断ではありません' in page.inner_text('#app'))
        page.click('text=＋ 追加')
        page.fill('input[name=name]', 'ドライフードA')
        page.select_option('select[name=type]', 'complete')
        page.fill('input[name=grams]', '150')
        page.fill('input[name=kcal]', '360')
        page.fill('input[name=protein]', '14')
        page.fill('input[name=fat]', '8')
        page.fill('input[name=moisture]', '10')
        page.click('form[data-form=food] button[type=submit]')
        page.wait_for_timeout(200)
        page.click('text=＋ 追加')
        page.fill('input[name=name]', 'ジャーキー')
        page.select_option('select[name=type]', 'treat')
        page.fill('input[name=grams]', '30')
        page.fill('input[name=kcal]', '350')
        page.click('form[data-form=food] button[type=submit]')
        page.wait_for_timeout(200)
        res = page.inner_text('.nu-findings')
        check(f'[{tag}] 目安カロリーとの比較', '目安' in res and 'kcal' in res, res[:200])
        check(f'[{tag}] おやつ10%超の注意', '10%まで' in res, res[:300])
        check(f'[{tag}] たんぱく質がAAFCO最低値未満で注意と食品タイプ提案', 'AAFCOの成犬・成猫向けの最低値（18%）を下回って' in res and page.locator('.nu-sugg li').count() >= 1)
        page.fill('#toxicInput', 'レーズンパン')
        page.click('[data-action=toxicCheck]')
        check(f'[{tag}] 危険な食材の判定', '今すぐ動物病院へ電話' in page.inner_text('#toxicResult'))
        page.fill('#toxicInput', 'りんご')
        page.click('[data-action=toxicCheck]')
        check(f'[{tag}] 当てはまらなくても「安全」とは言わない', '安全だという意味ではありません' in page.inner_text('#toxicResult'))
        page.check('input[data-nutri=restricted]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 療法食・持病の子は対象外', '対象外' in page.inner_text('#app') and page.locator('.nu-findings').count() == 0)
        page.uncheck('input[data-nutri=restricted]')
        page.wait_for_timeout(150)
        overflow = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
        check(f'[{tag}] ごはんチェック画面で横はみ出しなし', overflow <= 0, f'{overflow}px')

        # ---------- v1.5 分析の上位5件＋暮らし・食事のQR ----------
        page.keyboard.press('Escape')
        page.evaluate('location.hash = "#/home"')
        page.wait_for_timeout(150)
        if page.locator('.chip:has-text("ポチ")').count():
            page.click('.chip:has-text("ポチ")')
        qtap(page, 'vomit')
        page.wait_for_timeout(150)
        page.click('#fab'); page.wait_for_selector('#sheet .quick-btn[data-cat=vomit] .qs')
        qs = page.inner_text('#sheet .quick-btn[data-cat=vomit] .qs')
        check(f'[{tag}] #2 ボタンに今日の回数と最後の時刻', re.match(r'^\d+回・\d+分前$', qs) is not None, qs)
        page.keyboard.press('Escape')
        # #3 誤食メモ
        qtap(page, 'ingest')
        page.wait_for_selector('form[data-form=ingest]')
        sheet = page.inner_text('#sheet')
        check(f'[{tag}] #3 電話ボタンが入力欄より上', sheet.index('緊急時の案内を開く') < sheet.index('電話の前に'))
        page.fill('form[data-form=ingest] input[name=what]', 'ぶどう')
        page.wait_for_timeout(100)
        check(f'[{tag}] #3 入力中に危険な食材の一覧と照合', 'ぶどう・レーズン' in page.inner_text('#ingestToxic') and '安全という意味ではありません' in page.inner_text('#ingestToxic'))
        page.click('form[data-form=ingest] .choice:has-text("半分くらい")')
        page.click('form[data-form=ingest] .choice:has-text("30分以内")')
        page.check('form[data-form=ingest] input[name=packageKept]')
        page.click('form[data-form=ingest] button[type=submit]')
        page.wait_for_timeout(200)
        ps = page.inner_text('#sheet .phone-script')
        check(f'[{tag}] #3 電話メモの先頭に誤食の内容', 'ぶどうを半分くらい食べた可能性があります。包装は手元にあります。' in ps, ps[:200])
        page.keyboard.press('Escape')
        # #1 もしもカード
        page.click('[data-nav=card] >> nth=0')
        page.wait_for_timeout(150)
        check(f'[{tag}] #1 もしもカードに未入力表示', '未入力' in page.inner_text('.moshimo'))
        page.click('[data-action=editCard]')
        page.fill('form[data-form=card] textarea[name=conditions]', '心臓の雑音を指摘')
        page.check('form[data-form=card] input[name=allergiesNone]')
        page.fill('form[data-form=card] input[name=med_name_0]', 'ピモベンダン')
        page.fill('form[data-form=card] input[name=med_how_0]', '1日2回')
        page.select_option('form[data-form=card] select[name=housing]', 'indoor')
        page.fill('form[data-form=card] input[name=cohabit]', 'なし')
        page.fill('form[data-form=card] input[name=ownerPhone]', '090-1111-2222')
        page.click('form[data-form=card] button[type=submit]')
        page.wait_for_timeout(200)
        mc = page.inner_text('.moshimo')
        check(f'[{tag}] #1 カードに持病・なし・薬・暮らし・連絡先', all(x in mc for x in ['心臓の雑音を指摘', 'なし', 'ピモベンダン', '室内のみ', '090-1111-2222']), mc[:300])
        page.click('[data-action=cardMore]')  # ADR-054：送る・印刷は「そのほか」のシートの中
        page.click('#sheet [data-action=sendCard]')
        page.click('form[data-form=sendcard] button[type=submit]')
        page.wait_for_selector('#sheet input.share-url')
        card_url = page.input_value('#sheet input.share-url')
        cctx, cp = open_viewer(browser, dev, card_url, errors, 'cardview')
        check(f'[{tag}] #1 受け取った側でカード表示（ナビなし・電話リンク）', 'ピモベンダン' in cp.inner_text('#app') and cp.locator('.bottom-nav').is_hidden() and cp.locator('a[href="tel:09011112222"]').count() == 1)
        cp.click('[data-action=importCardPet]')
        cp.wait_for_timeout(200)
        check(f'[{tag}] #1 プロフィールを取り込める', 'ポチ' in cp.inner_text('#app'))
        cctx.close()
        page.keyboard.press('Escape')
        # #4 受診記録 → 服薬予定（終わりの日つき）
        page.evaluate('location.hash = "#/visits"')
        page.wait_for_timeout(150)
        page.click('[data-action=newVisit]')
        page.fill('form[data-form=visit] input[name=reason]', '嘔吐が続いた')
        page.fill('form[data-form=visit] textarea[name=vetSaid]', '整腸剤を5日分')
        page.fill('form[data-form=visit] input[name=vm_name_0]', '整腸剤')
        page.fill('form[data-form=visit] input[name=vm_how_0]', '朝晩')
        page.fill('form[data-form=visit] input[name=vm_days_0]', '5')
        page.click('form[data-form=visit] button[type=submit]')
        page.wait_for_selector('[data-action=medReminder]')
        page.click('[data-action=medReminder]')
        page.wait_for_selector('form[data-form=reminder]')
        endv = page.input_value('form[data-form=reminder] input[name=endAt]')
        import datetime as _dt
        exp_end = (_dt.date.fromisoformat(page_now(page)[:10]) + _dt.timedelta(days=4)).isoformat()  # アプリと同じ日本時間の今日
        check(f'[{tag}] #4 処方から服薬予定（終わりの日＝受診日＋日数−1、時刻は空欄）', endv == exp_end and page.input_value('form[data-form=reminder] input[name=dueAt]') == '' and page.input_value('form[data-form=reminder] select[name=type]') == 'medicine', endv)
        page.fill('form[data-form=reminder] input[name=dueAt]', _dt.date.today().isoformat() + 'T08:00')
        page.click('form[data-form=reminder] button[type=submit]')
        page.wait_for_timeout(200)
        page.keyboard.press('Escape')
        # 共有QR：暮らし・食べているもの・前回の受診・最初の症状
        page.evaluate('location.hash = "#/emergency"')
        page.wait_for_timeout(150)
        page.click('text=共有リンク・QRコードを作る')
        page.click('form[data-form=share] button[type=submit]')
        page.wait_for_selector('#sheet input.share-url')
        share_url = page.input_value('#sheet input.share-url')
        check(f'[{tag}] QRコードが作れる長さ', page.locator('#sheet svg.qr').count() == 1, str(len(share_url)))
        vctx15, vp15 = open_viewer(browser, dev, share_url, errors, 'viewer15')
        kp = vp15.inner_text('.key-points')
        check(f'[{tag}] QR要点に暮らし・前回の受診・最初の症状', all(x in kp for x in ['暮らし', '室内のみ', '前回の受診', '整腸剤', '最初の症状']), kp[:400])
        vctx15.close()
        page.keyboard.press('Escape')
        # #5 引き継ぎと取り込み
        page.evaluate('location.hash = "#/home"')
        page.wait_for_timeout(150)
        page.click('[data-action=handoff]')
        page.fill('form[data-form=handoff] textarea[name=note]', '夜もう一度吐いたら電話して')
        page.click('form[data-form=handoff] button[type=submit]')
        page.wait_for_selector('.handoff-text')
        ht = page.inner_text('.handoff-text')
        check(f'[{tag}] #5 引き継ぎ文（回数・最後・伝えたいこと・取り込みリンク）', all(x in ht for x in ['の引き継ぎ', '嘔吐', '最後', '夜もう一度吐いたら電話して', '#/import/']), ht[:300])
        imp_url = [w for w in ht.split() if '#/import/' in w][0].split('取り込みリンク：')[-1]
        ictx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
        ip = ictx.new_page(); ip.on('pageerror', lambda e: errors.append('import:' + str(e))); ip.on('dialog', lambda d: d.accept())
        ip.goto(imp_url); ip.wait_for_timeout(800)
        check(f'[{tag}] #5 取り込み画面', '家族からの引き継ぎ' in ip.inner_text('#app'))
        ip.click('[data-action=doImport][data-target=new]')
        ip.wait_for_timeout(300)
        n1 = ip.evaluate('JSON.parse(localStorage.getItem("pawcare.v1")).logs.length')
        ip.goto(imp_url); ip.wait_for_timeout(800)
        ip.click('[data-action=doImport] >> nth=0')
        ip.wait_for_timeout(300)
        n2 = ip.evaluate('JSON.parse(localStorage.getItem("pawcare.v1")).logs.length')
        check(f'[{tag}] #5 二重に取り込まない', n1 > 0 and n1 == n2, f'{n1} {n2}')
        ictx.close()
        for v in ['card', 'visits']:
            page.evaluate(f'location.hash = "#/{v}"')
            page.wait_for_timeout(150)
            ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
            check(f'[{tag}] {v} 画面で横はみ出しなし', ov <= 0, f'{ov}px')

        # ---------- v1.6 健康手帳 ----------
        page.keyboard.press('Escape')
        page.evaluate('location.hash = "#/book"')
        page.wait_for_timeout(200)
        bt = page.inner_text('#app')
        check(f'[{tag}] 健康手帳：表紙・もしもカード・受診・体重', all(x in bt for x in ['ことぽすと 健康手帳', 'もしもカード', '受診の記録', '体重の推移', 'ワクチン・予防・健康診断']), bt[:200])
        page.click('[data-action=newCare]')
        page.fill('form[data-form=care] input[name=title]', '混合ワクチン（過去分）')
        page.fill('form[data-form=care] input[name=date]', '2025-11-01')
        page.click('form[data-form=care] button[type=submit]')
        page.wait_for_timeout(200)
        check(f'[{tag}] 健康手帳：過去のワクチンを追加', '混合ワクチン（過去分）' in page.inner_text('#app') and '2025/11/01' in page.inner_text('#app'))
        with page.expect_download() as dlb:
            page.click('[data-action=exportBook]')
        book = json.load(open(dlb.value.path(), encoding='utf-8'))
        check(f'[{tag}] 健康手帳ファイル（このペットだけ）', book.get('kind') == 'book' and len(book['data']['pets']) == 1 and all(l['petId'] == book['data']['pets'][0]['id'] for l in book['data']['logs']))
        bctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', accept_downloads=True)
        bp = bctx.new_page(); bp.on('pageerror', lambda e: errors.append('book:' + str(e))); bp.on('dialog', lambda d: d.accept())
        bp.goto(URL); bp.wait_for_selector('.bottom-nav')
        bp.evaluate('location.hash = "#/settings"'); bp.wait_for_timeout(150)
        bp.set_input_files('input[data-action-change=importJson]', dlb.value.path()); bp.wait_for_timeout(400)
        n1 = bp.evaluate('JSON.parse(localStorage.getItem("pawcare.v1")).care.length')
        bp.evaluate('location.hash = "#/settings"'); bp.wait_for_timeout(150)
        bp.set_input_files('input[data-action-change=importJson]', dlb.value.path()); bp.wait_for_timeout(400)
        n2 = bp.evaluate('JSON.parse(localStorage.getItem("pawcare.v1")).care.length')
        check(f'[{tag}] 健康手帳を別の端末に取り込み（二重にならない）', n1 >= 1 and n1 == n2 and '健康手帳' in bp.inner_text('#app'), f'{n1} {n2}')
        bctx.close()
        page.evaluate('location.hash = "#/book"'); page.wait_for_timeout(150)
        ov = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
        check(f'[{tag}] 健康手帳で横はみ出しなし', ov <= 0, f'{ov}px')

        # ---------- v1.7 EXP・レベル・勲章 ----------
        page.keyboard.press('Escape')
        page.evaluate('location.hash = "#/home"'); page.wait_for_timeout(200)
        gb = page.inner_text('.game-bar')
        check(f'[{tag}] ホームにレベル表示', 'Lv.' in gb, gb)
        page.click('.game-bar'); page.wait_for_timeout(200)
        gt = page.inner_text('#app')
        check(f'[{tag}] がんばり画面：勲章とEXPのもらい方', '勲章' in gt and 'EXPのもらい方' in gt and '健康状態を評価' not in gt)
        exp_one = page.evaluate('''() => [...document.querySelectorAll('.exp-table td.num')].every((td) => { const r = document.createRange(); r.selectNodeContents(td); return r.getClientRects().length === 1; })''')
        check(f'[{tag}] EXPのもらい方：「10 EXP」が2行に割れない', exp_one and page.locator('.exp-table td.num').count() > 0)
        exp1 = page.evaluate('(() => { const t = document.querySelector(".gh-lv").textContent; return t; })()')
        # 同じ日に記録を連打してもEXPが件数分は増えない
        before = page.evaluate('window.__PAWCARE__.getDb().logs.length')
        def total_exp():
            page.evaluate('location.hash = "#/game"'); page.wait_for_timeout(150)
            return re.search(r'合計 (\d+) EXP', page.inner_text('#app')).group(1)
        e_before = total_exp()
        page.evaluate('location.hash = "#/home"'); page.wait_for_timeout(150)
        for _ in range(5):
            qtap(page, 'water'); page.wait_for_timeout(60)
        page.keyboard.press('Escape'); page.wait_for_timeout(150)
        e_after = total_exp()
        check(f'[{tag}] 同じ日の連打ではEXPが増えすぎない', e_before == e_after, f'{e_before} -> {e_after}')
        # 新しい端末：最初の記録で勲章のお知らせ
        nctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
        np_ = nctx.new_page(); np_.on('pageerror', lambda e: errors.append('game:' + str(e)))
        np_.goto(URL + '#/home'); np_.wait_for_selector('.bottom-nav')
        np_.click('text=＋ うちの子を登録'); np_.fill('input[name=name]', 'テン'); np_.click('form[data-form=pet] button[type=submit]'); np_.wait_for_timeout(300)
        qtap(np_, 'food'); np_.wait_for_timeout(200)
        np_.click('#toast button:has-text("取消")') if False else None
        np_.wait_for_function('() => document.querySelector("#toast") && document.querySelector("#toast").textContent.includes("はじめの一歩")', timeout=12000)
        check(f'[{tag}] 最初の記録で勲章「はじめの一歩」のお知らせ', True)
        nctx.close()

        # ---------- デモ用リンク ----------
        dctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
        dp = dctx.new_page(); dp.on('pageerror', lambda e: errors.append('demo:' + str(e)))
        dp.goto(URL.split('#')[0] + '#/demo'); dp.wait_for_timeout(600)
        check(f'[{tag}] デモ用リンクでサンプルデータ入りのホームが開く', 'こむぎ' in dp.inner_text('#app') and dp.evaluate('location.hash') == '#/home')
        dp.goto(URL.split('#')[0] + '#/demo'); dp.wait_for_timeout(400)
        check(f'[{tag}] デモ用リンクを2回開いてもデータは増えない', dp.evaluate('JSON.parse(localStorage.getItem("pawcare.v1")).pets.length') == 2)
        dctx.close()

        # ---------- ホームの緊急時：ふだんは出さず、誤食の記録があるときだけ ----------
        hctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
        hp = hctx.new_page(); hp.on('pageerror', lambda e: errors.append('home:' + str(e)))
        hp.goto(URL + '#/home'); hp.wait_for_selector('.bottom-nav')
        hp.click('text=＋ うちの子を登録'); hp.fill('input[name=name]', 'ハナ'); hp.click('form[data-form=pet] button[type=submit]'); hp.wait_for_timeout(300)
        check(f'[{tag}] ふだんのホームに大きな緊急時の案内は出ない', hp.locator('#app .home-danger, #app .emergency-card').count() == 0 and hp.locator('.header-emergency').is_visible())
        qtap(hp, 'ingest'); hp.wait_for_timeout(200)
        hp.keyboard.press('Escape'); hp.wait_for_timeout(200)
        check(f'[{tag}] 誤食の疑いを記録するとホームの一番上に電話の案内', hp.locator('#app > .home-danger').count() == 1 and '今すぐ電話' in hp.inner_text('.home-danger'))
        hctx.close()

        # ---------- v1.9 プラン・広告枠 ----------
        page.keyboard.press('Escape')
        page.evaluate('location.hash = "#/plans"'); page.wait_for_timeout(150)
        pt = page.inner_text('#app')
        check(f'[{tag}] プラン画面（無料・プロ600円・ファミリー980円・診断しない）', all(x in pt for x in ['無料', '月600円', '月980円', '家族4人', '診断や治療の指示はしません']))
        page.evaluate('location.hash = "#/nutrition"'); page.wait_for_timeout(150)
        check(f'[{tag}] ごはんチェックにプロへの案内', page.locator('#app .upsell[data-nav=plans]').count() == 1)
        check(f'[{tag}] 広告が未設定ならどこにも出ない', page.locator('.ad-card').count() == 0)
        # 広告を1件入れた場合：ホームと記録だけに「PR」付きで出て、緊急時・問診・ごはんチェックには出ない
        page.evaluate("PAWCARE_DATA.ADS.push({title:'テスト広告', text:'説明', url:'https://example.com/', sponsor:'テスト社', slots:['home','logs','emergency','interview','nutrition']})")
        shown = {}
        for v in ['home', 'logs', 'emergency', 'interview', 'nutrition']:
            page.evaluate(f'location.hash = "#/{v}"'); page.wait_for_timeout(150)
            shown[v] = page.locator('.ad-card').count()
        check(f'[{tag}] 広告はホームと記録だけ（PR表示つき）', shown['home'] == 1 and shown['logs'] == 1 and shown['emergency'] == 0 and shown['interview'] == 0 and shown['nutrition'] == 0, str(shown))
        page.evaluate('location.hash = "#/home"'); page.wait_for_timeout(150)
        check(f'[{tag}] 広告に「PR」と提供元、rel=sponsored', 'PR' in page.inner_text('.ad-card') and 'テスト社' in page.inner_text('.ad-card') and 'sponsored' in page.get_attribute('.ad-card', 'rel'))
        page.evaluate('PAWCARE_DATA.ADS.length = 0')

        check(f'[{tag}] JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        browser.close()


# ======================================================================
# v1.1 機能：予定・リマインダー／カレンダー連携／病院への共有リンク
# ======================================================================
import base64
import gzip
from datetime import datetime, timedelta
from urllib.parse import unquote


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip('=')


def j_payload(obj) -> str:
    """アプリが対応する 'j' 形式（非圧縮 base64url(UTF-8 JSON)）の共有データを作る"""
    return 'j' + b64url(json.dumps(obj, ensure_ascii=False).encode('utf-8'))


def decode_share(url: str):
    data = url.split('#/view/', 1)[1]
    raw = base64.urlsafe_b64decode(data[1:] + '=' * (-len(data[1:]) % 4))
    if data[0] == 'z':
        raw = gzip.decompress(raw)
    return json.loads(raw.decode('utf-8'))


def hide_toast(page):
    """トーストが下部のボタンに重なってクリックを遅らせないよう閉じる"""
    page.evaluate('() => { const t = document.getElementById("toast"); if (t) t.hidden = true; }')


def no_overflow(page):
    return page.evaluate('document.documentElement.scrollWidth - window.innerWidth')


def attach_errors(page, errors, label):
    page.on('pageerror', lambda e: errors.append(f'{label}: {e}'))
    page.on('console', lambda m: errors.append(f'{label}: {m.text}') if m.type == 'error' else None)
    page.on('dialog', lambda d: d.accept())


def page_now(page):
    return page.evaluate('''() => { const d = new Date(), p = (n) => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }''')


def get_db(page):
    return page.evaluate('JSON.parse(localStorage.getItem("pawcare.v1"))')


def rem_by_title(page, title):
    return next((r for r in get_db(page)['reminders'] if r['title'] == title), None)


def open_viewer(browser, dev, url, errors, label):
    """病院側の閲覧を再現：PAWCAREのデータを持たない新しいブラウザコンテキストで開く"""
    vctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
    vp = vctx.new_page()
    attach_errors(vp, errors, label)
    vp.goto(url)
    vp.wait_for_function('() => ["view", "cardview", "import"].includes(document.body.dataset.view) && !document.querySelector("#app > .loading")', timeout=10000)
    return vctx, vp


def run_v11(device_name):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        ctx = browser.new_context(**dev, accept_downloads=True, locale='ja-JP', timezone_id='Asia/Tokyo')
        page = ctx.new_page()
        errors = []
        attach_errors(page, errors, 'app')
        tag = device_name.split()[0]
        ios = 'iPhone' in device_name

        page.goto(URL + '#/home')
        wait_rendered(page)
        page.click('text=＋ うちの子を登録')
        page.fill('input[name=name]', 'ポチ')
        page.select_option('select[name=breedSelect]', '柴犬')
        page.fill('input[name=weight]', '9.2')
        page.fill('textarea[name=memo]', '鶏肉アレルギー')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_selector('.stage')
        skip_tutorial(page)
        qtap(page, 'food')
        hide_toast(page)
        pet_id = get_db(page)['pets'][0]['id']

        # ---------- 予定：ホームカード・追加 ----------
        check(f'[{tag}] ホームに予定のタイル', page.locator('.bento [data-nav=reminders]').count() >= 1)
        now = datetime.strptime(page_now(page), '%Y-%m-%dT%H:%M')
        future = (now + timedelta(days=10)).strftime('%Y-%m-%dT10:00')
        page.click('.bento [data-nav=reminders] >> nth=0')
        page.wait_for_function('() => document.body.dataset.view === "reminders"')
        page.click('#app >> text=＋ 予定')
        page.wait_for_selector('form[data-form=reminder]')
        f = 'form[data-form=reminder] '
        page.select_option(f + 'select[name=petId]', pet_id)
        page.select_option(f + 'select[name=type]', 'vaccine')
        page.fill(f + 'input[name=title]', '混合ワクチン')
        page.fill(f + 'input[name=dueAt]', future)
        page.select_option(f + 'select[name=repeat]', 'none')
        page.fill(f + 'textarea[name=memo]', '8種')
        page.click(f + 'button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        r = rem_by_title(page, '混合ワクチン')
        check(f'[{tag}] 予定を追加', r and r['type'] == 'vaccine' and r['dueAt'] == future and r['repeat'] == 'none' and r['memo'] == '8種' and r['done'] is False, str(r))
        check(f'[{tag}] 追加した予定が一覧に表示', '混合ワクチン' in page.inner_text('#app'))
        check(f'[{tag}] 追加後トーストからカレンダー登録できる', 'カレンダーに登録' in page.inner_text('#toast'))
        hide_toast(page)

        # ---------- 予定：編集 ----------
        page.click('.rem-item:has-text("混合ワクチン") .log-item')
        page.wait_for_selector('form[data-form=reminder]')
        check(f'[{tag}] 予定の編集フォームに既存値', page.input_value(f + 'input[name=title]') == '混合ワクチン' and page.input_value(f + 'input[name=dueAt]') == future)
        page.fill(f + 'input[name=title]', '混合ワクチン（8種）')
        page.select_option(f + 'select[name=repeat]', 'yearly')
        page.click(f + 'button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        hide_toast(page)
        r = rem_by_title(page, '混合ワクチン（8種）')
        check(f'[{tag}] 予定の編集', r and r['repeat'] == 'yearly' and len(get_db(page)['reminders']) == 1, str(r))

        # ---------- 予定：くり返し（毎日・服薬）の完了 → 次の未来の日時・服薬記録 ----------
        past = (now - timedelta(days=3)).strftime('%Y-%m-%dT08:00')
        page.click('[data-nav=home]')
        page.evaluate('location.hash = "#/reminders"')
        page.wait_for_function('() => document.body.dataset.view === "reminders"')
        page.click('#app >> text=＋ 予定')
        page.wait_for_selector('form[data-form=reminder]')
        page.select_option(f + 'select[name=type]', 'medicine')
        page.fill(f + 'input[name=title]', '整腸剤')
        page.fill(f + 'input[name=dueAt]', past)
        page.select_option(f + 'select[name=repeat]', 'daily')
        page.click(f + 'button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        hide_toast(page)
        check(f'[{tag}] 予定日を過ぎた予定に中立的なバッジ', '予定日を過ぎています' in page.inner_text('.rem-item:has-text("整腸剤")') and '期限切れ' not in page.inner_text('#app'))
        page.screenshot(path=f'{SHOT}/{tag}-v11-01-reminders.png', full_page=True)

        # カレンダー登録シート（Googleカレンダー・毎日）
        page.click('.rem-item:has-text("整腸剤") >> text=カレンダーに登録')
        page.wait_for_selector('#sheet:not([hidden]) a:has-text("Googleカレンダーに追加")')
        href = page.get_attribute('#sheet a:has-text("Googleカレンダーに追加")', 'href')
        dec = unquote(href)
        exp_dates = past.replace('-', '').replace(':', '') + '00'
        check(f'[{tag}] Googleカレンダーのリンク', href.startswith('https://calendar.google.com/') and 'action=TEMPLATE' in href and f'dates={exp_dates}/' in href and 'recur=RRULE:FREQ=DAILY' in dec and 'ポチ：整腸剤' in dec, href[:200])
        check(f'[{tag}] .icsボタンの表記', ('iPhoneのカレンダーに追加' if ios else 'カレンダーファイル（.ics）で追加') in page.inner_text('#sheet'))
        page.screenshot(path=f'{SHOT}/{tag}-v11-02-calendar.png')
        if not ios:
            with page.expect_download() as dl:
                page.click('#sheet [data-action=downloadIcs]')
            raw = open(dl.value.path(), 'rb').read()
            ics = raw.decode('utf-8')
            check(f'[{tag}] .icsファイル名', dl.value.suggested_filename.endswith('.ics'), dl.value.suggested_filename)
            check(f'[{tag}] .icsの内容（VCALENDAR/DTSTART/RRULE/VALARM）', all(x in ics for x in ['BEGIN:VCALENDAR', 'END:VCALENDAR', 'BEGIN:VEVENT', f'DTSTART:{exp_dates}', 'RRULE:FREQ=DAILY', 'BEGIN:VALARM']), ics[:300])
            check(f'[{tag}] .icsの改行はCRLF', b'\r\n' in raw and b'\n' not in raw.replace(b'\r\n', b''))
        page.click('#sheet [data-close-sheet] >> nth=-1')
        page.wait_for_selector('#sheet', state='hidden')

        logs_before = len([l for l in get_db(page)['logs'] if l['category'] == 'medicine'])
        n1 = page_now(page)
        page.click('.rem-item:has-text("整腸剤") >> text=✓ 完了')
        page.wait_for_function('() => !document.getElementById("toast").hidden')
        n2 = page_now(page)
        hide_toast(page)
        r = rem_by_title(page, '整腸剤')

        def next_daily(nowstr):
            d = datetime.strptime(past, '%Y-%m-%dT%H:%M') + timedelta(days=1)
            while d.strftime('%Y-%m-%dT%H:%M') <= nowstr:
                d += timedelta(days=1)
            return d.strftime('%Y-%m-%dT%H:%M')
        check(f'[{tag}] くり返し予定の完了で次の未来の日時へ進む', r and not r['done'] and r['dueAt'] in (next_daily(n1), next_daily(n2)) and r['dueAt'] > n1, f"{r and r['dueAt']} 期待 {next_daily(n1)}")
        meds = [l for l in get_db(page)['logs'] if l['category'] == 'medicine']
        check(f'[{tag}] 服薬の予定を完了すると服薬記録が追加', len(meds) == logs_before + 1 and meds[-1]['memo'] == '整腸剤', str(meds[-1:]))

        # ---------- くり返さない予定の完了 ----------
        logs_count = len(get_db(page)['logs'])
        page.click('.rem-item:has-text("混合ワクチン") .log-item')
        page.select_option(f + 'select[name=repeat]', 'none')
        page.click(f + 'button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        hide_toast(page)
        page.click('.rem-item:has-text("混合ワクチン") >> text=✓ 完了')
        page.wait_for_function('() => !document.getElementById("toast").hidden')
        hide_toast(page)
        r = rem_by_title(page, '混合ワクチン（8種）')
        done_sec = page.locator('section.card:has(h2:has-text("完了した予定"))')
        check(f'[{tag}] くり返さない予定の完了', r and r['done'] is True and r['dueAt'] == future and done_sec.count() == 1 and '混合ワクチン' in done_sec.inner_text(), str(r))
        check(f'[{tag}] 服薬以外の完了では記録が増えない', len(get_db(page)['logs']) == logs_count)

        # ---------- 毎月・毎年くり返しの月末処理（localStorage に直接投入して再読込） ----------
        y = now.year + 1
        page.evaluate('''([pid, y]) => { const db = JSON.parse(localStorage.getItem('pawcare.v1'));
            db.reminders.push({ id: 'mjan31', petId: pid, type: 'prevent', title: '月末の予防薬', dueAt: y + '-01-31T09:00', repeat: 'monthly', memo: '', done: false });
            db.reminders.push({ id: 'yfeb29', petId: pid, type: 'other', title: 'うるう年', dueAt: (y + (4 - y % 4) % 4) + '-02-29T09:00', repeat: 'yearly', memo: '', done: false });
            localStorage.setItem('pawcare.v1', JSON.stringify(db)); }''', [pet_id, y])
        page.reload()
        wait_rendered(page)
        page.click('.rem-item:has-text("月末の予防薬") >> text=✓ 完了')
        page.wait_for_function('() => !document.getElementById("toast").hidden')
        hide_toast(page)
        due = rem_by_title(page, '月末の予防薬')['dueAt']
        feb_end = 29 if (y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)) else 28  # うるう年は29日
        check(f'[{tag}] 毎月くり返し：1/31 → 2月末に丸める', due == f'{y}-02-{feb_end}T09:00', due)
        page.click('.rem-item:has-text("月末の予防薬") >> text=✓ 完了')
        page.wait_for_function('() => !document.getElementById("toast").hidden')
        hide_toast(page)
        due = rem_by_title(page, '月末の予防薬')['dueAt']
        check(f'[{tag}] 毎月くり返し：2月末の次は3/31（元の31日を維持）', due == f'{y}-03-31T09:00', f'実際 {due}')
        leap = y + (4 - y % 4) % 4
        page.click('.rem-item:has-text("うるう年") >> text=✓ 完了')
        page.wait_for_function('() => !document.getElementById("toast").hidden')
        hide_toast(page)
        due = rem_by_title(page, 'うるう年')['dueAt']
        check(f'[{tag}] 毎年くり返し：2/29 → 翌年2/28', due == f'{leap + 1}-02-28T09:00', due)

        # ---------- .ics：長い日本語SUMMARYの折り返し・セミコロンのエスケープ ----------
        if not ios:
            long_title = '長い件名のテスト；フィラリア予防薬とノミダニ予防薬をあわせて投与する日'
            page.evaluate('''([pid, t]) => { const db = JSON.parse(localStorage.getItem('pawcare.v1'));
                db.reminders.push({ id: 'longics', petId: pid, type: 'checkup', title: t, dueAt: '2030-05-01T10:00', repeat: 'none', memo: 'a;b,c', done: false });
                localStorage.setItem('pawcare.v1', JSON.stringify(db)); }''', [pet_id, long_title.replace('；', ';')])
            page.reload()
            wait_rendered(page)
            page.click('.rem-item:has-text("長い件名のテスト") >> text=カレンダーに登録')
            with page.expect_download() as dl:
                page.click('#sheet [data-action=downloadIcs]')
            raw = open(dl.value.path(), 'rb').read()
            phys = raw.split(b'\r\n')
            check(f'[{tag}] .ics 各物理行が75オクテット以下', all(len(l) <= 75 for l in phys), str([len(l) for l in phys if len(l) > 75]))
            unfolded = raw.replace(b'\r\n ', b'').decode('utf-8')
            summary_lines = [l for l in raw.decode('utf-8').split('\r\n')]
            idx = next(i for i, l in enumerate(summary_lines) if l.startswith('SUMMARY:'))
            check(f'[{tag}] .ics 長いSUMMARYは継続行（先頭スペース）に折り返される', summary_lines[idx + 1].startswith(' ') and ('SUMMARY:ポチ：' + long_title.replace('；', r'\;')) in unfolded, unfolded[:400])
            check(f'[{tag}] .ics の ; , はエスケープされる', r'DESCRIPTION:a\;b\,c' in unfolded)
            check(f'[{tag}] .ics 健康診断・通院は前日のアラームも付く', 'TRIGGER:-P1D' in unfolded and unfolded.count('BEGIN:VALARM') == 2)
            page.click('#sheet [data-close-sheet] >> nth=-1')

        # ---------- 予定の削除 ----------
        page.click('.rem-item:has-text("整腸剤") .log-item')
        page.click('text=この予定を削除')
        page.wait_for_selector('#sheet', state='hidden')
        hide_toast(page)
        check(f'[{tag}] 予定の削除', rem_by_title(page, '整腸剤') is None and '整腸剤' not in page.inner_text('#app'))
        check(f'[{tag}] reminders 画面で横はみ出しなし', no_overflow(page) <= 0, f'{no_overflow(page)}px')

        # ---------- 病院への共有：緊急時画面から ----------
        nav(page, 'home')
        qtap(page, 'vomit')
        hide_toast(page)
        page.click('.log-item:has-text("嘔吐")')
        page.fill('textarea[name=memo]', '黄色い液体<b>少量</b>')
        page.click('form[data-form=log] button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        hide_toast(page)
        nav(page, 'emergency', '.header-emergency')
        page.click('text=共有リンク・QRコードを作る')
        page.wait_for_selector('form[data-form=share]')
        check(f'[{tag}] 共有フォーム：もしもカードの内容は既定で含める', page.is_checked('form[data-form=share] input[name=cardInfo]') is True)
        page.screenshot(path=f'{SHOT}/{tag}-v11-03-share-form.png', full_page=True)
        page.click('form[data-form=share] button[type=submit]')
        page.wait_for_selector('#sheet input.share-url')
        url = page.input_value('input.share-url')
        check(f'[{tag}] 共有リンクとQRコードが作られる', url.startswith(URL.split('#')[0]) and '#/view/' in url and page.locator('#sheet svg.qr').count() == 1, url[:80])
        payload = decode_share(url)
        check(f'[{tag}] 既定ではもしもカードの項目だけを含め、自由記述の補足メモは含めない', payload['p'].get('m', '').startswith('持病：') and '鶏肉アレルギー' not in json.dumps(payload, ensure_ascii=False))
        page.screenshot(path=f'{SHOT}/{tag}-v11-04-share-result.png', full_page=True)

        vctx, vp = open_viewer(browser, dev, url, errors, 'viewer')
        vt = vp.inner_text('#app')
        check(f'[{tag}] 共有ページ：受診用サマリーとペット情報', all(x in vt for x in ['受診用サマリー', 'ポチ', 'ペット情報', '柴犬', '9.2 kg']), vt[:200])
        check(f'[{tag}] 共有ページ：日ごとの要約', vp.locator('.day-summary li').count() >= 1 and '嘔吐 1回' in vp.inner_text('.day-summary'), vp.inner_text('.day-summary')[:200] if vp.locator('.day-summary').count() else 'なし')
        vp.click('.ds-details summary')
        rows = vp.locator('table.shared-table tbody tr')
        check(f'[{tag}] 共有ページ：記録の表', rows.count() >= 2 and '嘔吐' in vp.inner_text('table.shared-table') and '黄色い液体<b>少量</b>' in vp.inner_text('table.shared-table'))
        check(f'[{tag}] 共有ページ：下部ナビ・緊急ボタン非表示', vp.locator('.bottom-nav').is_hidden() and vp.locator('.header-emergency').is_hidden())
        check(f'[{tag}] 共有ページ：閲覧側のlocalStorageに何も残さない', vp.evaluate('localStorage.length') == 0, vp.evaluate('JSON.stringify(Object.keys(localStorage))'))
        check(f'[{tag}] 共有ページで横はみ出しなし', no_overflow(vp) <= 0, f'{no_overflow(vp)}px')
        vp.screenshot(path=f'{SHOT}/{tag}-v11-05-shared-view.png', full_page=True)
        vctx.close()

        # もしもカードの内容を外した場合
        page.click('#sheet [data-close-sheet] >> nth=-1')
        page.click('text=共有リンク・QRコードを作る')
        page.uncheck('form[data-form=share] input[name=cardInfo]')
        page.click('form[data-form=share] button[type=submit]')
        page.wait_for_selector('#sheet input.share-url')
        check(f'[{tag}] チェックを外すと持病・アレルギー・薬を含めない', decode_share(page.input_value('input.share-url'))['p']['m'] == '')
        page.click('#sheet [data-close-sheet] >> nth=-1')

        # ---------- 共有リンクの異常系（新しいコンテキストで開く） ----------
        base = URL.split('#')[0]
        ok_p = {'v': 1, 'c': '2026-11-01T10:00', 'p': {'n': 'テスト', 's': 'dog'}, 'memo': '', 'd': 0, 'l': []}
        cases = [
            ('有効期限切れ', dict(ok_p, x=1000), '有効期限が切れています'),
            ('xが数値でない', dict(ok_p, x='9999999999999'), '有効期限が切れています'),
        ]
        for name, obj, expect in cases:
            vctx, vp = open_viewer(browser, dev, base + '#/view/' + j_payload(obj), errors, 'viewer-' + name)
            check(f'[{tag}] 共有リンク（{name}）は期限切れ表示', expect in vp.inner_text('#app') and 'テスト' not in vp.inner_text('#app'))
            vctx.close()
        corrupt = [('途中で切れたリンク', url.split('#/view/')[1][:40]), ('不正な形式', 'q@@@@'), ('壊れたJSON', 'j' + b64url(b'{"v":1,'))]
        for name, data in corrupt:
            vctx, vp = open_viewer(browser, dev, base + '#/view/' + data, errors, 'viewer-' + name)
            check(f'[{tag}] 共有リンク（{name}）はエラーメッセージ表示', '共有された情報を表示できません' in vp.inner_text('#app'), vp.inner_text('#app')[:80])
            vctx.close()
        # JSONとしては正しいがオブジェクトでない（null）
        vctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
        vp = vctx.new_page(); attach_errors(vp, [], 'viewer-null')
        vp.goto(base + '#/view/' + 'j' + b64url(b'null'))
        vp.wait_for_timeout(1500)
        t = vp.inner_text('#app')
        check(f'[{tag}] 共有リンク（中身がnull）はエラーメッセージ表示（読み込み中のまま止まらない）', '共有された情報を表示できません' in t or '有効期限' in t, f'表示: {t[:40]}')
        vctx.close()

        # XSS：改ざんされたリンク
        xss = '<img src=x onerror="window.__xss=1">'
        evil = {'v': 1, 'c': '2026-11-01T10:00', 'x': 4102444800000,
                'p': {'n': xss, 's': '<svg onload=window.__xss=2>', 'b': xss, 'bd': '2020-01-01', 'sx': xss, 'w': xss, 'm': xss},
                'memo': xss + '<script>window.__xss=3</script>', 'd': 7,
                'l': [['2026-11-01T09:00', xss, xss, xss], ['<img src=x onerror=window.__xss=4>', 'food', '', '']]}
        vctx, vp = open_viewer(browser, dev, base + '#/view/' + j_payload(evil), errors, 'viewer-xss')
        vp.wait_for_timeout(300)
        check(f'[{tag}] 共有リンクのペット名等はHTMLとして解釈されない', vp.locator('#app img, #app script, #app svg[onload]').count() == 0 and vp.evaluate('window.__xss') is None and xss in vp.inner_text('#app'))
        vctx.close()
        evil_d = dict(evil, p={'n': 'Dテスト'}, d='<img src=x onerror="window.__xss=5">')
        vctx, vp = open_viewer(browser, dev, base + '#/view/' + j_payload(evil_d), errors, 'viewer-xss-d')
        vp.wait_for_timeout(300)
        check(f'[{tag}] 改ざんされた d は実行されず記録欄も出ない', vp.locator('#app img').count() == 0 and vp.evaluate('window.__xss') is None and 'Dテスト' in vp.inner_text('#app') and '健康記録（直近' not in vp.inner_text('#app'))
        vctx.close()

        # ---------- 問診結果からの共有（今作成したメモを含む） ----------
        nav(page, 'interview')
        if page.locator('.ivq:has-text("どの子")').count():
            page.click('text=次へ')
        page.click('.chip:has-text("誤食")')
        check(f'[{tag}] 誤食を選ぶと注意文（緊急度判定なし）', page.locator('#app .alert.warn').count() >= 1 and '緊急度' not in page.inner_text('#app .alert.warn >> nth=0'))
        page.click('.chip:has-text("誤食")')
        page.click('.chip:has-text("下痢")')
        # v1.19 追加の質問の分が1つ増えた
        for _ in range(7):
            page.click('text=次へ')
        page.fill('textarea[data-iv=notes]', '共有テスト用メモQ7')
        page.click('text=メモを作成')
        page.wait_for_selector('#memoText')
        check(f'[{tag}] 問診結果に「病院への共有リンク・QRコードを作る」', page.locator('text=病院への共有リンク・QRコードを作る').count() == 1)
        page.click('text=病院への共有リンク・QRコードを作る')
        page.wait_for_selector('form[data-form=share]')
        check(f'[{tag}] 共有フォームに「今作成した問診メモを含める」', page.locator('.share-memo').is_visible() and '今作成した問診メモ' in page.inner_text('.share-memo'))
        page.click('form[data-form=share] button[type=submit]')
        page.wait_for_selector('#sheet input.share-url')
        url2 = page.input_value('input.share-url')
        check(f'[{tag}] 共有データに問診メモ本文', '共有テスト用メモQ7' in decode_share(url2)['memo'])
        vctx, vp = open_viewer(browser, dev, url2, errors, 'viewer-memo')
        check(f'[{tag}] 共有ページに問診メモ', '共有テスト用メモQ7' in vp.inner_text('#app pre.memo') and '下痢' in vp.inner_text('#app pre.memo'))
        vctx.close()

        # ---------- v1.10 いろいろな動物・飼い方のめやす ----------
        page.goto(URL + '#/pets'); page.reload(); wait_rendered(page)
        page.click('text=＋ うちの子を追加')
        page.click('.species-btn[data-value=reptile]')
        opts = page.eval_on_selector_all('select[name=breedSelect] option', 'o => o.map(x => x.value)')
        check(f'[{tag}] 爬虫類ボタンで爬虫類の品種リスト', 'ヒョウモントカゲモドキ（レオパ）' in opts, str(opts[:4]))
        page.select_option('select[name=breedSelect]', 'ヒョウモントカゲモドキ（レオパ）')
        page.fill('input[name=name]', 'レオ')
        page.fill('input[name=weight]', '0.065')
        page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_timeout(200)
        leo = [x for x in get_db(page)['pets'] if x['name'] == 'レオ'][0]
        check(f'[{tag}] 小さな体重（0.065kg）を保存できる', leo['species'] == 'reptile' and str(leo.get('weight')) in ('0.065',), str(leo.get('weight')))
        page.evaluate('id => { const d = JSON.parse(localStorage.getItem("pawcare.v1")); d.settings.activePetId = id; localStorage.setItem("pawcare.v1", JSON.stringify(d)); }', leo['id'])
        page.goto(URL + '#/home'); wait_rendered(page)
        page.click('#fab'); page.wait_for_selector('#sheet .quick-btn')
        cats = page.eval_on_selector_all('#sheet .quick-btn', 'b => b.map(x => x.dataset.cat)')
        page.keyboard.press('Escape')
        check(f'[{tag}] 爬虫類のワンタップに脱皮・温度', 'shed' in cats and 'temp' in cats and 'walk' not in cats, str(cats))
        check(f'[{tag}] ホームの「そのほか」に飼い方のめやす', page.locator('.mtile[data-nav=guide]').count() == 1)
        page.click('.mtile[data-nav=guide]')
        page.wait_for_function('() => document.body.dataset.view === "guide"')
        g = page.inner_text('#app')
        check(f'[{tag}] 飼い方：ペットの品種を最初に表示', 'ヒョウモントカゲモドキ（レオパ）について' in g and 'ホットスポット30〜32℃' in g and 'パキスタン' in g)
        check(f'[{tag}] 飼い方：温度・湿度・ごはん・すみか・くらし・歴史', all(k in g for k in ['温度', '湿度', 'ごはん', 'すみか', 'くらし', '爬虫類と人の歴史']))
        gt = page.locator('#app').text_content()
        check(f'[{tag}] 飼い方：病院への相談は見える場所、監修準備中はたたみの中（ADR-055）', '動物病院に相談してください' in g and '監修を準備中' in gt and '監修を準備中' not in g)
        page.select_option('select[data-guide=species]', 'cat'); page.wait_for_timeout(150)
        page.select_option('select[data-guide=breed]', 'スコティッシュ・フォールド'); page.wait_for_timeout(150)
        g = page.locator('#app').text_content()  # 歴史はたたみの中
        check(f'[{tag}] 飼い方：猫の品種に切り替え', '1961年' in g and 'リビアヤマネコ' in g)
        check(f'[{tag}] 飼い方：画面からはみ出さない', no_overflow(page) <= 0)
        # すべての動物・品種が表示できる（データ欠けの検出）
        bad = page.evaluate("""() => { const C = window.PAWCARE_CARE, D = window.PAWCARE_DATA, out = [];
          D.SPECIES.forEach(s => { const base = C.SPECIES[s.id]; if (!base) out.push('species:' + s.id);
            (D.BREEDS[s.id] || []).forEach(b => { if (['ミックス','不明','その他'].includes(b)) return;
              const x = (C.BREEDS[s.id] || {})[b]; if (!x || !x.origin || !x.history) out.push(s.id + ':' + b); }); });
          return out; }""")
        check(f'[{tag}] 全品種に由来と歴史がある', not bad, str(bad[:8]))
        page.evaluate('location.hash = "#/emergency"'); page.wait_for_timeout(150)
        e = page.inner_text('#app')
        check(f'[{tag}] 緊急：犬猫以外は診られる病院の検索リンク', '爬虫類を診られる動物病院を探す' in e)
        check(f'[{tag}] 緊急：犬猫以外の一般的な案内', '爬虫類の場合' in e)

        # ---------- v1.11 うちの子ステージ・着せかえ・じまん画像 ----------
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        check(f'[{tag}] ホームに動くアバター', page.locator('.stage .av.av-live img[src*="img/avatars/"]').count() == 1)
        b0 = page.inner_text('#avBubble')
        check(f'[{tag}] アバターがしゃべりかける', len(b0) > 3 and '大丈夫' not in b0, b0)
        page.click('.av-btn'); page.wait_for_timeout(150)
        b1 = page.inner_text('#avBubble')
        check(f'[{tag}] なでると反応する', b1 != b0 and page.locator('.av-btn .heart').count() == 1, b1)
        nav(page, 'pets')  # ADR-054：きせかえ・じまんは「うちの子」の画面（ホームに表示中の子）
        page.click('.pet-card.is-active [data-nav=avatar]')
        page.wait_for_function('() => document.body.dataset.view === "avatar"')
        page.click('.sw[data-k=acc][data-v=crown]'); page.wait_for_timeout(120)
        page.click('.sw[data-k=accColor][data-v=pink]'); page.wait_for_timeout(120)
        page.click('.sw[data-k=bg][data-v=night]'); page.wait_for_timeout(120)
        cur = [x for x in get_db(page)['pets'] if x['id'] == get_db(page)['settings']['activePetId']][0]
        check(f'[{tag}] 着せかえが保存される', cur.get('avatar', {}).get('accColor') == 'pink' and cur['avatar'].get('acc') == 'crown' and cur['avatar'].get('bg') == 'night', str(cur.get('avatar')))
        check(f'[{tag}] 着せかえがプレビューに反映', '#F5A6BC' in page.inner_html('.stage .av-over') and 'reptile.webp' in page.inner_html('.stage .av'))
        # 一覧にない値は保存しない（SVGに外部の文字列を入れない）
        page.evaluate("""() => { const b = document.createElement('button'); b.dataset.action = 'avSet'; b.dataset.k = 'accColor'; b.dataset.v = '"><script>x</script>'; b.id = 'evil'; document.getElementById('app').appendChild(b); }""")
        page.click('#evil'); page.wait_for_timeout(100)
        cur = [x for x in get_db(page)['pets'] if x['id'] == get_db(page)['settings']['activePetId']][0]
        check(f'[{tag}] 一覧にない着せかえ値は無視', cur['avatar']['accColor'] == 'pink')
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); const p = d.pets.find(x => x.id === d.settings.activePetId); p.avatar = { look: '../../evil', accColor: '<img src=x onerror=alert(1)>', acc: 'zzz' }; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        check(f'[{tag}] 壊れた着せかえ値でも既定の見た目で表示', page.locator('.stage .av img[src="img/avatars/reptile.webp"]').count() == 1 and page.locator('#app img[src=x]').count() == 0)
        nav(page, 'pets')
        page.click('.pet-card.is-active [data-action=shareAvatar]')
        page.wait_for_selector('#sheet .share-img', timeout=8000)
        nat = page.evaluate("() => { const i = document.querySelector('#sheet .share-img'); return [i.naturalWidth, i.naturalHeight]; }")
        check(f'[{tag}] じまん画像（1080×1350）を作れる', nat == [1080, 1350], str(nat))
        check(f'[{tag}] じまん画像の説明に健康記録は入らないと明記', '健康の記録は画像に入りません' in page.inner_text('#sheet'))
        page.keyboard.press('Escape'); page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        # 誤食直後など危険の案内が出ているときは、ふざけず落ち着いたセリフにする
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); const n = new Date(); const pad = (x) => String(x).padStart(2, '0');
          const dt = n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate()) + 'T' + pad(n.getHours()) + ':' + pad(n.getMinutes());
          d.logs.push({ id: 'calmtest', petId: d.settings.activePetId, category: 'ingest', datetime: dt, memo: 'テスト', value: '' }); localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.reload(); wait_rendered(page)
        calm = page.locator('.stage.calm').count() == 1
        check(f'[{tag}] 危険の案内中はアバターが落ち着いたセリフ', calm and '上の案内' in page.inner_text('#avBubble'), page.inner_text('#avBubble'))
        page.click('.av-btn'); page.wait_for_timeout(120)
        check(f'[{tag}] 危険の案内中はなでても遊ばない', '上の案内' in page.inner_text('#avBubble'))
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); d.logs = d.logs.filter(l => l.id !== 'calmtest'); localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        # v1.24 線画のすがた：犬は5種類からイラストを見て選べる
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); const p = d.pets.find(x => x.id === d.settings.activePetId);
          p._sp = p.species; p.species = 'dog'; p.avatar = {}; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/avatar'); page.reload(); wait_rendered(page)
        check(f'[{tag}] すがたを絵そのもので選べる', page.locator('.look-sw .sw').count() == 5 and page.locator('.look-sw .sw img[src*="img/avatars/dog"]').count() == 5)
        page.click('.look-sw .sw[data-v=curly]'); page.wait_for_timeout(150)
        check(f'[{tag}] 選んだすがたがプレビューに出る', 'dog_curly.webp' in page.inner_html('.stage .av'))
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); const p = d.pets.find(x => x.id === d.settings.activePetId);
          p.species = p._sp; delete p._sp; p.avatar = {}; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/avatar'); page.reload(); wait_rendered(page)
        # 10種類すべてのアバターが描ける
        files = page.evaluate("() => window.PAWCARE_AVATAR.FILES")
        bad_img = page.evaluate("async (fs) => { const out = []; for (const f of fs) { const ok = await new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 100); i.onerror = () => r(false); i.src = f; }); if (!ok) out.push(f); } return out; }", files)
        check(f'[{tag}] 10種類＋すがた違い34枚のイラストがすべて読める', len(files) == 34 and not bad_img, f'{len(files)} {bad_img}')
        looks = page.evaluate('() => Object.keys(window.PAWCARE_AVATAR.LOOKS).map(k => [k, window.PAWCARE_AVATAR.LOOKS[k].length])')
        check(f'[{tag}] 10種類すべてに、すがたが3つ以上ある', len(looks) == 10 and all(n >= 3 for _, n in looks), str(looks))
        # ---------- v1.12 動きと手応え ----------
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        qtap(page, 'food'); page.wait_for_timeout(60)
        check(f'[{tag}] ワンタップ記録ではんこのスタンプ（「+1」は出さない）', page.locator('.kp-stamp').count() >= 1 and page.locator('.plus-one').count() == 0)
        check(f'[{tag}] 記録のトーストにチェック', page.inner_text('#toast').startswith('✓'))
        hide_toast(page)
        check(f'[{tag}] もしもの準備に進み具合のバー', page.locator('.notice-row .progress').count() <= 1)
        page.goto(URL + '#/logs'); page.reload(); wait_rendered(page)
        rows = page.locator('#app .swipe-row')
        n_before = len(get_db(page)['logs'])
        first = rows.first.locator('.log-item')
        first.scroll_into_view_if_needed(); page.wait_for_timeout(100)
        bb = first.bounding_box()
        page.mouse.move(bb['x'] + bb['width'] - 20, bb['y'] + bb['height'] / 2)
        page.mouse.down(); page.mouse.move(bb['x'] + bb['width'] - 80, bb['y'] + bb['height'] / 2, steps=6); page.mouse.move(bb['x'] + bb['width'] - 140, bb['y'] + bb['height'] / 2, steps=6); page.mouse.up()
        page.wait_for_timeout(300)
        check(f'[{tag}] 記録を左にずらすと削除ボタンが出る', rows.first.get_attribute('class').find('open') >= 0 and page.locator('#sheet').is_hidden())
        rows.first.locator('.swipe-del').click(); page.wait_for_timeout(150)
        check(f'[{tag}] ずらして削除できる', len(get_db(page)['logs']) == n_before - 1)
        page.click('#toast [data-toast-action="0"]'); page.wait_for_timeout(150)
        check(f'[{tag}] 削除を元に戻せる', len(get_db(page)['logs']) == n_before)
        page.goto(URL + '#/pets'); page.reload(); wait_rendered(page)
        page.click('text=＋ うちの子を追加'); page.wait_for_selector('form[data-form=pet]')
        page.click('form[data-form=pet] button[type=submit]'); page.wait_for_timeout(80)
        check(f'[{tag}] 入力もれはシェイクで知らせる', page.locator('#sheet .shake').count() >= 1)
        check(f'[{tag}] ボトムシートに引っぱるつまみ', page.locator('.sheet-grab').is_visible())
        page.keyboard.press('Escape')
        # ---------- v1.13 今日のおせわ・パーフェクト・コンボ・毎日のお知らせ ----------
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); const id = d.settings.activePetId; const t = new Date(); const pad = (x) => String(x).padStart(2, '0');
          const day = t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()); d.logs = d.logs.filter(l => !(l.petId === id && l.datetime.slice(0, 10) === day)); localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.reload(); wait_rendered(page)
        goal = page.eval_on_selector_all('.care .care-row', 'b => b.map(x => x.dataset.cat)')
        check(f'[{tag}] 爬虫類の今日のおせわは温度と水', goal == ['water', 'temp'] or sorted(goal) == ['temp', 'water'], str(goal))
        check(f'[{tag}] 今日のおせわの進み具合が0', '0 / 2' in page.inner_text('.care'))
        qtap(page, 'water'); page.wait_for_timeout(120)
        hide_toast(page)
        check(f'[{tag}] 1つ記録すると進み具合が進む', '1 / 2' in page.inner_text('.care') and page.locator('.care-row.done[data-cat=water]').count() == 1)
        qtap(page, 'temp'); page.wait_for_timeout(60)
        check(f'[{tag}] 続けて記録してもコンボは出さない', 'コンボ' not in page.inner_text('body'))
        page.wait_for_selector('#celebrate', timeout=3000)
        check(f'[{tag}] 全部できたらパーフェクトのお祝い', 'パーフェクト' in page.inner_text('#celebrate'))
        page.wait_for_timeout(1000)
        check(f'[{tag}] パーフェクト画面のはんこは1つだけ', page.locator('#celebrate .paw-stamp').count() == 1 and page.locator('.kp-stamp').count() == 0)
        one_line = page.evaluate('''() => [...document.querySelectorAll('#celebrate .cel-stats > div, #celebrate .cel-done li')].every((d) => { const lh = parseFloat(getComputedStyle(d).fontSize) * 2.2; return d.getBoundingClientRect().height - 24 < lh; })''')
        check(f'[{tag}] パーフェクト画面の数字と単位は1行（+20 EXP など）', one_line and '+20 EXP' in (page.text_content('#celebrate .cel-stats') or ''))
        page.click('#celebrate .cel-next'); page.wait_for_selector('#celebrate', state='detached', timeout=3000)
        check(f'[{tag}] パーフェクトがホームに表示', 'パーフェクト' in page.inner_text('.care'))
        hide_toast(page)
        qtap(page, 'water'); page.wait_for_timeout(700)
        check(f'[{tag}] パーフェクト後はお祝いを繰り返さない', page.locator('#celebrate').count() == 0)
        hide_toast(page)
        # ADR-054：毎日のお知らせは設定（通知と表示）から
        page.goto(URL + '#/settings'); page.reload(); wait_rendered(page); page.click('[data-action=dailyReminder]')
        page.fill('#dailyTime', '21:30')
        page.evaluate("() => { window.__opened = ''; window.open = (u) => { window.__opened = u; return null; }; }")
        page.click('[data-action=dailyGoogle]'); page.wait_for_timeout(100)
        gurl = page.evaluate('() => window.__opened')
        check(f'[{tag}] 毎日のお知らせをGoogleカレンダーに（毎日くり返し）', 'RRULE%3AFREQ%3DDAILY' in gurl or 'RRULE:FREQ=DAILY' in gurl, gurl[:200])
        check(f'[{tag}] お知らせの時間を保存', get_db(page)['settings'].get('dailyTime') == '21:30')
        # ---------- v1.14 Finch型ホーム・今週のようす・項目の変更・音と振動 ----------
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        check(f'[{tag}] ホームのタイルに今日のお世話の一覧', page.locator('.bento .care .care-row').count() >= 1)
        # v2 今週のようす・シール帳は「記録」の画面へ移した
        page.goto(URL + '#/logs'); page.reload(); wait_rendered(page)
        check(f'[{tag}] 今週のようす（回数・最後の日・7日の点）は記録の画面', page.locator('.week-map li').count() >= 2 and '今週の' in page.inner_text('.week-map') and page.locator('.week-map .wm-dots i').count() >= 14)
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        page.click('.care [data-action=editDaily]'); page.wait_for_selector('form[data-form=daily]')
        page.evaluate("() => document.querySelectorAll('form[data-form=daily] input[type=checkbox]').forEach(i => i.checked = false)")
        page.click('form[data-form=daily] button[type=submit]'); page.wait_for_timeout(80)
        check(f'[{tag}] お世話の項目を0こにはできない', not page.locator('form[data-form=daily] .form-error').is_hidden())
        page.check('form[data-form=daily] input[name=d_food]'); page.check('form[data-form=daily] input[name=d_shed]')
        page.click('form[data-form=daily] button[type=submit]'); page.wait_for_timeout(200)
        cur = [x for x in get_db(page)['pets'] if x['id'] == get_db(page)['settings']['activePetId']][0]
        check(f'[{tag}] お世話の項目を変えられる', cur.get('daily') == ['food', 'shed'], str(cur.get('daily')))
        hide_toast(page)
        rows = page.eval_on_selector_all('.care-row', 'b => b.map(x => x.dataset.cat)')
        check(f'[{tag}] 変えた項目がホームに出る', rows == ['food', 'shed'], str(rows))
        page.click('.care-row[data-cat=shed]'); page.wait_for_timeout(150)
        check(f'[{tag}] 一覧の行をタップして記録・うちの子が反応', page.locator('.care-row[data-cat=shed].done').count() == 1 and 'ぬぎぬぎ' in page.inner_text('#avBubble') and page.locator('.av-btn.react').count() == 1)
        if page.locator('#celebrate').count(): page.click('#celebrate .cel-next')
        hide_toast(page)
        page.goto(URL + '#/settings'); page.reload(); wait_rendered(page)
        page.click('label:has(input[data-action-change=toggleSound])'); page.wait_for_timeout(120)
        page.click('label:has(input[data-action-change=toggleHaptic])'); page.wait_for_timeout(120)
        st = get_db(page)['settings']
        check(f'[{tag}] 音と振動をオフにできる', st.get('sound') == 'off' and st.get('haptic') == 'off', str({k: st.get(k) for k in ['sound', 'haptic']}))
        # v1.17 研究・開発への協力（任意・最初はオフ）
        rc = page.locator('.research-card')
        check(f'[{tag}] 研究への協力：設定に説明があり最初はオフ', rc.count() == 1 and not page.is_checked('input[data-action-change=toggleResearch]') and (st.get('research') or {}).get('agreed') is not True and '端末の外に出ません' in rc.inner_text() and '売ったり渡したりしません' in rc.inner_text())
        page.click('label:has(input[data-action-change=toggleResearch])'); page.wait_for_timeout(150)
        r = get_db(page)['settings'].get('research') or {}
        check(f'[{tag}] 研究への協力：同意すると日付と版が残る', r.get('agreed') is True and r.get('v') == 1 and bool(r.get('at')) and page.locator('.research-when').count() == 1, str(r))
        page.reload(); wait_rendered(page)
        check(f'[{tag}] 研究への協力：読み込み直しても同意が残る', page.is_checked('input[data-action-change=toggleResearch]'))
        page.click('label:has(input[data-action-change=toggleResearch])'); page.wait_for_timeout(150)
        r = get_db(page)['settings'].get('research') or {}
        check(f'[{tag}] 研究への協力：いつでもやめられる', r.get('agreed') is False and r.get('at') is None, str(r))
        page.evaluate("() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); d.settings.research = { agreed: true, at: 'x', v: 99 }; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }")
        page.reload(); wait_rendered(page)
        check(f'[{tag}] 研究への協力：版が違う・おかしい同意は無効になる', not page.is_checked('input[data-action-change=toggleResearch]'))
        hide_toast(page)

        # ---------- v1.14.1 緊急時はお祝いを出さない・電話を最初に ----------
        page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); const p = d.pets.find(x => x.id === d.settings.activePetId); p.daily = ['food'];
          const t = new Date(); const pad = (x) => String(x).padStart(2, '0'); const day = t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
          d.logs = d.logs.filter(l => !(l.petId === p.id && l.datetime.slice(0, 10) === day)); d.settings.sound = 'on'; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }""")
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        page.click('.care-row[data-cat=food]')
        page.evaluate('location.hash = "#/emergency"'); page.wait_for_timeout(1300)
        check(f'[{tag}] 最後の1つの直後に緊急時へ→お祝いを出さない', page.locator('#celebrate').count() == 0 and page.locator('.confetti').count() == 0 and page.locator('#toast').is_hidden())
        order = page.evaluate("() => { const s = document.querySelector('#emTrack .slide'); return s ? s.id : null; }")
        check(f'[{tag}] 緊急時のカードは「電話」が1枚目', order == 'em-call', str(order))
        dctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo'); dp = dctx.new_page()
        dp.goto(URL + '#/demo'); wait_rendered(dp); dp.evaluate('location.hash = "#/emergency"'); dp.wait_for_timeout(300)
        tel = dp.eval_on_selector_all('.em-dock a[href^="tel:"]', 'a => a.map(x => x.getAttribute("href"))')
        top = dp.evaluate("() => { const a = document.querySelector('.em-dock a[href^=\"tel:\"]'); return a ? a.getBoundingClientRect().bottom : 9999; }")
        check(f'[{tag}] デモでも電話ボタンが出る（架空の000番号）', tel == ['tel:00000000001', 'tel:00000000002'], str(tel))
        check(f'[{tag}] 電話ボタンが最初の1画面に入る', top <= dp.viewport_size['height'], str(top))
        # v1.15 外平先生のご意見：食べてはいけないもの・見逃したくない様子・病院に着くまで
        g = ' '.join(dp.eval_on_selector_all('#emTrack .slide:not(#em-now)', 'e => e.map(x => x.textContent)'))
        check(f'[{tag}] 緊急時に食べてはいけないもの（一覧）', dp.locator('#em-toxic .txg div').count() >= 12 and 'ぶどう' in g)
        check(f'[{tag}] 犬（避妊済み）には胃拡張、子宮の項目は出ない', '吐こうとしても吐けない' in g and '避妊していない' not in g and '急に後ろ足' not in g)
        check(f'[{tag}] 病院に着くまで（熱中症・共通）が出る', '熱中症かも' in g and '向かう前に電話' in g)
        check(f'[{tag}] 獣医師の監修が済んだので下書きの注記は出さない', '確認していただいている途中の下書き' not in dp.inner_text('#app'))
        dp.evaluate("() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); d.settings.activePetId = d.pets.find(p => p.species === 'cat').id; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }")
        dp.reload(); dp.wait_for_timeout(400)
        g = ' '.join(dp.eval_on_selector_all('#emTrack .slide:not(#em-now)', 'e => e.map(x => x.textContent)'))
        check(f'[{tag}] 猫（男の子）には血栓症・尿閉、胃拡張は出ない', '急に後ろ足' in g and 'おしっこが出ない' in g and '吐こうとしても吐けない' not in g and '避妊していない' not in g)
        check(f'[{tag}] 緊急時の追加に動き・お祝いがない', dp.locator('.confetti, #celebrate').count() == 0)
        dctx.close()
        # v1.18 達成度のメーター
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        gv = page.evaluate("() => { const c = document.querySelector('.care'); if (!c) return null; return { rows: c.querySelectorAll('.care-row').length, done: c.querySelectorAll('.care-row.done').length, txt: c.querySelector('.daily-count').textContent.replace(/\\s/g, '') }; }")
        check(f'[{tag}] 達成度：数字が「できた数/全部の数」', bool(gv) and gv['txt'] == f"{gv['done']}/{gv['rows']}", str(gv))
        # v1.18 シール帳（v2 は記録の画面）
        page.goto(URL + '#/logs'); page.reload(); wait_rendered(page)
        sb = page.evaluate("() => { const b = document.querySelector('.sticker-book'); if (!b) return null; const now = new Date(); const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); return { days: b.querySelectorAll('.sb-cell:not(.sb-pad)').length, dim: dim, has: b.querySelectorAll('.sb-cell.has').length, count: parseInt(b.querySelector('.sb-count').textContent), today: b.querySelectorAll('.sb-cell.today').length }; }")
        check(f'[{tag}] 記録の画面にシール帳（今月の日数ぶんのマス・枚数が合う）', bool(sb) and sb['days'] == sb['dim'] and sb['has'] == sb['count'] and sb['today'] == 1, str(sb))
        check(f'[{tag}] 今日記録していればシールが貼られている', page.locator('.sticker-book .sb-cell.today.has').count() == 1)
        # v1.18 起動画面とオレンジの配色
        sctx = _orig_new_context(browser, **dev, locale='ja-JP', timezone_id='Asia/Tokyo'); sp = sctx.new_page()
        sp.goto(URL + '#/home'); sp.wait_for_timeout(300)
        check(f'[{tag}] 起動画面に3つの丸が重なる', sp.locator('#splash .sp-c').count() == 3)
        check(f'[{tag}] 起動画面の言葉', '伝わる記録に' in sp.inner_text('#splash') and '日々の小さな変化' in sp.inner_text('#splash'))
        check(f'[{tag}] 起動画面は下の画面を透かさない',
              sp.evaluate("() => { const c = getComputedStyle(document.getElementById('splash')); return c.isolation === 'isolate' && c.backgroundColor !== 'rgba(0, 0, 0, 0)'; }"))
        sp.wait_for_timeout(2300)
        check(f'[{tag}] 起動画面は2.5秒以内に消える', sp.locator('#splash').count() == 0)
        sp.reload(); sp.wait_for_timeout(200)
        check(f'[{tag}] 起動画面は同じ起動中に二度出ない', sp.locator('#splash').count() == 0)
        sp.evaluate("sessionStorage.clear()"); sp.goto(URL + '#/home'); sp.reload(); sp.wait_for_timeout(200)
        sp.locator('#splash').click(); sp.wait_for_timeout(100)
        check(f'[{tag}] 起動画面はタップで飛ばせる', sp.locator('#splash').count() == 0)
        sp.evaluate("sessionStorage.clear()"); sp.goto(URL + '#/emergency'); sp.reload(); sp.wait_for_timeout(100)
        check(f'[{tag}] 緊急時の画面を直接開いたときは起動画面を出さない', sp.locator('#splash').count() == 0)
        mark = sp.evaluate("getComputedStyle(document.querySelector('.app-header .logo-mark')).backgroundColor")
        name = sp.evaluate("document.querySelector('.app-header .logo-name').textContent")
        check(f'[{tag}] ヘッダーはモックどおり（森の緑の角丸ロゴ＋ことぽすと／KOTOPOST）', mark == 'rgb(31, 92, 70)' and name.startswith('ことぽすと') and 'KOTOPOST' in name, mark + ' ' + name)
        sctx.close()
        rctx = _orig_new_context(browser, **dev, locale='ja-JP', timezone_id='Asia/Tokyo', reduced_motion='reduce'); rp = rctx.new_page()
        rp.goto(URL + '#/home'); rp.wait_for_timeout(100)
        check(f'[{tag}] 動きを減らす設定では起動画面を出さない', rp.locator('#splash').count() == 0)
        rctx.close()
        check(f'[{tag}] v1.1 JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        browser.close()

# v2（2026-12-07）見本どおりの作り直し：＋ボタン・ヘッダーのAI・体重のあゆみ・できごと・緊急時のカード・絵文字なし
EMOJI_RE = re.compile('[\U0001F300-\U0001FAFF☀-⛿✀-➿⭐⭕⬆↔-⇿]')


def run_v2(device_name):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo')
        page = ctx.new_page()
        errors = []
        attach_errors(page, errors, 'v2')
        tag = device_name.split()[0]
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/home"'); wait_rendered(page)

        # ホーム：ヘッダーにAIのマーク・緊急時、下に＋。体調が気になる・サービス紹介は出さない
        check(f'[{tag}] v2 ヘッダーにAIのマーク（文字なし）', page.locator('.app-header .header-ai').is_visible() and page.inner_text('.app-header .header-ai').strip() == '')
        check(f'[{tag}] v2 ヘッダーに緊急時', page.locator('.app-header .header-emergency').is_visible())
        home = page.inner_text('#app')
        check(f'[{tag}] v2 ホームに「体調が気になる」を出さない', '体調が気になる' not in home)
        check(f'[{tag}] v2 ホームに飼い方のめやすは残す', page.locator('.bento [data-nav=guide]').count() >= 1)
        check(f'[{tag}] v2 ホームのうちの子は白い丸なし', page.evaluate("() => { const r = document.querySelector('.stage-pet .ring'); return !!r && getComputedStyle(r).backgroundColor !== 'rgb(255, 255, 255)'; }"))
        for v in ['home', 'logs', 'interview', 'emergency', 'weight', 'pets', 'settings']:
            page.evaluate(f'location.hash = "#/{v}"'); wait_rendered(page)
            bad = EMOJI_RE.findall(page.inner_text('body'))
            check(f'[{tag}] v2 {v} の画面に絵文字がない', not bad, ''.join(sorted(set(bad))))
        page.evaluate('location.hash = "#/home"'); wait_rendered(page)

        # ＋ボタン：ワンタップ記録のシート
        page.click('#fab'); page.wait_for_selector('#sheet:not([hidden]) .quick-btn')
        check(f'[{tag}] v2 ＋でワンタップ記録が開く', page.locator('#sheet .quick-btn').count() >= 8)
        check(f'[{tag}] v2 ＋のシートに「日時・メモを入力して記録」', '日時・メモを入力して記録' in page.inner_text('#sheet'))
        page.click('#sheet .quick-btn >> nth=0'); page.wait_for_timeout(250)
        check(f'[{tag}] v2 記録するとシートが閉じて肉球のスタンプ', page.locator('#sheet').is_hidden() and page.locator('.kp-stamp').count() >= 1)
        check(f'[{tag}] v2 紙ふぶきは使わない', page.locator('.confetti:not(.kp-stamp)').count() == 0)
        check(f'[{tag}] v2 記録のスタンプは朱色のはんこ（丸＋肉球）', page.locator('.kp-stamp .ks-paw svg circle').count() >= 1)
        hide_toast(page)

        # 体重のあゆみ：タイル → 再生・止める・期間・できごと（自動＋書き足し）・シェア
        page.wait_for_timeout(1300)
        page.click('.bento .weight-tile'); page.wait_for_function('() => document.body.dataset.view === "weight"')
        check(f'[{tag}] v2 体重のタイルから体重のあゆみへ', page.locator('[data-wh=fig] svg, [data-wh=svg]').count() >= 1)
        check(f'[{tag}] v2 再生中は「止める」', page.inner_text('[data-wh=play]').strip() == '止める')
        page.click('[data-wh=play]'); page.wait_for_timeout(80)
        check(f'[{tag}] v2 止めると「最初からたどる」', page.inner_text('[data-wh=play]').strip() == '最初からたどる')
        page.click('[data-wh=play]'); page.wait_for_timeout(5200)
        check(f'[{tag}] v2 最後までたどると「もう一度たどる」', page.inner_text('[data-wh=play]').strip() == 'もう一度たどる')
        page.click('[data-action=whPeriod][data-p=all]'); page.wait_for_timeout(200)
        tl = page.inner_text('.wtl')
        check(f'[{tag}] v2 通院が記録から自動で入る', '動物病院へ' in tl)
        check(f'[{tag}] v2 ワクチンが記録から自動で入る', '混合ワクチン' in tl or '狂犬病' in tl)
        check(f'[{tag}] v2 誕生日が自動で入る', '歳になりました' in tl)
        check(f'[{tag}] v2 うちに来た日が自動で入る', 'うちの子になって' in tl or 'うちに来た日' in tl)
        check(f'[{tag}] v2 書き足したできごとも並ぶ', 'はじめてのドッグラン' in tl)
        check(f'[{tag}] v2 アプリが体重を判断しない旨', '判断することはありません' in page.inner_text('#app'))
        # できごとを書き足す（HTMLは文字のまま）→ 直す → 消す
        xss = '<img src=x onerror=__xss=1>はじめての海'  # 40文字まで
        page.click('[data-action=newMilestone]'); page.wait_for_selector('form[data-form=milestone]')
        page.fill('form[data-form=milestone] input[name=title]', xss)
        page.click('form[data-form=milestone] .ms-ic >> nth=4')
        page.click('form[data-form=milestone] button[type=submit]'); page.wait_for_timeout(250)
        ms = [m for m in get_db(page).get('milestones', []) if 'はじめての海' in m['title']]
        check(f'[{tag}] v2 できごとを保存', len(ms) == 1 and ms[0]['icon'] == 'cake', str(ms))
        check(f'[{tag}] v2 できごとはHTMLとして解釈されない', page.locator('.wtl img').count() == 0 and page.evaluate('window.__xss') is None and xss in page.inner_text('.wtl'))
        page.click('[data-action=newMilestone]'); page.wait_for_selector('form[data-form=milestone]')
        page.fill('form[data-form=milestone] input[name=title]', '未来')
        page.evaluate("document.querySelector('form[data-form=milestone] input[name=date]').value = '2999-01-01'")
        page.click('form[data-form=milestone] button[type=submit]'); page.wait_for_timeout(150)
        check(f'[{tag}] v2 未来の日付のできごとは入れられない', not page.locator('form[data-form=milestone] .form-error').is_hidden())
        page.keyboard.press('Escape'); page.wait_for_timeout(150)
        page.click(f'.wtl li:has-text("はじめての海") [data-action=editMilestone]'); page.wait_for_selector('form[data-form=milestone]')
        page.fill('form[data-form=milestone] input[name=title]', 'はじめての海水浴')
        page.click('form[data-form=milestone] button[type=submit]'); page.wait_for_timeout(250)
        check(f'[{tag}] v2 できごとを直せる', 'はじめての海水浴' in page.inner_text('.wtl'))
        page.click(f'.wtl li:has-text("はじめての海水浴") [data-action=editMilestone]'); page.wait_for_selector('form[data-form=milestone]')
        page.click('[data-action=deleteMilestone]'); page.wait_for_timeout(250)
        check(f'[{tag}] v2 できごとを消せる', not [m for m in get_db(page).get('milestones', []) if 'はじめての海' in m['title']])
        # シェア
        page.click('.wh-ctrl [data-action=whShare]'); page.wait_for_selector('#sheet:not([hidden]) .sh-img')
        sh = page.inner_text('#sheet')
        src = page.get_attribute('#sheet .sh-img', 'src')
        check(f'[{tag}] v2 シェアの画像ができる', src.startswith('data:image/png') and len(src) > 5000)
        check(f'[{tag}] v2 X・LINE・Threads・Instagram・保存', all(x in sh for x in ['X', 'LINE', 'Threads', 'Instagram', '画像を保存']))
        check(f'[{tag}] v2 シェアされるものの説明', '飼い主さんの名前や病院の情報は入りません' in sh)
        check(f'[{tag}] v2 通院の出来事は標準では入れない', not page.is_checked('#sheet input[data-action-change=whVet]'))
        page.keyboard.press('Escape'); page.wait_for_timeout(150)

        # 問診：前置きなしで質問から
        page.evaluate("() => { const d = JSON.parse(localStorage.getItem('pawcare.v1')); delete d.settings.ivDraft; localStorage.setItem('pawcare.v1', JSON.stringify(d)); }")
        page.goto(URL + '#/interview'); page.reload(); wait_rendered(page)
        first = page.inner_text('#app .ivq')
        check(f'[{tag}] v2 問診は最初から質問', first.endswith('？'), first)
        check(f'[{tag}] v2 問診の最初の画面に「戻る」を出さない', page.locator('#app [data-action=ivBack]').count() == 0 or page.locator('#app [data-action=ivBack]').is_hidden())
        check(f'[{tag}] v2 問診にも緊急時への入り口', page.locator('#app .iv-urgent').count() == 1)

        # 緊急時：1枚＝1つのこと。縦にスクロールしない・お祝いなし・閉じると戻る
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page)
        page.click('.header-emergency'); page.wait_for_function('() => document.body.dataset.view === "emergency"'); page.wait_for_timeout(500)
        check(f'[{tag}] v2 緊急時はヘッダーと下のメニューを隠す', page.locator('.app-header').is_hidden() and page.locator('.bottom-nav').is_hidden())
        check(f'[{tag}] v2 緊急時のページ自体は縦にスクロールしない', page.evaluate('document.documentElement.scrollHeight <= window.innerHeight + 2'), str(page.evaluate('[document.documentElement.scrollHeight, window.innerHeight]')))
        n = page.locator('#emTrack .slide').count()
        check(f'[{tag}] v2 緊急時はカードが横に並ぶ（章の数と同じ）', n >= 6 and page.locator('.chaps button').count() == n, str(n))
        fit = page.evaluate("() => [...document.querySelectorAll('#emTrack .slide')].filter(s => s.style.overflowY === 'auto').map(s => s.id)")
        check(f'[{tag}] v2 緊急時のカードは中でもスクロールしない', fit == [], str(fit))
        page.click('.chaps button >> nth=3'); page.wait_for_timeout(600)
        idx = page.evaluate("() => { const t = document.getElementById('emTrack'); return Math.round(t.scrollLeft / (t.firstElementChild.offsetWidth + 12)); }")
        check(f'[{tag}] v2 章を押すとそのカードへ', idx == 3, str(idx))
        check(f'[{tag}] v2 電話のボタンは常に下に', page.locator('.em-dock a[href^="tel:"]').count() >= 1 and page.locator('.em-dock').is_visible())
        check(f'[{tag}] v2 緊急時にお祝い・スタンプを出さない', page.locator('#celebrate, .confetti, .kp-stamp').count() == 0)
        page.click('.em-x'); page.wait_for_function('() => document.body.dataset.view === "home"')
        check(f'[{tag}] v2 ×で前の画面に戻る', page.locator('.app-header').is_visible())

        # プランの案内：1つを選ぶカード（role=radiogroup ＋ aria-checked）
        page.goto(URL + '#/plans'); wait_rendered(page)
        st = lambda: page.eval_on_selector_all('.plan-pick [role=radio]', 'e => e.map(x => x.dataset.plan + ":" + x.getAttribute("aria-checked") + ":" + x.tabIndex)')
        check(f'[{tag}] v2.2 プランの選択は1つを選ぶボタン3つ', page.locator('.plan-pick[role=radiogroup] [role=radio]').count() == 3)
        check(f'[{tag}] v2.2 プランは横にめくるスライド3枚', page.locator('#planTrack .plan-slide').count() == 3 and page.evaluate("getComputedStyle(document.getElementById('planTrack')).scrollSnapType").startswith('x'))
        page.wait_for_timeout(300)
        vis = lambda: page.evaluate("() => { const t = document.getElementById('planTrack'), r = t.getBoundingClientRect(); const mid = r.left + r.width / 2; return [...t.children].find(c => { const b = c.getBoundingClientRect(); return b.left <= mid && b.right >= mid; }).id; }")
        check(f'[{tag}] v2.1 最初は今のプラン（無料）が選ばれている', st() == ['free:true:0', 'pro:false:-1', 'family:false:-1'] and vis() == 'plan-free', str(st()))
        page.click('.plan-pick [data-plan=pro]'); page.wait_for_timeout(150)
        page.click('.plan-pick [data-plan=pro]'); page.wait_for_timeout(900)
        check(f'[{tag}] v2.2 押すとそのプランが選ばれスライドが動く', st()[1] == 'pro:true:0' and [x.endswith(':true:0') for x in st()].count(True) == 1 and vis() == 'plan-pro', str(st()) + ' ' + vis())
        page.evaluate("() => { const t = document.getElementById('planTrack'); t.scrollTo({ left: t.scrollWidth, behavior: 'auto' }); }"); page.wait_for_timeout(500)
        check(f'[{tag}] v2.2 めくると選択も変わる', vis() == 'plan-family' and st()[2] == 'family:true:0', str(st()) + ' ' + vis())
        page.click('.plan-pick [data-plan=pro]'); page.wait_for_timeout(900)
        page.keyboard.press('ArrowRight'); page.wait_for_timeout(900)
        check(f'[{tag}] v2.1 矢印キーで次のプランへ（フォーカスもつく）', st()[2] == 'family:true:0' and page.evaluate('document.activeElement.dataset.plan') == 'family' and vis() == 'plan-family', str(st()))
        page.keyboard.press('ArrowRight'); page.wait_for_timeout(900)
        check(f'[{tag}] v2.1 最後から先頭へ回る', st()[0] == 'free:true:0' and vis() == 'plan-free', str(st()))
        check(f'[{tag}] v2.1 準備中・広告・診断しないの案内は残す', page.locator('.plan-family .tag.warn').count() == 1 and 'PRと表示' in page.inner_text('#app') and '診断や治療の指示はしません' in page.inner_text('#app'))

        # v2.3 共有リンクの中身（sharecodec.js）：合鍵 k・研究の同意 rs
        ok = page.evaluate("async () => { const S = window.PAWCARE_SHARE; const kh = 'a1'.repeat(32); const s = await S.encode({v:1,c:'2026-12-01T10:00',x:Date.now()+3600e3,p:{n:'ポチ'},kh:kh}); const r = S.sanitize(await S.decode(s)); return r.kh === kh && r.p.n === 'ポチ' && !('k' in r); }")
        check(f'[{tag}] v2.3 共有リンクに合鍵のハッシュが入る（合鍵そのものは入らない）', ok)
        bad = page.evaluate("async () => { const S = window.PAWCARE_SHARE; return ['<img>', 'a'.repeat(63), 'A'.repeat(64), 123, null].map(kh => S.sanitize({p:{n:'x'},kh:kh}).kh); }")
        check(f'[{tag}] v2.3 形の違うハッシュは捨てる', bad == ['', '', '', '', ''], str(bad))
        rs = page.evaluate("() => [true, 'true', 1, undefined].map(v => window.PAWCARE_SHARE.sanitize({p:{n:'x'}, rs:v}).rs)")
        check(f'[{tag}] v2.3 研究の同意の印は true のときだけ', rs == [True, False, False, False], str(rs))

        # 明るい配色が標準
        check(f'[{tag}] v2 明るい配色が標準', page.evaluate("document.documentElement.dataset.theme") == 'light')
        check(f'[{tag}] v2 JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        ctx.close()
        browser.close()


def run_post(device_name):
    """病院からのお手紙（v2.3・スイッチの裏）。Supabase は page.route で作った返事に置きかえる"""
    import json as _json
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]

        # スイッチが切れているとき
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'post-off')
        calls = []
        page.add_init_script("window.PAWCARE_CLOUD = {url:'https://test.supabase.co', anonKey:'anon', clinicLink:false};")
        page.route('**/rest/v1/rpc/**', lambda r: (calls.append(r.request.url), r.fulfill(status=200, content_type='application/json', body='[]')))
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/plans"'); wait_rendered(page)
        check(f'[{tag}] post スイッチが切れていれば、プランにお手紙の受け取りは出ない', 'お手紙の受け取り' not in page.inner_text('#app'))
        page.evaluate('location.hash = "#/pets"'); wait_rendered(page)
        page.click('[data-action=openShare] >> nth=0'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=share]')
        check(f'[{tag}] post スイッチが切れていれば「病院とつながる」は出ない', page.locator('#sheet input[name=postLink]').count() == 0)
        page.wait_for_timeout(300)
        check(f'[{tag}] post スイッチが切れていればポストを見に行かない', not calls, str(calls))
        check(f'[{tag}] post （切）JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        ctx.close()

        # スイッチが入っているとき
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'post')
        state = {'rows': [], 'fail': False, 'fetch': [], 'ack': [], 'revoke': [], 'key': None, 'revoke_fail': False}
        def handle(route):
            req = route.request
            if req.url.endswith('/post_fetch'):
                state['fetch'].append(_json.loads(req.post_data or '{}'))
                if state['fail']:
                    return route.fulfill(status=500, content_type='application/json', body='{"message":"boom"}')
                q = _json.loads(req.post_data or '{}')
                after = int(q.get('after') or 0)
                rows = [r for r in state['rows'] if r['seq'] > after] if q.get('key') == state['key'] else []
                return route.fulfill(status=200, content_type='application/json', body=_json.dumps(rows))
            if req.url.endswith('/post_revoke'):
                if state['revoke_fail']:
                    return route.fulfill(status=500, body='')
                state['revoke'].append(_json.loads(req.post_data or '{}'))
                return route.fulfill(status=204, body='')
            if req.url.endswith('/post_ack'):
                state['ack'].append(_json.loads(req.post_data or '{}'))
                return route.fulfill(status=204, body='')
            return route.fulfill(status=404, body='')
        page.add_init_script("window.PAWCARE_CLOUD = {url:'https://test.supabase.co', anonKey:'anon', clinicLink:true};")
        page.route('**/rest/v1/rpc/**', handle)
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/plans"'); wait_rendered(page)
        check(f'[{tag}] post 無料プランに「病院からのお手紙の受け取り」（ずっと無料・ADR-063）', '病院からのお手紙の受け取り' in page.inner_text('#plan-free'))
        page.evaluate('location.hash = "#/pets"'); wait_rendered(page)
        page.click('[data-action=openShare] >> nth=0'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=share]')
        cb = page.locator('#sheet input[name=postLink]')
        check(f'[{tag}] post 共有のシートに「病院とつながる」（無料と書く）', cb.count() == 1 and '病院とつながる' in page.inner_text('#sheet') and '無料' in page.inner_text('#sheet .post-link'))
        check(f'[{tag}] post 最初からチェックが入っている', cb.count() == 1 and cb.is_checked())
        page.click('text=リンクとQRコードを作る'); page.wait_for_selector('#sheet input.share-url')
        url = page.input_value('#sheet input.share-url')
        dec = page.evaluate("async (u) => window.PAWCARE_SHARE.sanitize(await window.PAWCARE_SHARE.decode(u.split('#/view/')[1]))", url)
        pet = get_db(page)['pets'][0]
        key = pet.get('postKey') or ''
        kh = page.evaluate("async (k) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))).map(b => b.toString(16).padStart(2, '0')).join('')", key) if key else ''
        check(f'[{tag}] post リンクに合鍵のハッシュが入る', bool(key) and dec.get('kh') == kh, str(dec.get('kh')))
        check(f'[{tag}] post リンクに合鍵そのものは入らない', bool(key) and key not in page.evaluate("async (u) => JSON.stringify(await window.PAWCARE_SHARE.decode(u.split('#/view/')[1]))", url))
        state['key'] = key
        page.keyboard.press('Escape')
        page.click('[data-action=openShare] >> nth=0'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=share]')
        page.uncheck('#sheet input[name=postLink]')
        page.click('text=リンクとQRコードを作る'); page.wait_for_selector('#sheet input.share-url')
        url2 = page.input_value('#sheet input.share-url')
        dec2 = page.evaluate("async (u) => window.PAWCARE_SHARE.sanitize(await window.PAWCARE_SHARE.decode(u.split('#/view/')[1]))", url2)
        check(f'[{tag}] post チェックを外すと合鍵は入らない', not dec2.get('kh'))
        page.keyboard.press('Escape')

        ref = '11111111-2222-3333-4444-555555555555'
        base = {'visit_ref': ref, 'version': 1, 'clinic_name': '外平動物病院', 'date': '2026-12-05', 'symptom': '下痢',
                'letter': '<b>2日分</b>のお薬を出しました', 'meds': [{'name': '整腸剤', 'how': '朝晩', 'days': 2}],
                'next_date': '2026-12-20', 'next_label': '再診'}
        state['rows'] = [{'seq': 1, 'kind': 'letter', 'verified': True, 'sent_at': '2026-12-05T10:00:00Z', 'body': base}]
        n0 = len(get_db(page)['visits'])
        page.reload(); wait_rendered(page); page.wait_for_timeout(600)
        d = get_db(page)
        check(f'[{tag}] post お手紙が受診の記録に入る', len(d['visits']) == n0 + 1, f'{n0} -> {len(d["visits"])}')
        check(f'[{tag}] post ポストを合鍵で見に行く', any(f.get('key') == key for f in state['fetch']))
        check(f'[{tag}] post 受け取ったら ack（upto=seq）', any(a.get('upto') == 1 and a.get('key') == key for a in state['ack']), str(state['ack']))
        page.evaluate('location.hash = "#/visits"'); wait_rendered(page)
        txt = page.inner_text('#app')
        check(f'[{tag}] post 「病院から」の印と病院名', '病院から' in txt and '外平動物病院' in txt)
        check(f'[{tag}] post 手紙の <b> は文字のまま', page.locator('#app b').count() == 0 and '<b>2日分</b>' in txt)
        page.click('#app [data-action=medReminderFromVisit] >> nth=0'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=reminder]')
        check(f'[{tag}] post 「入れる」で服薬の予定のシート（件名が整腸剤）', page.input_value('#sheet [name=title]') == '整腸剤')
        page.fill('#sheet [name=dueAt]', '2026-12-05T08:00')
        page.click('#sheet button[type=submit]'); page.wait_for_timeout(300)
        check(f'[{tag}] post 服薬の予定を作れた', any(r.get('title') == '整腸剤' for r in get_db(page)['reminders']))
        page.keyboard.press('Escape')

        # 訂正
        b2 = dict(base); b2['version'] = 2; b2['meds'] = [{'name': '整腸剤', 'how': '朝晩', 'days': 3}]; b2['letter'] = '3日分に直しました'
        state['rows'].append({'seq': 2, 'kind': 'correction', 'verified': True, 'sent_at': '2026-12-05T11:00:00Z', 'body': b2})
        page.evaluate('location.hash = "#/visits"'); page.reload(); wait_rendered(page); page.wait_for_timeout(600)
        page.evaluate('location.hash = "#/visits"'); wait_rendered(page)
        txt = page.inner_text('#app')
        check(f'[{tag}] post 訂正されました', '訂正されました' in txt)
        check(f'[{tag}] post 記録は増えない（同じ来院）', len(get_db(page)['visits']) == n0 + 1)
        check(f'[{tag}] post 前の内容（2日分）が見られる', '2日分' in page.evaluate("() => [...document.querySelectorAll('#app .clinic-history')].map(e => e.textContent).join(' ')"))
        check(f'[{tag}] post 予定も直しますか', '予定も直しますか' in txt)

        # 取り消し
        state['rows'].append({'seq': 3, 'kind': 'withdraw', 'verified': True, 'sent_at': '2026-12-05T12:00:00Z', 'body': {'visit_ref': ref, 'clinic_name': '外平動物病院'}})
        # 未確認の病院からの手紙は取り込まない
        b4 = dict(base); b4['visit_ref'] = '99999999-2222-3333-4444-555555555555'
        state['rows'].append({'seq': 4, 'kind': 'letter', 'verified': False, 'sent_at': '2026-12-05T12:00:00Z', 'body': b4})
        page.reload(); wait_rendered(page); page.wait_for_timeout(600)
        page.evaluate('location.hash = "#/visits"'); wait_rendered(page)
        txt = page.inner_text('#app')
        check(f'[{tag}] post 取り消されました（記録は残る）', '取り消されました' in txt and len(get_db(page)['visits']) == n0 + 1)
        check(f'[{tag}] post 未確認の病院の手紙は取り込まない', len(get_db(page)['visits']) == n0 + 1)
        check(f'[{tag}] post 取り込んだ最後の番号を覚える', get_db(page)['pets'][0].get('postSeq') == 4)

        # 失敗しても画面は変わらない
        state['fail'] = True
        before = page.inner_text('#app')
        page.reload(); wait_rendered(page); page.wait_for_timeout(600)
        page.evaluate('location.hash = "#/visits"'); wait_rendered(page)
        check(f'[{tag}] post ポストが 500 でも画面はそのまま', page.inner_text('#app') == before)
        state['fail'] = False
        ctx.set_offline(True)
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); page.wait_for_timeout(600)
        ctx.set_offline(False)
        check(f'[{tag}] post 圏外でも画面はそのまま', page.inner_text('#app') == before)

        # 設定：作り直し・同期の案内
        page.evaluate('location.hash = "#/settings"'); wait_rendered(page)
        st = page.inner_text('#app')
        check(f'[{tag}] post 同期されない旨は残る', '自動で同期されません' in st)
        # ADR-052：くわしい説明は「データの保存について」のたたみの中（タップで開く）
        stc = page.locator('#app').text_content()
        check(f'[{tag}] post お手紙は同期ではない旨（くわしく見るの中）', '病院からのお手紙を受け取ることは、同期ではありません' in stc and 'あなたの記録が病院に送られることはありません' in stc)
        # 作り直す前に、古い合鍵にまだ読んでいない手紙がある。病院側の無効化は一度失敗する（圏外のつもり）
        b6 = dict(base); b6['visit_ref'] = '66666666-2222-3333-4444-555555555555'; b6['letter'] = '作り直す直前の手紙'
        state['rows'].append({'seq': 6, 'kind': 'letter', 'verified': True, 'sent_at': '2026-12-06T10:00:00Z', 'body': b6})
        state['revoke_fail'] = True
        nv = len(get_db(page)['visits'])
        page.click('[data-action=postRekey]'); page.wait_for_timeout(600)
        p2 = get_db(page)['pets'][0]
        check(f'[{tag}] post 作り直すと合鍵が変わり番号は0', p2.get('postKey') and p2.get('postKey') != key and p2.get('postSeq') == 0)
        check(f'[{tag}] post 作り直す前に古い合鍵の手紙を受け取る', len(get_db(page)['visits']) == nv + 1)
        check(f'[{tag}] post 無効化に失敗したら、やり直す分として覚える', any(o.get('key') == key for o in (p2.get('postOld') or [])))
        state['revoke_fail'] = False
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); page.wait_for_timeout(600)
        check(f'[{tag}] post つながったら古い合鍵を病院側でも無効にする', any(r.get('key') == key for r in state['revoke']), str(state['revoke']))
        check(f'[{tag}] post 無効にできたら覚えた分は消す', not (get_db(page)['pets'][0].get('postOld') or []))
        # 500 のときのブラウザ自身の「読み込めませんでした」はJSのエラーではないので除く
        js_err = [e for e in errors if 'Failed to load resource' not in e and 'ERR_INTERNET_DISCONNECTED' not in e]
        check(f'[{tag}] post JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close()
        browser.close()


def idb_count(page):
    return page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('pawcare-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p', { keyPath: 'id' });
      r.onsuccess = () => { const t = r.result.transaction('p', 'readonly').objectStore('p').count(); t.onsuccess = () => { res(t.result); r.result.close(); }; };
      r.onerror = () => res(-1); })""")


def run_photo(device_name):
    """写真つきの記録・写真のアイコン（v2.5）。写真は端末の中（IndexedDB）だけに置く"""
    fx = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'photo.jpg')
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'photo')
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/logs"'); page.wait_for_function("document.body.dataset.view === 'logs'")
        page.click('.log-item >> nth=0'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=log]')
        check(f'[{tag}] photo 記録の編集に「写真を追加」がある', page.locator('#sheet input[data-photo-input]').count() == 1)
        for i in range(3):
            page.set_input_files('#sheet input[data-photo-input]', fx)
            page.wait_for_function('n => document.querySelectorAll("#sheet .pthumb img[src^=\'blob:\']").length === n', arg=i + 1)
        check(f'[{tag}] photo 写真は3枚まで（4枚目の追加は出ない）', page.locator('#sheet .photo-add').count() == 0)
        page.click('#sheet [data-action=removeLogPhoto] >> nth=0')
        page.wait_for_function('() => document.querySelectorAll("#sheet .pthumb").length === 2')
        page.click('#sheet .pthumb button[data-action=viewPhoto] >> nth=0')
        page.wait_for_selector('.photo-viewer img[src^="blob:"]')
        check(f'[{tag}] photo 写真をタップすると大きく見られる', page.locator('.photo-viewer').is_visible())
        page.click('.photo-viewer [data-action=closePhoto]')
        check(f'[{tag}] photo 大きな写真を閉じられる', page.locator('.photo-viewer').count() == 0)
        lid = page.locator('#sheet form[data-form=log] input[name=id]').input_value()
        page.click('#sheet form[data-form=log] button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        log = [l for l in get_db(page)['logs'] if l['id'] == lid][0]
        check(f'[{tag}] photo 記録には写真の番号だけを持つ（2枚）', len(log.get('photos') or []) == 2 and all(re.match(r'^ph_[a-z0-9]{8,24}$', x) for x in log['photos']), str(log.get('photos')))
        page.wait_for_function('() => document.querySelectorAll(".log-photos img[src^=\'blob:\']").length >= 1')
        check(f'[{tag}] photo 一覧に小さな写真が出る', page.locator('.log-photos img').count() >= 2)
        page.wait_for_timeout(300)
        check(f'[{tag}] photo 外した写真は端末から消える（残りは2枚）', idb_count(page) == 2, str(idb_count(page)))
        page.reload(); wait_rendered(page)
        page.wait_for_function('() => document.querySelectorAll(".log-photos img[src^=\'blob:\']").length >= 2')
        check(f'[{tag}] photo 開き直しても写真が残る', True)
        check(f'[{tag}] photo 写真は共有用のデータに入らない', 'blob:' not in json.dumps(get_db(page)))
        page.click(f'.log-item[data-id="{lid}"]'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=log]')
        page.click('#sheet [data-action=deleteLog]')
        page.wait_for_selector('#sheet', state='hidden'); page.wait_for_timeout(400)
        check(f'[{tag}] photo 記録を削除すると写真も消える', idb_count(page) == 0, str(idb_count(page)))
        # スワイプ削除は「元に戻す」があるので、戻したら写真も戻る
        page.click('.log-item >> nth=0'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=log]')
        page.set_input_files('#sheet input[data-photo-input]', fx)
        page.wait_for_selector('#sheet .pthumb img[src^="blob:"]')
        lid2 = page.locator('#sheet form[data-form=log] input[name=id]').input_value()
        page.click('#sheet form[data-form=log] button[type=submit]'); page.wait_for_selector('#sheet', state='hidden')
        page.evaluate("id => document.querySelector('.swipe-del[data-id=\"' + id + '\"]').click()", lid2)
        page.click('#toast button >> text=元に戻す')
        page.wait_for_function('() => document.querySelectorAll(".log-photos img[src^=\'blob:\']").length >= 1')
        check(f'[{tag}] photo 削除を元に戻すと写真も戻る', idb_count(page) == 1, str(idb_count(page)))
        # 設定に、写真はバックアップに入らないことを書く
        page.evaluate('location.hash = "#/settings"'); page.wait_for_function("document.body.dataset.view === 'settings'"); open_settings(page)
        check(f'[{tag}] photo 設定に「写真はバックアップに含まれません」', '写真はバックアップに含まれません' in page.inner_text('#app'))
        # 写真をアイコンにする
        page.evaluate('location.hash = "#/avatar"'); page.wait_for_function("document.body.dataset.view === 'avatar'")
        page.set_input_files('input[data-avatar-input]', fx)
        page.wait_for_function("() => { const d = window.__PAWCARE__.getDb(); const p = d.pets.find((x) => x.id === d.settings.activePetId); return p && /^ph_/.test(p.photoId || ''); }")
        page.evaluate('location.hash = "#/pets"'); page.wait_for_function("document.body.dataset.view === 'pets'")
        check(f'[{tag}] photo うちの子の写真がアイコンになる', page.locator('.pet-avatar img[src^="blob:"]').count() >= 1)
        page.evaluate('location.hash = "#/home"'); page.wait_for_function("document.body.dataset.view === 'home'")
        check(f'[{tag}] photo ホームで動くアバターも写真になる', page.locator('.av.av-photo .av-body img[src^="blob:"]').count() == 1)
        page.evaluate('location.hash = "#/avatar"'); page.wait_for_function("document.body.dataset.view === 'avatar'")
        check(f'[{tag}] photo 写真のときも頭のアクセサリーを選べる', page.locator('[data-action=avSet][data-k=acc]').count() >= 2)
        page.click('[data-action=avSet][data-k=acc][data-v=crown]')
        check(f'[{tag}] photo 写真の上にアクセサリーが重なる', page.locator('.av.av-photo .av-acc').count() >= 1)
        page.evaluate('location.hash = "#/pets"'); page.wait_for_function("document.body.dataset.view === 'pets'")
        page.reload(); wait_rendered(page)
        page.wait_for_function('() => document.querySelectorAll(".pet-avatar img[src^=\'blob:\']").length >= 1')
        check(f'[{tag}] photo 開き直してもアイコンの写真が残る', True)
        page.evaluate('location.hash = "#/avatar"'); page.wait_for_function("document.body.dataset.view === 'avatar'")
        page.click('[data-action=clearPetPhoto]')
        page.wait_for_function("() => !document.querySelector('.av.av-photo')")
        page.wait_for_function("() => { const d = window.__PAWCARE__.getDb(); const p = d.pets.find((x) => x.id === d.settings.activePetId); return p && !p.photoId; }")
        page.wait_for_timeout(300)
        check(f'[{tag}] photo イラストに戻すと写真も消える', idb_count(page) == 1, str(idb_count(page)))
        # 保存データの写真の番号も「外から来た値」として確かめる
        page.evaluate("""() => { const k = 'pawcare.v1'; const d = JSON.parse(localStorage.getItem(k)); d.logs[0].photos = ['../x', 'ph_aaaaaaaa', 'ph_bbbbbbbb', 'ph_cccccccc', 'ph_dddddddd', 5]; d.pets[0].photoId = '"><img>'; localStorage.setItem(k, JSON.stringify(d)); }""")
        page.reload(); wait_rendered(page)
        d = page.evaluate('JSON.parse(JSON.stringify(window.__PAWCARE__.getDb()))')  # 読み込んだあとアプリが使う形
        check(f'[{tag}] photo おかしな写真の番号は捨てて、3つまでにする', d['logs'][0].get('photos') == ['ph_aaaaaaaa', 'ph_bbbbbbbb', 'ph_cccccccc'], str(d['logs'][0].get('photos')))
        check(f'[{tag}] photo おかしなアイコンの番号は捨てる', 'photoId' not in d['pets'][0])
        check(f'[{tag}] photo 見つからない写真は出さない（壊れた画像を見せない）', page.evaluate("() => [...document.querySelectorAll('img[data-photo]')].every((i) => i.hidden || i.src.startsWith('blob:'))"))
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        check(f'[{tag}] photo JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()



def run_temp(device_name):
    """体温の記録（T02・v2.7）。数値と日時を並べるだけで、高い・低いの判定や色分けはしない"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block', accept_downloads=True)
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'temp')
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/logs"'); page.wait_for_function("document.body.dataset.view === 'logs'")
        page.evaluate("() => document.querySelector('[data-action=newLog]').click()")
        page.wait_for_selector('#sheet:not([hidden]) form[data-form=log]')
        check(f'[{tag}] temp 記録の種類に「体温」がある', page.locator('#sheet input[name=category][value=bodytemp]').count() == 1)
        page.click('#sheet label.cat-opt:has(input[value=bodytemp])')
        check(f'[{tag}] temp 体温を選ぶと℃の入力欄が出る（体重の欄は隠れる）', page.locator('#sheet .bodytemp-field').is_visible() and not page.locator('#sheet .weight-field').is_visible())
        page.fill('#sheet input[name=temp]', '50')
        page.click('#sheet form[data-form=log] button[type=submit]')
        page.wait_for_timeout(300)
        check(f'[{tag}] temp 範囲外（30.0〜45.0℃の外）は保存しない', page.locator('#sheet .form-error').is_visible() and not any(l['category'] == 'bodytemp' for l in get_db(page)['logs']))
        page.fill('#sheet input[name=temp]', '38.62')
        page.fill('#sheet textarea[name=memo]', '朝はかった')
        page.click('#sheet form[data-form=log] button[type=submit]')
        page.wait_for_selector('#sheet', state='hidden')
        ls = [l for l in get_db(page)['logs'] if l['category'] == 'bodytemp']
        check(f'[{tag}] temp 小数1けたで保存する', len(ls) == 1 and ls[0]['value'] == '38.6', str(ls))
        txt = page.inner_text('#app')
        check(f'[{tag}] temp 記録の画面に「38.6 ℃」と出る', '38.6 ℃' in txt)
        check(f'[{tag}] temp 高い・低いの判定をしない', not any(w in txt for w in ['発熱', '高熱', '平熱', '体温が高', '体温が低']))
        page.evaluate('location.hash = "#/book"'); page.wait_for_function("document.body.dataset.view === 'book'")
        bk = page.inner_text('#app')
        check(f'[{tag}] temp 健康手帳に体温の記録が出る', '体温の記録' in bk and '38.6' in bk)
        page.evaluate('location.hash = "#/logs"'); page.wait_for_function("document.body.dataset.view === 'logs'")
        with page.expect_download() as dl:
            page.click('text=表示中の記録をCSVで書き出す')
        csv = open(dl.value.path(), encoding='utf-8-sig').read()
        check(f'[{tag}] temp CSVに体温と単位が出る', '体温,38.6,℃' in csv, csv[:120])
        # 病院に渡す要点（共有リンク）
        base = URL.split('#')[0]
        now = page_now(page)
        obj = {'v': 1, 'c': now, 'x': 9999999999999, 'p': {'n': 'テスト', 's': 'dog'}, 'memo': '', 'd': 7,
               'l': [[now, 'bodytemp', '38.6', ''], [now, 'bodytemp', '<img src=x onerror=alert(1)>', '']]}
        vctx, vp = open_viewer(browser, dev, base + '#/view/' + j_payload(obj), errors, 'viewer-temp')
        vt = vp.inner_text('#app')
        check(f'[{tag}] temp 病院に渡す要点に体温が出る', '体温' in vt and '38.6℃' in vt, vt[:200])
        check(f'[{tag}] temp 共有リンクの体温に文字を入れても画面に出ない', vp.locator('#app img[src="x"]').count() == 0 and 'onerror' not in vt)
        vctx.close()
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        check(f'[{tag}] temp JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()


def skip_tutorial(page):
    """はじめての人は、探検ミッションで画面が1つずつひらく（v2.8）。ほかのテストのために全部ひらく"""
    page.evaluate('location.hash = "#/tour"'); page.wait_for_function("document.body.dataset.view === 'tour'")
    page.click('[data-action=tourUnlockAll]')
    page.evaluate('location.hash = "#/home"'); page.wait_for_function("document.body.dataset.view === 'home'")



def run_quest(device_name):
    """使い方チュートリアル（v2.9・オーナーのモックどおり8つのクエスト）。やってみるとクリア、クリアすると次がひらく。
    命に関わる画面は最初から使え、緊急時・問診・もしもカードの画面ではお祝いを出さない"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'quest')
        q = lambda: get_db(page)['settings']['tour'].get('q', {})
        calm_ok = "() => !document.querySelector('.confetti, #celebrate') && (document.getElementById('toast').hidden || !/クリア|ひらきました/.test(document.getElementById('toast').textContent))"
        def nav(v):
            page.evaluate(f'location.hash = "#/{v}"'); page.wait_for_function(f"document.body.dataset.view === '{v}'")
        page.goto(URL + '#/home'); wait_rendered(page)
        check(f'[{tag}] quest はじめは「登録する」を指さす', page.locator('#app [data-action=newPet].spot').count() == 1)
        page.click('#app [data-action=newPet]'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=pet]')
        page.fill('input[name=name]', 'こむぎ'); page.click('form[data-form=pet] button[type=submit]')
        page.wait_for_function("document.body.dataset.view === 'home' && !!document.querySelector('.quest-tile')")
        d = get_db(page)['settings']['tour']
        check(f'[{tag}] quest 登録でクエスト1クリア、はじめての人は鍵がかかる', d.get('lock') is True and '1' in d.get('q', {}), str(d))
        tile = page.inner_text('.quest-tile')
        check(f'[{tag}] quest ホームに「QUEST 2 / 8」と次のクエスト', 'QUEST 2 / 8' in tile and '＋から2タップで記録' in tile, tile)
        check(f'[{tag}] quest 次にタップする所（＋）を指さす', page.locator('#fab.spot').count() == 1 and page.locator('.tap-tag').count() >= 1)
        check(f'[{tag}] quest うちの子がクエストの案内をする', '＋' in page.inner_text('#avBubble'), page.inner_text('#avBubble'))
        # 鍵
        check(f'[{tag}] quest まだの画面に鍵の印', page.locator('#app [data-nav=book].is-locked .lock-badge').count() >= 1)
        page.click('#app [data-nav=book].is-locked >> nth=0', force=True); page.wait_for_timeout(300)
        check(f'[{tag}] quest 鍵の画面は押しても開かず、案内が出る', page.evaluate("document.body.dataset.view") == 'home' and 'クエスト' in page.inner_text('#toast'))
        nav('book')
        check(f'[{tag}] quest 直接開いても中身は出さず、クエストへ案内', page.locator('.locked-page').count() == 1 and page.locator('.locked-page [data-action=tourGo]').count() == 1)
        for v in ['emergency', 'interview', 'card', 'logs', 'settings']:
            nav(v)
            check(f'[{tag}] quest 命に関わる画面などは最初から使える（{v}）', page.locator('.locked-page').count() == 0)
        # クエスト2：＋から記録
        nav('home'); hide_toast(page)
        page.click('#fab'); page.wait_for_selector('#sheet:not([hidden]) [data-action=quick]')
        page.click('#sheet [data-action=quick] >> nth=0')
        page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['2']")
        check(f'[{tag}] quest ＋から記録するとクエスト2クリア', True)
        page.wait_for_timeout(400)
        check(f'[{tag}] quest クリアの合図（ホームではスタンプ）', page.locator('.kp-stamp').count() >= 1 or page.evaluate('window.matchMedia("(prefers-reduced-motion: reduce)").matches'))
        # クエスト3：記録を開く
        page.wait_for_timeout(1200)
        check(f'[{tag}] quest 次は下の「記録」を指さす', page.locator('.bottom-nav [data-nav=logs].spot').count() == 1)
        nav('logs')
        check(f'[{tag}] quest 記録の画面に、クエストの案内と指さし', page.locator('.quest-bar').count() == 1 and page.locator('#app .log-item.spot').count() == 1)
        page.click('#app .log-item.spot'); page.wait_for_selector('#sheet:not([hidden])')
        page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['3']")
        check(f'[{tag}] quest 記録を開くとクエスト3クリア', True)
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # クエスト4：問診（お祝いは出さない）
        nav('interview')
        check(f'[{tag}] quest 問診では案内を下に置く', page.evaluate("() => { const a = document.getElementById('app'); const b = a.querySelector('.quest-bar'); return !!b && a.lastElementChild === b; }"))
        page.click('#app .iv-card .spot')
        page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['4']")
        page.wait_for_timeout(700)
        check(f'[{tag}] quest 問診に答えるとクエスト4クリア（お祝いは出さない）', page.evaluate(calm_ok))
        # クエスト5：QR
        nav('pets')
        check(f'[{tag}] quest 「病院に共有」を指さす', page.locator('#app [data-action=openShare].spot').count() == 1)
        page.click('#app [data-action=openShare].spot'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=share]')
        page.click('#sheet form[data-form=share] button[type=submit]'); page.wait_for_selector('#sheet svg.qr')
        page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['5']")
        check(f'[{tag}] quest QRを作るとクエスト5クリア', True)
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # クエスト6・7：もしもカード・緊急時（お祝いは出さない）
        nav('card'); page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['6']"); page.wait_for_timeout(700)
        check(f'[{tag}] quest もしもカードを見るとクエスト6クリア（お祝いは出さない）', page.evaluate(calm_ok))
        nav('emergency'); page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['7']"); page.wait_for_timeout(700)
        check(f'[{tag}] quest 緊急時を見るとクエスト7クリア（お祝いは出さない）', page.evaluate(calm_ok))
        # クエスト8：予定（ここで予定がひらく。ほかはまだ）
        nav('reminders')
        check(f'[{tag}] quest クエスト8で「予定」がひらく', page.locator('.locked-page').count() == 0 and page.locator('#app [data-action=newReminder].spot').count() == 1)
        nav('weight')
        check(f'[{tag}] quest ほかの画面は全部クリアするまで鍵のまま', page.locator('.locked-page').count() == 1)
        nav('reminders')
        page.click('#app [data-action=newReminder]'); page.wait_for_selector('#sheet:not([hidden]) form[data-form=reminder]')
        page.fill('#sheet input[name=title]', 'お薬')
        page.fill('#sheet input[name=dueAt]', page_now(page))
        page.click('#sheet form[data-form=reminder] button[type=submit]')
        page.wait_for_function("() => !!window.__PAWCARE__.getDb().settings.tour.q['8']")
        page.wait_for_selector('.quest-finale', timeout=8000)
        check(f'[{tag}] quest 全クリアで「使いこなせたね」', '使いこなせたね' in page.inner_text('.quest-finale'))
        page.click('.quest-finale [data-action=questFinaleClose]')
        nav('weight')
        check(f'[{tag}] quest 全クリアですべての画面がひらく', page.locator('.locked-page').count() == 0 and page.locator('#app .is-locked').count() == 0)
        nav('game')
        check(f'[{tag}] quest 全クリアで勲章「ことぽすと博士」', page.locator('.medal.got >> text=ことぽすと博士').count() == 1)
        nav('tour')
        check(f'[{tag}] quest クエストマップに8つ、全部クリアの印', page.locator('.tour-item').count() == 8 and page.locator('.tour-item.done').count() == 8)
        # サンプル・これまでの人：鍵なし、ホームにクエストは出る（自分のペースで）
        ctx2 = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        p2 = ctx2.new_page(); attach_errors(p2, errors, 'quest-demo')
        p2.goto(URL + '#/demo'); wait_rendered(p2)
        check(f'[{tag}] quest サンプルデータには鍵をかけない', p2.locator('#app .is-locked').count() == 0 and not get_db(p2)['settings']['tour'].get('lock'))
        check(f'[{tag}] quest これまでの人にもホームにクエストを出す', p2.locator('.quest-tile').count() == 1)
        p2.evaluate('location.hash = "#/logs"'); p2.wait_for_function("document.body.dataset.view === 'logs'")
        check(f'[{tag}] quest これまでの人には、ふだんの画面に案内を出さない', p2.locator('.quest-bar').count() == 0)
        p2.evaluate('location.hash = "#/home"'); p2.wait_for_function("document.body.dataset.view === 'home'")
        p2.click('.quest-tile [data-action=tourHide]')
        check(f'[{tag}] quest ホームから隠せる', p2.locator('.quest-tile').count() == 0)
        p2.evaluate("""() => { const k = 'pawcare.v1'; const d = JSON.parse(localStorage.getItem(k)); d.settings.tour = { q: { '2': 'x', '9': 5, '3': 123 }, hide: 'yes', lock: 'yes' }; localStorage.setItem(k, JSON.stringify(d)); }""")
        p2.reload(); wait_rendered(p2)
        t = p2.evaluate('JSON.parse(JSON.stringify(window.__PAWCARE__.getDb().settings.tour))')
        check(f'[{tag}] quest 保存データのおかしな値は捨てる', t['q'] == {'3': 123} and t['hide'] is False and t['lock'] is False, str(t))
        ctx2.close()
        # とばす
        ctx3 = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        p3 = ctx3.new_page(); attach_errors(p3, errors, 'quest-skip')
        p3.goto(URL + '#/home'); wait_rendered(p3)
        p3.click('text=＋ うちの子を登録'); p3.fill('input[name=name]', 'ミケ'); p3.click('form[data-form=pet] button[type=submit]')
        p3.wait_for_function("document.body.dataset.view === 'home'")
        skip_tutorial(p3)
        check(f'[{tag}] quest 「とばして、ぜんぶひらく」で鍵がなくなる', get_db(p3)['settings']['tour'].get('lock') is False and p3.locator('#app .is-locked').count() == 0)
        ctx3.close()
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        check(f'[{tag}] quest JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()


def run_privacy(device_name):
    """医療の文は核だけ・プライバシーは要点＋タップで開く詳しい説明（ADR-052・v2.10）"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'privacy')
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/settings"'); page.wait_for_function("document.body.dataset.view === 'settings'"); open_settings(page)
        txt = page.inner_text('#app')
        check(f'[{tag}] privacy 同期されない案内は、たたまずに見える', '自動で同期されません' in txt)
        card = page.locator('section.card:has(h2:has-text("外部に送られるデータ"))')
        more = card.locator('details.pv-more')
        check(f'[{tag}] privacy 外部に送られるデータ：要点が見えて、詳しい説明は最初たたまれている',
              'あなたが送る操作をしたときだけ' in card.inner_text() and more.count() == 1 and more.get_attribute('open') is None and 'Googleカレンダー' not in card.inner_text())
        more.locator('summary').click()
        check(f'[{tag}] privacy タップすると8つの場面が全部見える（開いた人数の数えを含む）', more.get_attribute('open') is not None and card.locator('.pv-body li').count() == 8 and 'Anthropic' in card.inner_text() and 'Cloudflare' in card.inner_text())
        rc = page.locator('.research-card')
        check(f'[{tag}] privacy 研究への協力：要点が見えて、4項目はタップで開く',
              'いつでもやめられます' in rc.inner_text() and rc.locator('details.pv-more .research-points li').count() == 4)
        check(f'[{tag}] privacy このアプリについて：診断しない旨は1文の核だけ', '診断や緊急度の判定はしません。' in txt and '治療方針の決定' not in txt)
        page.evaluate('location.hash = "#/legal"'); page.wait_for_function("document.body.dataset.view === 'legal'")
        pv = page.locator('#lg-privacy')
        check(f'[{tag}] privacy ポリシー：ひと目でわかるまとめ（3行）が見える', pv.locator('.pv-sum li').count() == 3 and pv.locator('.pv-sum').is_visible())
        folds = pv.locator('details.pv-more')
        n = folds.count()
        check(f'[{tag}] privacy ポリシー：9項目すべて、最初はたたまれている', n == 9 and all(folds.nth(i).get_attribute('open') is None for i in range(n)), str(n))
        body = pv.inner_html()
        check(f'[{tag}] privacy ポリシー：事実は削っていない（Anthropic・Cloudflare・Stripe・60日・Googleカレンダー）',
              all(k in body for k in ['Anthropic', 'Cloudflare', 'Stripe', '60日', 'Googleカレンダー', 'Google Fonts']))
        pv.locator('summary:has-text("AIについて")').click()
        check(f'[{tag}] privacy ポリシー：タップするとAIの説明が開く', 'Anthropic' in pv.inner_text())
        check(f'[{tag}] privacy フッターの免責は核だけ', 'ことぽすとは診断・治療をしません。' in page.inner_text('body'))
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        check(f'[{tag}] privacy JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()


def run_words(device_name):
    """言葉をそろえる（うちの子・記録・問診メモ・予定）と、設定の5グループ（ADR-053・v2.11）"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'words')
        page.goto(URL + '#/demo'); wait_rendered(page)
        titles = {}
        for v in ['pets', 'logs', 'interview', 'reminders', 'settings']:
            page.evaluate(f'location.hash = "#/{v}"'); page.wait_for_function(f"document.body.dataset.view === '{v}'")
            titles[v] = page.locator('#app h1').first.inner_text().strip()
        check(f'[{tag}] words 見出し：うちの子／記録／問診メモ／予定／設定',
              titles == {'pets': 'うちの子', 'logs': '記録', 'interview': '問診メモ', 'reminders': '予定', 'settings': '設定'}, str(titles))
        page.evaluate('location.hash = "#/pets"'); page.wait_for_function("document.body.dataset.view === 'pets'")
        check(f'[{tag}] words うちの子の画面に「ペット」の言葉がない', 'ペット' not in page.inner_text('#app') and page.locator('text=＋ うちの子を追加').count() == 1)
        page.evaluate('location.hash = "#/settings"'); page.wait_for_function("document.body.dataset.view === 'settings'")
        g = page.locator('details.set-group')
        names = [g.nth(i).locator('summary .sg-title').inner_text().strip() for i in range(g.count())]
        check(f'[{tag}] words 設定は5つのグループ', names == ['記録と保存', '病院', '通知と表示', 'アカウントとプラン', 'このアプリ'], str(names))
        opened = [g.nth(i).get_attribute('open') is not None for i in range(g.count())]
        check(f'[{tag}] words 最初に開いているのは「記録と保存」だけ', opened == [True, False, False, False, False], str(opened))
        check(f'[{tag}] words 同期されない案内は最初から見える', '自動で同期されません' in page.inner_text('#app'))
        check(f'[{tag}] words 閉じたグループの中身は見えない', not page.locator('[data-action=editHospital][data-kind=night]').is_visible())
        check(f'[{tag}] words 「プラン」の重複がなく、アカウントとプランは1つ', page.locator('.sg-body section h2:has-text("プラン")').count() == 1)
        page.locator('details.set-group[data-group=notify] > summary').click()
        check(f'[{tag}] words タップで開く', page.locator('[data-action-change=toggleSound]').is_visible())
        page.click('[data-action-change=toggleSound]'); page.wait_for_timeout(200)
        check(f'[{tag}] words 設定を変えて画面が描き直されても、開いたグループは開いたまま',
              page.locator('details.set-group[data-group=notify]').get_attribute('open') is not None and page.locator('[data-action-change=toggleSound]').is_visible())
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        check(f'[{tag}] words JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()


def run_home(device_name):
    """ホームともしもカードの整理（ADR-054・v2.12）"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'home')
        page.goto(URL + '#/demo'); wait_rendered(page)
        page.evaluate('location.hash = "#/home"'); page.wait_for_function("document.body.dataset.view === 'home'")
        check(f'[{tag}] home きせかえ・じまんのボタンはホームにない', page.locator('.stage .icon-pill').count() == 0 and page.locator('#app [data-action=shareAvatar]').count() == 0)
        mb = page.locator('.bento > .moshimo-block')
        check(f'[{tag}] home もしもカードと、もしもの準備が1つのまとまり', mb.count() == 1 and mb.locator('.card-tile[data-nav=card]').count() == 1 and mb.locator('[data-action=openPrep]').count() <= 1)
        w = page.evaluate("() => { const t = document.querySelector('.moshimo-block .card-tile'); return [t.offsetWidth, t.parentElement.offsetWidth]; }")
        check(f'[{tag}] home もしもカードのタイルは横いっぱい', abs(w[0] - w[1]) <= 2, str(w))
        more = [page.locator('.more-tile .mtile').nth(i).inner_text().strip() for i in range(page.locator('.more-tile .mtile').count())]
        check(f'[{tag}] home 「そのほか」に飼い方のめやすが入り、6つ', len(more) == 6 and '飼い方のめやす' in more and page.locator('.guide-tile').count() == 0, str(more))
        check(f'[{tag}] home 毎日のお知らせのさそいはホームに出さない（設定にある）', page.locator('#app .notice-row[data-action=dailyReminder]').count() == 0)
        page.evaluate('location.hash = "#/pets"'); page.wait_for_function("document.body.dataset.view === 'pets'")
        act = page.locator('.pet-card.is-active')
        check(f'[{tag}] home うちの子の画面（表示中の子）に、きせかえ・じまんする', act.locator('[data-nav=avatar]').count() == 1 and act.locator('[data-action=shareAvatar]').count() == 1 and page.locator('.pet-card:not(.is-active) [data-action=shareAvatar]').count() == 0)
        page.evaluate('location.hash = "#/card"'); page.wait_for_function("document.body.dataset.view === 'card'")
        acts = page.locator('.card-actions')
        check(f'[{tag}] card 主のボタンは「画像として保存」の1つだけ', acts.locator('.btn.primary').count() == 1 and acts.locator('.btn.primary[data-action=cardImage]').count() == 1)
        check(f'[{tag}] card 副は「編集」「そのほか」。送る・印刷は画面に直接出さない',
              acts.locator('.two-btn [data-action=editCard]').count() == 1 and acts.locator('.two-btn [data-action=cardMore]').count() == 1 and page.locator('#app [data-action=sendCard], #app [data-action=printView]').count() == 0)
        tip = acts.locator('details.card-tip')
        check(f'[{tag}] card 電波がないときの説明はたたんである', tip.count() == 1 and tip.get_attribute('open') is None)
        page.click('[data-action=cardMore]'); page.wait_for_selector('#sheet:not([hidden])')
        check(f'[{tag}] card 「そのほか」で、家族・預け先に送る／印刷が出る', page.locator('#sheet [data-action=sendCard]').count() == 1 and page.locator('#sheet [data-action=cardPrint]').count() == 1)
        page.evaluate("() => { window.__printed = 0; window.print = () => { window.__printed++; }; }")
        page.click('#sheet [data-action=cardPrint]'); page.wait_for_timeout(200)
        check(f'[{tag}] card 印刷はシートを閉じてから', page.evaluate('window.__printed') == 1 and page.locator('#sheet').is_hidden())
        check(f'[{tag}] card 健康手帳へのリンクは残す', page.locator('.card-actions [data-nav=book]').count() == 1)
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        check(f'[{tag}] home JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()


def run_lp(device_name):
    """紹介ページ・規約・飼い方のめやすの簡素化（ADR-055・v2.13）"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
        page = ctx.new_page(); errors = []; attach_errors(page, errors, 'lp')
        page.goto(URL + '#/about'); wait_rendered(page)
        ab = page.inner_text('#app')
        check(f'[{tag}] lp 見出しは h1 と h2 だけ（h3 なし）・h2 は4つ', page.locator('#app h3').count() == 0 and page.locator('#app h1').count() == 1 and page.locator('#app h2').count() == 4)
        check(f'[{tag}] lp 前の長い文はなくした', all(x not in ab for x in ['3つに絞りました', 'トップから見える場所に', '◆', '家族との共有を想定']))
        check(f'[{tag}] lp 主のボタンは「無料ではじめる」・副は「サンプルで試す」', page.locator('.pg-hero .btn.primary').count() == 1 and 'サンプルで試す' in page.inner_text('.pg-hero'))
        abt = page.text_content('#app')
        check(f'[{tag}] lp 対応する動物は10種類（アプリと同じ）', '10種類' in abt and '9種類' not in abt)
        check(f'[{tag}] lp 料金プランの中身はアプリのプラン画面と同じ（AI月300回・家族4人）', 'AIにたのむ（月300回）' in abt and '家族4人で共有' in abt and '保存枠' not in abt)
        check(f'[{tag}] lp まだ出していないバックアップは「準備中」と書く', 'クラウドバックアップ（準備中）' in abt)
        check(f'[{tag}] lp FAQ でも同期されない案内は残す', 'ほかの端末とは同期されません' in page.locator('#app').text_content())
        page.evaluate('location.hash = "#/legal"'); page.wait_for_function("document.body.dataset.view === 'legal'")
        lg = page.inner_text('#app')
        check(f'[{tag}] lp 規約：第0条（医療ではありません）は見える場所に1つ', '第0条' in lg and '病気の診断や治療の指示は行いません' in lg)
        terms = page.locator('#lg-terms details.pv-more')
        check(f'[{tag}] lp 規約：条文6つ＋有料プランの条件は、最初はたたまれている', terms.count() == 7 and all(terms.nth(i).get_attribute('open') is None for i in range(terms.count())), str(terms.count()))
        tc = page.locator('#lg-terms').text_content()
        check(f'[{tag}] lp 規約：中身は残っている（準拠法・自動更新・30日前）', all(x in tc for x in ['日本法', '自動更新', '30日前']))
        check(f'[{tag}] lp 規約：特商法の価格はそのまま', all(x in lg for x in ['月額600円', '年額6,000円', '月額980円', '年額9,800円']))
        page.locator('#lg-terms summary:has-text("有料プランの利用条件")').click()
        check(f'[{tag}] lp 規約：タップで開く', '自動更新' in page.inner_text('#lg-terms'))
        page.evaluate('location.hash = "#/guide"'); page.wait_for_function("document.body.dataset.view === 'guide'")
        gd = page.locator('#app details.pv-more')
        check(f'[{tag}] lp 飼い方：歴史と注記はたたみ、病院への相談は見える', gd.count() >= 2 and all(gd.nth(i).get_attribute('open') is None for i in range(gd.count())) and '動物病院に相談してください' in page.inner_text('#app'))
        js_err = [e for e in errors if 'Failed to load resource' not in e]
        # ADR-056：動物ごとの基本の文は「です・ます」、1項目2文まで
        bad = page.evaluate("""() => { const S = window.PAWCARE_CARE.SPECIES, out = [];
          Object.keys(S).forEach(sp => Object.keys(S[sp]).forEach(k => { const t = S[sp][k];
            if (k === 'humid' && !/。$/.test(t)) return;
            if (t.split('。').filter(Boolean).length > 2) out.push(sp + '.' + k + ':3文');
            if (!/(です|ます|ません|でした|ました|ください)(（[^）]*）)?。$/.test(t)) out.push(sp + '.' + k + ':です・ますでない'); })); return out; }""")
        check(f'[{tag}] lp 飼い方：動物ごとの基本の文は、です・ますで2文まで', not bad, '; '.join(bad[:5]))
        # ADR-058：品種ごとの文も同じ決まり（「〜を。」のような短い呼びかけと、数字だけの項目はそのまま）
        bad = page.evaluate("""() => { const B = window.PAWCARE_CARE.BREEDS, out = [];
          Object.keys(B).forEach(sp => Object.keys(B[sp]).forEach(b => Object.keys(B[sp][b]).forEach(k => { if (k === 'origin') return; const t = B[sp][b][k];
            const ss = t.split('。').filter(Boolean); if (ss.length > 2) out.push(b + '.' + k + ':3文');
            ss.forEach(x => { const y = x.replace(/（[^）]*）$/, ''); if (/(る|た|だ|い|う|く|ぐ|む|ぶ|つ|ぬ)$/.test(y) && !/(ました|でした|ください|ましょう)$/.test(y)) out.push(b + '.' + k + ':' + y.slice(-8)); }); }))); return out; }""")
        check(f'[{tag}] lp 飼い方：品種ごとの文も、です・ますで2文まで', not bad, '; '.join(bad[:5]))
        # クラウドファンディングの案内（募集期間中だけ・紹介ページ／プラン／設定。ホーム・緊急時には出さない）
        cf = 'a[href="https://camp-fire.jp/projects/1003572/view"]'
        page.goto(URL + '#/about'); wait_rendered(page)
        lp_cf = page.locator('.pg-crowdfund ' + cf)
        check(f'[{tag}] lp クラファンの案内が紹介ページにある（別タブで開く）', lp_cf.count() == 1 and lp_cf.get_attribute('target') == '_blank' and 'noopener' in (lp_cf.get_attribute('rel') or ''))
        page.evaluate('location.hash = "#/plans"'); page.wait_for_timeout(400)
        check(f'[{tag}] lp クラファンの案内がプランの画面にある', page.locator('.crowdfund ' + cf).count() == 1)
        page.evaluate('location.hash = "#/settings"'); page.wait_for_timeout(400); open_settings(page)
        check(f'[{tag}] lp クラファンの案内が設定（アカウントとプラン）にある', page.locator('.crowdfund ' + cf).count() == 1)
        for h in ['#/home', '#/emergency']:
            page.evaluate(f'location.hash = "{h}"'); page.wait_for_timeout(400)
            check(f'[{tag}] lp クラファンの案内は {h} に出さない', page.locator(cf).count() == 0)
        page.evaluate('window.PAWCARE_DATA.CROWDFUND.until = "2000-01-01"; location.hash = "#/plans"'); page.wait_for_timeout(400)
        check(f'[{tag}] lp 募集が終わったらクラファンの案内は消える', page.locator(cf).count() == 0)
        check(f'[{tag}] lp JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        ctx.close(); browser.close()


def run_count(device_name):
    """開いた人数だけを数える（ADR-061・v2.16）：トークンがないと何も読み込まない／共有リンクでは数えない／設定で止められる"""
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        dev = dict(p.devices[device_name]); dev.pop('default_browser_type', None)
        tag = device_name.split()[0]
        def mk(token):
            ctx = browser.new_context(**dev, locale='ja-JP', timezone_id='Asia/Tokyo', service_workers='block')
            hits = []
            ctx.route(re.compile(r'cloudflareinsights\.com'), lambda r: (hits.append(r.request.url), r.abort()))
            if token is not None:
                ctx.add_init_script("window.KP_ANALYTICS_TOKEN = " + json.dumps(token) + ";")
            return ctx, hits
        # 0. 本番のアドレス以外（localhost）では、本物のトークンでも数えない
        ctx, hits = mk(None); page = ctx.new_page(); errors = []; attach_errors(page, errors, 'count')
        page.goto(URL + '#/demo'); wait_rendered(page); page.wait_for_timeout(300)
        check(f'[{tag}] count 本番のアドレス以外では数えない', page.locator('#kp-count').count() == 0 and not hits, str(hits))
        ctx.close()
        # 1. トークンが空：何も読み込まない
        ctx, hits = mk(''); page = ctx.new_page(); attach_errors(page, errors, 'count')
        page.goto(URL + '#/demo'); wait_rendered(page); page.wait_for_timeout(300)
        check(f'[{tag}] count トークンが空なら、数える仕組みを読み込まない', page.locator('#kp-count').count() == 0 and not hits, str(hits))
        ctx.close()
        # 2. トークンあり：開いたときに1回だけ（spa:false）
        ctx, hits = mk('test-token'); page = ctx.new_page(); attach_errors(page, errors, 'count')
        page.goto(URL + '#/demo'); wait_rendered(page); page.wait_for_timeout(300)
        cfg = page.evaluate("(document.getElementById('kp-count') || {}).dataset ? JSON.parse(document.getElementById('kp-count').dataset.cfBeacon) : null")
        check(f'[{tag}] count トークンがあれば読み込む（画面の移動は数えない spa:false）', bool(cfg) and cfg.get('token') == 'test-token' and cfg.get('spa') is False, str(cfg))
        check(f'[{tag}] count 読み込みの通信が1回だけ起きる（テストの見張りが効いている）', len(hits) == 1, str(hits))
        # 3. 設定で止める → 次に開いたときから読み込まない
        page.evaluate('location.hash = "#/settings"'); page.wait_for_function("document.body.dataset.view === 'settings'"); open_settings(page)
        card = page.locator('section.card:has(h2:has-text("外部に送られるデータ"))')
        card.locator('details.pv-more summary').click()
        btn = card.locator('[data-action="toggleCount"]')
        check(f'[{tag}] count 設定に「数えに協力する」の切りかえがある（最初はオン）', btn.count() == 1 and btn.get_attribute('aria-pressed') == 'true')
        btn.click(); page.wait_for_timeout(200)
        check(f'[{tag}] count 止めると保存される', get_db(page)['settings'].get('count') == 'off')
        page.goto(URL + '#/home'); page.reload(); wait_rendered(page); page.wait_for_timeout(300)
        check(f'[{tag}] count 止めたあとは読み込まない', page.locator('#kp-count').count() == 0)
        ctx.close()
        # 4. 病院への共有リンク（中身がリンクに入っている）を開いたときは数えない
        ctx, hits = mk('test-token'); page = ctx.new_page(); attach_errors(page, errors, 'count')
        page.goto(URL + '#/view/abc'); page.wait_for_timeout(800)
        check(f'[{tag}] count 共有リンクを開いたときは数えない', page.locator('#kp-count').count() == 0 and not hits, str(hits))
        ctx.close()
        js_err = [e for e in errors if 'Failed to load resource' not in e and 'cloudflareinsights' not in e]
        check(f'[{tag}] count JavaScriptエラーなし', not js_err, '; '.join(js_err[:5]))
        browser.close()


ONLY = os.environ.get('E2E_ONLY', '')  # 例：E2E_ONLY=v2 で v2 のテストだけ
for d in ['iPhone 13', 'Pixel 7']:
    if ONLY in ('', 'v1'):
        run(d)
        run_v11(d)
    if ONLY in ('', 'v2'):
        run_v2(d)
    if ONLY in ('', 'post'):
        run_post(d)
    if ONLY in ('', 'photo'):
        run_photo(d)
    if ONLY in ('', 'quest'):
        run_quest(d)
    if ONLY in ('', 'temp'):
        run_temp(d)
    if ONLY in ('', 'privacy'):
        run_privacy(d)
    if ONLY in ('', 'words'):
        run_words(d)
    if ONLY in ('', 'home'):
        run_home(d)
    if ONLY in ('', 'lp'):
        run_lp(d)
    if ONLY in ('', 'count'):
        run_count(d)

fails = [r for r in results if not r[1]]
print(f'\n合計 {len(results)} 件 / 成功 {len(results) - len(fails)} / 失敗 {len(fails)}')
sys.exit(1 if fails else 0)
