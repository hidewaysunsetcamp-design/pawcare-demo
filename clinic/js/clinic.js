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

  const SPECIES = [['dog', '犬'], ['cat', '猫'], ['rabbit', 'うさぎ'], ['hamster', 'ハムスター'], ['bird', '鳥'], ['reptile', '爬虫類'], ['fish', '魚'], ['squirrel', 'リス'], ['insect', '昆虫'], ['other', 'その他']];
  function speciesLabel(id) { const f = SPECIES.find((x) => x[0] === id); return f ? f[1] : (id || ''); }
  const CAT = { food: 'ごはん', water: '飲水', walk: '散歩', stool: 'うんち', urine: 'おしっこ', vomit: '嘔吐', regurgitate: '吐き戻し', med: '薬', weight: '体重', mood: '様子', temp: '温度', groom: 'お手入れ', shed: '脱皮', tank: '水槽', ingest: '誤飲', note: 'メモ' };
  function ymd(d) { return d ? String(d).slice(0, 10).replace(/-/g, '/') : ''; }
  function today() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function medText(m) { return m.name + (m.how ? '　' + m.how : '') + (m.days ? '　' + m.days + '日分' : ''); }
  async function sha256hex(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  function loading(view, title) { setView(view); $app.innerHTML = (title ? '<h1>' + esc(title) + '</h1>' : '') + '<p class="loading">読み込み中…</p>'; }

  /* ───── 患者さんの一覧 ───── */
  let searchTimer = null;
  function rowsHtml(rows) {
    if (!rows.length) return '<p class="muted">見つかりません。</p>';
    return '<div class="p-head" aria-hidden="true"><span>ペット</span><span>飼い主さん</span><span>前回</span><span>前回のお薬</span></div>' + rows.map((r) =>
      '<a class="p-row" href="#/patient/' + esc(r.patient_id) + '">' +
      '<span class="p-pet"><strong>' + esc(r.pet_name) + '</strong> <small class="muted">' + esc(speciesLabel(r.species)) + '</small>' + (r.linked ? ' <span class="tag linked">つながっています</span>' : '') + '</span>' +
      '<span class="p-owner">' + esc(r.owner_name || '') + (r.owner_pet_count > 1 ? ' <span class="tag">' + esc(r.owner_pet_count) + '頭</span>' : '') + '<br><small class="muted">' + esc(r.owner_phone || '') + '</small></span>' +
      '<span class="p-last">' + (r.last_visit ? esc(ymd(r.last_visit)) + '<br><small>' + esc(r.last_symptom || '') + '</small>' : '<small class="muted">まだありません</small>') + '</span>' +
      '<span class="p-meds"><small>' + esc(r.last_meds || '') + '</small></span></a>').join('');
  }
  addRoute(/^\/patients$/, async () => {
    setView('patients');
    $app.innerHTML = '<div class="row"><h1>患者さん</h1><span class="spacer"></span><a class="btn primary" href="#/new-patient">＋ 新しい患者さん</a><a class="btn" href="#/scan">' + ic('camera') + ' QRで受付</a></div>' +
      '<form data-form="search" class="card search" role="search"><label>さがす（飼い主さん・ペットの名前・電話）<input name="q" type="search" autocomplete="off" placeholder="例：やまだ、ポチ、1111"></label></form>' +
      '<section class="card patients"><p class="loading">読み込み中…</p></section>';
    const rows = await API.patients('');
    $app.querySelector('.patients').innerHTML = rows.length ? rowsHtml(rows) : '<p class="muted">まだ患者さんが登録されていません。「QRで受付」か「新しい患者さん」から登録できます。</p>';
  });
  async function doSearch(q) {
    const box = $app.querySelector('.patients');
    if (!box) return;
    try { box.innerHTML = rowsHtml(await API.patients(q)); }
    catch (e) { box.innerHTML = '<p class="alert warn">' + esc(errText(e)) + '</p>'; }
  }

  /* ───── 患者さんの登録・直す ───── */
  let pendingScan = null; /* QRから来た要点（つぎの登録で使う） */
  function patientFormHtml(d, fromScan) {
    const sp = SPECIES.map((x) => '<option value="' + x[0] + '"' + (d.species === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('');
    return '<h1>' + (d.patient_id ? '患者さんの情報を直す' : '新しい患者さん') + '</h1>' +
      (fromScan ? '<p class="alert info">飼い主さんのQRコードから読み取りました。飼い主さんのお名前を入れて登録してください。</p>' : '') +
      '<form data-form="patient" class="card" novalidate><input type="hidden" name="patient_id" value="' + esc(d.patient_id || '') + '">' +
      '<div class="grid2"><label>飼い主さんのお名前<input name="owner_name" maxlength="60" required value="' + esc(d.owner_name || '') + '"></label>' +
      '<label>電話番号<input name="owner_phone" type="tel" maxlength="20" value="' + esc(d.owner_phone || '') + '"></label>' +
      '<label>ペットの名前<input name="pet_name" maxlength="40" required value="' + esc(d.pet_name || '') + '"></label>' +
      '<label>種類<select name="species">' + sp + '</select></label>' +
      '<label>品種<input name="breed" maxlength="40" value="' + esc(d.breed || '') + '"></label>' +
      '<label>生年月日<input name="birthday" type="date" value="' + esc(d.birthday || '') + '"></label></div>' +
      '<p class="muted small">同じ電話番号の飼い主さんがいれば、その方のペットとしてまとめます。</p>' +
      '<p class="form-error" hidden></p><div class="row"><button type="submit" class="btn primary">登録する</button><a class="btn" href="#/patients">やめる</a></div></form>';
  }
  addRoute(/^\/new-patient$/, async () => {
    setView('patient-form');
    const sc = pendingScan;
    $app.innerHTML = patientFormHtml(sc ? { pet_name: sc.data.p.n, species: SPECIES.some((x) => x[0] === sc.data.p.s) ? sc.data.p.s : 'other', breed: sc.data.p.b, birthday: sc.data.p.bd } : { species: 'dog' }, !!sc);
  });
  addRoute(/^\/edit-patient\/([\w-]+)$/, async (pid) => {
    loading('patient-form');
    const g = await API.patientGet(pid);
    pendingScan = null;
    $app.innerHTML = patientFormHtml({ patient_id: pid, owner_name: g.owner && g.owner.name, owner_phone: g.owner && g.owner.phone, pet_name: g.patient.name, species: g.patient.species, breed: g.patient.breed, birthday: g.patient.birthday });
  });
  async function savePatient(form) {
    const f = new FormData(form);
    const err = form.querySelector('.form-error');
    const g = (k) => String(f.get(k) || '').trim();
    if (!g('owner_name') || !g('pet_name')) { err.textContent = '飼い主さんとペットの名前を入れてください。'; err.hidden = false; return; }
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      const sc = g('patient_id') ? null : pendingScan;
      const req = { owner: { name: g('owner_name'), phone: g('owner_phone') }, pet: { name: g('pet_name'), species: g('species'), breed: g('breed'), birthday: g('birthday') } };
      if (g('patient_id')) req.patient_id = g('patient_id');
      if (sc && !sc.hash) req.imported = sc.summary;
      const pid = await API.patientUpsert(req);
      if (sc && sc.hash) await API.linkKey(pid, sc.hash, sc.summary);
      pendingScan = null;
      toast(sc && sc.hash ? '登録しました。飼い主さんとつながりました' : '登録しました');
      location.hash = '#/patient/' + pid;
    } catch (e) { err.textContent = errText(e); err.hidden = false; }
    finally { btn.disabled = false; }
  }

  /* ───── QRで受付（カメラ／リンクを貼り付け） ───── */
  let camStream = null;
  function stopCamera() { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } }
  addRoute(/^\/scan$/, async () => {
    setView('scan');
    const can = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    $app.innerHTML = '<h1>QRで受付</h1><div class="scan-grid">' +
      '<section class="card"><h2>' + ic('camera') + ' カメラで読む</h2><div class="cam"><video playsinline muted></video></div>' +
      (can ? '<button type="button" class="btn primary" data-action="startCamera">カメラを使う</button><p class="muted small cam-note">飼い主さんのアプリのQRコードを、枠の中に写してください。</p>'
        : '<p class="alert info cam-note">この端末ではカメラが使えません。下の「リンクを貼り付け」をお使いください。</p>') + '</section>' +
      '<section class="card"><h2>' + ic('link') + ' リンクを貼り付け</h2><form data-form="paste" novalidate><label>飼い主さんから届いたリンク<textarea name="link" rows="3" placeholder="https://kotopost.jp/#/view/..."></textarea></label>' +
      '<p class="form-error" hidden></p><button type="submit" class="btn primary">読み込む</button></form></section></div>';
  });
  async function startCamera() {
    const note = $app.querySelector('.cam-note');
    try {
      if (!window.jsQR) await loadScript('js/vendor/jsqr.js');
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const video = $app.querySelector('video');
      video.srcObject = camStream; await video.play();
      const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (!camStream || document.body.dataset.view !== 'scan') return stopCamera();
        if (video.readyState >= 2) {
          cv.width = video.videoWidth; cv.height = video.videoHeight; cx.drawImage(video, 0, 0);
          const code = window.jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
          if (code && code.data && code.data.indexOf('#/view/') >= 0) { stopCamera(); readLink(code.data, note); return; }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch (e) {
      stopCamera();
      if (note) { note.className = 'alert info cam-note'; note.textContent = 'カメラが使えませんでした。下の「リンクを貼り付け」をお使いください。'; }
    }
  }
  async function readLink(text, errEl) {
    const say = (m) => { if (errEl) { errEl.textContent = m; errEl.hidden = false; } else toast(m); };
    const i = String(text || '').indexOf('#/view/');
    if (i < 0) return say('ことぽすとの共有リンクではないようです。');
    let data = null;
    try { data = window.PAWCARE_SHARE.sanitize(await window.PAWCARE_SHARE.decode(String(text).slice(i + 7).trim())); } catch (e) { data = null; }
    if (!data) return say('リンクを読み取れませんでした。飼い主さんにもう一度作ってもらってください。');
    const summary = Object.assign({}, data); delete summary.k;
    const hash = data.k ? await sha256hex(data.k) : ''; /* 合鍵そのものはサーバーに送らない */
    try {
      if (hash) {
        const pid = await API.findByKey(hash);
        if (pid) { await API.linkKey(pid, hash, summary); toast('記録を受け取りました'); location.hash = '#/patient/' + pid; return; }
      }
      pendingScan = { data: data, hash: hash, summary: summary };
      if (location.hash === '#/new-patient') route(); else location.hash = '#/new-patient';
    } catch (e) { say(errText(e)); }
  }

  /* ───── 患者さんの画面 ───── */
  let current = null; /* {pid, data, me} */
  function importedHtml(im) {
    if (!im || typeof im !== 'object') return '';
    const p = im.p || {};
    const logs = Array.isArray(im.l) ? im.l.slice(0, 12) : [];
    const q = im.q || null;
    return '<section class="card imported"><h2>飼い主さんからの記録</h2><p class="muted small">飼い主さんがアプリでつけた記録です。' + (im.c ? esc(im.c.replace('T', ' ').replace(/-/g, '/')) + ' に作成。' : '') + '</p>' +
      (im.memo ? '<h3>問診メモ</h3><p class="pre">' + esc(im.memo) + '</p>' : '') +
      (q && q.sy && q.sy.length ? '<p><strong>気になること：</strong>' + esc(q.sy.join('、')) + (q.on ? '（' + esc(q.on) + '）' : '') + '</p>' : '') +
      (p.m ? '<h3>持病・アレルギー・薬</h3><p class="pre">' + esc(p.m) + '</p>' : '') +
      (im.lf ? '<p class="small pre">' + esc(im.lf.l || '') + (im.lf.f ? '\n' + esc(im.lf.f) : '') + '</p>' : '') +
      (logs.length ? '<h3>直近の記録</h3><ul class="logs">' + logs.map((a) => '<li><span class="muted">' + esc(String(a[0]).replace('T', ' ').slice(5).replace('-', '/')) + '</span> ' + esc(CAT[a[1]] || a[1]) + (a[2] ? ' ' + esc(a[2]) : '') + (a[3] ? '　' + esc(a[3]) : '') + '</li>').join('') + '</ul>' : '') + '</section>';
  }
  function sendState(v, linked, verified) {
    const s = v.sent;
    if (!verified) return { can: false, why: 'まだ送れません。運営の確認が済むと送れます。' };
    if (!linked) return { can: false, why: '送れません：まだつながっていません。飼い主さんがQRコードを見せるとつながります。' };
    if (!s) return { can: true, label: '飼い主に送る' };
    if (s.kind === 'withdraw') return { can: true, label: 'もう一度送る', note: '取り消しました' };
    if (s.version !== v.version) return { can: true, label: '訂正を送る', note: '送ったあとに直しました' };
    return { can: false, sent: true, note: '送りました（' + ymd(s.sent_at) + '）' };
  }
  function visitCardHtml(v, linked, verified) {
    const st = sendState(v, linked, verified);
    const sentEver = v.sent && v.sent.kind !== 'withdraw';
    return '<article class="card visit-card" data-id="' + esc(v.visit_id) + '">' +
      '<div class="row"><h3>' + esc(ymd(v.date)) + '　' + esc(v.symptom || '（症状の記入なし）') + '</h3><span class="spacer"></span>' +
      (st.note ? '<span class="tag sent">' + esc(st.note) + '</span>' : '') + '</div>' +
      (v.clinic_note ? '<div class="note-inner"><span class="label">病院だけのメモ（飼い主には届きません）</span><p class="pre">' + esc(v.clinic_note) + '</p></div>' : '') +
      (v.letter ? '<div class="note-letter"><span class="label">飼い主へのお手紙</span><p class="pre">' + esc(v.letter) + '</p></div>' : '') +
      ((v.meds || []).length ? '<ul class="meds">' + v.meds.map((m) => '<li>' + esc(medText(m)) + '</li>').join('') + '</ul>' : '') +
      (v.next_date ? '<p class="small">次の来院：' + esc(ymd(v.next_date)) + (v.next_label ? '（' + esc(v.next_label) + '）' : '') + '</p>' : '') +
      '<div class="row actions">' +
      '<button type="button" class="btn small" data-action="editVisit" data-id="' + esc(v.visit_id) + '">' + ic('edit') + ' 直す</button>' +
      (v.versions > 1 ? '<button type="button" class="btn small" data-action="showVersions" data-id="' + esc(v.visit_id) + '">直した履歴（' + esc(v.versions) + '）</button>' : '') +
      '<span class="spacer"></span>' +
      (st.sent ? '' : '<button type="button" class="btn send small" data-action="sendLetter" data-id="' + esc(v.visit_id) + '"' + (st.can ? '' : ' disabled') + '>' + esc(st.label || '飼い主に送る') + '</button>') +
      (sentEver && verified ? '<button type="button" class="btn danger small" data-action="withdrawLetter" data-id="' + esc(v.visit_id) + '">取り消しを送る</button>' : '') +
      '</div>' + (st.why ? '<p class="muted small why">' + esc(st.why) + '</p>' : '') +
      '<div class="slot"></div></article>';
  }
  addRoute(/^\/patient\/([\w-]+)$/, async (pid) => {
    loading('patient');
    const [g, m] = await Promise.all([API.patientGet(pid), API.me()]);
    me = m;
    current = { pid: pid, data: g };
    const pt = g.patient, o = g.owner || {}, linked = !!pt.linked_at;
    $app.innerHTML = '<div class="row"><a class="btn small" href="#/patients">← 一覧</a></div>' +
      '<section class="card pt-head"><div class="row"><h1>' + esc(pt.name) + ' <small class="muted">' + esc(speciesLabel(pt.species)) + (pt.breed ? '・' + esc(pt.breed) : '') + '</small></h1><span class="spacer"></span>' +
      (linked ? '<span class="tag linked">' + ic('link') + ' つながっています</span>' : '<span class="tag">まだつながっていません</span>') + '</div>' +
      '<p>飼い主：' + esc(o.name || '') + (o.phone ? '　' + esc(o.phone) : '') + (pt.birthday ? '　生年月日：' + esc(ymd(pt.birthday)) : '') + '</p>' +
      (me.verified ? '' : '<p class="alert warn">まだ飼い主さんにお手紙を送れません。運営の確認が済むと送れます。</p>') +
      '<div class="row"><a class="btn primary" href="#/visit/' + esc(pid) + '/new">' + ic('edit') + ' 診察を書く</a><a class="btn" href="#/edit-patient/' + esc(pid) + '">情報を直す</a><button type="button" class="btn" data-action="print">印刷</button></div></section>' +
      importedHtml(pt.imported) +
      '<h2>来院の記録</h2>' + (g.visits.length ? g.visits.map((v) => visitCardHtml(v, linked, me.verified)).join('') : '<p class="muted">まだ来院の記録はありません。</p>');
  });
  function findVisit(id) { return current && current.data.visits.find((v) => v.visit_id === id); }
  function showSendConfirm(el) {
    const v = findVisit(el.dataset.id); if (!v) return;
    const slot = el.closest('.visit-card').querySelector('.slot');
    slot.innerHTML = '<div class="send-confirm alert info"><strong>この内容を飼い主さんのアプリに送ります</strong>' +
      (v.letter ? '<p class="pre">' + esc(v.letter) + '</p>' : '<p class="muted">（お手紙の文はありません）</p>') +
      ((v.meds || []).length ? '<ul class="meds">' + v.meds.map((m) => '<li>' + esc(medText(m)) + '</li>').join('') + '</ul>' : '') +
      (v.next_date ? '<p>次の来院：' + esc(ymd(v.next_date)) + (v.next_label ? '（' + esc(v.next_label) + '）' : '') + '</p>' : '') +
      '<p class="small">病院だけのメモは送りません。送ったあとも、直して「訂正を送る」ことができます。</p>' +
      '<div class="row"><button type="button" class="btn send" data-action="confirmSend" data-id="' + esc(v.visit_id) + '">送る</button><button type="button" class="btn" data-action="cancelSend">やめる</button></div></div>';
  }
  async function confirmSend(el) {
    el.disabled = true;
    try { const r = await API.letterSend(el.dataset.id); toast(r.kind === 'correction' ? '訂正を送りました' : '送りました'); route(); }
    catch (e) { el.disabled = false; toast(errText(e)); }
  }
  async function withdrawLetter(el) {
    if (!confirm('このお手紙の取り消しを、飼い主さんのアプリに送りますか？\n飼い主さんのアプリには「取り消されました」と出ます。')) return;
    try { await API.letterWithdraw(el.dataset.id); toast('取り消しを送りました'); route(); }
    catch (e) { toast(errText(e)); }
  }
  async function showVersions(el) {
    const slot = el.closest('.visit-card').querySelector('.slot');
    try {
      const vs = await API.visitVersions(el.dataset.id);
      slot.innerHTML = '<div class="versions"><h4>直した履歴（新しい順）</h4>' + vs.map((x) => {
        const d = x.data || {};
        return '<details class="ver"' + '><summary>版' + esc(x.version) + '　' + esc(String(x.edited_at || '').slice(0, 16).replace('T', ' ')) + '</summary>' +
          '<p>症状：' + esc(d.symptom || '') + '</p>' + (d.clinic_note ? '<p class="pre small">病院だけのメモ：' + esc(d.clinic_note) + '</p>' : '') +
          (d.letter ? '<p class="pre">' + esc(d.letter) + '</p>' : '') + ((d.meds || []).length ? '<p class="small">お薬：' + esc(d.meds.map(medText).join('、')) + '</p>' : '') + '</details>';
      }).join('') + '</div>';
      slot.querySelectorAll('details.ver').forEach((x) => { x.open = true; });
    } catch (e) { toast(errText(e)); }
  }

  /* ───── 診察を書く（書きかけは端末に残す） ───── */
  const DRAFT_KEY = 'kotopost.clinic.draft';
  function readDraft(k) { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return d && d.k === k ? d.v : null; } catch (e) { return null; } }
  function medRowHtml(m, i) {
    return '<div class="med-row"><input name="med_name_' + i + '" maxlength="60" placeholder="お薬の名前" value="' + esc(m.name || '') + '" aria-label="お薬の名前">' +
      '<input name="med_how_' + i + '" maxlength="100" placeholder="飲ませ方（例：1日2回 朝晩）" value="' + esc(m.how || '') + '" aria-label="飲ませ方">' +
      '<input name="med_days_' + i + '" type="number" min="1" max="365" inputmode="numeric" placeholder="日数" value="' + esc(m.days || '') + '" aria-label="日数"></div>';
  }
  function visitFormData(form) {
    const f = new FormData(form), g = (k) => String(f.get(k) || '');
    const meds = [];
    form.querySelectorAll('.med-row').forEach((r, i) => {
      const n = g('med_name_' + i).trim();
      if (n) meds.push({ name: n, how: g('med_how_' + i).trim(), days: g('med_days_' + i) ? parseInt(g('med_days_' + i), 10) : null });
    });
    return { visit_id: g('visit_id') || undefined, patient_id: g('patient_id'), date: g('date'), symptom: g('symptom'), clinic_note: g('clinic_note'), letter: g('letter'), meds: meds, next_date: g('next_date') || null, next_label: g('next_label') };
  }
  addRoute(/^\/visit\/([\w-]+)\/(new|[\w-]+)$/, async (pid, vid) => {
    loading('visit');
    const g = await API.patientGet(pid);
    current = { pid: pid, data: g };
    const v = vid === 'new' ? null : g.visits.find((x) => x.visit_id === vid);
    if (vid !== 'new' && !v) throw new Error('visit not found');
    const dk = pid + '/' + vid;
    const draft = readDraft(dk);
    const d = draft || (v ? { date: v.date, symptom: v.symptom, clinic_note: v.clinic_note, letter: v.letter, meds: v.meds, next_date: v.next_date, next_label: v.next_label } : { date: today(), meds: [] });
    const meds = (d.meds && d.meds.length ? d.meds : [{}]);
    $app.innerHTML = '<div class="row"><a class="btn small" href="#/patient/' + esc(pid) + '">← ' + esc(g.patient.name) + '</a></div>' +
      '<h1>' + (v ? '診察の記録を直す' : '診察を書く') + '　<small class="muted">' + esc(g.patient.name) + '</small></h1>' +
      (draft ? '<p class="alert info">書きかけを戻しました。</p>' : '') +
      (v && v.sent && v.sent.kind !== 'withdraw' ? '<p class="alert warn">この記録はもう飼い主さんに送っています。直したら「訂正を送る」で知らせてください。</p>' : '') +
      '<form data-form="visit" class="card" novalidate data-draft="' + esc(dk) + '"><input type="hidden" name="patient_id" value="' + esc(pid) + '"><input type="hidden" name="visit_id" value="' + esc(v ? v.visit_id : '') + '">' +
      '<div class="grid2"><label>日付<input type="date" name="date" value="' + esc(d.date || today()) + '"></label><label>症状・来院の理由<input name="symptom" maxlength="200" value="' + esc(d.symptom || '') + '"></label></div>' +
      '<label class="lbl-inner">病院だけのメモ（飼い主には届きません）<textarea name="clinic_note" maxlength="4000" rows="4">' + esc(d.clinic_note || '') + '</textarea></label>' +
      '<label class="lbl-letter">飼い主へのお手紙（送ると飼い主さんのアプリに届きます）<textarea name="letter" maxlength="4000" rows="4" placeholder="例：お薬を3日分お出ししました。吐いたらお電話ください。">' + esc(d.letter || '') + '</textarea></label>' +
      '<div class="row"><h3>お薬</h3><span class="spacer"></span><button type="button" class="btn small" data-action="copyMeds">前回の薬を同じ内容で書く</button></div>' +
      '<div class="med-rows">' + meds.map(medRowHtml).join('') + '</div><button type="button" class="btn small" data-action="addMed">＋ お薬を足す</button>' +
      '<div class="grid2" style="margin-top:12px"><label>次の来院<input type="date" name="next_date" value="' + esc(d.next_date || '') + '"></label><label>次の来院の内容<input name="next_label" maxlength="60" placeholder="例：再診・ワクチン" value="' + esc(d.next_label || '') + '"></label></div>' +
      '<p class="form-error" hidden></p><div class="row"><button type="submit" class="btn primary">保存する</button>' +
      (v ? '<button type="button" class="btn danger" data-action="deleteVisit" data-id="' + esc(v.visit_id) + '">この記録を消す</button>' : '') + '</div></form>';
  });
  function saveDraft(form) {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ k: form.dataset.draft, v: visitFormData(form), at: Date.now() })); } catch (e) { /* 容量不足：画面の入力は残る */ }
  }
  function setMeds(form, meds) {
    const box = form.querySelector('.med-rows');
    box.innerHTML = (meds.length ? meds : [{}]).map(medRowHtml).join('');
    saveDraft(form);
  }
  async function saveVisit(form) {
    const err = form.querySelector('.form-error');
    const v = visitFormData(form);
    if (!v.date) { err.textContent = '日付を入れてください。'; err.hidden = false; return; }
    saveDraft(form);
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await API.visitSave(v);
      localStorage.removeItem(DRAFT_KEY);
      toast('保存しました');
      location.hash = '#/patient/' + v.patient_id;
    } catch (e) { err.textContent = errText(e); err.hidden = false; }
    finally { btn.disabled = false; }
  }
  async function deleteVisit(el) {
    if (!confirm('この来院の記録を消しますか？\n記録は一覧から見えなくなります（カルテとして、消したことも含めて保管されます）。')) return;
    try { await API.visitDelete(el.dataset.id); localStorage.removeItem(DRAFT_KEY); toast('消しました'); location.hash = '#/patient/' + current.pid; }
    catch (e) { toast(errText(e)); }
  }

  /* ───── 操作 ───── */
  const actions = {
    signOut: () => doSignOut(),
    reload: () => route(),
    startCamera: () => startCamera(),
    editVisit: (el) => { location.hash = '#/visit/' + current.pid + '/' + el.dataset.id; },
    sendLetter: (el) => { if (!el.disabled) showSendConfirm(el); },
    confirmSend: (el) => confirmSend(el),
    cancelSend: (el) => { el.closest('.slot').innerHTML = ''; },
    withdrawLetter: (el) => withdrawLetter(el),
    showVersions: (el) => showVersions(el),
    deleteVisit: (el) => deleteVisit(el),
    print: () => window.print(),
    addMed: (el) => { const form = el.closest('form'); const box = form.querySelector('.med-rows'); const n = box.querySelectorAll('.med-row').length; if (n >= 20) return; box.insertAdjacentHTML('beforeend', medRowHtml({}, n)); },
    copyMeds: (el) => {
      const form = el.closest('form');
      const vid = form.querySelector('[name=visit_id]').value;
      const prev = current && current.data.visits.find((v) => v.visit_id !== vid && (v.meds || []).length);
      if (!prev) return toast('前回のお薬の記録がありません');
      setMeds(form, prev.meds.map((m) => ({ name: m.name, how: m.how, days: m.days })));
      toast(ymd(prev.date) + 'のお薬を入れました。量と日数を確かめてください');
    }
  };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || !actions[el.dataset.action]) return;
    e.preventDefault();
    actions[el.dataset.action](el, e);
  });
  const forms = {
    signin: doSignIn,
    search: (form) => doSearch(String(new FormData(form).get('q') || '')),
    patient: savePatient,
    visit: saveVisit,
    paste: (form) => readLink(String(new FormData(form).get('link') || ''), form.querySelector('.form-error'))
  };
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form || !forms[form.dataset.form]) return;
    e.preventDefault();
    forms[form.dataset.form](form, e);
  });
  document.addEventListener('input', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    if (form.dataset.form === 'search') { clearTimeout(searchTimer); searchTimer = setTimeout(() => doSearch(String(e.target.value || '')), 250); }
    if (form.dataset.form === 'visit') saveDraft(form);
  });
  window.addEventListener('hashchange', () => { stopCamera(); route(); });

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
