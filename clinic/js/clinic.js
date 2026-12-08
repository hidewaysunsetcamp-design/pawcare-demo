/* ことぽすと for 病院：受付・診察室で使う画面（v2.3）。
 * 方針「飼い主の不安と、医師の負担を少なくする」。
 * - 病院の記録（カルテ）は Supabase に置き、読み書きはすべて記録つきの関数を通す（api.js）。
 * - 飼い主に届くのは「お手紙」だけ。病院だけのメモは届かない。
 * - 画面に出す文字はすべて esc() を通す。QR・リンクから来たデータは PAWCARE_SHARE.sanitize で確かめる。 */
(function () {
  'use strict';
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC_MAP[c]); }
  const I = window.PAWCARE_ICONS;
  function ic(name) { return I && I.has && I.has(name) ? '<span class="ico" aria-hidden="true">' + I.svg(name) + '</span>' : ''; }
  const $app = document.getElementById('app');
  const $header = document.querySelector('.c-header');
  const $nav = document.querySelector('.c-nav');
  const $toast = document.getElementById('toast');
  const cfg = window.KP_CLINIC_CONFIG || {};
  let API = window.PAWCARE_CLINIC_API || null;
  let me = null;

  function setView(v) { document.body.dataset.view = v; }
  let toastTimer = null;
  function toast(msg) {
    $toast.textContent = msg; $toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $toast.hidden = true; }, 3200);
  }
  /* うまくいかなかったときの言葉。技術の言葉は出さない */
  function errText(e) {
    const m = String(e && e.message || e || '');
    if (/offline|fetch|network|load failed|timeout|abort/i.test(m)) return 'インターネットにつながっていません。つながってからもう一度お試しください（入力した内容は消えません）。';
    if (/Invalid login/i.test(m)) return 'メールアドレスかパスワードが違います。';
    if (/not a clinic member/.test(m)) return 'この病院のメンバーとして登録されていません。院長にご確認ください。';
    if (/clinic not verified/.test(m)) return 'まだ送れません。運営の確認が済むと送れます。';
    if (/not linked/.test(m)) return 'まだつながっていません。飼い主さんがQRコードを見せるとつながります。';
    if (/nothing changed/.test(m)) return '前に送った内容から変わっていません。';
    if (/too long/.test(m)) return '文字が多すぎます。短くしてください。';
    if (/days out of range/.test(m)) return 'お薬の日数は1〜365日で入れてください。';
    if (/name required/.test(m)) return '名前を入れてください。';
    if (/date required/.test(m)) return '日付を入れてください。';
    return 'うまくいきませんでした。もう一度お試しください。';
  }
  function isOffline(e) { return /offline|fetch|network|load failed|timeout|abort/i.test(String(e && e.message || e || '')); }

  function loadScript(src) {
    return new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ng(new Error('offline')); document.head.appendChild(s); });
  }

  /* ───── 画面：準備中・ログイン ───── */
  function renderWait() {
    setView('wait');
    $header.hidden = true;
    $app.innerHTML = '<section class="card wait"><h1>ことぽすと for 病院</h1><p>準備中です。</p><p class="muted small">ご案内した病院から順番に使えるようになります。</p></section>';
  }
  function renderSignIn(msg) {
    setView('signin');
    $header.hidden = true;
    $app.innerHTML = '<section class="card signin"><h1>' + ic('hospital') + ' ことぽすと for 病院</h1>' +
      '<form data-form="signin" novalidate>' +
      '<label>メールアドレス<input name="email" type="email" autocomplete="username" required></label>' +
      '<label>パスワード<input name="password" type="password" autocomplete="current-password" required></label>' +
      '<p class="form-error"' + (msg ? '' : ' hidden') + '>' + esc(msg || '') + '</p>' +
      '<button type="submit" class="btn primary" style="width:100%">ログイン</button></form>' +
      '<p class="muted small">ご招待した病院の方だけが使えます。パスワードを忘れたときは院長にお知らせください。</p></section>';
  }
  async function doSignIn(form) {
    const f = new FormData(form);
    const err = form.querySelector('.form-error');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await API.signIn(String(f.get('email') || '').trim(), String(f.get('password') || ''));
      await afterSignIn();
    } catch (e) {
      err.textContent = errText(e); err.hidden = false;
    } finally { btn.disabled = false; }
  }
  async function afterSignIn() {
    me = await API.me();
    $header.hidden = false;
    document.getElementById('clinicName').textContent = me.clinic_name || '';
    $nav.innerHTML = '<a class="btn small" href="#/patients">' + ic('pets') + ' 患者さん</a>' +
      '<a class="btn small" href="#/scan">' + ic('camera') + ' QRで受付</a>' +
      '<button type="button" class="btn small" data-action="signOut">ログアウト</button>';
    if (!location.hash || location.hash === '#/') location.hash = '#/patients';
    else route();
  }
  async function doSignOut() {
    try { await API.signOut(); } catch (e) { /* 圏外でも画面はログインに戻す */ }
    me = null;
    history.replaceState(null, '', location.pathname);
    renderSignIn();
  }

  /* ───── 画面の切りかえ ───── */
  const routes = [];
  function addRoute(re, fn) { routes.push([re, fn]); }
  async function route() {
    if (!me) return;
    const h = location.hash.replace(/^#/, '') || '/patients';
    for (const r of routes) {
      const m = h.match(r[0]);
      if (m) {
        try { await r[1].apply(null, m.slice(1)); }
        catch (e) { $app.innerHTML = '<section class="card"><p class="alert warn">' + esc(errText(e)) + '</p><button type="button" class="btn" data-action="reload">もう一度読み込む</button></section>'; }
        $app.focus({ preventScroll: true });
        return;
      }
    }
    location.hash = '#/patients';
  }

  /* ───── 患者さんの一覧 ───── */
  addRoute(/^\/patients$/, async () => {
    setView('patients');
    $app.innerHTML = '<h1>患者さん</h1><section class="card patients"><p class="muted">読み込み中…</p></section>';
    const rows = await API.patients('');
    $app.querySelector('.patients').innerHTML = rows.length ? rows.length + '件' : '<p class="muted">まだ患者さんが登録されていません。</p>';
  });

  /* ───── 操作 ───── */
  const actions = {
    signOut: () => doSignOut(),
    reload: () => route()
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || !actions[el.dataset.action]) return;
    e.preventDefault();
    actions[el.dataset.action](el, e);
  });
  const forms = { signin: doSignIn };
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form || !forms[form.dataset.form]) return;
    e.preventDefault();
    forms[form.dataset.form](form, e);
  });
  window.addEventListener('hashchange', route);

  /* ───── 起動 ───── */
  async function boot() {
    if (!API) {
      if (!cfg.url || !cfg.anonKey) return renderWait();
      try { await loadScript('js/vendor/supabase.js'); API = window.PAWCARE_CLINIC_API_MAKE(cfg); }
      catch (e) { return renderWait(); }
    }
    let s = null;
    try { s = await API.session(); } catch (e) { s = null; }
    if (!s) return renderSignIn();
    try { await afterSignIn(); } catch (e) { renderSignIn(errText(e)); }
  }
  window.__KP_CLINIC__ = { esc: esc };
  boot();
})();
