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

        # 代わりの窓口あり
        ctx = browser.new_context(**ctx_args, locale='ja-JP', timezone_id='Asia/Tokyo')
        ctx.add_init_script(FAKE)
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
        page.click('[data-action=signOut]')
        page.wait_for_selector('form[data-form=signin]')
        check(f'[{tag}] ログアウトでログインの画面に戻る', page.locator('form[data-form=signin]').count() == 1)
        check(f'[{tag}] JavaScriptエラーなし', not errors, '; '.join(errors[:5]))
        ctx.close()
        browser.close()


def run_task7(page, tag, errors):
    """Task 7 以降の試験をここに足す"""
    pass


for label, args in [('iPad', 'iPad (gen 7)'), ('PC', {'viewport': {'width': 1280, 'height': 800}})]:
    run(label, args)

fails = [r for r in results if not r[1]]
print(f'\n病院の画面：合計 {len(results)} 件 / 成功 {len(results) - len(fails)} / 失敗 {len(fails)}')
sys.exit(1 if fails else 0)
