/* ことぽすと アプリ本体（依存ライブラリなし・静的ホスティング用） */
'use strict';

(function () {
  const D = window.PAWCARE_DATA;
  const T = window.PAWCARE_TRIAGE;
  const PG = window.PAWCARE_PAGES;
  const I = window.PAWCARE_ICONS;
  const PH = window.PAWCARE_PHOTOS;
  let pendingPhotos = []; /* 開いている入力欄で選んだ、まだ保存していない写真 */
  /* 使い方チュートリアル（ADR-051・オーナーのモックどおり）：8つのクエストを順番に。
     やってみるとクリア、クリアすると次へ。はじめての人は、全部クリアするまで一部の画面に鍵がかかる */
  const QUESTS = [
    { n: 1, title: 'うちの子を登録しよう', desc: 'まずは家族の紹介から。名前と種類を入れるだけ、ログインは不要です。', guide: '「登録する」をタップしてみて。', go: 'home' },
    { n: 2, title: '＋から2タップで記録', desc: '記録の入口は下の真ん中の「＋」ひとつ。押して、選ぶ。それで終わりです。', guide: '下の大きな＋ボタンを押して、記録をひとつ選んでみて！', go: 'home' },
    { n: 3, title: '「記録」画面を眺めよう', desc: 'つけた記録は「記録」に新しい順で並びます。タップすると、くわしく見たり直したりできます。', guide: '下の「記録」を開いて、記録をひとつタップしてみて。', here: '記録をひとつタップしてみて。くわしく見たり、直したりできるよ。', go: 'logs' },
    { n: 4, title: '問診に答えてみよう', desc: '病院で聞かれることを、順番に選ぶだけ。答えがそのまま先生へのメモにまとまります。', guide: '下の「問診」を開いてみて。質問に答えていくだけだよ。', here: '質問に答えていくだけ。まずは1問目を選んでみて！', go: 'interview' },
    { n: 5, title: '先生へ、そのまま見せよう', desc: '記録の要点はQRコードで渡せます。受付で見せるだけで、言葉で説明しなくても伝わります。', guide: '下の「うちの子」を開いて、「病院に共有」からQRコードを作ってみて。', here: '「病院に共有」を押して、QRコードを作ってみて。', go: 'pets' },
    { n: 6, title: 'もしもカードを見よう', desc: '持病・アレルギー・かかりつけを1枚に。家族や預け先にすぐ見せられます。', guide: 'ホームの「もしもカード」を開いてみて。', go: 'card' },
    { n: 7, title: '緊急時の案内を見よう', desc: 'あわてたときほど、次の一手を順番に。電話のボタンはいつでも見えています。', guide: '右上の赤い「緊急時」を押して、場所を覚えておいてね。', go: 'emergency' },
    { n: 8, title: 'お知らせを設定しよう', desc: 'お薬・ワクチン・健診の日を予定に入れておくと、忘れにくくなります。', guide: 'ホームの「そのほか」にある「予定」を開いてみて。', here: '「＋ 予定」から、お薬やワクチンの予定をひとつ入れてみて。', go: 'reminders' }
  ];
  /* はじめての人は、全部クリアするまで鍵。緊急時・問診・もしもカード・記録・設定は、命やデータに関わるので最初からひらく */
  const TOUR_LOCKABLE = ['weight', 'nutrition', 'reminders', 'visits', 'book', 'guide', 'avatar'];
  let questFollow = false; /* これまでの人が「はじめる」を押したら、画面に案内を出す */
  let questFinalePending = false;
  function catIcon(cat) { return I ? I.forCat(cat) : ''; }
  /* 絵文字のかわりに使う単色アイコン（v1.26） */
  function ic(name, cls) { return I ? I.svg(name, cls) : ''; }
  const APP_VERSION = '2.16.3';
  const RESEARCH_TERMS_V = 1; // 研究・開発への協力の説明文の版。文を変えたら上げる（同意はやり直し）
  const STORAGE_KEY = 'pawcare.v1';
  const MS_ICONS = ['star', 'groom', 'paw', 'home', 'cake', 'sprout', 'car'];

  /* ============================================================
   * ユーティリティ
   * ============================================================ */
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  }
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  /* 'YYYY-MM-DDTHH:mm'（端末のローカル時刻）で保存する */
  function toLocalInput(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function nowLocal() { return toLocalInput(new Date()); }
  function todayStr() { return nowLocal().slice(0, 10); }
  function parseLocal(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s || '');
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  function fmtDateHeading(dateStr) {
    const d = parseLocal(dateStr);
    if (!d) return dateStr;
    let label = (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WEEK[d.getDay()] + '）';
    if (dateStr === todayStr()) label = '今日 ' + label;
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (dateStr === toLocalInput(y).slice(0, 10)) label = '昨日 ' + label;
    if (d.getFullYear() !== new Date().getFullYear()) label = d.getFullYear() + '年' + label;
    return label;
  }
  function fmtDateTime(s) {
    const d = parseLocal(s);
    if (!d) return s || '';
    return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtShort(s) {
    const d = parseLocal(s);
    if (!d) return s || '';
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function ageText(birthday) {
    const b = parseLocal(birthday);
    if (!b) return '';
    const n = new Date();
    let months = (n.getFullYear() - b.getFullYear()) * 12 + (n.getMonth() - b.getMonth());
    if (n.getDate() < b.getDate()) months -= 1;
    if (months < 0) return '';
    const y = Math.floor(months / 12), m = months % 12;
    if (y === 0) return m + 'か月';
    return y + '歳' + (m ? m + 'か月' : '');
  }
  function speciesOf(id) { return D.SPECIES.find((s) => s.id === id) || D.SPECIES[D.SPECIES.length - 1]; }
  /* 数値の記録の単位（体重 kg・体温 ℃）。高い・低いの判定はしない */
  function valueText(cat, v, tight) {
    if (!v) return '';
    const u = cat === 'weight' ? 'kg' : cat === 'bodytemp' ? '℃' : '';
    return v + (u ? (tight || cat === 'bodytemp' ? '' : ' ') + u : '');
  }
  function categoryOf(id) { return D.CATEGORIES.find((c) => c.id === id) || D.CATEGORIES[D.CATEGORIES.length - 1]; }
  function sexLabel(id) { const s = D.SEXES.find((x) => x.id === id); return s ? s.label : ''; }
  function optionsHtml(list, selected, placeholder) {
    let html = placeholder ? '<option value="">' + esc(placeholder) + '</option>' : '';
    list.forEach((item) => {
      const value = typeof item === 'string' ? item : item.id;
      const label = typeof item === 'string' ? item : item.label;
      html += '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>';
    });
    return html;
  }

  /* ============================================================
   * データ保存（localStorage）
   * ============================================================ */
  function emptyDb() {
    return {
      version: 1,
      pets: [],
      logs: [],
      memos: [],
      reminders: [],
      foods: [],
      visits: [],
      care: [],
      milestones: [],
      settings: { activePetId: null, hospital: { name: '', phone: '', note: '' }, night: { name: '', phone: '', note: '' }, owner: { name: '', phone: '' }, backupContact: { name: '', relation: '', phone: '' }, lastBackupAt: null, theme: 'light', themeV: 2, account: { email: '', session: '', ent: null, at: 0 }, aiConsent: { agreed: false, at: null }, cloudBackup: { at: 0, bytes: 0 }, tour: { q: {}, hide: false, lock: false } }
    };
  }
  let db = emptyDb();
  let storageOk = true;

  function normalizeDb(raw) {
    const base = emptyDb();
    if (!raw || typeof raw !== 'object') return base;
    base.pets = Array.isArray(raw.pets) ? raw.pets.filter((p) => p && p.id && p.name) : [];
    const petIds = new Set(base.pets.map((p) => p.id));
    base.logs = Array.isArray(raw.logs) ? raw.logs.filter((l) => l && l.id && petIds.has(l.petId) && l.datetime) : [];
    /* 写真（v2.5）：番号だけを持つ。決まった形の番号だけ、3つまで */
    base.logs.forEach((l) => {
      const ph = Array.isArray(l.photos) ? l.photos.filter((x) => PH && PH.isId(x)).slice(0, PH ? PH.MAX_PER_LOG : 0) : [];
      if (ph.length) l.photos = ph; else delete l.photos;
    });
    base.pets.forEach((pp) => { if (!(PH && PH.isId(pp.photoId))) delete pp.photoId; });
    base.memos = Array.isArray(raw.memos) ? raw.memos.filter((m) => m && m.id && m.text) : [];
    base.foods = Array.isArray(raw.foods) ? raw.foods.filter((f) => f && f.id && petIds.has(f.petId) && f.name) : [];
    base.reminders = Array.isArray(raw.reminders) ? raw.reminders.filter((r) => r && r.id && petIds.has(r.petId) && r.dueAt) : [];
    const s = raw.settings || {};
    base.settings.activePetId = petIds.has(s.activePetId) ? s.activePetId : (base.pets[0] ? base.pets[0].id : null);
    base.settings.hospital = Object.assign(base.settings.hospital, s.hospital || {});
    base.settings.night = Object.assign(base.settings.night, s.night || {});
    base.settings.dailyTime = /^\d\d:\d\d$/.test(s.dailyTime || '') ? s.dailyTime : '';
    base.settings.sound = s.sound === 'off' ? 'off' : 'on';
    base.settings.count = s.count === 'off' ? 'off' : 'on';
    base.settings.haptic = s.haptic === 'off' ? 'off' : 'on';
    /* v2（2026-12-07）：明るい配色を標準に。以前の標準（ダーク）は一度だけ明るい配色に切りかえ、選び直したダークは残す */
    base.settings.theme = (s.themeV === 2 && s.theme === 'dark') ? 'dark' : 'light';
    base.settings.themeV = 2;
    const rc = s.research || {};
    base.settings.research = (rc.agreed === true && rc.v === RESEARCH_TERMS_V && typeof rc.at === 'string' && !isNaN(Date.parse(rc.at))) ? { agreed: true, at: rc.at, v: RESEARCH_TERMS_V } : { agreed: false, at: null, v: RESEARCH_TERMS_V };
    /* AIを使う同意（v1.28） */
    const aic = s.aiConsent;
    base.settings.aiConsent = (aic && typeof aic === 'object' && aic.agreed === true && typeof aic.at === 'string' && !isNaN(Date.parse(aic.at)))
      ? { agreed: true, at: aic.at } : { agreed: false, at: null };
    /* クラウドバックアップの状態（v1.28）。合言葉と鍵はここには入れない */
    const cb = s.cloudBackup;
    base.settings.cloudBackup = (cb && typeof cb === 'object')
      ? { at: typeof cb.at === 'number' && isFinite(cb.at) ? Math.round(cb.at) : 0, bytes: typeof cb.bytes === 'number' ? Math.round(cb.bytes) : 0 }
      : { at: 0, bytes: 0 };
    /* アカウント（v1.27）。保存データも外から来た値として形を確かめる */
    const ac = s.account;
    if (ac && typeof ac === 'object') {
      const e = ac.ent, st = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
      base.settings.account = {
        email: st(ac.email, 254), session: st(ac.session, 200),
        at: typeof ac.at === 'number' && isFinite(ac.at) ? Math.round(ac.at) : 0,
        ent: (e && typeof e === 'object' && (e.plan === 'pro' || e.plan === 'family' || e.plan === 'free'))
          ? { plan: e.plan, status: st(e.status, 30), periodEnd: typeof e.periodEnd === 'number' ? Math.round(e.periodEnd) : 0, exp: typeof e.exp === 'number' ? Math.round(e.exp) : 0 }
          : null
      };
    } else base.settings.account = { email: '', session: '', ent: null, at: 0 };
    /* 問診の下書き（v2案5）。保存データも「外から来た値」として形を確かめて使う */
    const dr = s.ivDraft;
    if (dr && typeof dr === 'object' && typeof dr.step === 'number' && dr.step >= 1 && dr.step <= 9 &&
        dr.a && typeof dr.a === 'object' && typeof dr.at === 'string' && !isNaN(Date.parse(dr.at))) {
      const da = dr.a, str = (v) => (typeof v === 'string' ? v.slice(0, 2000) : '');
      const ex = {};
      if (da.extra && typeof da.extra === 'object' && !Array.isArray(da.extra)) {
        Object.keys(da.extra).slice(0, 40).forEach((k) => { if (typeof da.extra[k] === 'string') ex[String(k).slice(0, 60)] = da.extra[k].slice(0, 200); });
      }
      base.settings.ivDraft = { step: Math.round(dr.step), at: dr.at, a: {
        petId: typeof da.petId === 'string' ? da.petId : '',
        symptoms: Array.isArray(da.symptoms) ? da.symptoms.filter((x) => typeof x === 'string').slice(0, 40) : [],
        symptomOther: str(da.symptomOther), onset: str(da.onset), onsetDetail: str(da.onsetDetail),
        frequency: str(da.frequency), duration: str(da.duration), appetite: str(da.appetite), water: str(da.water),
        energy: str(da.energy), breathing: str(da.breathing), notes: str(da.notes), extra: ex,
        includeLogs: da.includeLogs !== false
      } };
    }
    base.settings.owner = Object.assign(base.settings.owner, s.owner || {});
    const tr = (s.tour && typeof s.tour === 'object') ? s.tour : {};
    const trQ = (tr.q && typeof tr.q === 'object') ? tr.q : {};
    base.settings.tour = { q: {}, hide: tr.hide === true, lock: tr.lock === true };
    QUESTS.forEach((m) => { const x = trQ[m.n]; if (typeof x === 'number' && isFinite(x) && x > 0) base.settings.tour.q[m.n] = x; });
    base.settings.backupContact = Object.assign(base.settings.backupContact, s.backupContact || {});
    if (raw.game && Array.isArray(raw.game.medals)) base.game = { medals: raw.game.medals.filter((x) => typeof x === 'string').slice(0, 50), lv: Math.max(1, +raw.game.lv || 1) };
    base.care = Array.isArray(raw.care) ? raw.care.filter((c) => c && c.id && petIds.has(c.petId) && c.date) : [];
    /* 体重のあゆみに出す、飼い主さんが書き足した出来事（v2）。決まった形だけ受け取る */
    base.milestones = Array.isArray(raw.milestones) ? raw.milestones.filter((m) => m && typeof m.id === 'string' && petIds.has(m.petId) && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && typeof m.title === 'string' && m.title.trim())
      .slice(0, 500).map((m) => ({ id: m.id.slice(0, 40), petId: m.petId, date: m.date, title: m.title.trim().slice(0, 40), icon: MS_ICONS.indexOf(m.icon) >= 0 ? m.icon : 'star' })) : [];
    base.pets.forEach((pp) => { if (pp.homeDate && !/^\d{4}-\d{2}-\d{2}$/.test(pp.homeDate)) delete pp.homeDate; });
    /* 病院からのお手紙のポスト（v2.3）。合鍵の形が違えば消し、番号は0以上の整数に */
    base.pets.forEach((pp) => {
      if (typeof pp.postKey !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(pp.postKey)) delete pp.postKey;
      pp.postSeq = Number.isInteger(pp.postSeq) && pp.postSeq >= 0 ? pp.postSeq : 0;
      if (!pp.postKey) pp.postSeq = 0;
      /* 作り直した古い合鍵（最後に受け取って、病院側で無効にするまで覚えておく） */
      pp.postOld = Array.isArray(pp.postOld) ? pp.postOld.filter((o) => o && typeof o.key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(o.key))
        .slice(-5).map((o) => ({ key: o.key, seq: Number.isInteger(o.seq) && o.seq >= 0 ? o.seq : 0 })) : [];
      if (!pp.postOld.length) delete pp.postOld;
    });
    base.visits = Array.isArray(raw.visits) ? raw.visits.filter((v) => v && v.id && petIds.has(v.petId) && v.date) : [];
    /* 受診の「その後」（v1.28）。決まった値以外は入れない */
    base.visits.forEach((v) => {
      const o = v.outcome;
      if (o && typeof o === 'object' && ['better', 'same', 'worse', 'again', 'skip'].indexOf(o.state) >= 0) {
        v.outcome = { state: o.state, memo: typeof o.memo === 'string' ? o.memo.slice(0, 500) : '', at: typeof o.at === 'string' ? o.at : '' };
      } else delete v.outcome;
      /* 病院から届いた記録の印（v2.3） */
      const c = v.clinic;
      if (c && typeof c === 'object' && typeof c.ref === 'string' && /^[0-9a-f-]{36}$/.test(c.ref)) {
        const st = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
        v.clinic = { ref: c.ref, verified: c.verified === true, status: ['ok', 'corrected', 'withdrawn'].indexOf(c.status) >= 0 ? c.status : 'ok',
          history: Array.isArray(c.history) ? c.history.slice(-10).filter((h) => h && typeof h === 'object').map((h) => ({ letter: st(h.letter, 4000), meds: postMeds(h.meds), next_date: /^\d{4}-\d{2}-\d{2}$/.test(h.next_date || '') ? h.next_date : '' })) : [] };
      } else delete v.clinic;
    });
    base.settings.lastBackupAt = s.lastBackupAt || null;
    return base;
  }

  /* 病院から届いた薬の一覧を、決まった形だけ受け取る（v2.3） */
  function postMeds(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 20).filter((m) => m && typeof m === 'object' && typeof m.name === 'string' && m.name.trim()).map((m) => {
      const d = parseInt(m.days, 10);
      return { id: typeof m.id === 'string' ? m.id.slice(0, 40) : uid(), name: m.name.trim().slice(0, 60), how: typeof m.how === 'string' ? m.how.trim().slice(0, 100) : '', days: d >= 1 && d <= 365 ? d : '' };
    });
  }
  function loadDb() {
    try {
      const testKey = STORAGE_KEY + '.test';
      localStorage.setItem(testKey, '1');
      localStorage.removeItem(testKey);
    } catch (e) {
      storageOk = false;
      showBanner('この端末・ブラウザの設定ではデータを保存できません（プライベートブラウズ等）。入力内容はページを閉じると消えます。', 'error');
      return;
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    try {
      db = normalizeDb(JSON.parse(raw));
    } catch (e) {
      /* 壊れたデータは消さずに退避しておく */
      try { localStorage.setItem(STORAGE_KEY + '.corrupt.' + Date.now(), raw); } catch (e2) { /* 容量不足時は退避できない */ }
      db = emptyDb();
      showBanner('保存データを読み込めませんでした。元のデータは端末内に退避しました。バックアップから復元できます。', 'error');
    }
  }

  function persist() {
    if (!storageOk) return true; /* 保存不可モード：メモリ上のみで動作 */
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      return true;
    } catch (e) {
      const quota = e && (e.name === 'QuotaExceededError' || e.code === 22);
      showBanner(quota
        ? '端末の保存容量が不足しているため保存できませんでした。不要な記録を削除するか、バックアップを書き出してください。'
        : '保存中にエラーが発生しました（' + esc(e && e.message) + '）。', 'error');
      return false;
    }
  }

  /* 変更をまとめて実行し、保存に失敗したら元に戻す */
  function commit(mutator) {
    const before = JSON.stringify(db);
    mutator();
    if (!persist()) {
      db = JSON.parse(before);
      toast('保存できませんでした');
      return false;
    }
    bkAuto();
    return true;
  }

  function getPet(id) { return db.pets.find((p) => p.id === id) || null; }
  function activePet() {
    let p = getPet(db.settings.activePetId);
    if (!p && db.pets.length) { p = db.pets[0]; db.settings.activePetId = p.id; }
    return p;
  }
  function logsSorted(list) {
    /* 新しい順。同じ分に記録したときは、あとから入れたものを先に出す */
    return list.slice().sort((a, b) => (a.datetime < b.datetime ? 1 : a.datetime > b.datetime ? -1
      : ((a.createdAt || '') < (b.createdAt || '') ? 1 : (a.createdAt || '') > (b.createdAt || '') ? -1 : 0)));
  }

  /* ============================================================
   * 画面共通部品
   * ============================================================ */
  const $app = document.getElementById('app');
  const $sheet = document.getElementById('sheet');
  const $sheetTitle = document.getElementById('sheetTitle');
  const $sheetBody = document.getElementById('sheetBody');
  const $toast = document.getElementById('toast');
  const $banner = document.getElementById('storageBanner');

  function showBanner(msg, type) {
    $banner.innerHTML = '<span>' + msg + '</span><button type="button" class="icon-btn" data-action="closeBanner" aria-label="閉じる">' + ic('x') + '</button>';
    $banner.className = 'storage-banner ' + (type || '');
    $banner.hidden = false;
  }

  let toastTimer = null;
  let toastActions = [];
  function toast(msg, actions) {
    toastActions = actions || [];
    let html = '<span>' + esc(msg) + '</span>';
    toastActions.forEach((a, i) => { html += '<button type="button" data-toast-action="' + i + '">' + esc(a.label) + '</button>'; });
    $toast.innerHTML = html;
    $toast.hidden = false;
    clearTimeout(toastTimer);
    $toast.classList.remove('out');
    toastTimer = setTimeout(() => { $toast.classList.add('out'); toastTimer = setTimeout(() => { $toast.hidden = true; $toast.classList.remove('out'); }, 200); }, toastActions.length ? 6000 : 2800);
  }

  function openSheet(title, html, onReady) {
    $sheetTitle.textContent = title;
    $sheetBody.innerHTML = html;
    $sheet.hidden = false;
    document.body.classList.add('no-scroll');
    if (PH) PH.hydrate($sheetBody);
    if (onReady) onReady($sheetBody);
    applyQuestSpot();
  }
  function closeSheet() {
    closePhotoViewer();
    if (pendingPhotos.length) { pendingPhotos = []; sweepPhotos(); }
    $sheet.hidden = true;
    $sheetBody.innerHTML = '';
    document.body.classList.remove('no-scroll');
    applyQuestSpot();
  }

  /* その子の絵のURL（線画に差し替えていない動物はこれまでの絵） */
  function avatarUrlOf(p) {
    /* v2.5：うちの子の写真をアイコンにしているときは、その写真（端末の中にだけある） */
    const pu = p && p.photoId && PH ? PH.urlSync(p.photoId) : '';
    if (pu) return pu;
    const A2 = window.PAWCARE_AVATAR;
    return A2 && A2.imgUrl ? A2.imgUrl(p) : 'img/avatars/other.webp';
  }
  function petChips(selectedId, action) {
    if (db.pets.length < 2) return '';
    return '<div class="chips scroll-x" role="tablist">' + db.pets.map((p) =>
      '<button type="button" class="chip' + (p.id === selectedId ? ' active' : '') + '" data-action="' + action + '" data-id="' + esc(p.id) + '">' +
      '<span class="chip-av" aria-hidden="true"><img src="' + esc(avatarUrlOf(p)) + '" alt=""></span>' + esc(p.name) + '</button>').join('') + '</div>';
  }

  function logItemHtml(l, showPet, swipe) {
    const c = categoryOf(l.category);
    const pet = getPet(l.petId);
    let detail = '';
    if ((l.category === 'weight' || l.category === 'bodytemp') && l.value) detail += '<span class="log-value">' + esc(l.value) + (l.category === 'weight' ? ' kg' : ' ℃') + '</span>';
    if (l.ingest && ingestSummary(l)) detail += '<span class="log-memo">' + esc(ingestSummary(l)) + '</span>';
    if (l.memo) detail += '<span class="log-memo">' + esc(l.memo) + '</span>';
    if (l.photos && l.photos.length) detail += '<span class="log-photos" aria-label="写真' + l.photos.length + '枚">' + l.photos.map((id) => '<img data-photo="' + esc(id) + '" alt="">').join('') + '</span>';
    return '<li' + (swipe ? ' class="swipe-row"' : '') + '>' + (swipe ? '<button type="button" class="swipe-del" data-action="swipeDeleteLog" data-id="' + esc(l.id) + '" tabindex="-1">削除</button>' : '') + '<button type="button" class="log-item" data-action="editLog" data-id="' + esc(l.id) + '">' +
      '<span class="log-time">' + esc(l.datetime.slice(11, 16)) + '</span>' +
      '<span class="log-dot" style="--c:' + c.color + '" aria-hidden="true">' + catIcon(c.id) + '</span>' +
      '<span class="log-main"><span class="log-cat">' + esc(c.label) +
      (showPet && pet ? '<small class="log-pet">' + esc(pet.name) + '</small>' : '') + '</span>' + detail + '</span>' +
      '<span class="chev" aria-hidden="true">›</span></button></li>';
  }

  function groupedLogsHtml(logs, showPet, swipe) {
    if (!logs.length) return '<p class="empty">記録はまだありません。</p>';
    let html = '';
    let current = null;
    logsSorted(logs).forEach((l) => {
      const day = l.datetime.slice(0, 10);
      if (day !== current) {
        if (current !== null) html += '</ul>';
        html += '<h3 class="day-head">' + esc(fmtDateHeading(day)) + '</h3><ul class="log-list">';
        current = day;
      }
      html += logItemHtml(l, showPet, swipe);
    });
    return html + '</ul>';
  }

  function recentLogs(petId, hours) {
    const since = toLocalInput(new Date(Date.now() - hours * 3600 * 1000));
    return logsSorted(db.logs.filter((l) => l.petId === petId && l.datetime >= since));
  }

  const localNotice = '<p class="notice-small">' + ic('lock') + ' データはこの端末のブラウザ内にのみ保存されます。他の端末とは自動で同期されません。定期的に「設定」からバックアップしてください。</p>';

  /* ============================================================
   * ルーティング
   * ============================================================ */
  const VIEWS = ['home', 'logs', 'interview', 'pets', 'emergency', 'settings', 'reminders', 'nutrition', 'card', 'visits', 'book', 'game', 'plans', 'guide', 'avatar', 'about', 'legal', 'account', 'ai', 'weight', 'tour'];
  let currentView = 'home';
  let lastView = '';
  let lastNonEmView = '';
  let isRerender = false;
  const M = window.PAWCARE_MOTION;
  M.sheetDrag(document.querySelector('.sheet-panel'), () => closeSheet());
  function go(view) {
    if (location.hash !== '#/' + view) location.hash = '#/' + view;
    else render();
  }
  function viewFromHash() {
    const v = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
    if (v.indexOf('view/') === 0) return 'view';
    if (v.indexOf('card/') === 0) return 'cardview';
    if (v.indexOf('import/') === 0) return 'import';
    return VIEWS.indexOf(v) >= 0 ? v : 'home';
  }
  /* 画面を描いたあとの小さな仕掛け（電話の帯の出し入れなど） */
  let dockObserver = null;
  function afterRender() {
    decorateLocks();
    applyQuestSpot();
    if (dockObserver) { dockObserver.disconnect(); dockObserver = null; }
    if (PH) PH.hydrate($app);
    if (currentView === 'emergency') { setupEmergency(); return; }
    if (currentView === 'weight') setupWeight();
    if (currentView === 'plans') setupPlans();
    const dock = document.getElementById('callDock'), top = document.querySelector('.call-first');
    if (dock && top && 'IntersectionObserver' in window) {
      dockObserver = new IntersectionObserver((es) => { dock.classList.toggle('show', !es[0].isIntersecting); });
      dockObserver.observe(top);
    } else if (dock) dock.classList.add('show');
  }
  /* ボトムナビのアイコンを1度だけ描く */
  function paintNavIcons() {
    if (!I) return;
    document.querySelectorAll('.ico[data-icon]').forEach((el) => { if (!el.firstChild) el.innerHTML = I.svg(el.dataset.icon); });
  }
  function render() {
    paintNavIcons();
    applyTheme();
    /* デモ用リンク（#/demo）：まだデータがない端末ではサンプルデータを入れてホームを開く */
    if ((location.hash || '').replace(/^#\/?/, '') === 'demo') {
      history.replaceState(null, '', location.pathname + location.search + '#/home');
      if (!db.pets.length) { loadSample(); return; }
    }
    /* はじめて来た人（ペット未登録・行き先の指定なし）には、先にサービスの紹介を見せる */
    if (!location.hash && !db.pets.length) { history.replaceState(null, '', location.pathname + location.search + '#/about'); }
    currentView = viewFromHash();
    document.querySelectorAll('.bottom-nav [data-nav]').forEach((b) => {
      const on = b.dataset.nav === currentView;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.body.dataset.view = currentView;
    paintFab(currentView);
    const navView = ['reminders', 'nutrition', 'card', 'visits', 'import', 'book', 'game', 'plans', 'guide', 'avatar', 'about', 'legal', 'account', 'ai', 'weight', 'tour'].indexOf(currentView) >= 0 ? 'home' : currentView;
    document.querySelectorAll('.bottom-nav [data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === navView));
    const fn = { home: renderHome, logs: renderLogs, interview: renderInterview, pets: renderPets, emergency: renderEmergency, settings: renderSettings, reminders: renderReminders, nutrition: renderNutrition, view: renderSharedView, card: renderCard, cardview: renderCardView, visits: renderVisits, import: renderImport, book: renderBook, game: renderGame, plans: renderPlans, guide: renderGuide, avatar: renderAvatar, about: renderAbout, legal: renderLegal, account: renderAccount, ai: renderAI, weight: renderWeight, tour: renderTour }[currentView];
    if (CALM_VIEWS.indexOf(currentView) >= 0) stopCelebrations();
    else if (currentView !== lastView) { const c = document.getElementById('celebrate'); if (c) c.remove(); document.querySelectorAll('.confetti').forEach((x) => x.remove()); }
    const locked = tourLocked(currentView);
    let body = locked ? lockedPageHtml(currentView) : fn();
    if (!locked && currentView !== 'home' && currentView !== 'tour' && questShowing()) {
      /* 緊急時・問診などの落ち着いた画面では、中身を先に見せて案内は一番下に置く */
      body = CALM_VIEWS.indexOf(currentView) >= 0 ? body + questBarHtml() : questBarHtml() + body;
    }
    $app.innerHTML = body + (PG && ['settings', 'about', 'legal', 'plans', 'account'].indexOf(currentView) >= 0 ? PG.footerHtml() : '');
    window.scrollTo(0, 0);
    afterRender();
    if (!locked && currentView === 'card') questDone(6);
    if (!locked && currentView === 'emergency') questDone(7);
    if (questFinalePending && celebrationAllowed()) { questFinalePending = false; setTimeout(showQuestFinale, 400); }
    if (currentView !== lastView && currentView !== 'emergency' && !isRerender) M.enter($app);
    if (currentView !== 'emergency') lastNonEmView = currentView;
    lastView = currentView;
    if (['view', 'cardview'].indexOf(currentView) < 0) checkGameNews();
  }
  function rerender() {
    const y = window.scrollY;
    isRerender = true;
    try { render(); } finally { isRerender = false; }
    window.scrollTo(0, y);
  }

  /* ============================================================
   * ホーム
   * ============================================================ */
  function renderHome() {
    const pet = activePet();
    let html = '';
    if (!pet) {
      html += '<section class="card welcome"><h1>ことぽすとへようこそ</h1>' +
        '<p>毎日の記録をつけておくと、体調が悪いときに動物病院へ正確に伝えられます。まずは、うちの子を登録しましょう。</p>' +
        '<button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button>' +
        '<button type="button" class="btn ghost block" data-action="loadSample">サンプルデータで試してみる</button>' +
        '<button type="button" class="btn ghost block" data-nav="about">ことぽすとについて（できること・料金）</button></section>';
      return html + localNotice;
    }
    /* v2（2026-12-07 見本どおり）：顔ぶれ → うちの子（小さめ・背景なし） → タイルを敷きつめた一覧。
       記録は下の「＋」に集約。AIはヘッダーのマーク、体調の相談は「問診」タブから */
    const A = window.PAWCARE_AVATAR;
    const sp = speciesOf(pet.species);
    const g = gameStats();
    const L = levelOf(g.exp);
    const calm = !!homeDangerBanner(pet);
    const said = avatarLines(pet, calm);
    const reacting = avReact && avReact.petId === pet.id && Date.now() < avReact.until && !calm;
    const ds = dailyState(pet);
    const d0 = new Date(), hr = d0.getHours();
    const hello = hr < 10 ? 'おはよう！' : hr < 18 ? 'こんにちは！' : 'こんばんは！';
    html += '<div class="pets-row">' + petGroupHtml(pet.id) + '<span class="hello">' + (d0.getMonth() + 1) + '月' + d0.getDate() + '日（' + WEEK[d0.getDay()] + '）　' + hello + '</span></div>';
    html += homeDangerBanner(pet);
    /* はじめての人は、チュートリアルを一番上に出す */
    const questTop = questState().lock;
    if (questTop) html += questTileHtml();
    const ringC = 282.7, ringOff = ds.goal.length ? ringC * (1 - ds.done.length / ds.goal.length) : ringC;
    html += '<section class="stage v2' + (calm ? ' calm' : '') + '">' +
      '<div class="stage-top"><button type="button" class="lv-chip game-bar" data-nav="game" aria-label="レベル' + L.lv + '、がんばり記録を開く"><span class="lv-n">Lv.' + L.lv + '</span><span class="gb-track"><span style="width:' + Math.round(L.cur / L.need * 100) + '%"></span></span></button>' +
      '<span class="streak-chip' + (g.streak.current ? '' : ' off') + '" aria-label="連続記録' + g.streak.current + '日">' + ic('flame') + ' ' + g.streak.current + '</span>' +
      '</div>' +
      '<p class="bubble" id="avBubble" aria-live="polite">' + esc(reacting ? avReact.text : said[0]) + '</p>' +
      '<div class="stage-pet"><svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45" class="ring-bg"/><circle cx="50" cy="50" r="45" class="ring-fg" stroke-dasharray="' + ringC + '" stroke-dashoffset="' + ringOff.toFixed(1) + '"/></svg>' +
      '<button type="button" class="av-btn' + (reacting ? ' react react-' + (avReact.kind || 'joy') : '') + '" data-action="petTap" aria-label="' + esc(pet.name) + 'をなでる">' + A.html(pet, { size: 96, label: pet.name + 'のアバター' }) + '</button></div>' +
      '<div class="stage-name"><h1>' + esc(pet.name) + '</h1><p class="muted">' +
      esc([pet.breed || sp.label, ageText(pet.birthday)].filter(Boolean).join('・')) + '</p></div></section>';
    html += '<div class="bento">';
    if (!questTop) html += questTileHtml();
    html += careListHtml(pet);
    /* 今日の流れ（今日つけた記録）は「今日のお世話」と同じまとまり（ADR-054）。取り消しもここから */
    if (db.logs.some((l) => l.petId === pet.id && l.datetime.slice(0, 10) === todayStr())) html += timelineHtml(pet);
    html += weightTileHtml(pet);
    html += stickerTileHtml(pet);
    /* 期限が近い予定 */
    const due = sortedReminders(db.reminders.filter((r) => r.petId === pet.id && !r.done && r.dueAt >= toLocalInput(new Date(Date.now() - 24 * 3600000))))[0];
    if (due) {
      const dd = parseLocal(due.dueAt);
      html += '<button type="button" class="tile wide next-tile" data-nav="reminders"><span class="cal" aria-hidden="true">' + (dd.getMonth() + 1) + '<small>月</small>' + dd.getDate() + '</span>' +
        '<span class="next-txt"><b>' + esc(due.title || reminderTypeOf(due.type).label) + '</b><span>' + esc(fmtShort(due.dueAt)) + '</span></span><span class="chev" aria-hidden="true">›</span></button>';
    }
    html += outcomeAskHtml(pet);
    html += '<div class="divider" aria-hidden="true">' + ic('paw') + '</div>';
    /* もしもの備え（ADR-054）：もしもカードと、もしもの準備の進み具合を1つのブロックに */
    html += '<div class="moshimo-block">';
    html += '<button type="button" class="tile card-tile" data-nav="card"><h3>' + ic('card') + ' もしもカード</h3><p>持病・アレルギー・薬を<br>すぐ見せられます</p><small>' + (cardDone(pet) ? '作成済み' : esc(pet.name) + 'の情報から自動で作られます') + '</small></button>';
    const prep = preparednessHtml(pet);
    if (prep) {
      const m = /(\d+) \/ (\d+)/.exec(prep);
      html += '<button type="button" class="tile wide notice-row" data-action="openPrep"><span class="nr-ic" aria-hidden="true">' + ic('kit') + '</span><span class="grow"><strong>もしもの準備</strong> ' + (m ? m[1] + ' / ' + m[2] + '　あと' + (m[2] - m[1]) + 'つ' : '') + (m ? '<span class="progress slim" aria-hidden="true"><span style="width:' + Math.round(m[1] / m[2] * 100) + '%"></span></span>' : '') + '</span><span class="chev" aria-hidden="true">›</span></button>';
    }
    html += '</div>';
    const more = [['book', 'book', '健康手帳'], ['visits', 'hospital', '受診の記録'], ['nutrition', 'bowl', 'ごはん'], ['reminders', 'clock', '予定'], ['guide', 'guide', '飼い方のめやす'], ['@handoff', 'family', '引き継ぐ']];
    html += '<section class="tile wide more-tile"><h3>' + ic('grid') + ' そのほか</h3><div class="tiles">' + more.map((t) => '<button type="button" class="mtile" ' + (t[0][0] === '@' ? 'data-action="' + t[0].slice(1) + '"' : 'data-nav="' + t[0] + '"') + '><span class="tile-ic" aria-hidden="true">' + ic(t[1]) + '</span>' + esc(t[2]) + '</button>').join('') + '</div></section>';
    html += '</div>';
    html += adSlotHtml('home');
    return html + localNotice;
  }

  /* 記録から「すぐ病院へ」の一覧に当てはまる様子が分かるときだけ、ホームの一番上に出す。
     回数などからアプリが危険度を決めることはしない（診断にあたるため） */
  /* 今日のお世話（v1.13）：その子の毎日の目標と、今日できたもの */
  function dailyGoal(pet) {
    const q = D.QUICK[pet.species] || D.QUICK.other;
    const custom = Array.isArray(pet.daily) ? pet.daily.filter((c) => q.indexOf(c) >= 0).slice(0, 6) : [];
    return (custom.length ? custom : (D.DAILY[pet.species] || D.DAILY.other)).filter((c) => q.indexOf(c) >= 0);
  }
  function dailyState(pet, day) {
    const d = day || todayStr();
    const goal = dailyGoal(pet);
    const doneSet = new Set(db.logs.filter((l) => l.petId === pet.id && l.datetime.slice(0, 10) === d).map((l) => l.category));
    const done = goal.filter((c) => doneSet.has(c));
    return { goal: goal, done: done, left: goal.length - done.length, perfect: goal.length > 0 && done.length === goal.length };
  }
  function perfectDayCount() {
    let n = 0;
    db.pets.forEach((p) => {
      const goal = dailyGoal(p); if (!goal.length) return;
      const byDay = {};
      db.logs.forEach((l) => { if (l.petId === p.id) (byDay[l.datetime.slice(0, 10)] = byDay[l.datetime.slice(0, 10)] || new Set()).add(l.category); });
      Object.keys(byDay).forEach((d) => { if (goal.every((c) => byDay[d].has(c))) n++; });
    });
    return n;
  }
  /* 今日のお世話（タイル）。丸をタップするとそのまま記録できる */
  function careListHtml(pet) {
    const st = dailyState(pet);
    if (!st.goal.length) return '';
    return '<section class="tile wide care' + (st.perfect ? ' perfect' : '') + '"><h3>' + ic('sun') + ' ' + (st.perfect ? '今日のお世話 パーフェクト！' : '今日のお世話') +
      '<span class="daily-count">' + st.done.length + ' / ' + st.goal.length + '</span></h3>' +
      '<ul class="care-list">' + st.goal.map((c) => {
        const cat = categoryOf(c), done = st.done.indexOf(c) >= 0;
        return '<li><button type="button" class="care-row' + (done ? ' done' : '') + '" data-action="quick" data-cat="' + c + '" aria-label="' + esc(cat.label) + (done ? '（記録ずみ）' : 'を記録') + '"><span class="care-ic" style="--c:' + cat.color + '" aria-hidden="true">' + catIcon(c) + '</span>' +
          '<span class="care-label">' + esc(cat.label) + '</span></button></li>';
      }).join('') + '</ul><button type="button" class="link small" data-action="editDaily">お世話の項目を変える</button></section>';
  }
  /* 顔ぶれ（重なった丸い顔）。押すとその子に切りかわる */
  function petGroupHtml(selectedId, noAdd) {
    const list = db.pets.slice().sort((a, b) => (a.id === selectedId ? -1 : b.id === selectedId ? 1 : 0));
    return '<div class="ag" role="tablist" aria-label="うちの子をえらぶ">' + list.map((p) =>
      '<button type="button" class="chip' + (p.id === selectedId ? ' active' : '') + '" role="tab" aria-selected="' + (p.id === selectedId) + '" data-action="selectPet" data-id="' + esc(p.id) + '"><img src="' + esc(avatarUrlOf(p)) + '" alt=""><span class="sr-only">' + esc(p.name) + '</span>' + (p.id === selectedId ? '<span class="dot" aria-hidden="true"></span>' : '') + '</button>').join('') +
      (noAdd ? '' : '<button type="button" class="add" data-action="newPet" aria-label="うちの子を追加">' + ic('plus') + '</button>') + '</div>';
  }
  /* 体重のタイル：いまの体重・前回との差・小さな線。押すと「体重のあゆみ」 */
  function weightSeries(pet) {
    return logsSorted(db.logs.filter((l) => l.petId === pet.id && l.category === 'weight' && l.value && !isNaN(+l.value))).reverse().map((l) => ({ d: l.datetime, w: +l.value }));
  }
  function weightTileHtml(pet) {
    if ((D.QUICK[pet.species] || []).indexOf('weight') < 0) return '';
    const ws = weightSeries(pet);
    const cur = ws.length ? ws[ws.length - 1].w : (pet.weight ? +pet.weight : null);
    let spark = '', delta = '';
    if (ws.length >= 2) {
      const pts = ws.slice(-8), lo = Math.min.apply(null, pts.map((p) => p.w)), hi = Math.max.apply(null, pts.map((p) => p.w));
      const y = (w) => hi === lo ? 19 : 32 - (w - lo) / (hi - lo) * 26;
      const xy = pts.map((p, i) => (i / (pts.length - 1) * 116 + 2).toFixed(1) + ',' + y(p.w).toFixed(1));
      spark = '<svg class="spark" viewBox="0 0 120 38" aria-hidden="true"><polyline points="' + xy.join(' ') + '"/><circle cx="' + xy[xy.length - 1].split(',')[0] + '" cy="' + xy[xy.length - 1].split(',')[1] + '" r="4"/></svg>';
      const df = Math.round((ws[ws.length - 1].w - ws[ws.length - 2].w) * 100) / 100;
      delta = '<span class="delta">前回より ' + (df > 0 ? '+' : df < 0 ? '−' : '±') + Math.abs(df) + 'kg</span>';
    }
    return '<button type="button" class="tile weight-tile" data-nav="weight"><h3>' + ic('weight') + ' 体重</h3>' +
      '<span class="big-num">' + (cur != null ? esc(String(cur)) + '<small>kg</small>' : '<small>まだ記録なし</small>') + '</span>' + delta + spark + '</button>';
  }
  /* シール帳の小さなタイル（今月）。押すと記録の画面のシール帳へ */
  function stickerTileHtml(pet) {
    const t = todayStr();
    const mine = new Set(db.logs.filter((l) => l.petId === pet.id && l.datetime.slice(0, 7) === t.slice(0, 7)).map((l) => l.datetime.slice(0, 10)));
    const dim = new Date(+t.slice(0, 4), +t.slice(5, 7), 0).getDate();
    let cells = '';
    for (let d = 1; d <= dim; d++) {
      const ds = t.slice(0, 8) + pad(d);
      cells += '<span class="' + (mine.has(ds) ? 'on' : '') + (ds === t ? ' today' : '') + '">' + (mine.has(ds) ? ic('paw') : '') + '</span>';
    }
    return '<button type="button" class="tile sticker-tile" data-nav="logs" aria-label="シール帳 今月' + mine.size + '枚"><h3>' + ic('star') + ' シール帳 <b>' + mine.size + '</b></h3><span class="stickers" aria-hidden="true">' + cells + '</span></button>';
  }
  /* 達成度のメーター：半円に並んだ丸いバー（15本）。できた割合だけオレンジになる */
  /* 達成度のメーター：お世話の数と同じ本数のバーを半円に並べる。できた数だけ色がつくので、残りが数えられる */
  function gaugeHtml(done, total) {
    const N = Math.max(1, Math.min(total, 8));
    const cx = 100, cy = 100, r = 72;
    const sw = N <= 4 ? 20 : N <= 6 ? 17 : 13;
    const gap = N > 1 ? (N <= 6 ? 10 : 7) : 0;
    const span = (180 - gap * (N - 1)) / N;
    const cap = (sw / 2) / r * 180 / Math.PI;
    const draw = Math.max(span - cap * 2, 0.5);
    const at = (deg) => [cx + r * Math.cos(deg * Math.PI / 180), cy - r * Math.sin(deg * Math.PI / 180)];
    let segs = '';
    for (let i = 0; i < N; i++) {
      const a = at(180 - i * (span + gap) - cap), b = at(180 - i * (span + gap) - cap - draw);
      segs += '<path class="g-seg' + (i < done ? ' on' : '') + '" style="--i:' + i + '" d="M' + a[0].toFixed(1) + ' ' + a[1].toFixed(1) +
        'A' + r + ' ' + r + ' 0 0 1 ' + b[0].toFixed(1) + ' ' + b[1].toFixed(1) + '"/>';
    }
    const left = total - done;
    return '<div class="gauge" role="progressbar" aria-label="今日のお世話の進み具合" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + done + '" aria-valuetext="' + total + '個のうち' + done + '個できました' + (left > 0 ? '。あと' + left + '個です' : '') + '">' +
      '<svg viewBox="0 0 200 116" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-width="' + sw + '">' + segs + '</g></svg>' +
      '<div class="g-num"><strong>' + done + '<small> / ' + total + '</small></strong><span>' + (left > 0 ? 'あと' + left + 'つ' : 'ぜんぶできた！') + '</span></div></div>';
  }
  function editDailyHtml(pet) {
    const goal = dailyGoal(pet);
    const opts = (D.QUICK[pet.species] || D.QUICK.other).filter((c) => ['ingest', 'weight', 'vomit', 'regurgitate', 'other'].indexOf(c) < 0);
    return '<form data-form="daily"><p class="muted small">毎日つけたい記録を選んでください（1〜6こ）。全部できたら「パーフェクト」です。</p>' +
      '<div class="check-list">' + opts.map((c) => '<label class="check-row"><input type="checkbox" name="d_' + c + '"' + (goal.indexOf(c) >= 0 ? ' checked' : '') + '><span class="ck-ic" aria-hidden="true">' + catIcon(c) + '</span><span>' + esc(categoryOf(c).label) + '</span></label>').join('') + '</div>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">保存</button>' +
      '<button type="button" class="btn ghost block" data-action="resetDaily">おすすめに戻す</button></div></form>';
  }
  /* シール帳：記録した日にうちの子のシールが1枚。お世話を全部できた日は金のふち。今日のシールは初めて見たときだけ弾んで貼られる */
  function stickerBookHtml(pet) {
    const t = todayStr(), y = +t.slice(0, 4), m = +t.slice(5, 7);
    const first = new Date(y, m - 1, 1), daysIn = new Date(y, m, 0).getDate(), pad = first.getDay();
    const mine = new Set(db.logs.filter((l) => l.petId === pet.id && l.datetime.slice(0, 7) === t.slice(0, 7)).map((l) => l.datetime.slice(0, 10)));
    const key = 'kp.sb.' + pet.id + '.' + t;
    let pop = false;
    if (mine.has(t) && celebrationAllowed(pet)) { try { pop = !sessionStorage.getItem(key); sessionStorage.setItem(key, '1'); } catch (e) { pop = false; } }
    let cells = '', count = 0, gold = 0;
    for (let i = 0; i < pad; i++) cells += '<li class="sb-cell sb-pad' + ((i % 2) ? ' alt' : '') + '" aria-hidden="true"></li>';
    for (let d = 1; d <= daysIn; d++) {
      const ds = t.slice(0, 8) + String(d).padStart(2, '0'), idx = pad + d - 1;
      const alt = ((Math.floor(idx / 7) + idx % 7) % 2) ? ' alt' : '';
      if (mine.has(ds)) {
        const perfect = dailyState(pet, ds).perfect; count++; if (perfect) gold++;
        const tilt = ((d * 37) % 21) - 10;
        cells += '<li class="sb-cell has' + alt + (perfect ? ' gold' : '') + (ds === t ? ' today' : '') + (ds === t && pop ? ' pop' : '') + '" aria-label="' + d + '日 シール' + (perfect ? '（金）' : '') + '"><span class="sb-sticker" style="--r:' + tilt + 'deg">' + window.PAWCARE_AVATAR.html(pet, { size: 34, static: true, label: '' }) + '</span></li>';
      } else {
        const future = ds > t;
        cells += '<li class="sb-cell' + alt + (future ? ' future' : '') + (ds === t ? ' today' : '') + '" aria-label="' + d + '日' + (future ? '' : ' シールなし') + '">' + (ds === t ? '<button type="button" class="sb-today" data-action="newLog" aria-label="今日の記録をしてシールをもらう">きょう</button>' : '<span class="sb-day">' + d + '</span>') + '</li>';
      }
    }
    return '<section class="card sticker-book"><div class="row-between"><h2>' + esc(pet.name) + 'のシール帳 ' + m + '月</h2><span class="sb-count">' + count + '枚</span></div>' +
      '<p class="small muted">記録した日にシールが1枚。お世話を全部できた日は金のシールになります。' + (gold ? '今月の金のシール ' + gold + '枚。' : '') + '</p>' +
      '<ol class="sb-grid">' + ['日', '月', '火', '水', '木', '金', '土'].map((w) => '<li class="sb-wd" aria-hidden="true">' + w + '</li>').join('') + cells + '</ol></section>';
  }
  /* Atomsのように、数字の下に「次に何をするか」が分かる短い一文。病気の判断はしない */
  /* v2案2：右下の「＋」から出るクイックシート。親指の届く範囲だけで記録が終わる */
  function openQuickSheet() {
    const pet = activePet();
    if (!pet) return openPetForm({});
    const ds = dailyState(pet);
    const cats = (D.QUICK[pet.species] || D.QUICK.other).map(categoryOf);
    openSheet('なにを記録する？', '<p class="muted small">' + esc(pet.name) + '・押したらすぐ記録されます</p>' +
      '<div class="qsheet">' + cats.map((c) => '<button type="button" class="quick-btn' + (c.id === 'ingest' ? ' warn' : '') + '" data-action="quick" data-cat="' + c.id + '"' + (ds.goal.indexOf(c.id) >= 0 ? ' data-goal="' + (ds.done.indexOf(c.id) >= 0 ? 'done' : 'todo') + '"' : '') + ' style="--c:' + c.color + '">' +
        '<span class="qi" aria-hidden="true">' + catIcon(c.id) + '</span>' + esc(c.id === 'ingest' ? '誤食かも' : c.label) + '<small class="qs">' + esc(quickStatText(pet.id, c.id)) + '</small></button>').join('') + '</div>' +
      '<button type="button" class="btn ghost block" data-action="newLog">' + ic('edit') + ' 日時・メモを入力して記録</button>');
  }
  /* 「＋」はいつでも下の真ん中に出す */
  function paintFab() {
    const el = document.getElementById('fab');
    if (el) el.hidden = false;
  }
  /* v2案6：もしもカードをホーム最上部に常駐させる（緊急時に探させない） */
  function cardBarHtml(pet) {
    const done = cardDone(pet);
    return '<button type="button" class="card-bar" data-nav="card">' +
      '<span class="cb-ic" aria-hidden="true">' + (I ? I.svg('card') : '') + '</span>' +
      '<span class="cb-txt"><strong>もしもカード</strong><small>' + esc(pet.name) + 'の情報から' + (done ? '作成済み' : '自動で作られます') + '・タップで開く</small></span>' +
      '<span class="chev" aria-hidden="true">›</span></button>';
  }
  /* v2案1：今日の流れ。記録するとここに1行増える（新しいものが先頭） */
  function timelineHtml(pet) {
    const today = logsSorted(db.logs.filter((l) => l.petId === pet.id && l.datetime.slice(0, 10) === todayStr()));
    let h = '<section class="card tl-card"><div class="row-between"><h2>今日の流れ</h2>' +
      (today.length ? '<button type="button" class="link" data-nav="logs">すべて見る</button>' : '<span class="muted small">記録するとここに増えます</span>') + '</div>';
    if (!today.length) return h + '<p class="empty">今日の記録はまだありません。</p></section>';
    h += '<ol class="tl">' + today.slice(0, 8).map((l, i) => {
      const c = categoryOf(l.category);
      const detail = [valueText(l.category, l.value), l.memo].filter(Boolean).join('・');
      return '<li><button type="button" class="tl-item log-item' + (i === 0 ? ' tl-new' : '') + '" data-action="editLog" data-id="' + esc(l.id) + '">' +
        '<span class="tl-dot" style="--c:' + (i === 0 ? 'var(--coral)' : c.color) + '" aria-hidden="true"></span>' +
        '<span class="tl-time">' + esc(l.datetime.slice(11, 16)) + '</span>' +
        '<span class="tl-body"><strong>' + esc(c.label) + '</strong>' + (detail ? '<small>' + esc(detail) + '</small>' : '') + '</span></button></li>';
    }).join('') + '</ol>';
    if (today.length > 8) h += '<button type="button" class="link" data-nav="logs">ほか' + (today.length - 8) + '件</button>';
    return h + '</section>';
  }
  /* v2案4：今週の様子。記録の「数」だけを出す（体調の良し悪しは判断しない：ADR-007） */
  function weekBarsHtml(pet) {
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(new Date(Date.now() - i * 86400000));
    const wk = ['日', '月', '火', '水', '木', '金', '土'];
    const mine = db.logs.filter((l) => l.petId === pet.id);
    const counts = days.map((d) => mine.filter((l) => l.datetime.slice(0, 10) === toLocalInput(d).slice(0, 10)).length);
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total) return '';
    const max = Math.max.apply(null, counts) || 1;
    return '<section class="card wk-card"><div class="row-between"><h2>今週の様子</h2><span class="wk-total">' + total + '件</span></div>' +
      '<p class="muted small">この7日間に記録した数です。</p>' +
      '<div class="wk-bars">' + days.map((d, i) => {
        const today = i === days.length - 1;
        return '<div class="wk-col"><span class="wk-bar' + (today ? ' now' : '') + '" style="--h:' + Math.round(counts[i] / max * 100) + '%" role="img" aria-label="' +
          (d.getMonth() + 1) + '月' + d.getDate() + '日（' + wk[d.getDay()] + '）' + counts[i] + '件"></span><span class="wk-wd">' + wk[d.getDay()] + '</span></div>';
      }).join('') + '</div></section>';
  }
  function weekMapHtml(pet) {
    const items = dailyGoal(pet).slice();
    if ((D.QUICK[pet.species] || []).indexOf('weight') >= 0) items.push('weight');
    if (!items.length) return '';
    const days = [];
    for (let i = 6; i >= 0; i--) days.push(toLocalInput(new Date(Date.now() - i * 86400000)).slice(0, 10));
    const wk = ['日', '月', '火', '水', '木', '金', '土'];
    const mine = db.logs.filter((l) => l.petId === pet.id);
    const rows = items.map((c) => {
      const ls = mine.filter((l) => l.category === c);
      const set = new Set(ls.map((l) => l.datetime.slice(0, 10)));
      const n7 = ls.filter((l) => l.datetime.slice(0, 10) >= days[0]).length;
      const prevStart = toLocalInput(new Date(Date.now() - 13 * 86400000)).slice(0, 10);
      const nPrev = ls.filter((l) => l.datetime.slice(0, 10) >= prevStart && l.datetime.slice(0, 10) < days[0]).length;
      const last = logsSorted(ls)[0];
      let note;
      if (!last) note = 'まだ記録がありません';
      else {
        const ld = last.datetime.slice(0, 10);
        const lastTxt = ld === days[6] ? '今日' : ld === days[5] ? 'きのう' : (ld >= days[0] ? wk[new Date(ld + 'T12:00').getDay()] + '曜日' : fmtShort(last.datetime).split(' ')[0]);
        note = '最後の記録は' + lastTxt + (c === 'weight' && last.value ? '（' + last.value + 'kg）' : '') + (nPrev && n7 !== nPrev ? '・記録は先週より' + Math.abs(n7 - nPrev) + '回' + (n7 > nPrev ? '多い' : '少ない') : '');
      }
      const cat = categoryOf(c);
      return '<li><span class="wm-ic" aria-hidden="true">' + catIcon(cat.id) + '</span><span class="wm-main"><span class="wm-title">' + esc(cat.label) + 'の記録 <b>今週' + n7 + '回</b></span><small>' + esc(note) + '</small></span>' +
        '<span class="wm-dots" aria-hidden="true">' + days.map((d) => '<i class="' + (set.has(d) ? 'on' : '') + '"></i>').join('') + '</span></li>';
    }).join('');
    return '<section class="card week-map"><div class="row-between"><h2>今週の記録</h2><span class="small muted">' + esc(wk[new Date(days[0] + 'T12:00').getDay()]) + '〜' + esc(wk[new Date(days[6] + 'T12:00').getDay()]) + '</span></div><ul class="wm-list">' + rows + '</ul></section>';
  }

  /* お祝いを出してよいか：出す直前に、今いる画面と危険の案内をもう一度確かめる（CLAUDE.md 決まり6） */
  const CALM_VIEWS = ['emergency', 'interview', 'card', 'cardview', 'view'];
  function celebrationAllowed(pet) {
    if (CALM_VIEWS.indexOf(currentView) >= 0) return false;
    const p = pet || activePet();
    return !(p && homeDangerBanner(p));
  }
  /* 緊急時などの画面に入ったら、お祝い・紙吹雪・お知らせ・音をすべて止める */
  function stopCelebrations() {
    const c = document.getElementById('celebrate'); if (c) c.remove();
    document.querySelectorAll('.confetti').forEach((x) => x.remove());
    $toast.hidden = true;
    M.silence();
  }

  /* パーフェクトのお祝い画面（Duolingoのレッスン完了のように）。危険の案内中は出さない */
  function celebratePerfect(pet) {
    const A = window.PAWCARE_AVATAR;
    const g = gameStats();
    const old = document.getElementById('celebrate'); if (old) old.remove();
    document.querySelectorAll('.kp-stamp').forEach((x) => x.remove()); /* はんこは画面に1つだけ */
    const box = document.createElement('div');
    box.id = 'celebrate'; box.className = 'celebrate'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', '今日のお世話パーフェクト');
    box.innerHTML = '<div class="cel-inner"><div class="cel-av">' + A.html(pet, { size: 190, label: pet.name + 'のアバター' }) + '</div>' +
      '<div class="cel-card"><p class="cel-title">パーフェクト！</p><p class="cel-sub">' + esc(pet.name) + 'の今日のお世話、全部できたね</p>' +
      '<ul class="cel-done">' + dailyGoal(pet).map((c) => '<li>' + catIcon(c) + ' ' + esc(categoryOf(c).label) + '</li>').join('') + '</ul>' +
      '<span class="paw-stamp" aria-hidden="true">' + M.pawStamp + '</span></div>' +
      '<div class="cel-stats"><div><b>+20</b> EXP</div><div>' + ic('flame') + '<b>' + g.streak.current + '</b>日連続</div><div>' + ic('star') + 'パーフェクト<b>' + g.perfectDays + '</b>回</div></div>' +
      '<button type="button" class="btn primary block cel-next">つづける</button></div>';
    document.body.appendChild(box);
    const close = () => { box.classList.add('out'); document.querySelectorAll('.confetti').forEach((x) => x.remove()); setTimeout(() => box.remove(), 220); };
    box.querySelector('.cel-next').addEventListener('click', close);
    box.querySelector('.cel-next').focus();
    /* はんこが押される瞬間（約0.86秒）に音と振動。はんこはカードの右上の1つだけ（画面の真ん中には重ねない） */
    setTimeout(() => { if (!document.getElementById('celebrate') || !celebrationAllowed(pet)) return; M.sound('stamp', soundOn()); if (hapticOn()) M.haptic('stamp'); }, 860);
  }
  /* 毎日の「記録の時間」をカレンダーに登録（無料の通知のかわり） */
  function dailyReminderObj(time) {
    return { id: 'pawcare-daily', petId: '', type: 'other', title: 'ことぽすと：今日のお世話を記録', dueAt: todayStr() + 'T' + (time || '20:00'), repeat: 'daily', memo: 'ことぽすとを開いて、今日のお世話（ごはん・お水など）を記録しましょう。' };
  }
  function openDailyReminder() {
    const t = db.settings.dailyTime || '20:00';
    openSheet('毎日のお知らせ', '<p>毎日決まった時間に「今日のお世話を記録しよう」とお知らせが届くよう、スマホのカレンダーに登録します。</p>' +
      '<label>お知らせの時間<input type="time" id="dailyTime" value="' + esc(t) + '"></label>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="dailyIcs">' + (isIOS() ? 'iPhoneのカレンダーに登録' : 'カレンダーファイル（.ics）で登録') + '</button>' +
      '<button type="button" class="btn ghost block" data-action="dailyGoogle">Googleカレンダーに登録</button></div>' +
      '<p class="muted small">ことぽすとにはまだ通知の仕組みがないため、カレンダーのお知らせを使います。やめたいときはカレンダーの予定を削除してください。</p>');
  }

  /* アバターのセリフ：記録の状況から決まった文を選ぶ（病気の判断はしない） */
  let avLineIdx = 0;
  let avReact = null;
  function soundOn() { return db.settings.sound !== 'off'; }
  function hapticOn() { return db.settings.haptic !== 'off'; }
  /* 見た目：ダークが標準。明るい配色を選んだときだけ html に印を付ける */
  function applyTheme() {
    const light = db.settings.theme === 'light';
    if (light) document.documentElement.dataset.theme = 'light';
    else document.documentElement.removeAttribute('data-theme');
  }
  function researchAgreed() { const r = db.settings.research; return !!(r && r.agreed && r.v === RESEARCH_TERMS_V); }
  function researchCardHtml() {
    const r = db.settings.research || {};
    const when = researchAgreed() && r.at ? '<p class="small research-when">同意した日：' + esc(new Date(r.at).toLocaleDateString('ja-JP')) + '</p>' : '';
    return '<section class="card research-card"><h2>' + ic('eye') + ' 研究・開発への協力（任意）</h2>' +
      '<p class="small">同意した方の記録を、将来、ペットの医療の研究とアプリの改良に使わせていただきます。</p>' +
      '<ul class="small pv-sum"><li>いまは、記録はこの端末の外に出ません。</li><li>あなたがわかる情報を、ほかの会社に売ったり渡したりしません。</li><li>いつでもやめられます。</li></ul>' +
      privacyMore('<ul class="small research-points">' +
      '<li>いまは、記録はこの端末の外に出ません。集め始めるのは、ログイン機能ができて、あなたがそれを使い始めてからです。</li>' +
      '<li>使うのは、名前・住所・電話番号などを外し、だれのペットかわからない形にした記録だけです。</li>' +
      '<li>一頭ずつの記録や、あなたがわかる情報を、ほかの会社に売ったり渡したりしません。外に出すのは、たくさんの記録をまとめた統計だけです。</li>' +
      '<li>同意しなくても、すべての機能をこれまでどおり使えます。いつでもここでやめられます。</li>' +
      '</ul>', '同意の前に読む（4項目）') +
      '<label class="check-row"><input type="checkbox" data-action-change="toggleResearch"' + (researchAgreed() ? ' checked' : '') + '><span>研究・開発への協力に同意する</span></label>' + when +
      '<p class="muted small">説明の内容を変えるときは、あらためて同意をお願いします。</p></section>';
  }
  /* プライバシーの詳しい説明は、要点の下に「くわしく見る」でたたむ（ADR-052） */
  function privacyMore(inner, label) {
    return '<details class="pv-more"><summary>' + esc(label || 'くわしく見る') + '</summary><div class="pv-body">' + inner + '</div></details>';
  }
  M.hapticOn = hapticOn;
  /* v2案3：記録の種類ごとに、マスコットの反応を変える（食べる・喜ぶ・心配） */
  const REACT_KIND = { food: 'eat', water: 'eat', medicine: 'eat', walk: 'joy', stool: 'joy', urine: 'joy', groom: 'joy', tank: 'joy', shed: 'joy', temp: 'joy', weight: 'joy', vomit: 'worry', regurgitate: 'worry' };
  const REACT = { vomit: '記録したよ。心配なときは動物病院に相談してね。', regurgitate: '記録したよ。心配なときは動物病院に相談してね。', food: 'ごはん、おいしかった！', water: 'お水ごくごく、ありがとう！', walk: 'お散歩たのしかった〜！', stool: 'すっきり！ 記録ありがと', urine: 'トイレ、ちゃんとできたよ', groom: 'ブラッシング、きもちいい〜', temp: 'ちょうどいい温度だね', tank: 'おへやピカピカ！', medicine: 'おくすり、がんばった！', shed: 'ぬぎぬぎできたよ', weight: '体重はかってくれてありがと' };
  function avatarLines(pet, calm) {
    const quick = D.QUICK[pet.species] || D.QUICK.other;
    const mine = db.logs.filter((l) => l.petId === pet.id);
    const t = todayStr();
    const today = { count: 0 };
    const last = {};
    mine.forEach((l) => {
      if (l.datetime.slice(0, 10) === t) { today[l.category] = true; today.count++; }
      if (!last[l.category] || l.datetime > last[l.category]) last[l.category] = l.datetime;
    });
    const daysSince = new Proxy({}, { get: (o, k) => last[k] ? (Date.now() - new Date(last[k]).getTime()) / 86400000 : (k === 'weight' && pet.weight ? 0 : 999) });
    const due = sortedReminders(db.reminders.filter((r) => r.petId === pet.id && !r.done && r.dueAt <= toLocalInput(new Date(Date.now() + 24 * 3600000))))[0];
    const prep = preparednessHtml(pet);
    const m = /(\d+) \/ (\d+)/.exec(prep);
    return window.PAWCARE_AVATAR.lines(pet, {
      calm: calm, hour: new Date().getHours(), quick: quick, today: today, daysSince: daysSince,
      streak: gameStats().streak.current, prepLeft: m ? m[2] - m[1] : 0,
      due: due ? (due.title || reminderTypeOf(due.type).label) : '', daily: dailyState(pet),
      questLine: (() => { const st = questState(); if (st.hide || st.done || !st.cur) return ''; return st.lock || questFollow ? st.cur.guide : 'クエスト' + st.cur.n + '「' + st.cur.title + '」に挑戦してみる？'; })()
    });
  }

  function homeDangerBanner(pet) {
    const reasons = [];
    const ingest = logsSorted(db.logs.filter((l) => l.petId === pet.id && l.category === 'ingest' && l.datetime >= toLocalInput(new Date(Date.now() - 6 * 3600000))))[0];
    if (ingest) reasons.push('「誤食の疑い」を記録しています（' + agoText(ingest.datetime) + '）' + (ingest.ingest && ingest.ingest.what ? '：' + ingest.ingest.what : '') + '。');
    const memo = db.memos.filter((m) => m.petId === pet.id && m.answers && m.createdAt >= toLocalInput(new Date(Date.now() - 24 * 3600000))).slice(-1)[0];
    if (!memo && iv && iv.a.petId === pet.id && iv.step >= 2 && interviewDanger(iv.a)) reasons.push('入力中の問診で、「すぐ動物病院へ連絡すべき様子」の一覧と同じ項目を選んでいます。');
    if (memo && interviewDanger(Object.assign({ symptoms: [] }, memo.answers))) reasons.push('問診で、「すぐ動物病院へ連絡すべき様子」の一覧と同じ項目を選んでいます（' + agoText(memo.createdAt) + '）。');
    if (!reasons.length) return '';
    return '<section class="alert danger home-danger" role="alert"><strong>まだ病院に連絡していなければ、今すぐ電話してください。</strong>' +
      reasons.map((r) => '<p>' + esc(r) + '</p>').join('') + callButtonsHtml() + '</section>';
  }

  /* もしもの準備：元気なうちに済ませておくと、いざという時に迷わない */
  function preparednessHtml(pet) {
    const backupFresh = db.settings.lastBackupAt && (Date.now() - new Date(db.settings.lastBackupAt).getTime()) < 30 * 86400000;
    const items = [
      { done: !!db.settings.hospital.phone, label: 'かかりつけ病院の電話番号', btn: '<button type="button" class="btn ghost small" data-action="editHospital">登録</button>' },
      { done: !!db.settings.night.phone, label: '夜間・救急の病院の電話番号', btn: '<button type="button" class="btn ghost small" data-action="editHospital" data-kind="night">登録</button>' },
      { done: !!pet.weight, label: pet.name + 'の体重（薬の量や電話で必ず聞かれます）', btn: '<button type="button" class="btn ghost small" data-action="editPet" data-id="' + esc(pet.id) + '">登録</button>' },
      { done: cardDone(pet), label: 'もしもカード（持病・アレルギー・薬を「内容」か「なし」で）', btn: '<button type="button" class="btn ghost small" data-nav="card">入力</button>' },
      { done: !!backupFresh, label: 'データのバックアップ（30日以内）', btn: '<button type="button" class="btn ghost small" data-action="exportJson">保存</button>' }
    ];
    const n = items.filter((i) => i.done).length;
    if (n === items.length) return '';
    return '<section class="card prep"><div class="row-between"><h2>' + ic('kit', 'h-ic') + ' もしもの準備</h2><span class="tag">' + n + ' / ' + items.length + '</span></div>' +
      '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + items.length + '" aria-valuenow="' + n + '" aria-label="もしもの準備の進み具合"><span style="width:' + Math.round(n / items.length * 100) + '%"></span></div>' +
      '<p class="muted small">元気なうちに済ませておくと、いざという時に迷わずに済みます。</p><ul class="prep-list">' +
      items.map((i) => '<li class="' + (i.done ? 'done' : '') + '"><span aria-hidden="true">' + (i.done ? ic('check') : '<span class="prep-box"></span>') + '</span><span class="prep-label">' + esc(i.label) + '</span>' + (i.done ? '' : i.btn) + '</li>').join('') + '</ul></section>';
  }

  /* ============================================================
   * 健康記録
   * ============================================================ */
  const logFilter = { petId: 'all', date: '', category: 'all' };
  /* 飼い方のめやす：表示中の動物と品種（未選択ならいま選んでいるペット） */
  const guideSel = { species: '', breed: '' };
  function filteredLogs() {
    return db.logs.filter((l) =>
      (logFilter.petId === 'all' || l.petId === logFilter.petId) &&
      (!logFilter.date || l.datetime.slice(0, 10) === logFilter.date) &&
      (logFilter.category === 'all' || l.category === logFilter.category));
  }
  function renderLogs() {
    if (!db.pets.length) {
      return '<h1 class="page-title">記録</h1><section class="card"><p>まず、うちの子を登録してください。</p><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    }
    if (logFilter.petId !== 'all' && !getPet(logFilter.petId)) logFilter.petId = 'all';
    const list = filteredLogs();
    let html = '<div class="row-between"><h1 class="page-title">' + ic('logs', 'h-ic') + ' 記録</h1><button type="button" class="btn primary small" data-action="newLog">' + ic('plus') + ' 記録</button></div>';
    /* v2：シール帳（カレンダー）と今週のまとめはホームからここへ */
    const ap = activePet();
    if (ap && !logFilter.date && logFilter.category === 'all') html += stickerBookHtml(ap) + weekBarsHtml(ap) + weekMapHtml(ap);
    /* v1.21 絞り込みは小さなチップに。記録の一覧をすぐ見られるようにする */
    const chip = (kind, val, label, on) => '<button type="button" class="fchip' + (on ? ' active' : '') + '" aria-pressed="' + (on ? 'true' : 'false') +
      '" data-action="setFilter" data-kind="' + kind + '" data-value="' + esc(val) + '">' + esc(label) + '</button>';
    let chips = '';
    if (db.pets.length > 1) {
      chips += '<div class="fchips" role="group" aria-label="うちの子で絞り込む">' + chip('petId', 'all', 'すべての子', logFilter.petId === 'all') +
        db.pets.map((p) => chip('petId', p.id, p.name, logFilter.petId === p.id)).join('') + '</div>';
    }
    chips += '<div class="fchips" role="group" aria-label="種類で絞り込む">' + chip('category', 'all', 'すべて', logFilter.category === 'all') +
      D.CATEGORIES.map((c) => chip('category', c.id, c.label, logFilter.category === c.id)).join('') + '</div>';
    const on = logFilter.petId !== 'all' || logFilter.date || logFilter.category !== 'all';
    html += '<div class="filter-bar">' + chips +
      '<div class="fchips end"><label class="fdate">日付<input type="date" data-filter="date" value="' + esc(logFilter.date) + '"></label>' +
      '<span class="fcount">' + list.length + '件</span>' +
      (on ? '<button type="button" class="link small" data-action="clearFilter">絞り込みを解除</button>' : '') + '</div></div>';
    html += groupedLogsHtml(list, logFilter.petId === 'all' && db.pets.length > 1, true);
    if (list.length) html += '<p class="small muted swipe-hint">記録を左にずらすと削除できます（あとで取り消せます）。</p>';
    if (list.length) {
      html += '<button type="button" class="btn ghost block" data-action="exportCsv">表示中の記録をCSVで書き出す</button>';
      html += adSlotHtml('logs');
    }
    return html;
  }

  function logFormHtml(log) {
    const isNew = !log.id;
    let html = '<form data-form="log" novalidate>';
    html += '<input type="hidden" name="id" value="' + esc(log.id || '') + '">';
    html += '<label>うちの子<select name="petId" required>' + optionsHtml(db.pets.map((p) => ({ id: p.id, label: p.name })), log.petId) + '</select></label>';
    html += '<fieldset><legend>カテゴリ</legend><div class="cat-picker">';
    D.CATEGORIES.forEach((c) => {
      html += '<label class="cat-opt" style="--c:' + c.color + '"><input type="radio" name="category" value="' + c.id + '"' + (c.id === log.category ? ' checked' : '') + '><span class="ck-ic" aria-hidden="true">' + catIcon(c.id) + '</span><span>' + esc(c.label) + '</span></label>';
    });
    html += '</div></fieldset>';
    html += '<label>日時<input type="datetime-local" name="datetime" required value="' + esc(log.datetime) + '"></label>';
    html += '<label class="weight-field"' + (log.category === 'weight' ? '' : ' hidden') + '>体重（kg）<input type="number" name="value" inputmode="decimal" step="0.001" min="0" max="200" value="' + esc(log.category === 'weight' ? (log.value || '') : '') + '"></label>';
    html += '<label class="bodytemp-field"' + (log.category === 'bodytemp' ? '' : ' hidden') + '>体温（℃）<input type="number" name="temp" inputmode="decimal" step="0.1" min="30" max="45" placeholder="例：38.5" value="' + esc(log.category === 'bodytemp' ? (log.value || '') : '') + '"></label>';
    html += '<label>メモ<textarea name="memo" rows="3" maxlength="1000" placeholder="例：半分残した／黄色い液体を少量">' + esc(log.memo || '') + '</textarea></label>';
    html += '<div class="photo-field">' + photoFieldInner(log.photos || []) + '</div>';
    html += '<p class="form-error" hidden></p>';
    html += '<div class="form-actions"><button type="submit" class="btn primary block">' + (isNew ? '記録する' : '変更を保存') + '</button>';
    if (!isNew) html += '<button type="button" class="btn danger-ghost block" data-action="deleteLog" data-id="' + esc(log.id) + '">この記録を削除</button>';
    html += '</div></form>';
    return html;
  }
  /* 記録の写真の欄（v2.5）。写真は端末の中にだけ置き、記録には番号だけを持たせる */
  function photoFieldInner(ids) {
    ids = (ids || []).filter((x) => PH && PH.isId(x)).slice(0, PH ? PH.MAX_PER_LOG : 0);
    let h = '<input type="hidden" name="photos" value="' + esc(ids.join(',')) + '"><span class="photo-label">写真（' + (PH ? PH.MAX_PER_LOG : 0) + '枚まで）</span><div class="photo-thumbs">';
    ids.forEach((id) => {
      h += '<span class="pthumb"><button type="button" data-action="viewPhoto" data-photo-id="' + esc(id) + '" aria-label="写真を大きく見る"><img data-photo="' + esc(id) + '" alt="記録の写真"></button>' +
        '<button type="button" class="pthumb-x" data-action="removeLogPhoto" data-photo-id="' + esc(id) + '" aria-label="この写真を外す">×</button></span>';
    });
    if (PH && ids.length < PH.MAX_PER_LOG) h += '<label class="photo-add">' + ic('camera') + '<span>写真を追加</span><input type="file" accept="image/*" data-photo-input class="sr-only"></label>';
    h += '</div><p class="muted small">写真はこの端末の中にだけ保存されます。共有のQRやバックアップには入りません。</p>';
    return h;
  }
  function photoIdsIn(form) {
    const i = form && form.querySelector('input[name=photos]');
    return i && i.value ? i.value.split(',').filter((x) => PH && PH.isId(x)) : [];
  }
  function setPhotoField(form, ids) {
    const box = form.querySelector('.photo-field');
    if (!box) return;
    pendingPhotos = ids.slice();
    box.innerHTML = photoFieldInner(ids);
    PH.hydrate(box);
  }
  /* どこかで使っている写真の番号（開いている入力欄のものも含む） */
  function usedPhotoIds() {
    const out = pendingPhotos.slice();
    db.logs.forEach((l) => { (l.photos || []).forEach((x) => out.push(x)); });
    db.pets.forEach((p) => { if (p.photoId) out.push(p.photoId); });
    return out;
  }
  let sweepTimer = null;
  function sweepPhotos(delay) {
    if (!PH) return;
    clearTimeout(sweepTimer);
    sweepTimer = setTimeout(() => { PH.sweep(usedPhotoIds()); }, delay || 0);
  }
  function addLogPhoto(input) {
    const form = input.closest('form'), file = input.files && input.files[0];
    if (!form || !file || !PH) return;
    const ids = photoIdsIn(form);
    if (ids.length >= PH.MAX_PER_LOG) return;
    const err = form.querySelector('.form-error');
    PH.add(file).then((id) => { pendingPhotos.push(id); setPhotoField(form, ids.concat([id])); })
      .catch((e) => showFormError(err, (e && e.message) || '写真を保存できませんでした。'));
  }
  function showPhoto(id) {
    if (!PH) return;
    PH.url(id).then((u) => {
      if (!u) return;
      closePhotoViewer();
      const v = document.createElement('div');
      v.className = 'photo-viewer'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', '写真');
      v.innerHTML = '<img alt="記録の写真"><button type="button" class="btn ghost" data-action="closePhoto">閉じる</button>';
      v.querySelector('img').src = u;
      v.addEventListener('click', (e) => { if (e.target === v || e.target.tagName === 'IMG') closePhotoViewer(); });
      document.body.appendChild(v);
      v.querySelector('button').focus();
    });
  }
  function closePhotoViewer() { document.querySelectorAll('.photo-viewer').forEach((x) => x.remove()); }
  function setPetPhoto(input) {
    const pet = activePet(), file = input.files && input.files[0];
    if (!pet || !file || !PH) return;
    PH.add(file, { max: 400, square: true }).then((id) => {
      const old = pet.photoId;
      if (!commit(() => { pet.photoId = id; })) { PH.remove([id]); return; }
      if (old) PH.remove([old]);
      toast('写真をうちの子のすがたにしました');
      rerender();
    }).catch((e) => toast((e && e.message) || '写真を保存できませんでした。'));
  }
  function openLogForm(preset) {
    const pet = activePet();
    const log = Object.assign({ petId: pet ? pet.id : '', category: 'food', datetime: nowLocal(), memo: '', value: '' }, preset || {});
    pendingPhotos = (log.photos || []).slice();
    openSheet(log.id ? '記録を編集' : '記録を追加', logFormHtml(log));
  }
  function saveLogForm(form) {
    const f = new FormData(form);
    const id = f.get('id');
    const data = {
      petId: f.get('petId'),
      category: f.get('category'),
      datetime: String(f.get('datetime') || '').slice(0, 16),
      memo: String(f.get('memo') || '').trim(),
      value: ''
    };
    const photos = photoIdsIn(form).slice(0, PH ? PH.MAX_PER_LOG : 0);
    const err = form.querySelector('.form-error');
    if (!getPet(data.petId)) return showFormError(err, 'うちの子を選んでください。');
    if (!data.category) return showFormError(err, 'カテゴリを選んでください。');
    if (!parseLocal(data.datetime)) return showFormError(err, '日時を正しく入力してください。');
    if (data.category === 'weight') {
      const w = parseFloat(f.get('value'));
      if (!(w > 0 && w < 200)) return showFormError(err, '体重を数値（kg）で入力してください。');
      data.value = String(Math.round(w * 1000) / 1000);
    }
    if (data.category === 'bodytemp') {
      const t = parseFloat(f.get('temp'));
      if (!(t >= 30 && t <= 45)) return showFormError(err, '体温を30.0〜45.0の数値（℃）で入力してください。');
      data.value = (Math.round(t * 10) / 10).toFixed(1);
    }
    const ok = commit(() => {
      if (id) {
        const l = db.logs.find((x) => x.id === id);
        if (l) { Object.assign(l, data, { updatedAt: new Date().toISOString() }); if (photos.length) l.photos = photos; else delete l.photos; }
      } else {
        db.logs.push(Object.assign({ id: uid(), createdAt: new Date().toISOString() }, data, photos.length ? { photos: photos } : {}));
      }
      if (data.category === 'weight') {
        /* 体重記録が最新ならプロフィールの体重も更新 */
        const pet = getPet(data.petId);
        const latest = logsSorted(db.logs.filter((l) => l.petId === data.petId && l.category === 'weight'))[0];
        if (pet && latest) pet.weight = latest.value;
      }
    });
    if (!ok) return;
    pendingPhotos = [];
    closeSheet();
    sweepPhotos();
    toast(id ? '記録を更新しました' : '記録しました');
    rerender();
    if (!id) questDone(2);
  }
  function showFormError(el, msg) {
    el.textContent = msg; el.hidden = false; el.scrollIntoView({ block: 'nearest' });
    /* まちがいの合図：エラー文と、空いている必須の入力欄を横に震わせる */
    M.shake(el);
    const f = el.closest('form');
    const bad = f && Array.from(f.querySelectorAll('[required]')).find((i) => !String(i.value || '').trim());
    if (bad) { M.shake(bad.closest('label') || bad); try { bad.focus({ preventScroll: true }); } catch (e) { /* 古い端末 */ } }
  }

  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv(logs) {
    const rows = [['日時', 'ペット', 'カテゴリ', '数値', '単位', 'メモ']];
    logsSorted(logs).reverse().forEach((l) => {
      const p = getPet(l.petId);
      rows.push([fmtDateTime(l.datetime), p ? p.name : '', categoryOf(l.category).label, l.value || '', l.value ? (l.category === 'weight' ? 'kg' : l.category === 'bodytemp' ? '℃' : '') : '', l.memo || '']);
    });
    const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    download('pawcare-records-' + todayStr() + '.csv', csv, 'text/csv;charset=utf-8');
  }

  function download(filename, content, mime) {
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('ファイルを書き出しました');
      return true;
    } catch (e) {
      toast('書き出しに失敗しました：' + (e && e.message));
      return false;
    }
  }

  /* ============================================================
   * ペット管理
   * ============================================================ */
  function renderPets() {
    let html = '<div class="row-between"><h1 class="page-title">うちの子</h1><button type="button" class="btn primary small" data-action="newPet">＋ うちの子を追加</button></div>';
    if (!db.pets.length) {
      return html + '<section class="card"><p class="empty">まだ登録されていません。</p><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    }
    db.pets.forEach((p) => {
      const sp = speciesOf(p.species);
      const count = db.logs.filter((l) => l.petId === p.id).length;
      html += '<section class="card pet-card' + (p.id === db.settings.activePetId ? ' is-active' : '') + '">' +
        '<div class="pet-card-head"><span class="pet-avatar" aria-hidden="true"><img src="' + esc(avatarUrlOf(p)) + '" alt=""></span><div><h2>' + esc(p.name) + '</h2>' +
        '<p class="muted">' + esc(sp.label + (p.breed ? '・' + p.breed : '')) + '</p></div></div>' +
        '<dl class="pet-dl">' +
        '<dt>生年月日</dt><dd>' + (p.birthday ? esc(p.birthday.replace(/-/g, '/')) + '（' + esc(ageText(p.birthday)) + '）' : '未登録') + '</dd>' +
        '<dt>性別</dt><dd>' + esc(sexLabel(p.sex) || '未登録') + '</dd>' +
        '<dt>体重</dt><dd>' + (p.weight ? esc(p.weight) + ' kg' : '未登録') + '</dd>' +
        '<dt>記録数</dt><dd>' + count + '件</dd>' +
        (p.memo ? '<dt>メモ</dt><dd class="pre">' + esc(p.memo) + '</dd>' : '') +
        '</dl><div class="btn-row">' +
        (p.id === db.settings.activePetId ? '<span class="badge">ホームに表示中</span><button type="button" class="btn ghost small" data-nav="avatar">' + ic('palette') + ' きせかえ</button><button type="button" class="btn ghost small" data-action="shareAvatar">' + ic('camera') + ' じまんする</button>' : '<button type="button" class="btn ghost small" data-action="selectPet" data-id="' + esc(p.id) + '">ホームに表示</button>') +
        '<button type="button" class="btn ghost small" data-action="editPet" data-id="' + esc(p.id) + '">編集</button>' +
        '<button type="button" class="btn ghost small" data-action="openShare" data-id="' + esc(p.id) + '">病院に共有</button>' +
        '<button type="button" class="btn ghost small" data-action="openBook" data-id="' + esc(p.id) + '">' + ic('book') + ' 健康手帳</button>' +
        '<button type="button" class="btn danger-ghost small" data-action="deletePet" data-id="' + esc(p.id) + '">削除</button></div></section>';
    });
    return html;
  }

  function breedSelectHtml(species, breed) {
    const list = D.BREEDS[species] || D.BREEDS.other;
    const known = !breed || list.indexOf(breed) >= 0;
    const selected = known ? breed : 'その他';
    return '<label>品種<select name="breedSelect" data-change="breed">' + optionsHtml(list, selected, '選択してください') + '</select></label>' +
      '<label class="breed-other"' + (selected === 'その他' ? '' : ' hidden') + '>品種（自由入力）<input name="breedOther" maxlength="40" value="' + esc(known ? '' : breed) + '" placeholder="例：トイ・プードル×チワワ"></label>';
  }
  function petFormHtml(p) {
    let html = '<form data-form="pet" novalidate><input type="hidden" name="id" value="' + esc(p.id || '') + '">';
    html += '<label>名前<span class="req">必須</span><input name="name" required maxlength="30" value="' + esc(p.name || '') + '" placeholder="例：ポチ" autocomplete="off"></label>';
    const sp0 = p.species || 'dog';
    html += '<fieldset><legend>動物の種類</legend><div class="species-big">' + D.SPECIES.map((s) => s.id).map((id) =>
      '<button type="button" class="species-btn' + (sp0 === id ? ' active' : '') + '" data-action="pickSpecies" data-value="' + id + '"><span class="sp-av" aria-hidden="true"><img src="' + esc(avatarUrlOf({ species: id, avatar: {} })) + '" alt="" loading="lazy"></span>' + esc(speciesOf(id).label) + '</button>').join('') + '</div>' +
      '<label class="small muted">一覧から選ぶ<select name="species" data-change="species">' + optionsHtml(D.SPECIES, sp0) + '</select></label></fieldset>';
    html += '<div class="breed-wrap">' + breedSelectHtml(p.species || 'dog', p.breed || '') + '</div>';
    html += '<div class="two-col"><label>生年月日<input type="date" name="birthday" max="' + todayStr() + '" value="' + esc(p.birthday || '') + '"></label>';
    html += '<label>性別<select name="sex">' + optionsHtml(D.SEXES, p.sex || '', '選択') + '</select></label></div>';
    html += '<label>うちに来た日（任意）<input type="date" name="homeDate" max="' + todayStr() + '" value="' + esc(p.homeDate || '') + '"><small class="muted">体重のあゆみに出ます</small></label>';
    html += '<label>体重（kg）<input type="number" name="weight" inputmode="decimal" step="0.001" min="0" max="200" value="' + esc(p.weight || '') + '" placeholder="例：5.2"></label>';
    html += '<label>補足メモ<textarea name="memo" rows="3" maxlength="1000" placeholder="持病・アレルギー・服用中の薬など">' + esc(p.memo || '') + '</textarea></label>';
    html += '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">' + (p.id ? '保存する' : '登録する') + '</button></div></form>';
    return html;
  }
  function openPetForm(p) {
    openSheet(p && p.id ? 'うちの子の情報を編集' : 'うちの子を登録', petFormHtml(p || {}));
  }
  function savePetForm(form) {
    const f = new FormData(form);
    const id = f.get('id');
    const err = form.querySelector('.form-error');
    const name = String(f.get('name') || '').trim();
    if (!name) return showFormError(err, '名前を入力してください。');
    let breed = f.get('breedSelect') || '';
    if (breed === 'その他') breed = String(f.get('breedOther') || '').trim() || 'その他';
    const wRaw = String(f.get('weight') || '').trim();
    let weight = '';
    if (wRaw) {
      const w = parseFloat(wRaw);
      if (!(w > 0 && w < 200)) return showFormError(err, '体重は0〜200kgの数値で入力してください。');
      weight = String(Math.round(w * 1000) / 1000);
    }
    const birthday = String(f.get('birthday') || '');
    if (birthday && birthday > todayStr()) return showFormError(err, '生年月日が未来の日付になっています。');
    const homeDate = String(f.get('homeDate') || '');
    if (homeDate && (!/^\d{4}-\d{2}-\d{2}$/.test(homeDate) || homeDate > todayStr())) return showFormError(err, 'うちに来た日が未来の日付になっています。');
    const data = { name: name, species: f.get('species') || 'other', breed: breed, birthday: birthday, homeDate: homeDate, sex: f.get('sex') || '', weight: weight, memo: String(f.get('memo') || '').trim() };
    let newId = null;
    const ok = commit(() => {
      if (id) {
        const p = getPet(id);
        if (p) Object.assign(p, data, { updatedAt: new Date().toISOString() });
      } else {
        newId = uid();
        /* はじめての人（この端末に何もない）だけ、チュートリアルの鍵をかける */
        if (!db.pets.length && !db.logs.length) db.settings.tour = { q: { 1: Date.now() }, hide: false, lock: true };
        db.pets.push(Object.assign({ id: newId, createdAt: new Date().toISOString() }, data));
        db.settings.activePetId = newId;
      }
    });
    if (!ok) return;
    closeSheet();
    toast(id ? '保存しました' : name + 'を登録しました');
    if (newId && currentView !== 'pets') go('home'); else rerender();
  }

  /* ============================================================
   * 症状問診
   * ============================================================ */
  /* v2：前置きをやめ、質問だけを1つずつ出す（0番は使わない） */
  const STEP_TITLES = ['', 'どの子のことですか？', '{name}の、気になる様子はどれですか？', 'その様子は、いつからですか？', '何回くらいありましたか？', '食欲と、お水の量はどうですか？', '元気はありますか？', '呼吸の様子はどうですか？', 'もう少しだけ教えてください', '先生に伝えたいことはありますか？', '先生に見せるメモ'];
  function ivFirstStep() { return db.pets.length > 1 ? 1 : 2; }
  let iv = null;
  /* v2案5：問診の下書きを端末に残し、「続きから」で再開できるようにする */
  function ivSave() {
    if (!iv || !iv.step || iv.step >= STEP_TITLES.length - 1) return;
    commit(() => { db.settings.ivDraft = { step: iv.step, a: iv.a, at: new Date().toISOString() }; });
  }
  function ivDraft() {
    const d = db.settings && db.settings.ivDraft;
    if (!d || typeof d.step !== 'number' || d.step < 1 || d.step >= STEP_TITLES.length - 1 || !d.a || !getPet(d.a.petId)) return null;
    return d;
  }
  function ivClearDraft() { if (db.settings.ivDraft) commit(() => { delete db.settings.ivDraft; }); }
  /* 進み具合のリング（SVG） */
  function ringHtml(done, total) {
    const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, done / total));
    return '<span class="ring" role="img" aria-label="' + total + 'ステップ中' + done + 'ステップ完了">' +
      '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="' + r + '" class="ring-bg"/>' +
      '<circle cx="32" cy="32" r="' + r + '" class="ring-fg" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - p)).toFixed(1) + '"/></svg>' +
      '<b>' + done + '<small>/' + total + '</small></b></span>';
  }
  function newInterview() {
    const pet = activePet();
    return {
      fresh: true,
      step: ivFirstStep(),
      a: { petId: pet ? pet.id : '', symptoms: [], symptomOther: '', onset: '', onsetDetail: '', frequency: '', duration: '', appetite: '', water: '', energy: '', breathing: '', extra: {}, notes: '', includeLogs: true },
      savedId: null
    };
  }
  function interviewDanger(a) {
    return D.DANGER_ANSWERS.indexOf(a.energy) >= 0 || D.DANGER_ANSWERS.indexOf(a.breathing) >= 0 ||
      a.symptoms.some((s) => D.DANGER_SYMPTOMS.indexOf(s) >= 0);
  }
  function dangerBox(compact) {
    const h = db.settings.hospital;
    return '<div class="alert danger" role="alert"><strong>' + ic('emergency') + ' 問診を待たずに、今すぐ動物病院へ連絡してください。</strong>' +
      (compact ? '' : '<p>入力内容に、「すぐ動物病院へ連絡すべき様子」の一覧と同じ項目があります。</p>') +
      '<div class="btn-row">' + (h.phone ? '<a class="btn danger small" href="tel:' + esc(h.phone.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(h.name || 'かかりつけ') + 'に電話</a>' : '') +
      '<button type="button" class="btn danger-ghost small" data-nav="emergency">緊急時の案内を開く</button></div></div>';
  }
  /* 追加の質問（js/triage.js）。病名は画面に出さない。質問の出し分けにだけ使う */
  function triageQuestions() {
    if (!T) return [];
    return T.questionsFor(getPet(iv.a.petId), iv.a, iv.a.extra);
  }
  function triageAssess(pet, a) {
    return T ? T.assess(pet, a, a.extra || {}) : null;
  }
  /* 結果の上に出す「いま電話」か「できるだけ早く相談」。『様子見でよい』は出さない */
  function triageLevelHtml(pet, a) {
    const r = triageAssess(pet, a);
    if (!r) return '';
    const h = db.settings.hospital, nt = db.settings.night;
    const call = (ph, name, cls) => ph ? '<a class="btn ' + cls + ' block" href="tel:' + esc(ph.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(name) + 'に電話</a>' : '';
    const now = r.level === 'now';
    let html = '<div class="tri-level ' + (now ? 'tri-now' : 'tri-soon') + '" role="alert"><strong>' +
      (now ? ic('phone') + ' いま、動物病院に電話してください' : ic('phone') + ' できるだけ早く、動物病院に相談してください') + '</strong>' +
      '<p class="small">' + (now ? '答えていただいた内容には、急いで診てもらったほうがよいものが含まれています。' :
        '急ぎかどうかを決められるのは獣医師だけです。自己判断で様子を見ず、電話で相談してください。') + '</p>' +
      '<div class="btn-row">' + call(h.phone, h.name || 'かかりつけ', 'danger small') + call(nt.phone, nt.name || '夜間・救急', 'danger-ghost small') +
      '<button type="button" class="btn danger-ghost small" data-nav="emergency">緊急時の案内を開く</button></div></div>';
    return html;
  }
  function triageDetailHtml(pet, a) {
    const r = triageAssess(pet, a);
    if (!r) return '';
    let html = '';
    if (r.unanswered.length) {
      html += '<section class="card tri-todo"><h2>まだ答えていない質問</h2><p class="small">電話の前に分かると、先生が判断しやすくなります。</p><ul class="small">' +
        r.unanswered.map((q) => '<li>' + esc(q) + '</li>').join('') + '</ul>' +
        '<button type="button" class="btn ghost block" data-action="ivGoExtra">追加の質問にもどる</button></section>';
    }
    if (r.before.length) {
      html += '<section class="card tri-before"><h2>' + ic('car') + ' 病院に着くまでにできること</h2>' + (D.EMERGENCY_REVIEWED ? '' :
        '<p class="draft-note">' + ic('note') + ' この案内は獣医師に確認していただいている途中の下書きです。迷ったら、まず電話してください。</p>') +
        '<ol class="small">' + r.before.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ol></section>';
    }
    if (r.tell.length) {
      html += '<section class="card tri-tell"><h2>' + ic('note') + ' 先生に伝えると役立つこと</h2><ul class="small">' +
        r.tell.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></section>';
    }
    return html;
  }
  function choiceList(name, list, value) {
    return '<div class="choice-list">' + list.map((o) =>
      '<label class="choice"><input type="radio" name="' + name + '" value="' + esc(o) + '"' + (o === value ? ' checked' : '') + ' data-iv="' + name + '"><span>' + esc(o) + '</span></label>').join('') + '</div>';
  }

  function renderInterview() {
    if (!db.pets.length) {
      return '<h1 class="page-title">問診メモ</h1><section class="card"><p>まず、うちの子を登録してください。</p><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>' +
        '<section class="card">' + dangerSignsHtml() + '</section>';
    }
    if (!iv) iv = newInterview();
    if (!getPet(iv.a.petId)) iv.a.petId = db.pets[0].id;
    const a = iv.a;
    const last = STEP_TITLES.length - 1;
    let html = '<h1 class="page-title">' + ic('stetho', 'h-ic') + ' 問診メモ</h1>';
    if (iv.step < ivFirstStep() && iv.step < last) iv.step = ivFirstStep();
    const dr = iv.fresh ? ivDraft() : null;
    if (dr) {
      const dd = new Date(dr.at), leftN = (last - 1) - dr.step;
      html += '<section class="card resume"><div class="resume-row">' + ringHtml(dr.step, last - 1) +
        '<div><h2>下書きが途中まで進んでいます</h2><p class="muted small">' + (dd.getMonth() + 1) + '月' + dd.getDate() + '日に自動保存しました。' +
        (leftN > 0 ? 'あと' + leftN + 'ステップで「先生に見せるまとめ」が完成します。' : 'あと少しで「先生に見せるまとめ」が完成します。') + '</p></div></div>' +
        '<button type="button" class="btn primary block" data-action="ivResume">続きから再開する</button>' +
        '<button type="button" class="link" data-action="ivDiscard">下書きを消して、はじめからやり直す</button></section>';
    }
    const f0 = ivFirstStep();
    if (iv.step < last) {
      html += '<div class="iv-steps" role="progressbar" aria-label="問診の進み具合" aria-valuemin="1" aria-valuemax="' + (last - f0) + '" aria-valuenow="' + (iv.step - f0 + 1) + '">' +
        Array.from({ length: last - f0 }, (_, i) => '<i class="' + (i <= iv.step - f0 ? 'on' : '') + '"></i>').join('') + '</div>' +
        '<button type="button" class="iv-urgent" data-nav="emergency">' + ic('emergency') + ' いま苦しそう・ぐったりしている</button>';
    }
    const ivPet = getPet(a.petId);
    html += '<section class="card iv-card"><h2 class="ivq">' + esc(STEP_TITLES[iv.step].replace('{name}', ivPet ? ivPet.name : 'うちの子')) + '</h2>';
    switch (iv.step) {
      case 1:
        html += '<div class="choice-list">' + db.pets.map((p) =>
          '<label class="choice pet-choice"><input type="radio" name="petId" value="' + esc(p.id) + '"' + (p.id === a.petId ? ' checked' : '') + ' data-iv="petId"><span><img src="' + esc(avatarUrlOf(p)) + '" alt="" class="pc-av">' + esc(p.name) + '</span></label>').join('') + '</div>';
        break;
      case 2:
        html += '<p class="muted small">いくつでも選べます。</p><div class="chips wrap iv-symptoms">' + D.SYMPTOMS.map((s) =>
          '<button type="button" class="chip' + (a.symptoms.indexOf(s) >= 0 ? ' active' : '') + '" aria-pressed="' + (a.symptoms.indexOf(s) >= 0) + '" data-action="ivSymptom" data-value="' + esc(s) + '">' + esc(s) + '</button>').join('') + '</div>' +
          '<label>その他の症状・様子<textarea rows="2" data-iv="symptomOther" maxlength="500" placeholder="例：右の後ろ足を上げて歩く">' + esc(a.symptomOther) + '</textarea></label>';
        break;
      case 3:
        html += choiceList('onset', D.ONSET, a.onset) + '<label>詳しい日時・きっかけ（任意）<input data-iv="onsetDetail" maxlength="200" value="' + esc(a.onsetDetail) + '" placeholder="例：今朝7時ごろ、散歩の後から"></label>';
        break;
      case 4:
        {
          const cwI = countsWithLast(db.logs.filter((l) => l.petId === a.petId && l.datetime.slice(0, 10) === todayStr()));
          const refs = ['vomit', 'regurgitate', 'stool', 'urine', 'ingest'].filter((k) => cwI[k]).map((k) => categoryOf(k).label + cwI[k].n + '回（最後 ' + cwI[k].last.slice(11, 16) + '）');
          if (refs.length) html += '<p class="ref-note">記録では今日 ' + esc(refs.join('・')) + '</p>';
        }
        html += '<p class="muted small">症状が出た回数</p>' + choiceList('frequency', D.FREQUENCY, a.frequency) +
          '<label>1回あたりの継続時間・様子（任意）<input data-iv="duration" maxlength="200" value="' + esc(a.duration) + '" placeholder="例：嘔吐は1回数秒、震えは5分ほど"></label>';
        break;
      case 5:
        html += '<p class="sub">食欲</p>' + choiceList('appetite', D.APPETITE, a.appetite) + '<p class="sub">水分摂取</p>' + choiceList('water', D.WATER, a.water);
        break;
      case 6:
        html += choiceList('energy', D.ENERGY, a.energy);
        break;
      case 7:
        html += choiceList('breathing', D.BREATHING, a.breathing);
        break;
      case 8: {
        const qs = triageQuestions();
        if (!qs.length) { html += '<p>追加でうかがうことはありません。「次へ」に進んでください。</p>'; break; }
        html += '<p class="muted small">答えに合わせて、先生が知りたいことをうかがいます。わからないときは「わからない」で大丈夫です。</p>';
        html += qs.map((q) => '<fieldset class="tq"><legend>' + esc(q.q) + '</legend>' +
          (q.hint ? '<p class="muted small tq-hint">' + esc(q.hint) + '</p>' : '') +
          '<div class="choice-list row' + (q.choices.length <= 3 ? ' three' : '') + '">' + q.choices.map((c) =>
            '<label class="choice"><input type="radio" name="tq-' + esc(q.id) + '" value="' + esc(c) + '"' + (iv.a.extra[q.id] === c ? ' checked' : '') +
            ' data-tq="' + esc(q.id) + '"><span>' + esc(c) + '</span></label>').join('') + '</div></fieldset>').join('');
        break;
      }
      case 9:
        html += '<label>補足情報（任意）<textarea rows="4" data-iv="notes" maxlength="1500" placeholder="例：昨日新しいおやつを食べた／持病で服薬中／吐いたものの写真あり">' + esc(a.notes) + '</textarea></label>' +
          '<label class="check"><input type="checkbox" data-iv="includeLogs"' + (a.includeLogs ? ' checked' : '') + '> 直近24時間の記録をメモに含める</label>';
        break;
      default: {
        const text = buildMemo(a);
        const pp = getPet(a.petId);
        html += triageLevelHtml(pp, a) +
          '<p class="muted small">内容を確認し、電話や受付で獣医師に伝える際に使ってください。</p>' +
          (pp ? '<p class="sub">電話で読み上げるメモ（短い版）</p><pre class="memo phone-script">' + esc(phoneScript(pp, a)) + '</pre>' : '') +
          triageDetailHtml(pp, a) +
          '<p class="sub">問診メモ（詳しい版）</p>' +
          '<pre class="memo" id="memoText">' + esc(text) + '</pre>' +
          '<div class="form-actions"><button type="button" class="btn primary block" data-action="copyMemo">メモをコピー</button>' +
          (navigator.share ? '<button type="button" class="btn ghost block" data-action="shareMemo">LINE・メールなどで共有</button>' : '') +
          (iv.savedId ? '<p class="ok-text">✓ 保存済み（緊急時の案内からも確認できます）</p>' : '<button type="button" class="btn ghost block" data-action="saveMemo">この端末に保存</button>') +
          '<button type="button" class="btn ghost block" data-action="shareInterview">病院への共有リンク・QRコードを作る</button>' +
          '<button type="button" class="btn ghost block" data-action="ivRestart">新しく問診をやり直す</button></div>' +
          '<p class="disclaimer">診断ではありません。受診するかは、動物病院に相談してください。</p>';
      }
    }
    if (iv.step > 1 && a.symptoms.some((x) => D.CAUTION_SYMPTOMS.indexOf(x) >= 0)) {
      html = html.replace('<section class="card iv-card">', '<div class="alert warn">有害なものを食べた可能性がある場合や、出血が止まらない場合は、問診を待たずに動物病院へ連絡してください。</div><section class="card iv-card">');
    }
    if (iv.step < last && interviewDanger(a)) html = html.replace('<section class="card iv-card">', dangerBox(true) + '<section class="card iv-card">');
    if (iv.step === last && interviewDanger(a)) html = html.replace('<section class="card iv-card">', dangerBox(false) + '<section class="card iv-card">');
    if (iv.step < last) {
      html += '<div class="wizard-nav">' + (iv.step > f0 ? '<button type="button" class="btn ghost" data-action="ivBack">戻る</button>' : '') +
        '<button type="button" class="btn primary" data-action="ivNext">' + (iv.step === last - 1 ? 'メモを作成' : '次へ') + '</button></div>';
    }
    html += '</section>';
    if (iv.fresh && iv.step === f0 && db.memos.length) {
      html += '<section class="card"><h2>保存した問診メモ</h2><ul class="memo-list">' + db.memos.slice().reverse().slice(0, 10).map((m) =>
        '<li><button type="button" class="log-item" data-action="viewMemo" data-id="' + esc(m.id) + '"><span class="log-main"><span class="log-cat">' + esc(m.petName || '') + '</span><span class="log-memo">' + esc(fmtDateTime(m.createdAt)) + '　' + esc(m.summary || '') + '</span></span><span class="chev" aria-hidden="true">›</span></button></li>').join('') + '</ul></section>';
    }
    return html;
  }

  function dangerSignsHtml() {
    return '<div class="alert danger"><strong>次のような様子があれば、問診を待たずにすぐ動物病院へ連絡してください</strong><ul>' +
      D.DANGER_SIGNS.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul><p class="small">※犬・猫を中心にした一般的な目安です。迷ったら動物病院に電話で相談してください。</p>' + exoticNoteHtml() + '</div>';
  }

  /* 犬・猫以外の動物を飼っているときの一般的な案内（病名や基準は示さない） */
  function exoticNoteHtml() {
    const pet = activePet();
    if (!pet || D.DOG_CAT.indexOf(pet.species) >= 0) return '';
    return '<p class="small exotic-note"><strong>' + esc(speciesOf(pet.species).label) + 'の場合：</strong>具合の悪いサインは動物ごとに大きく違い、上の一覧に当てはまらないこともあります。食べない・動かない・いつもと様子が違うなど、小さな変化でも早めに、' + esc(speciesOf(pet.species).label) + 'を診られる動物病院に相談してください。</p>';
  }

  function petSummaryLines(p) {
    const sp = speciesOf(p.species);
    const parts = [sp.label + (p.breed ? '（' + p.breed + '）' : '')];
    if (p.sex) parts.push(sexLabel(p.sex));
    if (p.birthday) parts.push(ageText(p.birthday) + '（' + p.birthday.replace(/-/g, '/') + '生）');
    if (p.weight) parts.push('体重 ' + p.weight + 'kg');
    const lines = ['名前：' + p.name, parts.join(' / ')];
    if (p.memo) lines.push('持病・メモ：' + p.memo.replace(/\n/g, ' '));
    return lines;
  }
  /* 電話で病院に伝えるときに、そのまま読み上げられる短い文 */
  function phoneScript(pet, answers) {
    const sp = speciesOf(pet.species);
    const L = [];
    const basic = [sp.label + (pet.breed && ['ミックス', '不明', 'その他'].indexOf(pet.breed) < 0 ? '（' + pet.breed + '）' : ''), pet.birthday ? ageText(pet.birthday) : '', sexLabel(pet.sex), pet.weight ? '体重' + pet.weight + 'kg' : ''].filter(Boolean).join('、');
    L.push(pet.name + 'です。' + basic + 'です。');
    const hasCard = pet.conditions || pet.conditionsNone || pet.allergies || pet.allergiesNone || pet.medsNone || activeMeds(pet).length;
    if (hasCard) {
      const parts = [];
      if (pet.conditionsNone) parts.push('持病はなし'); else if (pet.conditions) parts.push('持病は' + pet.conditions.replace(/\n/g, ' '));
      if (pet.allergiesNone) parts.push('アレルギーはなし'); else if (pet.allergies) parts.push('アレルギーは' + pet.allergies.replace(/\n/g, ' '));
      const meds = activeMeds(pet);
      if (meds.length) parts.push('飲んでいる薬は' + meds.map((m) => m.name).join('、')); else if (pet.medsNone) parts.push('飲んでいる薬はなし');
      if (parts.length) L.push(parts.join('、') + 'です。');
    } else if (pet.memo) L.push('持病・メモ：' + pet.memo.replace(/\n/g, ' ') + '。');
    recentLogs(pet.id, 24).filter((l) => l.category === 'ingest').reverse().forEach((l) => { const t = ingestPhoneLine(l); if (t) L.splice(1, 0, t); });
    let a = answers;
    if (!a) {
      const m = latestMemoFor(pet.id);
      if (m && m.answers && m.createdAt >= toLocalInput(new Date(Date.now() - 48 * 3600 * 1000))) a = m.answers;
    }
    if (a) {
      const sy = (a.symptoms || []).join('、') + (a.symptomOther ? (a.symptoms && a.symptoms.length ? '、' : '') + a.symptomOther : '');
      if (sy) L.push(sy + 'が' + (a.onset ? a.onset + 'から' : '') + 'あります' + (a.frequency ? '（' + a.frequency + '）' : '') + '。');
      if (a.appetite || a.water) L.push('食欲は' + (a.appetite || '未確認') + '、水は' + (a.water || '未確認') + 'です。');
      if (a.energy || a.breathing) L.push('元気は' + (a.energy || '未確認') + '、呼吸は' + (a.breathing || '未確認') + 'です。');
    }
    const logs = recentLogs(pet.id, 24);
    const cw = countsWithLast(logs);
    const keys = KEY_CATS.filter((k) => cw[k]);
    if (keys.length) L.push('この24時間の記録は、' + keys.map((k) => categoryOf(k).label + cw[k].n + '回').join('、') + 'です。');
    ['ingest', 'vomit', 'regurgitate', 'stool', 'urine'].filter((k) => cw[k]).forEach((k) => {
      const t = cw[k].last;
      L.push('最後の' + categoryOf(k).label + 'は' + (t.slice(0, 10) === todayStr() ? '今日' : fmtShort(t).split(' ')[0]) + Number(t.slice(11, 13)) + '時' + t.slice(14, 16) + '分（約' + agoText(t) + '）です。');
    });
    const keysCount = keys.length;
    if (!a && !keysCount) L.push('（症状は問診メモを作ると、ここに入ります）');
    return L.join('\n');
  }

  function buildMemo(a) {
    const p = getPet(a.petId);
    const L = [];
    L.push('【ことぽすと 問診メモ】');
    L.push('作成：' + fmtDateTime(nowLocal()));
    L.push('※飼い主が入力した情報の整理です（診断ではありません）');
    L.push('');
    L.push('■ ペット');
    if (p) petSummaryLines(p).forEach((x) => L.push(x));
    L.push('');
    L.push('■ 症状');
    L.push('主な症状：' + (a.symptoms.length ? a.symptoms.join('、') : '（未選択）'));
    if (a.symptomOther) L.push('様子：' + a.symptomOther);
    L.push('始まり：' + (a.onset || '未回答') + (a.onsetDetail ? '（' + a.onsetDetail + '）' : ''));
    L.push('頻度：' + (a.frequency || '未回答') + (a.duration ? '／継続時間・様子：' + a.duration : ''));
    L.push('食欲：' + (a.appetite || '未回答') + '　飲水：' + (a.water || '未回答'));
    L.push('元気・意識：' + (a.energy || '未回答'));
    L.push('呼吸：' + (a.breathing || '未回答'));
    const ex = T ? T.questionsFor(p, a, a.extra || {}) : [];
    if (ex.length) {
      L.push('');
      L.push('■ 追加の質問');
      ex.forEach((q) => L.push(q.q + ' → ' + ((a.extra || {})[q.id] || '未回答')));
    }
    if (a.notes) { L.push(''); L.push('■ 補足'); L.push(a.notes); }
    if (a.includeLogs && p) {
      const logs = recentLogs(p.id, 24).reverse();
      L.push('');
      L.push('■ 直近24時間の記録');
      if (!logs.length) L.push('（記録なし）');
      logs.forEach((l) => {
        L.push(fmtShort(l.datetime) + ' ' + categoryOf(l.category).label + (l.value ? ' ' + valueText(l.category, l.value, true) : '') + (l.memo ? '：' + l.memo.replace(/\n/g, ' ') : ''));
      });
    }
    return L.join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        toast('コピーしました');
        return;
      }
    } catch (e) { /* フォールバックへ */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    toast(ok ? 'コピーしました' : 'コピーできませんでした。メモを長押しして選択してください');
  }
  async function shareText(title, text) {
    try {
      await navigator.share({ title: title, text: text });
    } catch (e) {
      if (e && e.name !== 'AbortError') copyText(text);
    }
  }

  /* ============================================================
   * 緊急時の案内
   * ============================================================ */
  /* v2（2026-12-07）：緊急時は「1枚＝1つのこと」のカードを横に送る。文字は監修済みの文をそのまま使い、
     カードの中に収まるよう字の大きさだけを自動で調整する（fitSlides）。電話のボタンは下に常に出す。
     お祝い・遅れて出る動きは使わない（CLAUDE.md 決まり6） */
  const EM_ICON = { gdv: 'faceTired', pyometra: 'water', fate: 'walk', blocked: 'urine', common: 'car', heat: 'sun' };
  const EM_SHORT = { gdv: 'お腹がふくれる', pyometra: '水をよく飲む', fate: '後ろ足が動かない', blocked: 'おしっこが出ない', common: '着くまで', heat: '熱中症' };
  let emSlide = 0;
  function emSlides(pet) {
    const h = db.settings.hospital, nt = db.settings.night;
    const li = (arr) => '<ul>' + arr.map((x, i) => '<li><span class="n">' + (i + 1) + '</span><span>' + esc(x) + '</span></li>').join('') + '</ul>';
    const tag = (icon, t) => '<span class="tag">' + ic(icon) + ' ' + esc(t) + '</span>';
    const out = [];
    /* 1. 電話 */
    let call = tag('phone', 'いちばん最初に') + '<h2>向かう前に、<br>動物病院へ電話</h2>' +
      '<p class="act">診療時間外や受け入れ可否は病院ごとに異なります。向かう前に必ず電話で確認してください。</p>';
    if (!h.phone) call += '<button type="button" class="sbtn" data-action="editHospital">' + ic('hospital') + ' かかりつけ病院を登録する</button>';
    if (!nt.phone) call += '<button type="button" class="sbtn" data-action="editHospital" data-kind="night">' + ic('moon') + ' 夜間・救急の病院を登録する</button>';
    if (h.note) call += '<p class="fn pre">' + esc(h.note) + '</p>';
    if (nt.note) call += '<p class="fn pre">' + esc(nt.note) + '</p>';
    call += '<p class="lead">電話で伝えること</p>' + li(['ペットの名前・種類・年齢・体重', 'どんな症状が、いつから、何回あったか', '呼吸・意識・歩き方の様子', '食べた可能性のあるもの（パッケージがあれば手元に）', '持病・服用中の薬']);
    if (pet) call += '<details><summary>電話で読み上げるメモ</summary><div class="in"><pre class="memo phone-script">' + esc(phoneScript(pet)) + '</pre><button type="button" class="sbtn" data-action="copyPhoneScript">' + ic('copy') + ' 読み上げメモをコピー</button></div></details>';
    out.push({ id: 'call', label: '電話', icon: 'phone', html: call });
    /* 2. すぐ電話（問診を待たない様子） */
    out.push({ id: 'now', label: 'すぐ電話', icon: 'emergency', html: tag('emergency', 'すぐ電話') + '<h2>こんな様子なら、<br>問診を待たずに電話</h2>' +
      '<p class="lead">次のような様子があれば、問診を待たずにすぐ動物病院へ連絡してください</p>' + li(D.DANGER_SIGNS) + '<p class="fn">※犬・猫を中心にした目安です。迷ったら動物病院に電話で相談してください。</p>' + exoticNoteHtml() });
    /* 3. 見逃したくない様子（犬・猫だけ） */
    const isDogCat = pet && D.DOG_CAT.indexOf(pet.species) >= 0;
    if (!pet || isDogCat) {
      const maybeIntact = !pet || ['female', 'unknown', '', undefined].indexOf(pet.sex) >= 0;
      D.WATCH.filter((w) => (!pet || w.species.indexOf(pet.species) >= 0) && (!w.femaleIntact || maybeIntact)).forEach((w) => {
        out.push({ id: w.id, label: EM_SHORT[w.id] || w.title, icon: EM_ICON[w.id] || 'emergency', html: tag(EM_ICON[w.id] || 'emergency', '見逃したくない様子') + '<h2>' + esc(w.title) + '</h2>' +
          '<p class="who">' + esc(w.who) + '・' + esc(w.name) + 'のおそれ</p><p class="act">' + esc(w.action) + '</p><p class="lead">こんな様子</p>' + li(w.signs) +
          '<details><summary>病院に着くまで</summary><div class="in">' + li(w.before) + '</div></details>' });
      });
    }
    /* 4. 食べてはいけないもの */
    /* 種類で絞らず全部見せる（「とくに猫」などの印だけ付ける）。緊急時に情報を減らさない */
    const tx = D.NUTRITION.toxic;
    out.push({ id: 'toxic', label: '食べた', icon: 'ingest', html: tag('ingest', '食べたかも') + '<h2>量が少なくても、<br>様子を見ずに電話</h2>' +
      '<p class="lead">食べてはいけないもの</p><div class="txg">' + tx.map((t) => '<div>' + esc(t.name.replace(/（.*$/, '')) + (t.cat ? '<small>とくに猫</small>' : t.dog ? '<small>とくに犬</small>' : '') + '</div>').join('') + '</div>' +
      (pet ? '<button type="button" class="sbtn strong" data-action="quick" data-cat="ingest">' + ic('ingest') + ' 食べたかも → 記録して電話の準備</button>' : '') });
    /* 5. 病院に着くまでにできること */
    D.FIRST_AID.slice().sort((x, y) => (x.id === 'common') - (y.id === 'common')).forEach((f) => {
      out.push({ id: 'fa-' + f.id, label: EM_SHORT[f.id] || f.title, icon: EM_ICON[f.id] || 'kit', html: tag(EM_ICON[f.id] || 'kit', '病院に着くまで') + '<h2>' + esc(f.title) + '</h2>' + li(f.steps) });
    });
    /* 6. 病院に見せる */
    if (pet) {
      const latest = db.memos.length ? db.memos[db.memos.length - 1] : null;
      const logs = recentLogs(pet.id, 24);
      out.push({ id: 'show', label: '病院に見せる', icon: 'card', html: tag('card', '病院に見せる') + '<h2>' + esc(pet.name) + 'のことを<br>すぐ伝える</h2>' +
        '<button type="button" class="sbtn" data-nav="card">' + ic('card') + ' もしもカードを見せる（持病・アレルギー・薬）</button>' +
        (latest ? '<button type="button" class="sbtn" data-action="copyLatestMemo">' + ic('copy') + ' 最新の問診メモをコピー（' + esc(fmtShort(latest.createdAt)) + '）</button>' : '') +
        '<button type="button" class="sbtn" data-action="startInterview">' + ic('stetho') + ' 問診メモを作成する</button>' +
        '<button type="button" class="sbtn" data-action="openShare" data-id="' + esc(pet.id) + '">' + ic('link') + ' 共有リンク・QRコードを作る</button>' +
        '<details><summary>直近24時間の記録（' + logs.length + '件）</summary><div class="in">' + (logs.length ? '<ul class="log-list">' + logs.map((l) => logItemHtml(l, false).replace('<span class="log-time">' + esc(l.datetime.slice(11, 16)), '<span class="log-time">' + esc(fmtShort(l.datetime)))).join('') + '</ul>' : '<p class="empty">直近24時間の記録はありません。</p>') + '</div></details>' });
    }
    /* 7. 病院を探す */
    const mq = (q) => 'https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(q);
    out.push({ id: 'find', label: '病院を探す', icon: 'pin', html: tag('pin', '病院を探す') + '<h2>近くの動物病院を<br>地図で探す</h2>' +
      '<p class="fn">地図アプリで検索します。表示される営業時間などは最新でない場合があります。</p>' +
      '<a class="sbtn" target="_blank" rel="noopener" href="' + mq('動物病院') + '">' + ic('pin') + ' 近くの動物病院（Googleマップ）</a>' +
      '<a class="sbtn" target="_blank" rel="noopener" href="' + mq('夜間救急 動物病院') + '">' + ic('moon') + ' 夜間・救急の動物病院を探す</a>' +
      (pet && D.DOG_CAT.indexOf(pet.species) < 0 ? '<a class="sbtn" target="_blank" rel="noopener" href="' + mq(speciesOf(pet.species).label + ' 診察 動物病院 エキゾチック') + '">' + ic('pin') + ' ' + esc(speciesOf(pet.species).label) + 'を診られる動物病院を探す</a>' : '') });
    return out;
  }
  function renderEmergency() {
    const h = db.settings.hospital, nt = db.settings.night;
    const pet = activePet();
    const sl = emSlides(pet);
    if (emSlide >= sl.length) emSlide = 0;
    let html = '<div class="em-hd"><h1 class="page-title emergency-title">' + ic('emergency', 'h-ic') + ' 緊急時</h1>' + (db.pets.length > 1 ? petGroupHtml(pet.id, true) : '') + '<button type="button" class="em-x" data-action="emClose" aria-label="緊急時の案内を閉じる">' + ic('x') + '</button></div>';
    html += '<div class="chaps" role="tablist" aria-label="緊急時の案内の目次">' + sl.map((x, i) => '<button type="button" role="tab" class="' + (i === emSlide ? 'on' : '') + '" aria-selected="' + (i === emSlide) + '" data-action="emChap" data-to="' + i + '">' + ic(x.icon) + ' ' + esc(x.label) + '</button>').join('') + '</div>';
    html += '<div class="track" id="emTrack">' + sl.map((x, i) => '<article class="slide" id="em-' + x.id + '" aria-label="' + (i + 1) + ' / ' + sl.length + '　' + esc(x.label) + '">' + x.html + '</article>').join('') + '</div>';
    html += '<div class="edots" aria-hidden="true">' + sl.map((x, i) => '<i class="' + (i === emSlide ? 'on' : '') + '"></i>').join('') + '</div>';
    /* 下の電話の帯（いつも出す） */
    html += '<div class="call-dock show em-dock" id="callDock" aria-label="動物病院に電話">' +
      (h.phone ? '<a class="cd-btn" href="tel:' + esc(h.phone.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(h.name ? h.name.replace(/（.*?）/g, '') : 'かかりつけ') + '<small>' + esc(h.phone) + '</small></a>' : '<button type="button" class="cd-btn" data-action="editHospital">' + ic('phone') + ' かかりつけを登録</button>') +
      (nt.phone ? '<a class="cd-btn night" href="tel:' + esc(nt.phone.replace(/[^\d+]/g, '')) + '">' + ic('moon') + ' ' + esc(nt.name ? nt.name.replace(/（.*?）/g, '') : '夜間・救急') + '<small>' + esc(nt.phone) + '</small></a>' : '<button type="button" class="cd-btn night" data-action="editHospital" data-kind="night">' + ic('moon') + ' 夜間・救急を登録</button>') + '</div>';
    return html;
  }
  /* カードの中に文が収まるよう、字の大きさを少しずつ小さくする（下限を超えたらカードの中だけ動かせる） */
  function fitSlides() {
    document.querySelectorAll('#emTrack .slide').forEach((sl) => {
      if (!sl.offsetHeight) return;
      let fs = 16; sl.style.setProperty('--fs', fs + 'px'); sl.style.overflowY = 'hidden';
      while (sl.scrollHeight > sl.clientHeight + 1 && fs > 12.5) { fs -= 0.25; sl.style.setProperty('--fs', fs + 'px'); }
      sl.style.overflowY = sl.scrollHeight > sl.clientHeight + 1 ? 'auto' : 'hidden';
    });
  }
  function setupEmergency() {
    const tr = document.getElementById('emTrack');
    if (!tr) return;
    fitSlides();
    const w = () => (tr.firstElementChild ? tr.firstElementChild.offsetWidth + 12 : 1);
    if (emSlide) tr.scrollLeft = emSlide * w();
    let t = null;
    tr.addEventListener('scroll', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const i = Math.round(tr.scrollLeft / w());
        if (i === emSlide) return;
        emSlide = i;
        document.querySelectorAll('.chaps button').forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i); if (k === i && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
        document.querySelectorAll('.edots i').forEach((d, k) => d.classList.toggle('on', k === i));
      }, 90);
    }, { passive: true });
  }
  window.addEventListener('resize', () => { if (currentView === 'emergency') fitSlides(); });
  document.addEventListener('toggle', (e) => { if (e.target.closest && e.target.closest('#emTrack')) fitSlides(); }, true);

  /* ============================================================
   * 設定・データ管理
   * ============================================================ */
  /* 設定が長いので、上に目次（押すとその項目まで動く）を付ける */
  function renderSettings() {
    const h = db.settings.hospital;
    let html = '<h1 class="page-title">設定</h1><!--SET-INDEX-->';
    html += '<section class="card notice"><h2>' + ic('lock') + ' データの保存について</h2><p>記録は、この端末のブラウザの中だけに保存します。</p><ul>' +
      '<li>ほかのスマホやパソコンとは<strong>自動で同期されません</strong>。</li>' +
      '<li>ブラウザの履歴・サイトデータを消すと、記録も消えます。</li>' +
      '<li>写真はバックアップに含まれません（記録の文字と数字だけが入ります）。機種を変えるときは、写真はスマホのアルバムなどに残しておいてください。</li>' +
      '<li>iPhoneでは、ホーム画面に追加したアプリとSafariでは保存場所が別になります。</li></ul>' +
      privacyMore('<ul><li>保存先は、このブラウザの「ローカルストレージ（この端末の中）」です。ことぽすとの運営者には届きません。</li>' +
        '<li>機種変更のときは、下の「ファイルに書き出す」でバックアップ（記録の控え）を作り、新しい端末で取り込んでください。</li>' +
        (POST && POST.enabled() ? '<li>病院からのお手紙を受け取ることは、同期ではありません。届くのは先生が送ったお手紙だけです。あなたの記録が病院に送られることはありません。</li>' : '') +
        '<li>すべての記録は、設定のいちばん下の「すべてのデータを削除」で消せます。</li></ul>') +
      '<p class="muted small">最終バックアップ：' + (db.settings.lastBackupAt ? esc(fmtDateTime(toLocalInput(new Date(db.settings.lastBackupAt)))) : 'まだありません') + '</p>' +
      (storageOk ? '' : '<p class="error-text">現在このブラウザでは保存できない状態です。</p>') + '</section>';
    html += '<section class="card"><h2>' + ic('pin') + ' 使い方チュートリアル</h2><p>8つのクエストで、ことぽすとの使い方をひと通り体験できます。</p>' +
      '<button type="button" class="btn ghost block" data-nav="tour">クエストマップを開く</button>' +
      (db.settings.tour && db.settings.tour.hide ? '<button type="button" class="btn ghost block" data-action="tourShow">ホームにクエストを出す</button>' : '') +
      (questState().lock ? '<button type="button" class="btn ghost block" data-action="tourUnlockAll">チュートリアルをとばして、ぜんぶひらく</button>' : '') + '</section>';

    if (POST && POST.enabled() && activePet()) {
      const ap = activePet();
      html += '<section class="card"><h2>' + ic('link') + ' 病院とのつながり</h2><p class="small">' + esc(ap.name) + 'は' + (ap.postKey ? '病院とつながっています。病院でQRコードを読み取ってもらうと、先生からのお手紙が受診の記録に届きます。' : 'まだ病院とつながっていません。共有のQRコードを作るときに「病院とつながる」を選んでください。') + '</p>' +
        (ap.postKey ? '<button type="button" class="btn ghost block" data-action="postRekey">病院とのつながりを作り直す</button><p class="muted small">QRコードを他の人に見られたときなどに。前のQRコードからはお手紙が届かなくなります。</p>' : '') + '</section>';
    }
    html += '<section class="card"><h2>' + ic('hospital', 'h-ic') + ' かかりつけの動物病院</h2>' +
      (h.name || h.phone ? '<p><strong>' + esc(h.name || '名称未登録') + '</strong><br>' + esc(h.phone || '電話番号未登録') + '</p>' + (h.note ? '<p class="muted small pre">' + esc(h.note) + '</p>' : '') : '<p class="muted">未登録です。</p>') +
      '<button type="button" class="btn ghost block" data-action="editHospital">' + (h.name || h.phone ? '編集する' : '登録する') + '</button></section>';
    const nt = db.settings.night;
    html += '<section class="card"><h2>' + ic('moon') + ' 夜間・救急の動物病院</h2><p class="muted small">かかりつけが閉まっている時間に連絡する病院です。元気なうちに調べて登録しておくと安心です。</p>' +
      (nt.name || nt.phone ? '<p><strong>' + esc(nt.name || '名称未登録') + '</strong><br>' + esc(nt.phone || '電話番号未登録') + '</p>' + (nt.note ? '<p class="muted small pre">' + esc(nt.note) + '</p>' : '') : '<p class="muted">未登録です。</p>') +
      '<button type="button" class="btn ghost block" data-action="editHospital" data-kind="night">' + (nt.name || nt.phone ? '編集する' : '登録する') + '</button></section>';

    html += '<section class="card"><h2>' + ic('card', 'h-ic') + ' もしもカード・受診の記録・健康手帳</h2><div class="form-actions"><button type="button" class="btn ghost block" data-nav="card">もしもカード</button><button type="button" class="btn ghost block" data-nav="book">' + ic('book') + ' 健康手帳</button><button type="button" class="btn ghost block" data-nav="visits">受診の記録</button></div></section>';
    html += '<section class="card"><h2>' + ic('clock', 'h-ic') + ' 予定</h2><p class="muted small">ワクチン・服薬・予防薬などの予定を管理し、スマホのカレンダーに登録して通知を受け取れます。</p><button type="button" class="btn ghost block" data-nav="reminders">予定を管理する</button></section>';
    html += '<section class="card"><h2>' + ic('bell') + ' 音と振動</h2><label class="check-row"><input type="checkbox" data-action-change="toggleSound"' + (soundOn() ? ' checked' : '') + '><span>記録したときに短い音を鳴らす</span></label><label class="check-row"><input type="checkbox" data-action-change="toggleHaptic"' + (hapticOn() ? ' checked' : '') + '><span>記録したときに軽く振動する</span></label><p class="muted small">音はマナーモードでは鳴らないことがあります。振動はAndroidと、iPhone（iOS 18以降）で使えます。</p></section>';
    html += '<section class="card"><h2>' + ic('card', 'h-ic') + ' アカウントとプラン</h2>' +
      '<p class="small">いまのプラン：<strong>無料</strong>（プロ 月600円・ファミリー 月980円は準備中）</p>' +
      '<p class="muted small">' + (!billingOpen() ? '有料プランは準備中です。いまの機能はログインなしでお使いいただけます。' : signedIn() ? esc(account().email) + '（' + (currentPlan() === 'free' ? '無料' : currentPlan() === 'pro' ? 'プロ' : 'ファミリー') + 'プラン）' : 'ログインしていません（無料プランでお使いいただけます）') + '</p>' +
      '<div class="form-actions">' + (billingOpen() ? '<button type="button" class="btn ghost block" data-nav="account">' + (signedIn() ? 'アカウントを見る' : 'メールでログイン') + '</button>' : '') +
      '<button type="button" class="btn ghost block" data-nav="plans">料金プラン</button></div>' + crowdfundHtml() + '</section>';
    html += '<section class="card"><h2>' + ic('palette', 'h-ic') + ' 見た目</h2>' +
      '<p class="small">標準は暗い配色です。明るい配色にも切り替えられます。</p>' +
      '<div class="choice-list row three">' +
      [['dark', '暗い（標準）'], ['light', '明るい']].map((t) =>
        '<label class="choice"><input type="radio" name="theme" value="' + t[0] + '"' + (db.settings.theme === t[0] ? ' checked' : '') +
        ' data-action-change="setTheme"><span>' + t[1] + '</span></label>').join('') + '</div></section>';
    html += researchCardHtml();
    html += '<section class="card"><h2>' + ic('bell', 'h-ic') + ' 毎日のお知らせ</h2><p class="muted small">' + (db.settings.dailyTime ? '毎日' + esc(db.settings.dailyTime) + 'に登録しました（カレンダーのお知らせ）。' : '毎日決まった時間に、記録のお知らせをカレンダーから受け取れます。') + '</p><button type="button" class="btn ghost block" data-action="dailyReminder">' + (db.settings.dailyTime ? '時間を変えて登録しなおす' : 'お知らせを設定する') + '</button></section>';
    html += cloudBackupHtml();
    html += '<section class="card"><h2>' + ic('kit', 'h-ic') + ' ファイルに書き出す</h2><p class="muted small">すべてのデータ（うちの子・記録・問診メモ・設定）を1つのファイルに書き出します。機種変更時はこのファイルを読み込んでください。</p>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="exportJson">バックアップを書き出す（JSON）</button>' +
      '<label class="btn ghost block file-btn">バックアップ・健康手帳ファイルを読み込む<input type="file" accept="application/json,.json" data-action-change="importJson"></label>' +
      '<button type="button" class="btn ghost block" data-action="exportAllCsv"' + (db.logs.length ? '' : ' disabled') + '>すべての記録をCSVで書き出す</button></div></section>';

    html += '<section class="card"><h2>' + ic('note', 'h-ic') + ' 外部に送られるデータ</h2><p class="small">ふだんの記録は、この端末の中だけに残ります。記録の中身が外に出るのは、あなたが送る操作をしたときだけです。</p>' + privacyMore('<ul class="small">' +
      '<li><strong>AIにたのむ</strong>：たのんだときだけ、うちの子のプロフィールと最近60日の記録の抜粋が、ことぽすとのサーバーを通ってAIの会社（Anthropic）に送られます。ことぽすとのサーバーは保存しません。使わなければ送られません。</li>' +
      '<li><strong>クラウドバックアップ</strong>：記録を<strong>端末で暗号にしてから</strong>預けます。合言葉は端末の中だけにあるため、ことぽすとは中身を読めません。</li>' +
      '<li><strong>病院への共有リンク</strong>：選んだ情報がリンク自体に入ります。LINE・メールで送ると、その送信履歴にも残ります。</li>' +
      '<li><strong>Googleカレンダーに追加</strong>：ペット名・予定名・メモがGoogleに送られます。</li>' +
      '<li><strong>近くの動物病院を探す</strong>：Googleマップで検索します（検索語は「動物病院」などの固定の言葉だけです）。</li>' +
      '<li><strong>電話・共有ボタン</strong>：スマホの電話アプリや共有先のアプリに渡ります。</li>' +
      '<li><strong>文字の形（フォント）</strong>：見出しの丸い文字をGoogle Fontsから読み込みます。このとき端末の通信情報（IPアドレスなど）がGoogleに渡りますが、記録の内容は送られません。</li>' +
      '<li><strong>開いた人数を数える</strong>：アプリを開いたとき、ページの場所・端末の種類・読み込みの速さを Cloudflare に送り、何人が使っているかだけを数えます。名前・記録の中身・入力した内容は送りません。クッキーは使いません。病院への共有リンクを開いたときは数えません。</li></ul>' +
      '<div class="row-between"><span class="small">開いた人数の数えに協力する</span><button type="button" class="btn ghost small" data-action="toggleCount" aria-pressed="' + (db.settings.count !== 'off') + '">' + (db.settings.count !== 'off' ? '協力する（オン）' : '協力しない（オフ）') + '</button></div><p class="small">くわしくは <button type="button" class="link" data-nav="legal">プライバシーポリシー</button> をご覧ください。</p>', '8つの場面を見る') + '</section>';
    html += '<section class="card"><h2>' + ic('home', 'h-ic') + ' ホーム画面に追加</h2><p class="muted small">iPhone（Safari）：共有ボタン →「ホーム画面に追加」<br>Android（Chrome）：右上メニュー →「ホーム画面に追加」または「アプリをインストール」</p></section>';

    html += '<section class="card"><h2>このアプリについて</h2><p class="small">ことぽすと デモ版 v' + APP_VERSION + '</p><p class="muted small">診断や緊急度の判定はしません。体調が不安なときは、動物病院に相談してください。</p>' +
      '<p class="muted small">うちの子 ' + db.pets.length + '頭／記録 ' + db.logs.length + '件／問診メモ ' + db.memos.length + '件／予定 ' + db.reminders.length + '件</p>' +
      '<button type="button" class="btn danger-ghost block" data-action="wipe">すべてのデータを削除</button></section>';
    return settingsGroups(html);
  }
  /* 設定を5つのグループ（たたみ）にまとめる（ADR-053）。1「記録と保存」だけ最初から開く。
   * 開け閉めは画面を描き直しても覚えておく（保存はしない） */
  const SET_GROUPS = [
    { id: 'data', icon: 'lock', title: '記録と保存', keys: ['データの保存', 'ファイルに書き出す', 'クラウドバックアップ', '外部に送られる', '研究・開発'] },
    { id: 'clinic', icon: 'hospital', title: '病院', keys: ['病院とのつながり', 'かかりつけ', '夜間・救急', 'もしもカード'] },
    { id: 'notify', icon: 'bell', title: '通知と表示', keys: ['予定', '毎日のお知らせ', '音と振動', '見た目', 'ホーム画面に追加'] },
    { id: 'account', icon: 'star', title: 'アカウントとプラン', keys: ['アカウント'] },
    { id: 'app', icon: 'pin', title: 'このアプリ', keys: ['使い方チュートリアル', 'このアプリについて'] }
  ];
  const setOpen = { data: true };
  function settingsGroups(html) {
    const parts = html.split(/(?=<section class="card)/);
    const head = parts.shift().replace('<!--SET-INDEX-->', '');
    const box = {}; SET_GROUPS.forEach((g) => { box[g.id] = []; });
    parts.forEach((sec) => {
      const m = sec.match(/<h2>([\s\S]*?)<\/h2>/);
      const title = m ? m[1].replace(/<[^>]+>/g, '').trim() : '';
      const g = SET_GROUPS.find((x) => x.keys.some((k) => title.indexOf(k) >= 0)) || SET_GROUPS[SET_GROUPS.length - 1];
      box[g.id].push(sec);
    });
    return head + SET_GROUPS.filter((g) => box[g.id].length).map((g) =>
      '<details class="set-group" data-group="' + g.id + '"' + (setOpen[g.id] ? ' open' : '') + '>' +
      '<summary><span class="sg-title">' + ic(g.icon) + ' ' + esc(g.title) + '</span><span class="sg-count">' + box[g.id].length + '項目</span></summary>' +
      '<div class="sg-body">' + box[g.id].join('') + '</div></details>').join('');
  }
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d && d.classList && d.classList.contains('set-group')) setOpen[d.dataset.group] = d.open;
  }, true);

  function hospitalFormHtml(kind) {
    const h = kind === 'night' ? db.settings.night : db.settings.hospital;
    return '<form data-form="hospital"><input type="hidden" name="kind" value="' + (kind === 'night' ? 'night' : 'hospital') + '">' +
      (kind === 'night' ? '<p class="muted small">「近くの動物病院を探す」の夜間・救急の検索で見つけた病院を登録できます。受け入れ条件は病院ごとに違うので、事前に電話で確認しておくと安心です。</p>' : '') +
      '<label>病院名<input name="name" maxlength="60" value="' + esc(h.name) + '" placeholder="例：〇〇動物病院"></label>' +
      '<label>電話番号<input name="phone" type="tel" inputmode="tel" maxlength="20" value="' + esc(h.phone) + '" placeholder="例：03-1234-5678"></label>' +
      '<label>メモ（診療時間・夜間の連絡先など）<textarea name="note" rows="3" maxlength="500">' + esc(h.note) + '</textarea></label>' +
      '<p class="muted small">診療時間は変わることがあります。受診前に病院へご確認ください。</p>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">保存する</button></div></form>';
  }

  function exportJson() {
    const payload = { app: 'PAWCARE', format: 1, exportedAt: new Date().toISOString(), data: db };
    if (download('pawcare-backup-' + todayStr() + '.json', JSON.stringify(payload, null, 2), 'application/json')) {
      commit(() => { db.settings.lastBackupAt = new Date().toISOString(); });
      rerender();
    }
  }
  function importJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let parsed;
      try { parsed = JSON.parse(reader.result); } catch (e) { toast('ファイルの形式が正しくありません'); return; }
      if (parsed && (parsed.app === 'PAWCARE' || parsed.app === 'ことぽすと') && parsed.kind === 'book') { mergeBook(parsed); return; }
      const data = parsed && (parsed.app === 'PAWCARE' || parsed.app === 'ことぽすと') ? parsed.data : parsed; /* ファイル形式の名前は互換のため PAWCARE のまま */
      const next = normalizeDb(data);
      if (!next.pets.length && !next.logs.length && !next.reminders.length) { toast('復元できるデータが見つかりませんでした'); return; }
      if (!confirm('うちの子' + next.pets.length + '頭・記録' + next.logs.length + '件を復元します。\n現在の端末内のデータは置き換えられます。よろしいですか？')) return;
      const before = db;
      db = next;
      if (!persist()) { db = before; toast('復元に失敗しました'); return; }
      iv = null;
      toast('バックアップを復元しました');
      go('home');
    };
    reader.onerror = () => toast('ファイルを読み込めませんでした');
    reader.readAsText(file);
  }

  function loadSample() {
    const petId = uid(), cat = uid();
    const d = new Date();
    const at = (daysAgo, hm) => { const x = new Date(d); x.setDate(x.getDate() - daysAgo); const [hh, mm] = hm.split(':'); x.setHours(+hh, +mm, 0, 0); return toLocalInput(x); };
    const nowHm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    const todayAt = (hm) => (hm <= nowHm ? at(0, hm) : at(1, hm));
    commit(() => {
      /* デモ用の架空の病院（番号は実在しない 000 始まり）。すでに登録があれば上書きしない */
      if (!db.settings.hospital.phone) db.settings.hospital = { name: 'さくら動物病院（デモ用・架空）', phone: '000-0000-0001', note: '診療 9:00〜12:00／16:00〜19:00（デモ用の例）' };
      if (!db.settings.night.phone) db.settings.night = { name: '夜間救急どうぶつ病院（デモ用・架空）', phone: '000-0000-0002', note: '夜間 20:00〜翌6:00（デモ用の例）' };
      db.pets.push({ id: petId, name: 'こむぎ', species: 'dog', breed: '柴犬', birthday: (d.getFullYear() - 4) + '-04-12', sex: 'female_spayed', weight: '8.4', memo: '鶏肉アレルギーあり', createdAt: new Date().toISOString(), allergies: '鶏肉', conditionsNone: true, medsNone: true, life: { housing: 'mostly_indoor', cohabit: '猫1匹（ミント）', recentChanges: '先週からおやつを変えた' } });
      db.foods.push({ id: uid(), petId: petId, name: 'いつものドライフード（ラム）', type: 'complete', grams: '120', kcal: '360', protein: '24', fat: '12', moisture: '10' });
      db.pets.push({ id: cat, name: 'ミント', species: 'cat', breed: 'スコティッシュ・フォールド', birthday: (d.getFullYear() - 2) + '-09-03', sex: 'male_neutered', weight: '4.1', memo: '', createdAt: new Date().toISOString() });
      const add = (pid, category, datetime, memo, value) => db.logs.push({ id: uid(), petId: pid, category, datetime, memo: memo || '', value: value || '', createdAt: new Date().toISOString() });
      add(petId, 'food', todayAt('08:00'), 'いつもの量を完食');
      add(petId, 'regurgitate', todayAt('09:15'), '少量・未消化のフード');
      add(petId, 'water', todayAt('12:00'), '');
      add(petId, 'walk', todayAt('14:00'), '30分');
      add(petId, 'medicine', todayAt('18:30'), '整腸剤');
      add(petId, 'stool', at(1, '07:40'), '普通の硬さ');
      [[400, '8.1'], [360, '8.3'], [320, '8.5'], [280, '8.8'], [240, '9.0'], [200, '9.0'], [180, '8.9']].forEach((w) => add(petId, 'weight', at(w[0], '20:00'), '', w[1]));
      add(petId, 'weight', at(150, '20:00'), '', '8.9');
      add(petId, 'weight', at(90, '20:00'), '', '8.7');
      add(petId, 'weight', at(45, '20:00'), '', '8.6');
      add(petId, 'weight', at(3, '20:00'), '', '8.4');
      db.visits.push({ id: uid(), petId: petId, date: at(40, '10:00').slice(0, 10), hospital: 'other', hospitalName: 'さくら動物病院', reason: '皮膚をかゆがる', vetSaid: '季節性の可能性。2週間後にもう一度見せてください', meds: [{ id: uid(), name: 'かゆみ止めの塗り薬', how: '1日1回', days: 14 }], nextDate: '', cost: 4400, createdAt: new Date().toISOString() });
      db.care.push({ id: uid(), petId: petId, type: 'vaccine', title: '狂犬病予防注射', memo: 'さくら動物病院', date: at(200, '10:00').slice(0, 10), source: 'manual' });
      db.care.push({ id: uid(), petId: petId, type: 'vaccine', title: '混合ワクチン', memo: 'さくら動物病院', date: at(120, '10:00').slice(0, 10), source: 'manual' });
      add(cat, 'food', todayAt('07:30'), '');
      add(cat, 'urine', todayAt('10:10'), '');
      db.pets.find((x) => x.id === petId).homeDate = (d.getFullYear() - 4) + '-06-20';
      db.milestones.push({ id: uid(), petId: petId, date: at(60, '10:00').slice(0, 10), title: 'はじめてのドッグラン', icon: 'paw' });
      db.settings.activePetId = petId;
    });
    toast('サンプルデータを追加しました（設定から削除できます）');
    rerender();
  }

  /* ============================================================
   * 予定・リマインダー
   * ============================================================ */
  function reminderTypeOf(id) { return D.REMINDER_TYPES.find((t) => t.id === id) || D.REMINDER_TYPES[D.REMINDER_TYPES.length - 1]; }
  function repeatLabel(id) { const r = D.REPEATS.find((x) => x.id === id); return r ? r.label : ''; }
  /* anchorDay：毎月・毎年のくり返しで元の日付（例：31日）を保つ。2月末→3/31 */
  function addInterval(dateStr, repeat, anchorDay) {
    const d = parseLocal(dateStr);
    if (!d) return dateStr;
    if (repeat === 'daily') d.setDate(d.getDate() + 1);
    else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
    else if (repeat === 'monthly' || repeat === 'yearly') {
      const day = anchorDay || d.getDate();
      d.setDate(1);
      if (repeat === 'monthly') d.setMonth(d.getMonth() + 1); else d.setFullYear(d.getFullYear() + 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, last));
    }
    return toLocalInput(d);
  }
  function reminderStatus(r) {
    if (r.done) return 'done';
    const now = nowLocal();
    if (r.dueAt < now) return 'overdue';
    if (r.dueAt.slice(0, 10) === todayStr()) return 'today';
    return 'upcoming';
  }
  function reminderItemHtml(r, showPet) {
    const t = reminderTypeOf(r.type);
    const st = reminderStatus(r);
    const pet = getPet(r.petId);
    const badge = st === 'overdue' ? '<span class="tag">予定日を過ぎています</span>' : st === 'today' ? '<span class="tag warn">今日</span>' : st === 'done' ? '<span class="tag">完了</span>' : '';
    return '<li class="rem-item rem-' + st + '"><button type="button" class="log-item" data-action="editReminder" data-id="' + esc(r.id) + '">' +
      '<span class="rm-ic" aria-hidden="true">' + (I ? I.forReminder(t.id) : '') + '</span>' +
      '<span class="log-main"><span class="log-cat">' + esc(r.title || t.label) + ' ' + badge + '</span>' +
      '<span class="log-memo">' + esc(fmtDateTime(r.dueAt)) + (r.repeat !== 'none' ? '・' + esc(repeatLabel(r.repeat)) : '') + (showPet && pet ? '・' + esc(pet.name) : '') + '</span></span>' +
      '<span class="chev" aria-hidden="true">›</span></button>' +
      (r.done ? '' : '<div class="rem-actions"><button type="button" class="btn primary small" data-action="doneReminder" data-id="' + esc(r.id) + '">✓ 完了</button>' +
        '<button type="button" class="btn ghost small" data-action="calendarReminder" data-id="' + esc(r.id) + '">' + ic('logs') + ' カレンダーに登録</button></div>') + '</li>';
  }
  function sortedReminders(list) {
    return list.slice().sort((a, b) => (a.done - b.done) || (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : 0));
  }
  function renderReminders() {
    let html = '<div class="row-between"><h1 class="page-title">予定</h1><button type="button" class="btn primary small" data-action="newReminder">＋ 予定</button></div>';
    if (!db.pets.length) return html + '<section class="card"><p>まず、うちの子を登録してください。</p><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    html += '<p class="notice-small">' + ic('bell') + ' 通知はスマホのカレンダーから届きます。予定ごとに「カレンダーに登録」を押してください（アプリを閉じていても通知されます）。</p>';
    const multi = db.pets.length > 1;
    const active = sortedReminders(db.reminders.filter((r) => !r.done));
    const done = sortedReminders(db.reminders.filter((r) => r.done)).reverse();
    html += '<section class="card"><h2>これからの予定</h2>' + (active.length ? '<ul class="log-list">' + active.map((r) => reminderItemHtml(r, multi)).join('') + '</ul>' : '<p class="empty">予定はありません。</p>') + '</section>';
    if (done.length) html += '<section class="card"><h2>完了した予定</h2><ul class="log-list">' + done.slice(0, 20).map((r) => reminderItemHtml(r, multi)).join('') + '</ul></section>';
    return html;
  }
  function reminderFormHtml(r) {
    const t = reminderTypeOf(r.type);
    return '<form data-form="reminder" novalidate><input type="hidden" name="id" value="' + esc(r.id || '') + '">' +
      '<label>うちの子<select name="petId">' + optionsHtml(db.pets.map((p) => ({ id: p.id, label: p.name })), r.petId) + '</select></label>' +
      '<label>種類<select name="type">' + optionsHtml(D.REMINDER_TYPES.map((x) => ({ id: x.id, label: x.label })), r.type) + '</select></label>' +
      '<label>タイトル（任意）<input name="title" maxlength="40" value="' + esc(r.title || '') + '" placeholder="例：' + esc(t.label) + '"></label>' +
      '<label>日時<input type="datetime-local" name="dueAt" required value="' + esc(r.dueAt) + '"></label>' +
      '<label>くり返し<select name="repeat">' + optionsHtml(D.REPEATS, r.repeat) + '</select></label>' +
      '<label>くり返しの終わりの日（任意）<input type="date" name="endAt" value="' + esc(r.endAt || '') + '"></label>' +
      (r.hint ? '<p class="alert warn small">' + esc(r.hint) + '</p>' : '') +
      '<label>メモ<textarea name="memo" rows="2" maxlength="500" placeholder="例：病院で指示された内容をそのまま記入">' + esc(r.memo || '') + '</textarea></label>' +
      '<p class="muted small">「服薬」の予定を完了にすると、記録に服薬が自動で入ります。</p>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">' + (r.id ? '保存する' : '追加する') + '</button>' +
      (r.id ? '<button type="button" class="btn ghost block" data-action="calendarReminder" data-id="' + esc(r.id) + '">' + ic('logs') + ' カレンダーに登録</button><button type="button" class="btn danger-ghost block" data-action="deleteReminder" data-id="' + esc(r.id) + '">この予定を削除</button>' : '') +
      '</div></form>';
  }
  function openReminderForm(r) {
    const pet = activePet();
    const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
    const data = Object.assign({ petId: pet ? pet.id : '', type: 'vaccine', title: '', dueAt: toLocalInput(d), repeat: 'none', memo: '' }, r || {});
    openSheet(data.id ? '予定を編集' : '予定を追加', reminderFormHtml(data));
  }
  function saveReminderForm(form) {
    const f = new FormData(form);
    const id = f.get('id');
    const err = form.querySelector('.form-error');
    const data = { petId: f.get('petId'), type: f.get('type') || 'other', title: String(f.get('title') || '').trim(), dueAt: String(f.get('dueAt') || '').slice(0, 16), repeat: f.get('repeat') || 'none', memo: String(f.get('memo') || '').trim(), endAt: /^\d{4}-\d{2}-\d{2}$/.test(String(f.get('endAt'))) ? String(f.get('endAt')) : '' };
    data.anchorDay = +data.dueAt.slice(8, 10) || null;
    if (!getPet(data.petId)) return showFormError(err, 'うちの子を選んでください。');
    if (!parseLocal(data.dueAt)) return showFormError(err, '日時を入力してください。');
    let saved = null;
    const ok = commit(() => {
      if (id) {
        saved = db.reminders.find((x) => x.id === id);
        if (saved) Object.assign(saved, data, { done: false, updatedAt: new Date().toISOString() });
      } else {
        saved = Object.assign({ id: uid(), done: false, createdAt: new Date().toISOString() }, data);
        db.reminders.push(saved);
      }
    });
    if (!ok) return;
    closeSheet();
    rerender();
    toast(id ? '予定を保存しました' : '予定を追加しました', saved ? [{ label: 'カレンダーに登録', fn: () => addToCalendar(saved) }] : []);
    questDone(8);
  }
  function doneReminder(id) {
    const r = db.reminders.find((x) => x.id === id);
    if (!r) return;
    const t = reminderTypeOf(r.type);
    const ok = commit(() => {
      r.lastDoneAt = nowLocal();
      if (r.repeat === 'none') r.done = true;
      else {
        const anchor = r.anchorDay || +r.dueAt.slice(8, 10);
        r.anchorDay = anchor;
        let next = addInterval(r.dueAt, r.repeat, anchor);
        let guard = 0;
        while (next <= nowLocal() && guard++ < 1000) next = addInterval(next, r.repeat, anchor);
        if (r.endAt && next.slice(0, 10) > r.endAt) r.done = true;
        else r.dueAt = next;
      }
      if (['vaccine', 'prevent', 'checkup'].indexOf(r.type) >= 0) db.care.push({ id: uid(), petId: r.petId, type: r.type, title: r.title || reminderTypeOf(r.type).label, memo: '', date: todayStr(), source: 'reminder' });
      if (r.type === 'medicine') db.logs.push({ id: uid(), petId: r.petId, category: 'medicine', datetime: nowLocal(), memo: r.title || r.memo || '', value: '', createdAt: new Date().toISOString() });
    });
    if (!ok) return;
    closeSheet();
    rerender();
    toast((r.title || t.label) + 'を完了しました' + (r.type === 'medicine' ? '（服薬を記録）' : '') + (r.done ? '' : '／次回 ' + fmtShort(r.dueAt)),
      r.type === 'checkup' ? [{ label: '受診の記録をつける', fn: () => { db.settings.activePetId = r.petId; openSheet('受診の記録', visitFormHtml({ date: todayStr(), hospital: 'regular' })); } }] : []);
  }

  /* カレンダー連携（.ics と Googleカレンダー） */
  function icsDate(s) { return s.replace(/[-:]/g, '').slice(0, 13) + '00'; }
  /* RFC 5545：1行75オクテットを超えたら折り返す（UTF-8の文字の途中では切らない） */
  function icsFold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = [];
    let cur = '', size = 0, limit = 75;
    for (const ch of line) {
      const n = enc.encode(ch).length;
      if (size + n > limit) { out.push(cur); cur = ''; size = 0; limit = 74; }
      cur += ch; size += n;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  function icsEscape(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  const RRULE = { daily: 'FREQ=DAILY', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY', yearly: 'FREQ=YEARLY' };
  function reminderTexts(r) {
    const pet = getPet(r.petId);
    const t = reminderTypeOf(r.type);
    return { title: (pet ? pet.name + '：' : '') + (r.title || t.label), details: (r.memo ? r.memo + '\n' : '') + 'ことぽすとで登録した予定です。' };
  }
  function buildIcs(r) {
    const tx = reminderTexts(r);
    const end = toLocalInput(new Date(parseLocal(r.dueAt).getTime() + 30 * 60000));
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PAWCARE//Reminder//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + r.id + '@pawcare', 'DTSTAMP:' + stamp, 'DTSTART:' + icsDate(r.dueAt), 'DTEND:' + icsDate(end),
      'SUMMARY:' + icsEscape(tx.title), 'DESCRIPTION:' + icsEscape(tx.details)];
    if (RRULE[r.repeat]) lines.push('RRULE:' + RRULE[r.repeat] + (r.endAt ? ';UNTIL=' + r.endAt.replace(/-/g, '') + 'T235959' : ''));
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(tx.title), 'TRIGGER:PT0M', 'END:VALARM');
    if (r.type === 'vaccine' || r.type === 'checkup') lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape('明日：' + tx.title), 'TRIGGER:-P1D', 'END:VALARM');
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }
  function googleCalendarUrl(r) {
    const tx = reminderTexts(r);
    const end = toLocalInput(new Date(parseLocal(r.dueAt).getTime() + 30 * 60000));
    let tz = 'Asia/Tokyo';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) { /* 既定値 */ }
    let url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(tx.title) +
      '&dates=' + icsDate(r.dueAt) + '/' + icsDate(end) + '&ctz=' + encodeURIComponent(tz) + '&details=' + encodeURIComponent(tx.details);
    if (RRULE[r.repeat]) url += '&recur=' + encodeURIComponent('RRULE:' + RRULE[r.repeat] + (r.endAt ? ';UNTIL=' + r.endAt.replace(/-/g, '') + 'T235959' : ''));
    return url;
  }
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function addToCalendar(r) {
    openSheet('カレンダーに登録', '<p>「' + esc(reminderTexts(r).title) + '」をスマホのカレンダーに登録します。時刻になるとカレンダーから通知が届きます。</p>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="downloadIcs" data-id="' + esc(r.id) + '">' + (isIOS() ? 'iPhoneのカレンダーに追加' : 'カレンダーファイル（.ics）で追加') + '</button>' +
      '<a class="btn ghost block" target="_blank" rel="noopener" href="' + esc(googleCalendarUrl(r)) + '">Googleカレンダーに追加</a></div>' +
      '<p class="muted small">Googleカレンダーを選ぶと、ペット名・予定名・メモがGoogleに送信されます。</p>' +
      '<p class="muted small">予定の日時を変更した場合は、カレンダー側の予定も手動で更新してください。</p>');
  }
  function downloadIcs(r) {
    const ics = buildIcs(r);
    if (isIOS()) {
      /* iOS Safari は text/calendar を開くと「カレンダーに追加」画面になる */
      location.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
      return;
    }
    download('pawcare-' + r.id + '.ics', ics, 'text/calendar;charset=utf-8');
  }

  /* ============================================================
   * 病院への共有（リンク・QRコード）
   * データはURLの「#」以降に入れるため、ことぽすとやGitHubのサーバーには送信されない
   * ============================================================ */
  const QR_MAX = 1800;
  /* 中身の作成・読み取り・検証は js/sharecodec.js（病院の画面と共通） */
  const POST = window.PAWCARE_POST || null;
  const SHC = window.PAWCARE_SHARE;
  const encodePayload = SHC.encode, decodePayload = SHC.decode, sanitizeShared = SHC.sanitize;
  function qrSvg(text) {
    if (!window.PawQR || text.length > QR_MAX) return '';
    const qr = new window.PawQR.QRCode(-1, window.PawQR.L);
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), q = 4, size = n + q * 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + q) + ' ' + (r + q) + 'h1v1h-1z';
    return '<svg class="qr" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="共有リンクのQRコード" shape-rendering="crispEdges"><rect width="' + size + '" height="' + size + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  function latestMemoFor(petId) {
    const list = db.memos.filter((m) => m.petId === petId);
    return list.length ? list[list.length - 1] : null;
  }
  let pendingShareMemo = null;
  function openShareSheet(petId, memoText) {
    if (!db.pets.length) return openPetForm({});
    pendingShareMemo = memoText || null;
    const pid = getPet(petId) ? petId : activePet().id;
    const latest = latestMemoFor(pid);
    const memoLabel = memoText ? '今作成した問診メモ' : latest ? '最新の問診メモ（' + fmtDateTime(latest.createdAt) + '）' : '';
    openSheet('病院に情報を見せる', '<form data-form="share">' +
      '<label>うちの子<select name="petId" data-change="sharePet">' + optionsHtml(db.pets.map((p) => ({ id: p.id, label: p.name })), pid) + '</select></label>' +
      '<label class="check share-memo"' + (memoLabel ? '' : ' hidden') + '><input type="checkbox" name="memo" checked> <span>' + esc(memoLabel) + 'を含める</span></label>' +
      '<label>記録の期間<select name="range">' + optionsHtml(D.SHARE_RANGES, '3') + '</select></label>' +
      '<label class="check"><input type="checkbox" name="cardInfo" checked> <span>もしもカードの内容（持病・アレルギー・服用中の薬）を含める</span></label>' +
      '<label class="check"><input type="checkbox" name="lifeFood" checked> <span>暮らし（室内・同居動物・最近の変化）と食べているもの</span></label>' +
      '<label class="check"><input type="checkbox" name="prevVisit" checked> <span>前回の受診（30日以内）を含める</span></label>' +
      '<label>リンクの有効期間（目安）<select name="expiry">' + optionsHtml(D.SHARE_EXPIRY, '3') + '</select></label>' +
      (POST && POST.enabled() ? '<label class="check post-link"><input type="checkbox" name="postLink" checked> <span>病院とつながる（先生からのお手紙が届きます・無料）</span></label>' : '') +
      '<div class="alert warn"><strong>共有する前にご確認ください</strong><ul><li>リンクを知っている人は誰でも内容を見られます。病院以外には送らないでください。</li><li>データはリンクの中に入っていて、ことぽすとのサーバーには保存されません。</li><li>リンク自体に情報が入っているため、LINE・メール等で送るとその送信履歴や相手の端末の閲覧履歴にも情報が残ります。</li><li>有効期限は画面表示の目安です。期限後もリンク内のデータは消えず、技術的には読み取れます。送ったリンクは取り消せません。</li></ul></div>' +
      '<div class="form-actions"><button type="submit" class="btn primary block">リンクとQRコードを作る</button></div></form>');
  }
  async function createShare(form) {
    const f = new FormData(form);
    const pet = getPet(f.get('petId'));
    if (!pet) return;
    const days = +f.get('range') || 0;
    const hours = (+f.get('expiry') || 3) * 24;
    let memo = '';
    let q = null;
    if (f.get('memo') && !form.querySelector('.share-memo').hidden) {
      const own = pendingShareMemo && pet.id === (iv && iv.a.petId);
      const lm = latestMemoFor(pet.id) || {};
      memo = (own ? pendingShareMemo : lm.text) || '';
      const a = own ? iv.a : lm.answers;
      if (a) q = { sy: a.symptoms || [], so: a.symptomOther || '', on: a.onset || '', od: a.onsetDetail || '', fr: a.frequency || '', du: a.duration || '', ap: a.appetite || '', wa: a.water || '', en: a.energy || '', br: a.breathing || '' };
    }
    const logs = days ? recentLogs(pet.id, days * 24).slice(0, 120).map((l) => [l.datetime, l.category, l.value || '', ((l.ingest ? ingestSummary(l) + (l.memo ? '／' : '') : '') + (l.memo || '')).slice(0, 200)]) : [];
    let cardText = '';
    if (f.get('cardInfo')) {
      const c = cardData(pet);
      cardText = ['持病：' + c.conditions.text, 'アレルギー：' + c.allergies.text, '薬：' + c.meds.text].join('\n');
    }
    const lf = f.get('lifeFood') ? { l: lifeText(pet), f: foodsText(pet) } : null;
    let pv = null;
    if (f.get('prevVisit')) {
      const since = toLocalInput(new Date(Date.now() - 30 * 86400000)).slice(0, 10);
      const v = db.visits.filter((x) => x.petId === pet.id && x.date >= since).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
      if (v) pv = { d: v.date, h: visitHospitalName(v), r: v.reason, s: v.vetSaid, m: (v.meds || []).map((m) => m.name + (m.days ? ' ' + m.days + '日分' : '')) };
    }
    const payload = {
      v: 1, c: nowLocal(), x: Date.now() + hours * 3600000,
      p: { n: pet.name, s: pet.species, b: pet.breed, bd: pet.birthday, sx: pet.sex, w: pet.weight, m: cardText },
      memo: memo, q: q, pv: pv, lf: lf, d: days, l: logs
    };
    /* 病院とつながる（v2.3）：このペットのポストの合鍵を入れる。研究への協力に同意している人だけ印を付ける */
    if (POST && POST.enabled() && f.get('postLink')) {
      if (!pet.postKey && !commit(() => { pet.postKey = POST.newKey(); pet.postSeq = 0; })) return;
      payload.kh = await POST.keyHash(pet.postKey); /* 病院に渡すのはハッシュだけ。合鍵を知るのはこの端末だけ */
      if (researchAgreed()) payload.rs = true;
    }
    const data = await encodePayload(payload);
    const url = location.origin + location.pathname + '#/view/' + data;
    const qr = qrSvg(url);
    setTimeout(() => questDone(5), 0);
    $sheetTitle.textContent = '共有リンクができました';
    $sheetBody.innerHTML = '<div class="share-result">' +
      (qr ? '<div class="qr-wrap">' + qr + '<p class="muted small">病院の受付でこのQRコードを読み取ってもらえます。</p></div>' : '<p class="alert warn">記録が多いためQRコードは作れません。下のボタンからリンクを送ってください（記録の期間を短くするとQRコードを作れます）。</p>') +
      '<label>共有リンク<input class="share-url" readonly value="' + esc(url) + '"></label>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="copyShareUrl">リンクをコピー</button>' +
      (navigator.share ? '<button type="button" class="btn ghost block" data-action="shareShareUrl">LINE・メールで送る</button>' : '') +
      '<a class="btn ghost block" href="' + esc(url) + '" target="_blank" rel="noopener">病院側の表示を確認する</a></div>' +
      '<p class="muted small">有効期限の目安：' + esc(fmtDateTime(toLocalInput(new Date(payload.x)))) + 'まで</p></div>';
  }

  let sharedCache = { key: null, data: null, error: null };
  function renderSharedView() {
    const key = location.hash.replace(/^#\/view\//, '');
    if (sharedCache.key !== key) {
      sharedCache = { key: key, data: null, error: null };
      decodePayload(key).then((d) => { sharedCache.data = sanitizeShared(d); if (!sharedCache.data) throw new Error('format'); }).catch((e) => { sharedCache.error = e; }).then(() => { if (currentView === 'view') render(); });
      return '<div class="loading skeleton" aria-busy="true"><span class="sr-only">読み込み中…</span><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><b></b><b></b><b class="short"></b></div></div>';
    }
    if (sharedCache.error) {
      return '<section class="card"><h1>共有された情報を表示できません</h1><p>' + (sharedCache.error.message === 'unsupported' ? 'このブラウザは古いため表示できません。最新のChromeまたはSafariで開いてください。' : 'リンクが途中で切れている可能性があります。送ってくれた方に、もう一度リンクを送ってもらってください。') + '</p></section>';
    }
    const s = sharedCache.data;
    if (!s) return '<div class="loading skeleton" aria-busy="true"><span class="sr-only">読み込み中…</span><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><b></b><b></b><b class="short"></b></div></div>';
    if (Date.now() > s.x) {
      return '<section class="card"><h1>このリンクは有効期限が切れています</h1><p class="muted">飼い主様に、ことぽすとから新しい共有リンクを作成してもらってください。</p></section>';
    }
    const p = s.p || {};
    const pet = { name: p.n, species: p.s, breed: p.b, birthday: p.bd, sex: p.sx, weight: p.w, memo: p.m };
    let html = '<section class="card shared-head"><p class="tag">受診用サマリー</p><h1>' + esc(pet.name) + '</h1>' +
      '<p class="muted small">作成：' + esc(fmtDateTime(s.c)) + '／表示期限：' + esc(fmtDateTime(toLocalInput(new Date(s.x)))) + '</p>' +
      '<p class="disclaimer">飼い主が入力した情報です。診断ではなく、内容の正しさも確認していません。</p></section>';
    html += keyPointsHtml(s, pet);
    html += '<section class="card"><h2>ペット情報</h2><dl class="pet-dl">' +
      '<dt>種類</dt><dd>' + esc(speciesOf(pet.species).label + (pet.breed ? '・' + pet.breed : '')) + '</dd>' +
      '<dt>年齢</dt><dd>' + (pet.birthday ? esc(ageText(pet.birthday)) + '（' + esc(pet.birthday.replace(/-/g, '/')) + '生）' : '未登録') + '</dd>' +
      '<dt>性別</dt><dd>' + esc(sexLabel(pet.sex) || '未登録') + '</dd>' +
      '<dt>体重</dt><dd>' + (pet.weight ? esc(pet.weight) + ' kg' : '未登録') + '</dd>' +
      (pet.memo ? '<dt>メモ</dt><dd class="pre">' + esc(pet.memo) + '</dd>' : '') + '</dl></section>';
    if (s.memo) html += '<section class="card"><h2>問診メモ</h2><pre class="memo">' + esc(s.memo) + '</pre></section>';
    if (s.d) {
      const logs = (s.l || []).map((a, i) => ({ id: 's' + i, petId: '', datetime: a[0], category: a[1], value: a[2], memo: a[3] }));
      html += '<section class="card"><h2>記録（直近' + (s.d === 1 ? '24時間' : s.d + '日間') + '）</h2>' + sharedLogsHtml(logs) + '</section>';
    }
    html += '<div class="form-actions no-print"><button type="button" class="btn ghost block" data-action="printView">印刷する</button></div>';
    return html;
  }
  /* 受診用サマリーの1画面目：獣医師が30秒で読める要点 */
  function keyPointsHtml(s, pet) {
    const rows = [];
    const sp = speciesOf(pet.species);
    rows.push(['動物', [sp.label + (pet.breed ? '（' + pet.breed + '）' : ''), pet.birthday ? ageText(pet.birthday) : '', sexLabel(pet.sex), pet.weight ? pet.weight + 'kg' : ''].filter(Boolean).join('・')]);
    const q = s.q;
    if (q) {
      const sy = q.sy.join('、') + (q.so ? (q.sy.length ? '／' : '') + q.so : '');
      if (sy) rows.push(['主な症状', sy]);
      if (q.on) rows.push(['いつから', q.on + (q.od ? '（' + q.od + '）' : '')]);
      if (q.fr) rows.push(['回数', q.fr + (q.du ? '（' + q.du + '）' : '')]);
      if (q.ap || q.wa) rows.push(['食欲・飲水', (q.ap || '未回答') + '／' + (q.wa || '未回答')]);
      if (q.en || q.br) rows.push(['元気・呼吸', (q.en || '未回答') + '／' + (q.br || '未回答')]);
    }
    if (s.d && s.l.length) {
      const since = toLocalInput(new Date(Date.now() - 24 * 3600 * 1000));
      const cw = countsWithLast(s.l.filter((a) => a[0] >= since).map((a) => ({ datetime: a[0], category: a[1] })));
      const keys = ['ingest', 'vomit', 'regurgitate', 'stool', 'urine', 'food', 'water'].filter((k) => cw[k]);
      const firstAbn = s.l.filter((a) => ['vomit', 'regurgitate', 'ingest'].indexOf(a[1]) >= 0 || (a[1] === 'stool' && /下痢|軟便|血/.test(a[3]))).sort((x, y) => (x[0] < y[0] ? -1 : 1))[0];
      if (firstAbn) rows.push(['最初の症状', fmtShort(firstAbn[0]) + ' ' + categoryOf(firstAbn[1]).label + '（共有した期間内）']);
      if (keys.length) rows.push(['24時間の記録', keys.map((k) => categoryOf(k).label + ' ' + cw[k].n + '回（最後 ' + fmtShort(cw[k].last) + '）').join('・')]);
      const ws = s.l.filter((a) => a[1] === 'weight' && a[2]).sort((x, y) => (x[0] < y[0] ? -1 : 1));
      if (ws.length >= 2) rows.push(['体重の変化', ws[0][2] + 'kg（' + fmtShort(ws[0][0]).split(' ')[0] + '）→ ' + ws[ws.length - 1][2] + 'kg（' + fmtShort(ws[ws.length - 1][0]).split(' ')[0] + '）']);
    }
    if (pet.memo) rows.push(['持病・アレルギー・薬', pet.memo]);
    if (s.lf && s.lf.f) rows.push(['食べているもの', s.lf.f]);
    if (s.lf && s.lf.l) rows.push(['暮らし', s.lf.l]);
    if (s.pv && s.pv.d) rows.push(['前回の受診', fmtShort(s.pv.d + 'T00:00').split(' ')[0] + ' ' + s.pv.h + (s.pv.r ? '／理由：' + s.pv.r : '') + (s.pv.s ? '／先生に言われたこと：' + s.pv.s : '') + (s.pv.m.length ? '／処方：' + s.pv.m.join('、') : '') + '（飼い主の記録）']);
    return '<section class="card key-points"><h2>要点</h2><dl class="kp-dl">' + rows.map((r) => '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>').join('') + '</dl>' +
      (q ? '' : '<p class="muted small">問診メモが含まれていないため、症状の要点は表示していません。</p>') + '</section>';
  }

  /* リンクの中身は第三者が改ざんできるため、型と値を検証してから使う */
  /* 獣医師が一目で分かるよう、日ごとに「嘔吐 2回・ごはん 3回」の形で要約する */
  function dailySummaryHtml(logs) {
    const days = {};
    logs.forEach((l) => {
      const d = l.datetime.slice(0, 10);
      const day = days[d] || (days[d] = {});
      const e = day[l.category] || (day[l.category] = { n: 0, w: '', t: [] });
      e.n += 1;
      if (l.value) e.w = l.value;
      if (l.category === 'bodytemp' && l.value) e.t.push(String(l.datetime).slice(11, 16) + ' ' + l.value + '℃');
    });
    const order = ['ingest', 'vomit', 'regurgitate', 'stool', 'urine', 'food', 'water', 'medicine', 'bodytemp', 'weight', 'walk', 'other'];
    return '<ul class="day-summary">' + Object.keys(days).sort().reverse().map((d) => {
      const parts = order.filter((c) => days[d][c]).map((c) => {
        const e = days[d][c];
        const cat = categoryOf(c);
        return '<span class="ds-item' + (['ingest', 'vomit'].indexOf(c) >= 0 ? ' ds-alert' : '') + '">' + catIcon(c) + ' ' + esc(cat.label) + ' ' + (c === 'weight' && e.w ? esc(e.w) + 'kg' : c === 'bodytemp' && e.t.length ? esc(e.t.slice(0, 4).join('・')) : e.n + '回') + '</span>';
      });
      return '<li><strong>' + esc(fmtDateHeading(d)) + '</strong><div>' + parts.join('') + '</div></li>';
    }).join('') + '</ul>';
  }
  function sharedLogsHtml(logs) {
    if (!logs.length) return '<p class="empty">この期間の記録はありません。</p>';
    return dailySummaryHtml(logs) + '<details class="ds-details"><summary>すべての記録（時刻・メモ）を見る</summary>' + sharedTableHtml(logs) + '</details>';
  }
  function sharedTableHtml(logs) {
    let html = '<table class="shared-table"><thead><tr><th>日時</th><th>内容</th><th>メモ</th></tr></thead><tbody>';
    logsSorted(logs).forEach((l) => {
      const c = categoryOf(l.category);
      html += '<tr><td>' + esc(fmtShort(l.datetime)) + '</td><td>' + catIcon(c.id) + ' ' + esc(c.label) + (l.value ? ' ' + esc(valueText(c.id, l.value, true)) : '') + '</td><td>' + esc(l.memo) + '</td></tr>';
    });
    return html + '</tbody></table>';
  }

  /* ============================================================
   * ごはんチェック（栄養の目安。AIなし・無料版）
   * 一般的な基準での計算だけを行い、診断・治療・療法食の指示はしない
   * ============================================================ */
  const NU = D.NUTRITION;
  function monthsOld(pet) {
    const b = parseLocal(pet.birthday);
    if (!b) return null;
    const n = new Date();
    return (n.getFullYear() - b.getFullYear()) * 12 + (n.getMonth() - b.getMonth()) - (n.getDate() < b.getDate() ? 1 : 0);
  }
  function foodTypeLabel(id) { const t = NU.foodTypes.find((x) => x.id === id); return t ? t.label : ''; }
  function foodKcal(f) { return f.kcal && f.grams ? (+f.kcal) * (+f.grams) / 100 : 0; }
  function round(n, d) { const m = Math.pow(10, d || 0); return Math.round(n * m) / m; }

  function nutritionAnalysis(pet) {
    const nu = pet.nutri || {};
    if (pet.species !== 'dog' && pet.species !== 'cat') return { stop: '今のところ、ごはんチェックは犬・猫のみに対応しています。' };
    if (nu.restricted) return { stop: '療法食を食べている子や、持病で食事の指示を受けている子は、このチェックの対象外です。かかりつけの先生の指示に従ってください。' };
    if (nu.pregnant) return { stop: '妊娠中・授乳中は必要な栄養とカロリーが大きく変わるため、このチェックの対象外です。かかりつけの先生に相談してください。' };
    const foods = db.foods.filter((f) => f.petId === pet.id);
    const months = monthsOld(pet);
    const growth = months !== null && months < 12;
    const res = { foods: foods, growth: growth, findings: [], suggestions: [], need: null, total: 0 };
    if (!foods.length) return res;
    const sum = (types) => foods.filter((f) => types.indexOf(f.type) >= 0).reduce((a, f) => a + foodKcal(f), 0);
    res.total = sum(['complete', 'general', 'treat', 'homemade']);
    const complete = sum(['complete']);
    const extras = sum(['treat', 'homemade']);
    const homemade = sum(['homemade']);
    const missingKcal = foods.filter((f) => !f.kcal || !f.grams);
    if (missingKcal.length) res.findings.push({ level: 'info', text: 'カロリーか量が未入力の食品があります（' + missingKcal.map((f) => f.name).join('、') + '）。合計にはふくまれていません。' });

    if (pet.weight && !growth) {
      const rer = 70 * Math.pow(+pet.weight, 0.75);
      const intact = pet.sex === 'male' || pet.sex === 'female';
      const factor = NU.factor[pet.species][intact ? 'intact' : 'neutered'];
      res.need = Math.round(rer * factor);
      if (res.total) {
        const r = res.total / res.need;
        if (r < 0.8) res.findings.push({ level: 'warn', text: '1日の合計 約' + Math.round(res.total) + 'kcal は、目安（約' + res.need + 'kcal）より少なめです。体重が減っていないか記録で確認し、気になるときは先生に相談してください。' });
        else if (r > 1.2) res.findings.push({ level: 'warn', text: '1日の合計 約' + Math.round(res.total) + 'kcal は、目安（約' + res.need + 'kcal）より多めです。体重が増えていないか記録で確認し、量を変えるときは先生に相談してください。' });
        else res.findings.push({ level: 'ok', text: '1日の合計 約' + Math.round(res.total) + 'kcal で、目安（約' + res.need + 'kcal）の範囲です。' });
      }
    } else if (growth) {
      res.findings.push({ level: 'info', text: '1歳未満の成長期は必要なカロリーが大きく変わるため、量の目安は表示しません。フードの給与量表と先生の指示を目安にしてください。' });
    } else {
      res.findings.push({ level: 'info', text: 'うちの子の情報に体重を登録すると、1日の目安カロリーを計算できます。' });
    }

    if (!foods.some((f) => f.type === 'complete')) {
      res.findings.push({ level: 'warn', text: '「総合栄養食」が入っていません。一般食・おやつ・手作りだけでは、栄養が偏るおそれがあります。' });
      res.suggestions.push('主食に、年齢に合った「総合栄養食」（パッケージにそう書かれたフード）を使う');
    } else if (res.total && complete / res.total < 0.9) {
      res.findings.push({ level: 'info', text: '総合栄養食以外が1日のカロリーの約' + Math.round((1 - complete / res.total) * 100) + '%をしめています。' });
    }
    if (res.total && extras / res.total > NU.treatLimit) {
      res.findings.push({ level: 'warn', text: 'おやつ・人の食べ物が1日のカロリーの約' + Math.round(extras / res.total * 100) + '%です。一般的な目安は10%までです。' });
    }
    if (res.total && homemade / res.total >= 0.5) {
      res.findings.push({ level: 'warn', text: '手作り・人の食べ物が中心の食事は、カルシウムなどのミネラルやビタミンが不足しやすいとされます' + (pet.species === 'cat' ? '（猫は必須のタウリンも不足しやすい）' : '') + '。サプリメントで補う前に、先生にレシピを見てもらってください。' });
    }

    const prof = NU.aafco[pet.species][growth ? 'growth' : 'adult'];
    let proteinLow = false;
    foods.filter((f) => f.type === 'complete' && f.moisture !== '' && f.moisture != null && +f.moisture < 100).forEach((f) => {
      const dm = 100 - (+f.moisture);
      [['protein', '粗たんぱく質'], ['fat', '粗脂肪']].forEach(([k, label]) => {
        if (f[k] === '' || f[k] == null) return;
        const v = round(+f[k] / dm * 100, 1);
        if (v < prof[k]) {
          if (k === 'protein') proteinLow = true;
          res.findings.push({ level: 'warn', text: f.name + 'の' + label + '（水分を除いた量 ' + v + '%）が、AAFCOの' + (growth ? '成長期' : '成犬・成猫') + '向けの最低値（' + prof[k] + '%）を下回って見えます。表示の読み取り違いがないか確認し、主食として合っているか先生に相談してください。' });
        } else {
          res.findings.push({ level: 'ok', text: f.name + 'の' + label + 'は、水分を除いて ' + v + '%（AAFCOの最低値 ' + prof[k] + '% 以上）です。' });
        }
      });
    });
    const allergyChicken = /鶏/.test(pet.memo || '') && /アレルギー/.test(pet.memo || '');
    if (proteinLow) {
      res.suggestions.push(allergyChicken
        ? 'たんぱく質を足す食品は、補足メモに鶏肉アレルギーの記載があるため、先生にたんぱく源を相談する'
        : '味付けをしない、加熱した鶏むね肉やささみ（皮と骨を除く）' + (pet.species === 'cat' ? '、骨を除いた加熱した白身魚' : '') + 'を少量トッピングする（おやつと合わせて1日のカロリーの10%以内）');
    }
    if (/アレルギー/.test(pet.memo || '')) res.findings.push({ level: 'info', text: '補足メモにアレルギーの記載があります。新しい食材を足す前に、先生に確認してください。' });
    return res;
  }

  function renderNutrition() {
    let html = '<h1 class="page-title">' + ic('bowl', 'h-ic') + ' ごはんチェック</h1>';
    const pet = activePet();
    if (!pet) return html + '<section class="card"><p>うちの子を登録すると使えます。</p><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    html += petChips(pet.id, 'selectPet');
    html += '<p class="notice-small">一般的な基準でのめやすです。診断ではありません。</p>';
    const nu = pet.nutri || {};
    html += '<section class="card"><h2>' + esc(pet.name) + 'について</h2>' +
      '<label class="check"><input type="checkbox" data-nutri="restricted"' + (nu.restricted ? ' checked' : '') + '> 療法食を食べている、または持病で食事の指示を受けている</label>' +
      '<label class="check"><input type="checkbox" data-nutri="pregnant"' + (nu.pregnant ? ' checked' : '') + '> 妊娠中・授乳中</label></section>';
    const a = nutritionAnalysis(pet);
    if (a.stop) return html + '<div class="alert warn">' + esc(a.stop) + '</div>' + toxicCheckHtml(pet);

    html += upsellHtml('pro');
    html += '<section class="card"><div class="row-between"><h2>あげているもの（1日分）</h2><button type="button" class="btn primary small" data-action="newFood">＋ 追加</button></div>';
    html += a.foods.length ? '<ul class="log-list">' + a.foods.map((f) =>
      '<li><button type="button" class="log-item" data-action="editFood" data-id="' + esc(f.id) + '"><span class="log-main"><span class="log-cat">' + esc(f.name) + '</span><span class="log-memo">' + esc(foodTypeLabel(f.type)) + '・' + (f.grams ? esc(f.grams) + 'g' : '量未入力') + (foodKcal(f) ? '・約' + Math.round(foodKcal(f)) + 'kcal' : '') + '</span></span><span class="chev" aria-hidden="true">›</span></button></li>').join('') + '</ul>'
      : '<p class="empty">まだ登録されていません。主食のフード、トッピング、おやつを1日分ずつ登録してください。</p>';
    html += '</section>';

    if (a.foods.length) {
      html += '<section class="card"><h2>チェック結果</h2>' + (a.need ? '<p class="nu-need">1日の目安：<strong>約' + a.need + 'kcal</strong><small>体重' + esc(pet.weight) + 'kgからの計算。個体差があります</small></p>' : '') +
        '<ul class="nu-findings">' + a.findings.map((x) => '<li class="nu-' + x.level + '"><span aria-hidden="true">' + (x.level === 'ok' ? ic('check') : x.level === 'warn' ? ic('emergency') : ic('help')) + '</span><span>' + esc(x.text) + '</span></li>').join('') + '</ul>';
      if (a.suggestions.length) {
        html += '<p class="sub">補える食品のタイプ</p><ul class="nu-sugg">' + a.suggestions.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
          '<p class="muted small">新しい食品は少量から始め、体調の変化があればやめて先生に相談してください。</p>';
      }
      html += '<p class="disclaimer">計算の根拠：1日の目安は「70×体重(kg)の0.75乗」に一般的な係数（犬1.6〜1.8・猫1.2〜1.4）をかけた値。成分はAAFCOの栄養基準（水分を除いた量での最低値）、おやつは1日のカロリーの10%までという一般的な目安です。表示の成分値は最低保証値のため、実際の量とは異なります。</p></section>';
    }
    return html + toxicCheckHtml(pet);
  }

  function toxicCheckHtml(pet) {
    return '<section class="card"><h2>' + ic('emergency') + ' 人の食べ物チェック</h2><p class="muted small">食べてしまった・あげようとしているものを入力すると、特に危険とされる食材に当てはまるかを確認します。</p>' +
      '<div class="toxic-row"><input id="toxicInput" maxlength="100" placeholder="例：ぶどう、玉ねぎ入りハンバーグ"><button type="button" class="btn primary small" data-action="toxicCheck">確認</button></div><div id="toxicResult"></div></section>';
  }
  function toxicCheck() {
    const pet = activePet();
    const input = document.getElementById('toxicInput');
    const out = document.getElementById('toxicResult');
    if (!input || !out) return;
    const text = input.value.trim();
    if (!text) { out.innerHTML = ''; return; }
    const sp = pet ? pet.species : 'dog';
    const hits = NU.toxic.filter((t) => (t.both || t[sp]) && t.k.some((k) => text.indexOf(k) >= 0));
    if (hits.length) {
      const h = db.settings.hospital, nt = db.settings.night;
      out.innerHTML = '<div class="alert danger"><strong>' + esc(hits.map((x) => x.name).join('、')) + 'は、' + (sp === 'cat' ? '猫' : '犬') + 'にとって特に危険とされる食材です。</strong><p>食べた・飲み込んだ可能性がある場合は、様子を見ずに今すぐ動物病院へ電話してください。何を・どれくらい・いつ食べたかを伝えられるようにしておきましょう。</p><div class="btn-row">' +
        (h.phone ? '<a class="btn danger small" href="tel:' + esc(h.phone.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(h.name || 'かかりつけ') + '</a>' : '') +
        (nt.phone ? '<a class="btn danger-ghost small" href="tel:' + esc(nt.phone.replace(/[^\d+]/g, '')) + '">' + ic('moon') + ' ' + esc(nt.name || '夜間・救急') + '</a>' : '') +
        '<button type="button" class="btn danger-ghost small" data-nav="emergency">緊急時の案内</button></div>' +
        '<button type="button" class="btn danger block" data-action="recordIngest">食べてしまった → 誤食として記録して電話する</button></div>';
    } else {
      out.innerHTML = '<div class="alert warn">登録されている「特に危険な食材」には当てはまりませんでした。ただし、<strong>安全だという意味ではありません</strong>。味付け・量・体質によって体調を崩すことがあります。食べたあとに様子がおかしいときや不安なときは、動物病院に相談してください。</div>';
    }
  }

  function foodFormHtml(f) {
    return '<form data-form="food" novalidate><input type="hidden" name="id" value="' + esc(f.id || '') + '">' +
      '<label>名前<input name="name" maxlength="40" required value="' + esc(f.name || '') + '" placeholder="例：いつものドライフード"></label>' +
      '<label>種類<select name="type">' + optionsHtml(NU.foodTypes, f.type || 'complete') + '</select></label>' +
      '<label>1日にあげる量（g）<input name="grams" type="number" inputmode="decimal" step="0.1" min="0" max="5000" value="' + esc(f.grams || '') + '"></label>' +
      '<label>カロリー（100gあたり kcal）<input name="kcal" type="number" inputmode="decimal" step="0.1" min="0" max="1000" value="' + esc(f.kcal || '') + '" placeholder="パッケージの「代謝エネルギー」"></label>' +
      '<p class="sub">成分表示（パッケージの「保証成分」）</p><div class="two-col">' +
      '<label>粗たんぱく質（%）<input name="protein" type="number" inputmode="decimal" step="0.1" min="0" max="100" value="' + esc(f.protein == null ? '' : f.protein) + '"></label>' +
      '<label>粗脂肪（%）<input name="fat" type="number" inputmode="decimal" step="0.1" min="0" max="100" value="' + esc(f.fat == null ? '' : f.fat) + '"></label>' +
      '<label>水分（%）<input name="moisture" type="number" inputmode="decimal" step="0.1" min="0" max="99" value="' + esc(f.moisture == null ? '' : f.moisture) + '"></label></div>' +
      '<p class="muted small">「1kgあたり」の表示は10で割ると100gあたりになります。成分が分からない食品は空欄でかまいません。</p>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">' + (f.id ? '保存する' : '追加する') + '</button>' +
      (f.id ? '<button type="button" class="btn danger-ghost block" data-action="deleteFood" data-id="' + esc(f.id) + '">削除</button>' : '') + '</div></form>';
  }
  function saveFoodForm(form) {
    const fd = new FormData(form);
    const err = form.querySelector('.form-error');
    const pet = activePet();
    const name = String(fd.get('name') || '').trim();
    if (!pet) return;
    if (!name) return showFormError(err, '名前を入力してください。');
    const num = (k, max) => { const v = String(fd.get(k) || '').trim(); if (!v) return ''; const n = parseFloat(v); return n >= 0 && n <= max ? String(round(n, 1)) : null; };
    const data = { name: name, type: fd.get('type') || 'complete', grams: num('grams', 5000), kcal: num('kcal', 1000), protein: num('protein', 100), fat: num('fat', 100), moisture: num('moisture', 99) };
    if (Object.values(data).some((v) => v === null)) return showFormError(err, '数値の範囲を確認してください。');
    const id = fd.get('id');
    if (commit(() => {
      if (id) { const f = db.foods.find((x) => x.id === id); if (f) Object.assign(f, data); }
      else db.foods.push(Object.assign({ id: uid(), petId: pet.id }, data));
    })) { closeSheet(); toast('保存しました'); rerender(); }
  }

  /* ============================================================
   * v1.5 共通：時間の表記と、記録の回数・最後の時刻
   * ============================================================ */
  function agoText(dt) {
    const d = parseLocal(dt);
    if (!d) return '';
    const min = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
    if (min < 60) return min + '分前';
    if (min < 1440) return Math.floor(min / 60) + '時間前';
    return Math.floor(min / 1440) + '日前';
  }
  function lastLog(petId, cat) {
    return logsSorted(db.logs.filter((l) => l.petId === petId && l.category === cat))[0] || null;
  }
  function quickStatText(petId, cat) {
    const last = lastLog(petId, cat);
    if (cat === 'weight') return last && last.value ? last.value + 'kg・' + agoText(last.datetime) : '—';
    const weekAgo = toLocalInput(new Date(Date.now() - 7 * 86400000));
    if (!last || last.datetime < weekAgo) return '—';
    const today = db.logs.filter((l) => l.petId === petId && l.category === cat && l.datetime.slice(0, 10) === todayStr()).length;
    return today + '回・' + agoText(last.datetime);
  }
  function updateQuickStats() {
    if (currentView !== 'home') return;
    const pet = activePet();
    if (!pet) return;
    document.querySelectorAll('.quick-btn[data-cat] .qs').forEach((el) => { el.textContent = quickStatText(pet.id, el.parentNode.dataset.cat); });
  }
  setInterval(updateQuickStats, 60000);

  /* 電話メモ・要点に使う「24時間の回数と最後の時刻」 */
  const KEY_CATS = ['ingest', 'vomit', 'regurgitate', 'stool', 'urine', 'food', 'water', 'medicine'];
  function countsWithLast(logs) {
    const out = {};
    logs.forEach((l) => {
      const e = out[l.category] || (out[l.category] = { n: 0, last: '' });
      e.n += 1;
      if (l.datetime > e.last) e.last = l.datetime;
    });
    return out;
  }

  /* ============================================================
   * #1 もしもカード（ペット版の緊急時カード）
   * ============================================================ */
  function activeMeds(pet) {
    const today = todayStr();
    const own = (pet.meds || []).filter((m) => !m.to || m.to >= today).map((m) => ({ name: m.name, how: m.how, src: '' }));
    const fromVisits = [];
    db.visits.filter((v) => v.petId === pet.id).forEach((v) => (v.meds || []).forEach((m) => {
      if (!m.days) return;
      const end = parseLocal(v.date); if (!end) return;
      end.setDate(end.getDate() + (+m.days) - 1);
      if (toLocalInput(end).slice(0, 10) >= today) fromVisits.push({ name: m.name, how: m.how, src: '受診記録から' });
    }));
    return own.concat(fromVisits);
  }
  const LIFE_HOUSING = [{ id: 'indoor', label: '室内のみ' }, { id: 'mostly_indoor', label: '主に室内（散歩・外出あり）' }, { id: 'outdoor', label: '屋外・庭が中心' }, { id: 'both', label: '室内と屋外を自由に行き来' }];
  function lifeText(pet) {
    const l = pet.life || {};
    const h = LIFE_HOUSING.find((x) => x.id === l.housing);
    return [h ? h.label : '', l.cohabit ? '同居：' + l.cohabit : '', l.recentChanges ? '最近の変化：' + l.recentChanges : ''].filter(Boolean).join('／');
  }
  function foodsText(pet) {
    return db.foods.filter((f) => f.petId === pet.id).map((f) => f.name + '（' + (NU.foodTypes.find((x) => x.id === f.type) || { label: '' }).label.replace(/（.*）/, '') + (f.grams ? '・' + f.grams + 'g/日' : '') + '）').join('、');
  }
  function cardField(value, none) {
    if (none) return { state: 'none', text: 'なし' };
    if (value && String(value).trim()) return { state: 'set', text: String(value).trim() };
    return { state: 'empty', text: '未入力' };
  }
  function cardData(pet) {
    const sp = speciesOf(pet.species);
    const lastW = lastLog(pet.id, 'weight');
    const meds = activeMeds(pet);
    const s = db.settings;
    return {
      name: pet.name,
      rows: [
        ['種類', sp.label + (pet.breed ? '・' + pet.breed : '')],
        ['年齢', pet.birthday ? ageText(pet.birthday) + '（' + pet.birthday.replace(/-/g, '/') + '生）' : ''],
        ['性別', sexLabel(pet.sex)],
        ['体重', pet.weight ? pet.weight + 'kg' + (lastW && lastW.value === pet.weight ? '（' + fmtShort(lastW.datetime).split(' ')[0] + '）' : '') : '']
      ],
      conditions: cardField(pet.conditions, pet.conditionsNone),
      allergies: cardField(pet.allergies, pet.allergiesNone),
      meds: pet.medsNone && !meds.length ? { state: 'none', text: 'なし' } : meds.length ? { state: 'set', text: meds.map((m) => m.name + (m.how ? '（' + m.how + '）' : '') + (m.src ? '［' + m.src + '］' : '')).join('／') } : { state: 'empty', text: '未入力' },
      life: lifeText(pet),
      microchip: pet.microchip || '',
      insurance: [pet.insurer, pet.policyNo].filter(Boolean).join(' ／ '),
      contacts: [
        ['かかりつけ', s.hospital.name, s.hospital.phone],
        ['夜間・救急', s.night.name, s.night.phone],
        ['飼い主', s.owner.name, s.owner.phone],
        ['予備の連絡先', s.backupContact.name + (s.backupContact.relation ? '（' + s.backupContact.relation + '）' : ''), s.backupContact.phone]
      ].filter((c) => c[1] || c[2])
    };
  }
  function cardHtml(c, opts) {
    const telLink = (p) => (p ? '<a class="card-tel" href="tel:' + esc(p.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(p) + '</a>' : '');
    const field = (label, f) => '<dt>' + esc(label) + '</dt><dd class="cf-' + f.state + '">' + esc(f.text) + '</dd>';
    return '<section class="card moshimo"><div class="moshimo-head"><span>' + ic('card') + ' もしもカード</span><strong>' + esc(c.name) + '</strong></div><dl class="kp-dl">' +
      c.rows.filter((r) => r[1]).map((r) => '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>').join('') +
      field('持病・手術', c.conditions) + field('アレルギー', c.allergies) + field('服用中の薬', c.meds) +
      (c.life ? '<dt>暮らし</dt><dd>' + esc(c.life) + '</dd>' : '') +
      (c.microchip ? '<dt>マイクロチップ</dt><dd>' + esc(c.microchip) + '</dd>' : '') +
      (c.insurance ? '<dt>保険</dt><dd>' + esc(c.insurance) + '</dd>' : '') +
      c.contacts.map((x) => '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1] || '') + ' ' + telLink(x[2]) + '</dd>').join('') +
      '</dl><p class="disclaimer">飼い主が入力した情報です。獣医師の確認を受けたものではありません。' + (opts && opts.created ? '（作成 ' + esc(fmtDateTime(opts.created)) + '）' : '') + '</p></section>';
  }
  function renderCard() {
    const pet = activePet();
    let html = '<h1 class="page-title">' + ic('card', 'h-ic') + ' もしもカード</h1>';
    if (!pet) return html + '<section class="card"><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    html += petChips(pet.id, 'selectPet');
    if (pet.memo && !pet.conditions && !pet.allergies && !pet.conditionsNone && !pet.allergiesNone) {
      html += '<div class="alert warn">補足メモに「' + esc(pet.memo) + '」とあります。持病や薬の情報なら、「編集」で専用の欄に移してください。</div>';
    }
    html += cardHtml(cardData(pet), { created: nowLocal() });
    /* ADR-054：主のボタンは「画像として保存」（電波がなくても見せられる）。副は「編集」。ほかは「そのほか」のシートへ */
    html += '<div class="form-actions no-print card-actions"><button type="button" class="btn primary block" data-action="cardImage">画像として保存</button>' +
      '<div class="two-btn"><button type="button" class="btn ghost block" data-action="editCard">編集</button>' +
      '<button type="button" class="btn ghost block" data-action="cardMore" aria-haspopup="dialog">' + ic('grid') + ' そのほか</button></div>' +
      '<details class="pv-more card-tip"><summary>電波がないときに見せるには</summary><div class="pv-body"><p>「画像として保存」で保存して、写真アプリの「お気に入り」に入れておきます。</p></div></details>' +
      '<button type="button" class="link block-link" data-nav="book">' + ic('book') + ' 健康手帳（これまでの記録を1冊に）</button></div>';
    return html;
  }
  function cardFormHtml(pet) {
    const s = db.settings;
    const meds = (pet.meds || []);
    const medRow = (m, i) => '<div class="med-row"><input name="med_name_' + i + '" maxlength="60" placeholder="薬の名前" value="' + esc(m.name || '') + '"><input name="med_how_' + i + '" maxlength="100" placeholder="先生に言われた飲ませ方" value="' + esc(m.how || '') + '"><div class="two-col"><label class="small">開始<input type="date" name="med_from_' + i + '" value="' + esc(m.from || '') + '"></label><label class="small">終了（空欄＝続く）<input type="date" name="med_to_' + i + '" value="' + esc(m.to || '') + '"></label></div></div>';
    return '<form data-form="card" novalidate>' +
      '<label>持病・これまでの大きな病気・手術<textarea name="conditions" rows="2" maxlength="300">' + esc(pet.conditions || '') + '</textarea></label>' +
      '<label class="check"><input type="checkbox" name="conditionsNone"' + (pet.conditionsNone ? ' checked' : '') + '> なし</label>' +
      '<label>アレルギー<textarea name="allergies" rows="2" maxlength="200">' + esc(pet.allergies || '') + '</textarea></label>' +
      '<label class="check"><input type="checkbox" name="allergiesNone"' + (pet.allergiesNone ? ' checked' : '') + '> なし</label>' +
      '<p class="sub">服用中の薬</p><div class="med-rows">' + (meds.length ? meds : [{}]).map(medRow).join('') + '</div>' +
      '<button type="button" class="btn ghost small" data-action="addMedRow">＋ 薬を追加</button>' +
      '<label class="check"><input type="checkbox" name="medsNone"' + (pet.medsNone ? ' checked' : '') + '> なし</label>' +
      '<p class="sub">暮らし（病院に伝えると役立つこと）</p>' +
      '<label>住んでいるところ<select name="housing">' + optionsHtml(LIFE_HOUSING, (pet.life || {}).housing || '', '選択') + '</select></label>' +
      '<label>一緒に暮らす動物<input name="cohabit" maxlength="100" value="' + esc((pet.life || {}).cohabit || '') + '" placeholder="例：猫1匹、なし"></label>' +
      '<label>最近の変化<input name="recentChanges" maxlength="200" value="' + esc((pet.life || {}).recentChanges || '') + '" placeholder="例：先週フードを変えた、引っ越し、来客が多い"></label>' +
      '<label>マイクロチップ番号（15桁）<input name="microchip" inputmode="numeric" maxlength="15" value="' + esc(pet.microchip || '') + '"></label>' +
      '<div class="two-col"><label>保険会社<input name="insurer" maxlength="60" value="' + esc(pet.insurer || '') + '"></label><label>証券番号<input name="policyNo" maxlength="40" value="' + esc(pet.policyNo || '') + '"></label></div>' +
      '<p class="sub">連絡先（すべての子に共通）</p>' +
      '<div class="two-col"><label>飼い主の名前<input name="ownerName" maxlength="40" value="' + esc(s.owner.name) + '"></label><label>飼い主の電話<input name="ownerPhone" type="tel" maxlength="20" value="' + esc(s.owner.phone) + '"></label></div>' +
      '<div class="two-col"><label>予備の連絡先（名前）<input name="bkName" maxlength="40" value="' + esc(s.backupContact.name) + '"></label><label>続柄など<input name="bkRelation" maxlength="20" value="' + esc(s.backupContact.relation) + '"></label></div>' +
      '<label>予備の連絡先（電話）<input name="bkPhone" type="tel" maxlength="20" value="' + esc(s.backupContact.phone) + '"></label>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">保存する</button></div></form>';
  }
  function saveCardForm(form) {
    const f = new FormData(form);
    const err = form.querySelector('.form-error');
    const pet = activePet();
    if (!pet) return;
    const chip = String(f.get('microchip') || '').trim();
    if (chip && !/^\d{15}$/.test(chip)) return showFormError(err, 'マイクロチップ番号は数字15桁で入力してください。');
    const phoneOk = (p) => !p || /^[\d+\-() ]{3,20}$/.test(p);
    const op = String(f.get('ownerPhone') || '').trim(), bp = String(f.get('bkPhone') || '').trim();
    if (!phoneOk(op) || !phoneOk(bp)) return showFormError(err, '電話番号は数字とハイフンで入力してください。');
    const meds = [];
    for (let i = 0; i < 30; i++) {
      if (!form.querySelector('[name=med_name_' + i + ']')) break;
      const name = String(f.get('med_name_' + i) || '').trim();
      if (!name) continue;
      meds.push({ id: uid(), name: name.slice(0, 60), how: String(f.get('med_how_' + i) || '').trim().slice(0, 100), from: String(f.get('med_from_' + i) || ''), to: String(f.get('med_to_' + i) || '') });
    }
    const t = (k, max) => String(f.get(k) || '').trim().slice(0, max);
    if (commit(() => {
      Object.assign(pet, {
        conditions: t('conditions', 300), conditionsNone: !!f.get('conditionsNone'),
        allergies: t('allergies', 200), allergiesNone: !!f.get('allergiesNone'),
        meds: meds, medsNone: !!f.get('medsNone'), microchip: chip, insurer: t('insurer', 60), policyNo: t('policyNo', 40),
        life: { housing: LIFE_HOUSING.some((x) => x.id === f.get('housing')) ? f.get('housing') : '', cohabit: t('cohabit', 100), recentChanges: t('recentChanges', 200) }
      });
      db.settings.owner = { name: t('ownerName', 40), phone: op };
      db.settings.backupContact = { name: t('bkName', 40), relation: t('bkRelation', 20), phone: bp };
    })) { closeSheet(); toast('もしもカードを保存しました'); rerender(); }
  }
  function cardDone(pet) {
    const has = (v, n) => n || (v && String(v).trim());
    return !!(has(pet.conditions, pet.conditionsNone) && has(pet.allergies, pet.allergiesNone) && (pet.medsNone || activeMeds(pet).length));
  }
  /* カードを画像にする（canvasに描いてPNG） */
  async function cardImage() {
    const pet = activePet();
    if (!pet) return;
    const c = cardData(pet);
    const lines = [['もしもカード', ''], [c.name, '']];
    c.rows.filter((r) => r[1]).forEach((r) => lines.push([r[0], r[1]]));
    lines.push(['持病・手術', c.conditions.text], ['アレルギー', c.allergies.text], ['服用中の薬', c.meds.text]);
    if (c.microchip) lines.push(['マイクロチップ', c.microchip]);
    if (c.insurance) lines.push(['保険', c.insurance]);
    c.contacts.forEach((x) => lines.push([x[0], (x[1] || '') + ' ' + (x[2] || '')]));
    const W = 1080, pad = 60, lh = 54;
    const cv = document.createElement('canvas');
    const ctx = cv.getContext('2d');
    const font = (size, bold) => (bold ? 'bold ' : '') + size + 'px "Hiragino Sans","Noto Sans JP",sans-serif';
    const wrap = (text, maxW) => {
      ctx.font = font(34);
      const out = []; let cur = '';
      for (const ch of String(text)) { if (ctx.measureText(cur + ch).width > maxW) { out.push(cur); cur = ch; } else cur += ch; }
      if (cur) out.push(cur);
      return out.length ? out : [''];
    };
    const body = [];
    lines.slice(2).forEach((l) => body.push([l[0], wrap(l[1], W - pad * 2 - 260)]));
    const H = 220 + body.reduce((a, b) => a + b[1].length * lh + 12, 0) + 120;
    cv.width = W; cv.height = H;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1F5C46'; ctx.fillRect(0, 0, W, 150);
    ctx.fillStyle = '#ffffff'; ctx.font = font(34, true); ctx.fillText('もしもカード（ことぽすと）', pad, 62);
    ctx.font = font(52, true); ctx.fillText(c.name, pad, 125);
    let y = 210;
    body.forEach(([label, ls]) => {
      ctx.fillStyle = '#7A7268'; ctx.font = font(30, true); ctx.fillText(label, pad, y);
      ctx.fillStyle = '#1d2b28'; ctx.font = font(34);
      ls.forEach((t, i) => ctx.fillText(t, pad + 260, y + i * lh));
      y += ls.length * lh + 12;
    });
    ctx.fillStyle = '#7A7268'; ctx.font = font(24);
    ctx.fillText('飼い主が入力した情報です。獣医師の確認を受けたものではありません。 ' + fmtDateTime(nowLocal()), pad, H - 50);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) { toast('画像を作れませんでした'); return; }
    const file = new File([blob], 'pawcare-card-' + pet.name + '.png', { type: 'image/png' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'もしもカード' }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('画像を保存しました');
  }
  function cardPayloadOf(pet) {
    const c = cardData(pet);
    return { v: 1, t: 'card', c: nowLocal(), name: c.name, rows: c.rows.filter((r) => r[1]), cd: c.conditions, al: c.allergies, md: c.meds, lf: c.life, mc: c.microchip, ins: c.insurance, ct: c.contacts };
  }
  function openSendCard() {
    const pet = activePet();
    if (!pet) return;
    openSheet('もしもカードを送る', '<form data-form="sendcard"><label>リンクの有効期間（目安）<select name="expiry"><option value="7">7日間</option><option value="30">30日間</option></select></label>' +
      '<div class="alert warn"><ul><li>リンクを知っている人は誰でも内容を見られます。家族や預け先以外には送らないでください。</li><li>データはリンクの中に入っていて、ことぽすとのサーバーには保存されません。送ったリンクは取り消せません。</li></ul></div>' +
      '<div class="form-actions"><button type="submit" class="btn primary block">リンクを作る</button></div></form>');
  }
  async function createCardLink(form) {
    const pet = activePet();
    const days = +new FormData(form).get('expiry') || 7;
    const payload = Object.assign(cardPayloadOf(pet), { x: Date.now() + days * 86400000, pet: petExport(pet) });
    const url = location.origin + location.pathname + '#/card/' + await encodePayload(payload);
    showLinkResult('もしもカードのリンクができました', url, pet.name + 'のもしもカード');
  }
  function showLinkResult(title, url, shareTitle) {
    $sheetTitle.textContent = title;
    $sheetBody.innerHTML = '<label>リンク<input class="share-url" readonly value="' + esc(url) + '"></label><div class="form-actions"><button type="button" class="btn primary block" data-action="copyShareUrl">リンクをコピー</button>' +
      (navigator.share ? '<button type="button" class="btn ghost block" data-action="shareLinkAs" data-title="' + esc(shareTitle) + '">LINE・メールで送る</button>' : '') + '</div>';
  }
  function petExport(pet) {
    return { id: pet.id, name: pet.name, species: pet.species, breed: pet.breed, birthday: pet.birthday, sex: pet.sex, weight: pet.weight,
      conditions: pet.conditions || '', conditionsNone: !!pet.conditionsNone, allergies: pet.allergies || '', allergiesNone: !!pet.allergiesNone,
      meds: (pet.meds || []).map((m) => ({ name: m.name, how: m.how, from: m.from, to: m.to })), medsNone: !!pet.medsNone };
  }

  /* 受け取ったリンクの検証（改ざんを前提に型と長さを確認） */
  const S = {
    str: (v, max) => (typeof v === 'string' ? v.slice(0, max || 2000) : ''),
    dt: (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v)) ? String(v) : ''),
    date: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : ''),
    num: (v) => (/^\d{1,3}(\.\d{1,3})?$/.test(String(v)) ? String(v) : ''),
    field: (f) => (f && typeof f === 'object' && ['set', 'none', 'empty'].indexOf(f.state) >= 0 ? { state: f.state, text: S.str(f.text, 600) } : { state: 'empty', text: '未入力' }),
    pet: (p) => {
      p = p && typeof p === 'object' ? p : {};
      return { id: S.str(p.id, 40).replace(/[^\w-]/g, ''), name: S.str(p.name, 30) || '（名前なし）', species: D.SPECIES.some((x) => x.id === p.species) ? p.species : 'other', breed: S.str(p.breed, 60), birthday: S.date(p.birthday), sex: D.SEXES.some((x) => x.id === p.sex) ? p.sex : '', weight: S.num(p.weight),
        conditions: S.str(p.conditions, 300), conditionsNone: p.conditionsNone === true, allergies: S.str(p.allergies, 200), allergiesNone: p.allergiesNone === true,
        meds: Array.isArray(p.meds) ? p.meds.slice(0, 20).map((m) => ({ id: uid(), name: S.str(m && m.name, 60), how: S.str(m && m.how, 100), from: S.date(m && m.from), to: S.date(m && m.to) })).filter((m) => m.name) : [], medsNone: p.medsNone === true };
    }
  };
  function sanitizeCard(raw) {
    if (!raw || typeof raw !== 'object' || raw.t !== 'card') return null;
    return {
      c: S.dt(raw.c), x: Number.isFinite(raw.x) ? raw.x : 0, name: S.str(raw.name, 30) || '（名前なし）',
      rows: Array.isArray(raw.rows) ? raw.rows.slice(0, 6).filter((r) => Array.isArray(r)).map((r) => [S.str(r[0], 20), S.str(r[1], 80)]) : [],
      conditions: S.field(raw.cd), allergies: S.field(raw.al), meds: S.field(raw.md), life: S.str(raw.lf, 400), microchip: S.str(raw.mc, 15).replace(/\D/g, ''), insurance: S.str(raw.ins, 110),
      contacts: Array.isArray(raw.ct) ? raw.ct.slice(0, 4).filter((r) => Array.isArray(r)).map((r) => [S.str(r[0], 20), S.str(r[1], 70), S.str(r[2], 20).replace(/[^\d+\-() ]/g, '')]) : [],
      pet: S.pet(raw.pet)
    };
  }
  let linkCache = { key: null, data: null, error: null };
  function decodeRouteData(prefix, sanitizer) {
    const key = location.hash.replace(prefix, '');
    if (linkCache.key !== key) {
      linkCache = { key: key, data: null, error: null };
      decodePayload(key).then((d) => { linkCache.data = sanitizer(d); if (!linkCache.data) throw new Error('format'); })
        .catch((e) => { linkCache.error = e; }).then(() => render());
      return { loading: true };
    }
    return linkCache;
  }
  function linkErrorHtml(e) {
    return '<section class="card"><h1>リンクを表示できません</h1><p>' + (e && e.message === 'unsupported' ? 'このブラウザは古いため表示できません。最新のChromeまたはSafariで開いてください。' : 'リンクが途中で切れている可能性があります。送ってくれた方に、もう一度送ってもらってください。') + '</p></section>';
  }
  function renderCardView() {
    const st = decodeRouteData(/^#\/card\//, sanitizeCard);
    if (st.loading) return '<div class="loading skeleton" aria-busy="true"><span class="sr-only">読み込み中…</span><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><b></b><b></b><b class="short"></b></div></div>';
    if (st.error) return linkErrorHtml(st.error);
    const c = st.data;
    if (Date.now() > c.x) return '<section class="card"><h1>このリンクは有効期限が切れています</h1><p class="muted">送ってくれた方に、新しいリンクを作ってもらってください。</p></section>';
    return cardHtml(c, { created: c.c }) + '<div class="form-actions"><button type="button" class="btn ghost block" data-action="importCardPet">この端末のことぽすとにプロフィールを取り込む</button></div>';
  }
  function importPetProfile(p) {
    if (getPet(p.id)) { toast(p.name + 'はすでに登録されています'); return; }
    const pet = Object.assign({ createdAt: new Date().toISOString(), memo: '' }, p, { id: p.id || uid() });
    if (commit(() => { db.pets.push(pet); db.settings.activePetId = pet.id; })) { toast(pet.name + 'を追加しました'); go('home'); }
  }

  /* ============================================================
   * #3 誤食メモ（何を・量・いつ・包装）と、確認→記録→電話
   * ============================================================ */
  const INGEST_AMOUNT = [['little', 'ひとかけら・少し'], ['half', '半分くらい'], ['all', '全部'], ['unknown', '分からない']];
  const INGEST_WHEN = [['now', 'たった今'], ['30m', '30分以内'], ['1h', '1時間以内'], ['time', '時刻を入力'], ['unknown', '分からない']];
  function ingestSummary(l) {
    const g = l.ingest || {};
    const parts = [];
    if (g.what) parts.push('何を：' + g.what + (g.product ? '（' + g.product + '）' : ''));
    const am = INGEST_AMOUNT.find((a) => a[0] === g.amount);
    if (am || g.amountNote) parts.push('量：' + (am ? am[1] : '') + (g.amountNote ? '（' + g.amountNote + '）' : ''));
    if (g.when === 'time' && g.ateAt) parts.push('時刻：' + fmtShort(g.ateAt));
    else { const w = INGEST_WHEN.find((a) => a[0] === g.when); if (w && g.when !== 'time') parts.push('時刻：' + w[1] + '（記録 ' + l.datetime.slice(11, 16) + '）'); }
    if (g.packageKept) parts.push('包装あり');
    return parts.join('／');
  }
  function ingestPhoneLine(l) {
    const g = l.ingest || {};
    if (!g.what && !g.amount) return '';
    const at = g.when === 'time' && g.ateAt ? g.ateAt : l.datetime;
    const am = INGEST_AMOUNT.find((a) => a[0] === g.amount);
    let s = Number(at.slice(11, 13)) + '時' + at.slice(14, 16) + '分ごろ（約' + agoText(at) + '）、';
    s += (g.what || '何か') + (g.product ? '（' + g.product + '）' : '') + 'を' + (am && g.amount !== 'unknown' ? am[1] : '') + (g.amountNote ? '（' + g.amountNote + '）' : '') + '食べた可能性があります。';
    if (g.packageKept) s += '包装は手元にあります。';
    return s;
  }
  function toxicHitNames(text, species) {
    if (!text) return [];
    return NU.toxic.filter((t) => (t.both || t[species]) && t.k.some((k) => text.indexOf(k) >= 0)).map((t) => t.name);
  }
  function callButtonsHtml() {
    const h = db.settings.hospital, nt = db.settings.night;
    return '<div class="btn-row">' + (h.phone ? '<a class="btn danger small" href="tel:' + esc(h.phone.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(h.name || 'かかりつけ') + 'に電話</a>' : '') +
      (nt.phone ? '<a class="btn danger-ghost small" href="tel:' + esc(nt.phone.replace(/[^\d+]/g, '')) + '">' + ic('moon') + ' ' + esc(nt.name || '夜間・救急') + 'に電話</a>' : '') +
      '<button type="button" class="btn danger-ghost small" data-nav="emergency">緊急時の案内を開く</button></div>';
  }
  function openIngestSheet(log) {
    const g = log.ingest || {};
    const radios = (name, list, val) => '<div class="choice-list cols2">' + list.map((a) => '<label class="choice"><input type="radio" name="' + name + '" value="' + a[0] + '"' + (val === a[0] ? ' checked' : '') + '><span>' + esc(a[1]) + '</span></label>').join('') + '</div>';
    openSheet('誤食の疑いを記録しました', '<div class="alert danger"><strong>有害なものを食べた可能性がある場合は、様子を見ずに今すぐ動物病院へ連絡してください。</strong><p>何を・どれくらい・いつ食べたかを伝えられるよう、パッケージや残りがあれば手元に置いてください。</p>' + callButtonsHtml() + '</div>' +
      '<form data-form="ingest" novalidate><input type="hidden" name="id" value="' + esc(log.id) + '"><p class="sub">電話の前に、分かる範囲で（あとからでも入力できます）</p>' +
      '<label>何を<input name="what" maxlength="100" value="' + esc(g.what || '') + '" placeholder="例：ぶどう、保冷剤、薬のシート" data-ingest-check></label>' +
      '<label>商品名・成分表示（分かれば）<input name="product" maxlength="100" value="' + esc(g.product || '') + '" data-ingest-check></label>' +
      '<div id="ingestToxic"></div>' +
      '<p class="sub">量</p>' + radios('amount', INGEST_AMOUNT, g.amount) + '<label>量のメモ<input name="amountNote" maxlength="50" value="' + esc(g.amountNote || '') + '" placeholder="例：3粒、1/4枚"></label>' +
      '<p class="sub">いつ</p>' + radios('when', INGEST_WHEN, g.when) +
      '<label class="ingest-time"' + (g.when === 'time' ? '' : ' hidden') + '>食べた時刻<input type="datetime-local" name="ateAt" value="' + esc(g.ateAt || '') + '"></label>' +
      '<label class="check"><input type="checkbox" name="packageKept"' + (g.packageKept ? ' checked' : '') + '> 包装・残りを手元に置いた</label>' +
      '<div class="form-actions"><button type="submit" class="btn primary block">保存して電話用メモを作る</button></div></form>');
    updateIngestToxic();
  }
  function updateIngestToxic() {
    const box = document.getElementById('ingestToxic');
    if (!box) return;
    const form = box.closest('form');
    const text = form.querySelector('[name=what]').value + ' ' + form.querySelector('[name=product]').value;
    const pet = activePet();
    const hits = toxicHitNames(text, pet ? pet.species : 'dog');
    box.innerHTML = text.trim() ? '<div class="alert ' + (hits.length ? 'danger' : 'warn') + ' small">' + (hits.length ? 'ことぽすとの一覧では「' + esc(hits.join('、')) + '」に当たります。' : '') + '一覧にないものでも安全という意味ではありません。病院に連絡してください。</div>' : '';
  }
  function saveIngestForm(form) {
    const f = new FormData(form);
    const log = db.logs.find((l) => l.id === f.get('id'));
    if (!log) return;
    const ingest = {
      what: String(f.get('what') || '').trim().slice(0, 100), product: String(f.get('product') || '').trim().slice(0, 100),
      amount: String(f.get('amount') || ''), amountNote: String(f.get('amountNote') || '').trim().slice(0, 50),
      when: String(f.get('when') || ''), ateAt: f.get('when') === 'time' ? String(f.get('ateAt') || '').slice(0, 16) : '', packageKept: !!f.get('packageKept')
    };
    if (!commit(() => { log.ingest = ingest; })) return;
    const line = ingestPhoneLine(log);
    const pet = getPet(log.petId);
    $sheetTitle.textContent = '電話で読み上げるメモ';
    $sheetBody.innerHTML = '<div class="alert danger"><strong>今すぐ動物病院へ電話してください。</strong>' + callButtonsHtml() + '</div><pre class="memo phone-script">' + esc(pet ? phoneScript(pet) : line) + '</pre>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="copyPhoneScript">読み上げメモをコピー</button></div>';
    rerender();
  }
  function recordIngestFrom(text) {
    const pet = activePet();
    if (!pet) return;
    const log = { id: uid(), petId: pet.id, category: 'ingest', datetime: nowLocal(), memo: '', value: '', createdAt: new Date().toISOString(), ingest: { what: text.slice(0, 100), product: '', amount: '', amountNote: '', when: '', ateAt: '', packageKept: false } };
    if (commit(() => { db.logs.push(log); })) openIngestSheet(log);
  }

  /* ============================================================
   * #4 受診の記録と、処方からの服薬予定
   * ============================================================ */
  function renderVisits() {
    const pet = activePet();
    let html = '<div class="row-between"><h1 class="page-title">' + ic('hospital', 'h-ic') + ' 受診の記録</h1>' + (pet ? '<button type="button" class="btn primary small" data-action="newVisit">＋ 記録</button>' : '') + '</div>';
    if (!pet) return html + '<section class="card"><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    html += petChips(pet.id, 'selectPet');
    html += '<p class="notice-small">先生から聞いたことを、聞いたとおりに残すメモです。分からないことは病院に確認してください。</p>';
    const list = db.visits.filter((v) => v.petId === pet.id).sort((a, b) => (a.date < b.date ? 1 : -1));
    html += '<section class="card">' + (list.length ? '<ul class="log-list">' + list.map((v) => v.clinic ? clinicVisitHtml(v) :
      '<li><button type="button" class="log-item" data-action="editVisit" data-id="' + esc(v.id) + '"><span class="log-main"><span class="log-cat">' + esc(v.date.replace(/-/g, '/')) + ' ' + esc(visitHospitalName(v)) + '</span><span class="log-memo">' + esc(v.reason || '理由未入力') + (v.meds && v.meds.length ? '・処方 ' + v.meds.length + '件' : '') + '</span></span><span class="chev" aria-hidden="true">›</span></button></li>').join('') + '</ul>'
      : '<p class="empty">まだ受診の記録はありません。</p>') + '</section>';
    return html;
  }
  function visitHospitalName(v) {
    if (v.hospital === 'regular') return db.settings.hospital.name || 'かかりつけ';
    if (v.hospital === 'night') return db.settings.night.name || '夜間・救急';
    return v.hospitalName || 'その他の病院';
  }
  function visitFormHtml(v) {
    const s = db.settings;
    const medRow = (m, i) => '<div class="med-row"><input name="vm_name_' + i + '" maxlength="60" placeholder="薬の名前" value="' + esc(m.name || '') + '"><input name="vm_how_' + i + '" maxlength="100" placeholder="飲ませ方（言われたとおりに）" value="' + esc(m.how || '') + '"><label class="small">日数<input name="vm_days_' + i + '" type="number" inputmode="numeric" min="1" max="365" value="' + esc(m.days || '') + '"></label>' +
      (v.id && m.name ? '<button type="button" class="btn ghost small" data-action="medReminder" data-visit="' + esc(v.id) + '" data-idx="' + i + '">服薬の予定を作る</button>' : '') + '</div>';
    return '<form data-form="visit" novalidate><input type="hidden" name="id" value="' + esc(v.id || '') + '">' +
      '<p class="muted small">先生から聞いたことを、聞いたとおりに残すメモです。分からないことは病院に確認してください。</p>' +
      '<label>日付<input type="date" name="date" value="' + esc(v.date || todayStr()) + '" max="' + todayStr() + '"></label>' +
      '<label>病院<select name="hospital"><option value="regular"' + (v.hospital === 'regular' ? ' selected' : '') + '>' + esc(s.hospital.name || 'かかりつけ') + '</option><option value="night"' + (v.hospital === 'night' ? ' selected' : '') + '>' + esc(s.night.name || '夜間・救急') + '</option><option value="other"' + (v.hospital === 'other' ? ' selected' : '') + '>その他</option></select></label>' +
      '<label>病院名（その他のとき）<input name="hospitalName" maxlength="60" value="' + esc(v.hospitalName || '') + '"></label>' +
      '<label>受診した理由<input name="reason" maxlength="200" value="' + esc(v.reason || '') + '" placeholder="例：嘔吐が続いた"></label>' +
      '<label>先生に言われたこと<textarea name="vetSaid" rows="3" maxlength="1000" placeholder="例：7日分の薬を1日2回。吐いたら電話">' + esc(v.vetSaid || '') + '</textarea></label>' +
      '<p class="sub">処方された薬</p><div class="med-rows">' + ((v.meds && v.meds.length) ? v.meds : [{}]).map(medRow).join('') + '</div>' +
      '<button type="button" class="btn ghost small" data-action="addVisitMedRow">＋ 薬を追加</button>' +
      '<label>次に来るよう言われた日<input type="date" name="nextDate" value="' + esc(v.nextDate || '') + '"></label>' +
      (v.id && v.nextDate ? '<button type="button" class="btn ghost small" data-action="nextVisitReminder" data-id="' + esc(v.id) + '">次回の予定を作る</button>' : '') +
      '<label>支払った金額（円・任意）<input name="cost" type="number" inputmode="numeric" min="0" max="10000000" value="' + esc(v.cost || '') + '"></label>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">' + (v.id ? '保存する' : '記録する') + '</button>' +
      (v.id ? '<button type="button" class="btn danger-ghost block" data-action="deleteVisit" data-id="' + esc(v.id) + '">この記録を削除</button>' : '') + '</div></form>';
  }
  function saveVisitForm(form) {
    const f = new FormData(form);
    const err = form.querySelector('.form-error');
    const pet = activePet();
    const date = String(f.get('date') || '');
    if (!parseLocal(date)) return showFormError(err, '日付を入力してください。');
    const meds = [];
    for (let i = 0; i < 30; i++) {
      if (!form.querySelector('[name=vm_name_' + i + ']')) break;
      const name = String(f.get('vm_name_' + i) || '').trim();
      if (!name) continue;
      const days = parseInt(f.get('vm_days_' + i), 10);
      meds.push({ id: uid(), name: name.slice(0, 60), how: String(f.get('vm_how_' + i) || '').trim().slice(0, 100), days: days > 0 && days <= 365 ? days : '' });
    }
    const cost = parseInt(f.get('cost'), 10);
    const data = { date: date, hospital: f.get('hospital') || 'regular', hospitalName: String(f.get('hospitalName') || '').trim().slice(0, 60), reason: String(f.get('reason') || '').trim().slice(0, 200),
      vetSaid: String(f.get('vetSaid') || '').trim().slice(0, 1000), meds: meds, nextDate: String(f.get('nextDate') || ''), cost: cost >= 0 ? cost : '', updatedAt: new Date().toISOString() };
    const id = f.get('id');
    let saved = null;
    if (commit(() => {
      if (id) { saved = db.visits.find((x) => x.id === id); if (saved) Object.assign(saved, data); }
      else { saved = Object.assign({ id: uid(), petId: pet.id, createdAt: new Date().toISOString() }, data); db.visits.push(saved); }
    })) {
      rerender();
      openSheet('受診の記録', visitFormHtml(saved));
      toast('保存しました。薬の「服薬の予定を作る」で予定にできます');
    }
  }
  function medReminderFromVisit(visitId, idx) {
    const v = db.visits.find((x) => x.id === visitId);
    if (!v || !v.meds[idx]) return;
    const m = v.meds[idx];
    let endAt = '';
    if (m.days) { const e = parseLocal(v.date); e.setDate(e.getDate() + (+m.days) - 1); endAt = toLocalInput(e).slice(0, 10); }
    openReminderForm({ petId: v.petId, type: 'medicine', title: m.name, memo: m.how, repeat: 'daily', dueAt: '', endAt: endAt, hint: '1日に複数回のときは、時刻ごとに作ってください。時刻は先生に言われたとおりに入れてください。' });
  }

  /* ============================================================
   * 病院からのお手紙（v2.3・スイッチの裏）
   * 起動したときと、画面に戻ってきたときにポストを見に行く。受け取るだけで、記録は送らない。
   * ============================================================ */
  function applyPost(pet, p) {
    const b = p.body && typeof p.body === 'object' ? p.body : null;
    if (!b || typeof b.visit_ref !== 'string' || !/^[0-9a-f-]{36}$/.test(b.visit_ref)) return false;
    const str = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '');
    const ex = db.visits.find((v) => v.petId === pet.id && v.clinic && v.clinic.ref === b.visit_ref);
    if (p.kind === 'withdraw') {
      if (!ex) return false;
      ex.clinic.status = 'withdrawn'; ex.updatedAt = new Date().toISOString();
      return true;
    }
    if (p.kind !== 'letter' && p.kind !== 'correction') return false;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '';
    if (!date) return false;
    const data = { date: date, hospital: 'other', hospitalName: str(b.clinic_name, 60) || '動物病院', reason: str(b.symptom, 200),
      vetSaid: str(b.letter, 4000), meds: postMeds(b.meds), nextDate: /^\d{4}-\d{2}-\d{2}$/.test(b.next_date || '') ? b.next_date : '', updatedAt: new Date().toISOString() };
    if (ex) {
      ex.clinic.history = (ex.clinic.history || []).concat([{ letter: ex.vetSaid || '', meds: ex.meds || [], next_date: ex.nextDate || '' }]).slice(-10);
      ex.clinic.status = 'corrected';
      Object.assign(ex, data);
    } else {
      db.visits.push(Object.assign({ id: uid(), petId: pet.id, createdAt: new Date().toISOString(), cost: '',
        clinic: { ref: b.visit_ref, verified: true, status: p.kind === 'correction' ? 'corrected' : 'ok', history: [] } }, data));
    }
    return true;
  }
  let postChecking = false;
  async function checkPosts() {
    if (!POST || !POST.enabled() || postChecking || !storageOk) return;
    postChecking = true;
    try {
      let got = 0;
      /* 1つの合鍵のポストを見て取り込む。old は作り直した古い合鍵の記録（{key, seq}） */
      const pull = async (petId, key, after, old) => {
        const rows = await POST.fetch(key, after);
        if (rows === null) return false; /* 圏外・失敗 */
        if (!rows.length) return true;
        const cur = getPet(petId);
        if (!cur) return false;
        if (!old && cur.postKey !== key) return false; /* 見に行っているあいだに作り直された */
        let n = 0, top = after;
        const ok = commit(() => {
          rows.slice().sort((a, b) => a.seq - b.seq).forEach((p) => {
            if (p.seq <= top) return;
            top = p.seq;
            if (p.verified !== true) return; /* 確かめられていない病院からの手紙は受け取らない */
            if (applyPost(cur, p)) n++;
          });
          if (old) { const o = (cur.postOld || []).find((x) => x.key === key); if (o) o.seq = top; }
          else cur.postSeq = top;
        });
        if (!ok) return false;
        got += n;
        POST.ack(key, top);
        return true;
      };
      for (const pet of db.pets.filter((x) => x.postKey || (x.postOld && x.postOld.length))) {
        /* 作り直した古い合鍵：最後にもう一度受け取ってから、病院側で無効にする。できるまで次の機会にやり直す */
        for (const o of (pet.postOld || []).slice()) {
          if (!(await pull(pet.id, o.key, o.seq, true))) continue;
          if (await POST.revoke(o.key)) {
            const cur = getPet(pet.id);
            if (cur) commit(() => { cur.postOld = (cur.postOld || []).filter((x) => x.key !== o.key); if (!cur.postOld.length) delete cur.postOld; });
          }
        }
        if (pet.postKey) await pull(pet.id, pet.postKey, pet.postSeq || 0, false);
      }
      if (got) { rerender(); toast('病院からお手紙が届きました（受診の記録）'); }
    } finally { postChecking = false; }
  }
  function rekeyPost() {
    const pet = activePet();
    if (!pet || !POST) return;
    if (!confirm(pet.name + 'と病院とのつながりを作り直しますか？\n前のQRコードからは、もうお手紙が届かなくなります。次の受診で新しいQRコードを見せてください。')) return;
    if (commit(() => {
      if (pet.postKey) pet.postOld = (pet.postOld || []).concat([{ key: pet.postKey, seq: pet.postSeq || 0 }]).slice(-5);
      pet.postKey = POST.newKey(); pet.postSeq = 0;
    })) {
      rerender(); toast('作り直しました。次の受診で新しいQRコードを見せてください');
      checkPosts();
    }
  }
  function clinicVisitHtml(v) {
    const c = v.clinic;
    const st = c.status === 'withdrawn' ? '<p class="alert warn small">病院がこのお手紙を取り消しました（取り消されました）。内容は病院に確認してください。</p>'
      : c.status === 'corrected' ? '<p class="alert small clinic-fixed">病院がこのお手紙を直しました（訂正されました）。</p>' : '';
    const prev = c.history && c.history.length ? c.history[c.history.length - 1] : null;
    const medNames = prev ? prev.meds.map((m) => m.name) : [];
    const fixRem = c.status === 'corrected' && db.reminders.some((r) => r.petId === v.petId && r.type === 'medicine' && (medNames.indexOf(r.title) >= 0 || (v.meds || []).some((m) => m.name === r.title)));
    const medsHtml = (v.meds || []).length ? '<ul class="clinic-meds">' + v.meds.map((m, i) => '<li><span>' + esc(m.name) + (m.how ? '　' + esc(m.how) : '') + (m.days ? '　' + esc(m.days) + '日分' : '') + '</span>' +
      (c.status !== 'withdrawn' ? '<button type="button" class="btn ghost small" data-action="medReminderFromVisit" data-visit="' + esc(v.id) + '" data-idx="' + i + '">予定に入れる</button>' : '') + '</li>').join('') + '</ul>' : '';
    const hist = c.history && c.history.length ? '<details class="clinic-history"><summary>前の内容を見る</summary>' + c.history.slice().reverse().map((h) =>
      '<div class="clinic-old"><p class="pre">' + esc(h.letter || '') + '</p>' + (h.meds.length ? '<p class="small">お薬：' + esc(h.meds.map((m) => m.name + (m.how ? ' ' + m.how : '') + (m.days ? ' ' + m.days + '日分' : '')).join('、')) + '</p>' : '') +
      (h.next_date ? '<p class="small">次の来院：' + esc(h.next_date.replace(/-/g, '/')) + '</p>' : '') + '</div>').join('') + '</details>' : '';
    return '<li class="clinic-visit' + (c.status === 'withdrawn' ? ' withdrawn' : '') + '"><button type="button" class="log-item" data-action="editVisit" data-id="' + esc(v.id) + '"><span class="log-main"><span class="log-cat"><span class="from-clinic">' + ic('hospital') + ' 病院から</span> ' + esc(v.date.replace(/-/g, '/')) + ' ' + esc(visitHospitalName(v)) + '</span><span class="log-memo">' + esc(v.reason || '') + '</span></span><span class="chev" aria-hidden="true">›</span></button>' +
      '<div class="clinic-letter">' + st + (v.vetSaid ? '<p class="pre">' + esc(v.vetSaid) + '</p>' : '') + medsHtml +
      (v.nextDate ? '<p class="small">次の来院：' + esc(v.nextDate.replace(/-/g, '/')) + '</p>' : '') +
      (fixRem ? '<p class="alert small">お薬の内容が変わりました。服薬の予定も直しますか？ <button type="button" class="btn ghost small" data-nav="reminders">予定を見る</button></p>' : '') + hist + '</div></li>';
  }

  /* ============================================================
   * #5 家族・預け先への引き継ぎ（テキスト＋取り込みリンク）
   * ============================================================ */
  function openHandoff() {
    const pet = activePet();
    if (!pet) return;
    openSheet(pet.name + 'の引き継ぎ', '<form data-form="handoff">' +
      '<label>期間<select name="range"><option value="today">今日</option><option value="24" selected>直近24時間</option><option value="72">直近3日</option></select></label>' +
      '<label class="check"><input type="checkbox" name="counts" checked> 記録の回数と最後の時刻</label>' +
      '<label class="check"><input type="checkbox" name="plans" checked> これから24時間の予定（服薬など）</label>' +
      '<label class="check"><input type="checkbox" name="card"> もしもカードのリンク</label>' +
      '<label class="check"><input type="checkbox" name="importLink" checked> 記録を相手のことぽすとに取り込むリンク</label>' +
      '<label>伝えたいこと<textarea name="note" rows="3" maxlength="300" placeholder="例：夜もう一度吐いたら○○病院に電話して"></textarea></label>' +
      '<div class="alert warn small">自動では同期されません。相手が記録したものは、相手から引き継ぎを送ってもらってください。リンクを知っている人は誰でも読め、取り消せません。</div>' +
      '<div class="form-actions"><button type="submit" class="btn primary block">引き継ぎ文を作る</button></div></form>');
  }
  async function createHandoff(form) {
    const f = new FormData(form);
    const pet = activePet();
    const range = f.get('range');
    const since = range === 'today' ? todayStr() + 'T00:00' : toLocalInput(new Date(Date.now() - (+range) * 3600000));
    const logs = logsSorted(db.logs.filter((l) => l.petId === pet.id && l.datetime >= since));
    const L = ['【' + pet.name + 'の引き継ぎ ' + fmtShort(nowLocal()) + '】'];
    if (f.get('counts')) {
      const cw = countsWithLast(logs);
      const keys = KEY_CATS.concat(['walk', 'weight', 'other']).filter((k) => cw[k]);
      L.push(keys.length ? '・' + keys.map((k) => categoryOf(k).label + ' ' + cw[k].n + '回（最後 ' + cw[k].last.slice(11, 16) + '）').join('・') : '・この期間の記録はありません');
    }
    if (f.get('plans')) {
      const until = toLocalInput(new Date(Date.now() + 24 * 3600000));
      const plans = sortedReminders(db.reminders.filter((r) => r.petId === pet.id && !r.done && r.dueAt <= until));
      if (plans.length) L.push('・これからの予定：' + plans.map((r) => fmtShort(r.dueAt) + ' ' + (r.title || reminderTypeOf(r.type).label)).join('、'));
    }
    const note = String(f.get('note') || '').trim().slice(0, 300);
    if (note) L.push('・伝えたいこと：' + note);
    const base = location.origin + location.pathname;
    if (f.get('card')) L.push('・もしもカード：' + base + '#/card/' + await encodePayload(Object.assign(cardPayloadOf(pet), { x: Date.now() + 7 * 86400000, pet: petExport(pet) })));
    if (f.get('importLink')) {
      const payload = { v: 1, t: 'handoff', c: nowLocal(), x: Date.now() + 3 * 86400000, from: db.settings.owner.name || '', pet: petExport(pet),
        logs: logs.slice(0, 120).map((l) => ({ id: l.id, datetime: l.datetime, category: l.category, value: l.value || '', memo: (l.memo || '').slice(0, 200), ingest: l.ingest || null })) };
      L.push('・取り込みリンク：' + base + '#/import/' + await encodePayload(payload));
    }
    const text = L.join('\n');
    $sheetTitle.textContent = '引き継ぎ文ができました';
    $sheetBody.innerHTML = '<pre class="memo handoff-text">' + esc(text) + '</pre>' + upsellHtml('family') + '<div class="form-actions"><button type="button" class="btn primary block" data-action="copyHandoff">コピー</button>' +
      (navigator.share ? '<button type="button" class="btn ghost block" data-action="shareHandoff">LINE・メールで送る</button>' : '') + '</div>';
  }
  function sanitizeHandoff(raw) {
    if (!raw || typeof raw !== 'object' || raw.t !== 'handoff') return null;
    const cats = D.CATEGORIES.map((c) => c.id);
    const logs = Array.isArray(raw.logs) ? raw.logs.slice(0, 500).filter((l) => l && typeof l === 'object' && S.dt(l.datetime) && cats.indexOf(l.category) >= 0).map((l) => {
      const g = l.ingest && typeof l.ingest === 'object' ? l.ingest : null;
      return { id: S.str(l.id, 40).replace(/[^\w-]/g, '') || uid(), datetime: S.dt(l.datetime), category: l.category, value: S.num(l.value), memo: S.str(l.memo, 200),
        ingest: g ? { what: S.str(g.what, 100), product: S.str(g.product, 100), amount: ['little', 'half', 'all', 'unknown'].indexOf(g.amount) >= 0 ? g.amount : '', amountNote: S.str(g.amountNote, 50),
          when: ['now', '30m', '1h', 'time', 'unknown'].indexOf(g.when) >= 0 ? g.when : '', ateAt: S.dt(g.ateAt), packageKept: g.packageKept === true } : null };
    }) : [];
    return { c: S.dt(raw.c), x: Number.isFinite(raw.x) ? raw.x : 0, from: S.str(raw.from, 40), pet: S.pet(raw.pet), logs: logs };
  }
  function renderImport() {
    const st = decodeRouteData(/^#\/import\//, sanitizeHandoff);
    if (st.loading) return '<div class="loading skeleton" aria-busy="true"><span class="sr-only">読み込み中…</span><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><i></i><b></b><b class="short"></b></div><div class="sk-card"><b></b><b></b><b class="short"></b></div></div>';
    if (st.error) return linkErrorHtml(st.error);
    const h = st.data;
    if (Date.now() > h.x) return '<section class="card"><h1>このリンクは有効期限が切れています</h1><p class="muted">送ってくれた方に、新しい引き継ぎを送ってもらってください。</p></section>';
    const sorted = logsSorted(h.logs);
    const range = sorted.length ? fmtShort(sorted[sorted.length - 1].datetime) + '〜' + fmtShort(sorted[0].datetime) : '';
    let html = '<section class="card import-head"><p class="tag">家族からの引き継ぎ</p><h1>' + esc(h.from ? h.from + 'さんから：' : '') + esc(h.pet.name) + 'の記録 ' + h.logs.length + '件</h1><p class="muted small">' + esc(range) + '</p></section>';
    html += '<section class="card">' + groupedLogsHtml(h.logs.map((l) => Object.assign({}, l, { petId: '' })), false).replace(/data-action="editLog"/g, 'data-action="noop"') + '</section>';
    const same = getPet(h.pet.id);
    html += '<section class="card"><h2>この端末のことぽすとに取り込む</h2>' +
      (same ? '<p class="small">この端末の「' + esc(same.name) + '」に記録を追加します。</p><button type="button" class="btn primary block" data-action="doImport" data-target="' + esc(same.id) + '">取り込む</button>'
        : '<button type="button" class="btn primary block" data-action="doImport" data-target="new">新しい子として追加</button>' +
          (db.pets.length ? '<label>登録ずみの子に取り込む<select id="importTarget">' + optionsHtml(db.pets.map((p) => ({ id: p.id, label: p.name })), '') + '</select></label><button type="button" class="btn ghost block" data-action="doImport" data-target="select">選んだ子に取り込む</button>' : '')) +
      '<p class="muted small">すでにある記録は消したり上書きしたりしません。同じ記録は二重に追加しません。自動では同期されません。</p></section>';
    return html;
  }
  function doImport(target) {
    const h = linkCache.data;
    if (!h || !h.logs) return;
    let petId = target;
    let newPet = null;
    if (target === 'new') { newPet = Object.assign({ createdAt: new Date().toISOString(), memo: '' }, h.pet, { id: getPet(h.pet.id) ? uid() : (h.pet.id || uid()) }); petId = newPet.id; }
    else if (target === 'select') { const sel = document.getElementById('importTarget'); petId = sel && sel.value; }
    if (!newPet && !getPet(petId)) { toast('取り込み先の子を選んでください'); return; }
    const batch = uid();
    const existing = new Set(db.logs.map((l) => l.id));
    let added = 0, dup = 0;
    if (!commit(() => {
      if (newPet) db.pets.push(newPet);
      h.logs.forEach((l) => {
        if (existing.has(l.id)) { dup += 1; return; }
        const rec = { id: l.id, petId: petId, category: l.category, datetime: l.datetime, value: l.value, memo: l.memo, createdAt: new Date().toISOString(), importBatch: batch };
        if (l.ingest) rec.ingest = l.ingest;
        db.logs.push(rec); added += 1;
      });
      db.settings.activePetId = petId;
    })) return;
    go('home');
    toast(added + '件追加・' + dup + '件はすでにありました', added ? [{ label: '取り消す', fn: () => { if (commit(() => { db.logs = db.logs.filter((l) => l.importBatch !== batch); if (newPet) db.pets = db.pets.filter((p) => p.id !== newPet.id); })) { toast('取り込みを取り消しました'); rerender(); } } }] : []);
  }

  /* ============================================================
   * 健康手帳（生涯の記録を1冊に。PDF保存・ファイル書き出し）
   * ============================================================ */
  const CARE_TYPES = [{ id: 'vaccine', label: 'ワクチン' }, { id: 'prevent', label: 'ノミ・ダニ・フィラリア予防' }, { id: 'checkup', label: '健康診断・通院' }, { id: 'other', label: 'その他' }];
  function careLabel(id) { const t = CARE_TYPES.find((x) => x.id === id); return t ? t.label : 'その他'; }
  function weightChartSvg(points) {
    /* 単一系列の折れ線：2pxの線・8pxの点・薄い目盛り。凡例なし（見出しが系列名） */
    if (points.length < 2) return '';
    const W = 640, H = 220, L = 48, R = 16, T = 16, B = 34;
    const t0 = parseLocal(points[0].d).getTime(), t1 = parseLocal(points[points.length - 1].d).getTime();
    let lo = Math.min.apply(null, points.map((p) => p.w)), hi = Math.max.apply(null, points.map((p) => p.w));
    const pad = Math.max(0.2, (hi - lo) * 0.15); lo = Math.max(0, lo - pad); hi += pad;
    const x = (d) => L + (t1 === t0 ? 0.5 : (parseLocal(d).getTime() - t0) / (t1 - t0)) * (W - L - R);
    const y = (w) => T + (1 - (w - lo) / (hi - lo)) * (H - T - B);
    const ticks = [lo, (lo + hi) / 2, hi];
    let svg = '<svg class="wchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="体重の推移の折れ線グラフ（下に表もあります）">';
    ticks.forEach((v) => { svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="wgrid"/><text x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" class="wtick" text-anchor="end">' + v.toFixed(1) + '</text>'; });
    [points[0], points[points.length - 1]].forEach((p, i) => { svg += '<text x="' + x(p.d).toFixed(1) + '" y="' + (H - 10) + '" class="wtick" text-anchor="' + (i ? 'end' : 'start') + '">' + esc(p.d.slice(0, 10).replace(/-/g, '/')) + '</text>'; });
    svg += '<polyline class="wline" points="' + points.map((p) => x(p.d).toFixed(1) + ',' + y(p.w).toFixed(1)).join(' ') + '"/>';
    points.forEach((p) => { svg += '<g class="wpt"><circle cx="' + x(p.d).toFixed(1) + '" cy="' + y(p.w).toFixed(1) + '" r="10" class="whit"/><circle cx="' + x(p.d).toFixed(1) + '" cy="' + y(p.w).toFixed(1) + '" r="4" class="wdot"/><title>' + esc(p.d.slice(0, 10).replace(/-/g, '/') + '：' + p.w + 'kg') + '</title></g>'; });
    const lastP = points[points.length - 1];
    svg += '<text x="' + (x(lastP.d) - 8).toFixed(1) + '" y="' + (y(lastP.w) - 10).toFixed(1) + '" class="wlabel" text-anchor="end">' + lastP.w + 'kg</text>';
    return svg + '</svg>';
  }
  /* ============================================================
   * 体重のあゆみ（v2）：線をたどる再生・出来事・SNSへの共有
   * 出来事は記録から自動で拾う（通院・ワクチン・誕生日・うちに来た日）＋飼い主さんが書き足したもの。
   * アプリが体重の良し悪しを判断することはしない（ADR-007）
   * ============================================================ */
  const WH_PERIODS = [['month', '1か月'], ['year', '1年'], ['all', 'ぜんぶ']];
  let whPeriod = 'year', whCtl = null, whWithVet = false;
  function dOf(s) { const x = parseLocal(s); return x ? new Date(x.getFullYear(), x.getMonth(), x.getDate()) : null; }
  function weightSet(pet, period) {
    const all = weightSeries(pet).map((p) => [parseLocal(p.d), p.w]);
    const now = new Date();
    const from = period === 'month' ? new Date(now.getTime() - 31 * 86400000) : period === 'year' ? new Date(now.getTime() - 366 * 86400000) : null;
    const pts = from ? all.filter((p) => p[0] >= from) : all;
    if (pts.length < 2) return { pts: pts, ev: [], period: period, y: period === 'all' };
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    const inR = (dt) => dt && dt >= new Date(t0.getFullYear(), t0.getMonth(), t0.getDate()) && dt <= now;
    const ev = [];
    db.visits.filter((v) => v.petId === pet.id).forEach((v) => { const dt = dOf(v.date); if (inR(dt)) ev.push({ d: dt, i: 'hospital', t: '動物病院へ' + (v.reason ? '（' + v.reason.slice(0, 20) + '）' : ''), s: '通院', k: 'vet' }); });
    db.care.filter((c) => c.petId === pet.id && (c.type === 'vaccine' || c.type === 'checkup')).forEach((c) => { const dt = dOf(c.date); if (inR(dt)) ev.push(c.type === 'vaccine' ? { d: dt, i: 'vaccine', t: c.title || 'ワクチン', s: 'ワクチン', k: 'vet' } : { d: dt, i: 'hospital', t: c.title || '健康診断', s: '健康診断', k: 'vet' }); });
    const b = dOf(pet.birthday);
    if (b) for (let y = 1; y <= 40; y++) { const dt = new Date(b.getFullYear() + y, b.getMonth(), b.getDate()); if (dt > now) break; if (inR(dt)) ev.push({ d: dt, i: 'cake', t: y + '歳になりました！', s: y + '歳', k: 'big' }); }
    const h = dOf(pet.homeDate);
    if (h) {
      if (inR(h)) ev.push({ d: h, i: 'home', t: 'うちに来た日', s: 'うちに来た日', k: 'big' });
      for (let y = 1; y <= 40; y++) { const dt = new Date(h.getFullYear() + y, h.getMonth(), h.getDate()); if (dt > now) break; if (inR(dt)) ev.push({ d: dt, i: 'home', t: 'うちの子になって' + y + '年', s: 'うちの子' + y + '年', k: 'big' }); }
    }
    db.milestones.filter((m) => m.petId === pet.id).forEach((m) => { const dt = dOf(m.date); if (inR(dt)) ev.push({ d: dt, i: m.icon, t: m.title, s: m.title.slice(0, 8), id: m.id }); });
    ev.push({ d: t1, i: 'star', t: 'いちばん新しい体重', s: 'いま', k: 'now' });
    ev.sort((x, y) => x.d - y.d);
    /* 最後の体重より後の出来事は、線の終わりに置く */
    ev.forEach((e) => { e.at = e.d > t1 ? t1 : e.d; });
    return { pts: pts, ev: ev, period: period, y: period === 'all' };
  }
  function renderWeight() {
    const pet = activePet();
    if (!pet) return '<h1 class="page-title">体重のあゆみ</h1><section class="card"><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    const set = weightSet(pet, whPeriod);
    let html = '<div class="row-between wh-head"><h1 class="page-title">' + ic('chart', 'h-ic') + ' 体重のあゆみ</h1>' +
      (set.pts.length >= 2 ? '<button type="button" class="icon-pill" data-action="whShare" aria-label="SNSで共有">' + ic('share') + '</button>' : '') + '</div>';
    html += petChips(pet.id, 'selectPet');
    html += '<div class="seg" role="tablist" aria-label="期間">' + WH_PERIODS.map((p) => '<button type="button" role="tab" aria-selected="' + (p[0] === whPeriod) + '" class="' + (p[0] === whPeriod ? 'on' : '') + '" data-action="whPeriod" data-p="' + p[0] + '">' + p[1] + '</button>').join('') + '</div>';
    if (set.pts.length < 2) {
      html += '<section class="card"><p class="empty">' + (whPeriod === 'all' ? '体重の記録が2回以上になると、あゆみを再生できます。' : 'この期間の体重の記録が2回以上になると、あゆみを再生できます。「ぜんぶ」も見てみてください。') + '</p></section>';
    } else {
      const a = set.pts[0][1], z = set.pts[set.pts.length - 1][1], dv = z - a;
      html += '<div class="wh-story" aria-live="polite"><span class="bub" data-wh="bub" aria-hidden="true">' + ic('paw') + '</span><span class="wh-st"><small data-wh="date"></small><b data-wh="text"></b></span><span class="kg"><b data-wh="kg">0.00</b><small>kg</small></span></div>' +
        '<div class="wh-card"><div class="fig" data-wh="fig" role="img" aria-label="' + esc(pet.name) + 'の体重の線。' + esc(fmtShort(toLocalInput(set.pts[0][0])).split(' ')[0]) + 'の' + a.toFixed(2) + 'kgから、いまの' + z.toFixed(2) + 'kgまで"><svg data-wh="svg" aria-hidden="true"></svg></div>' +
        '<div class="wh-ctrl"><button type="button" class="wh-play" data-wh="play">' + ic('replay') + '<span>止める</span></button><div class="bar" aria-hidden="true"><i data-wh="bar"></i></div>' +
        '<button type="button" class="wh-shr" data-action="whShare">' + ic('share') + ' シェア</button></div></div>' +
        '<div class="wh-sum"><div><b>' + a.toFixed(2) + '</b><small>' + (whPeriod === 'all' ? '最初の記録' : 'はじめ') + '</small></div><div><b>' + z.toFixed(2) + '</b><small>いま</small></div><div><b>' + (dv >= 0 ? '+' : '−') + Math.abs(dv).toFixed(2) + '</b><small>この期間の変化</small></div></div>';
      html += '<div class="row-between wh-sect"><h2>' + esc(pet.name) + 'の歴史 <small>押すとその日へ</small></h2></div><ul class="wtl">' + set.ev.map((e, i) =>
        '<li data-wh-j="' + i + '" class="' + (e.k || '') + '"><span class="wtl-ic" aria-hidden="true">' + ic(e.i) + '</span><span class="wtl-txt"><b>' + esc(e.t) + '</b><small>' + esc(WH.fmt(e.d, true)) + '</small></span><span class="w">' + WH.kgAt(set.pts, e.at).toFixed(2) + 'kg</span>' +
        (e.id ? '<button type="button" class="wtl-edit" data-action="editMilestone" data-id="' + esc(e.id) + '" aria-label="' + esc(e.t) + 'を直す">' + ic('edit') + '</button>' : '') + '</li>').join('') + '</ul>';
    }
    html += '<button type="button" class="btn ghost block" data-action="newMilestone">' + ic('plus') + ' できごとを書き足す</button>';
    html += '<p class="wh-note muted small">通院・誕生日などは自動で入ります。体重や病気を判断することはありません。</p>';
    html += '<button type="button" class="btn primary block" data-action="quick" data-cat="weight">' + ic('weight') + ' 今日の体重を記録する</button>';
    return html;
  }
  const WH = window.PAWCARE_WHIST;
  function setupWeight() {
    if (whCtl) { whCtl.destroy(); whCtl = null; }
    const pet = activePet(), root = document.getElementById('app');
    if (!pet || !WH || !root.querySelector('[data-wh="fig"]')) return;
    whCtl = WH.mount(root, weightSet(pet, whPeriod));
  }
  function whText(pet, set) {
    const a = set.pts[0][1], z = set.pts[set.pts.length - 1][1], dv = z - a;
    const big = set.ev.filter((e) => e.k === 'big').map((e) => e.t);
    const per = (WH_PERIODS.find((p) => p[0] === set.period) || [0, ''])[1];
    return pet.name + 'の体重のあゆみ（' + per + '）：' + a.toFixed(2) + 'kg → ' + z.toFixed(2) + 'kg（' + (dv >= 0 ? '+' : '−') + Math.abs(dv).toFixed(2) + 'kg）' + (big.length ? '。' + big[big.length - 1] : '') + ' #ことぽすと #うちの子の記録';
  }
  let whBlob = null;
  function openWeightShare() {
    const pet = activePet(); if (!pet || !WH) return;
    if (whCtl) whCtl.stop();
    const set = weightSet(pet, whPeriod); if (set.pts.length < 2) return;
    const per = (WH_PERIODS.find((p) => p[0] === whPeriod) || [0, ''])[1];
    const c = WH.card(set, { name: pet.name, period: per, withVet: whWithVet });
    const url = c.toDataURL('image/png'), t = encodeURIComponent(whText(pet, set));
    whBlob = null; if (c.toBlob) c.toBlob((b) => { whBlob = b; }, 'image/png');
    openSheet(pet.name + 'の体重のあゆみをシェア', '<img class="sh-img" src="' + url + '" alt="シェアする画像（' + esc(pet.name) + 'の体重の線）">' +
      '<p class="muted small sh-hint">画像を長押しすると保存できます</p>' +
      '<label class="check-row sh-opt"><input type="checkbox" data-action-change="whVet"' + (whWithVet ? ' checked' : '') + '><span>通院・ワクチンの出来事も入れる</span></label>' +
      '<div class="sns">' +
      '<button type="button" data-action="whNative"><i class="lg" style="background:var(--brand-bright)">' + ic('share') + '</i>画像で共有</button>' +
      '<a target="_blank" rel="noopener" href="https://x.com/intent/post?text=' + t + '"><i class="lg" style="background:#111">X</i>X</a>' +
      '<a target="_blank" rel="noopener" href="https://line.me/R/share?text=' + t + '"><i class="lg" style="background:#06C755">L</i>LINE</a>' +
      '<a target="_blank" rel="noopener" href="https://www.threads.net/intent/post?text=' + t + '"><i class="lg" style="background:#222">@</i>Threads</a>' +
      '<button type="button" data-action="whIg"><i class="lg" style="background:linear-gradient(45deg,#F9A13A,#E1306C,#833AB4)">' + ic('camera') + '</i>Instagram</button>' +
      '<a download="kotopost-weight.png" href="' + url + '"><i class="lg" style="background:var(--sky)">' + ic('copy') + '</i>画像を保存</a>' +
      '<button type="button" data-action="whCopy"><i class="lg" style="background:var(--grape)">' + ic('note') + '</i>文をコピー</button></div>' +
      '<p class="muted small sh-priv">シェアされるのは、うちの子の名前・体重の線・誕生日などの出来事だけです。飼い主さんの名前や病院の情報は入りません。通院やワクチンの出来事は、上のスイッチを入れたときだけ入ります。</p>');
  }
  function milestoneFormHtml(m) {
    return '<form data-form="milestone" novalidate><input type="hidden" name="id" value="' + esc(m.id || '') + '">' +
      '<label>できごと<input name="title" required maxlength="40" value="' + esc(m.title || '') + '" placeholder="例：はじめてのトリミング"></label>' +
      '<label>日付<input type="date" name="date" max="' + todayStr() + '" value="' + esc(m.date || todayStr()) + '"></label>' +
      '<fieldset><legend>マーク</legend><div class="ms-icons">' + MS_ICONS.map((n) => '<label class="ms-ic"><input type="radio" name="icon" value="' + n + '"' + ((m.icon || 'star') === n ? ' checked' : '') + '><span aria-label="' + n + '">' + ic(n) + '</span></label>').join('') + '</div></fieldset>' +
      '<p class="muted small">体調や病院のことは「受診の記録」に書くと、ここにも自動で出ます。</p>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">保存する</button>' +
      (m.id ? '<button type="button" class="btn ghost block" data-action="deleteMilestone" data-id="' + esc(m.id) + '">' + ic('trash') + ' このできごとを消す</button>' : '') + '</div></form>';
  }
  function saveMilestoneForm(form) {
    const f = new FormData(form), err = form.querySelector('.form-error');
    const pet = activePet(); if (!pet) return;
    const title = String(f.get('title') || '').trim().slice(0, 40), date = String(f.get('date') || ''), icon = MS_ICONS.indexOf(f.get('icon')) >= 0 ? f.get('icon') : 'star';
    if (!title) return showFormError(err, 'できごとを入力してください。');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayStr()) return showFormError(err, '日付を確かめてください（未来の日付は入れられません）。');
    const id = String(f.get('id') || '');
    if (!commit(() => {
      const m = id && db.milestones.find((x) => x.id === id);
      if (m) Object.assign(m, { title: title, date: date, icon: icon });
      else db.milestones.push({ id: uid(), petId: pet.id, title: title, date: date, icon: icon });
    })) return;
    closeSheet(); rerender(); toast(id ? '直しました' : 'できごとを書き足しました');
  }
  function renderBook() {
    const pet = activePet();
    let html = '<h1 class="page-title no-print">' + ic('book', 'h-ic') + ' 健康手帳</h1>';
    if (!pet) return html + '<section class="card"><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    html += '<div class="no-print">' + petChips(pet.id, 'selectPet') + '<p class="notice-small">' + esc(pet.name) + 'の記録を1冊にまとめます。病院を変えるとき・引っ越しのとき・預けるときに見せたり渡したりできます。</p>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="printView">PDFで保存・印刷</button>' +
      '<p class="muted small">印刷画面で「PDFに保存」を選ぶとPDFになります（iPhoneは共有→「プリント」→2本指で拡大→共有）。</p>' +
      '<button type="button" class="btn ghost block" data-action="exportBook">手帳ファイルを書き出す（別の端末へ移すとき）</button></div></div>';
    const s = db.settings;
    const sp = speciesOf(pet.species);
    html += '<section class="card book-cover"><p class="tag">ことぽすと 健康手帳</p><h1>' + esc(pet.name) + '</h1><dl class="kp-dl">' +
      [['種類', sp.label + (pet.breed ? '・' + pet.breed : '')], ['生年月日', pet.birthday ? pet.birthday.replace(/-/g, '/') + '（' + ageText(pet.birthday) + '）' : ''], ['性別', sexLabel(pet.sex)],
        ['マイクロチップ', pet.microchip || ''], ['保険', [pet.insurer, pet.policyNo].filter(Boolean).join(' ／ ')], ['かかりつけ', [s.hospital.name, s.hospital.phone].filter(Boolean).join(' ')],
        ['飼い主', [s.owner.name, s.owner.phone].filter(Boolean).join(' ')]]
        .filter((r) => r[1]).map((r) => '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>').join('') +
      '</dl><p class="muted small">作成：' + esc(fmtDateTime(nowLocal())) + '　／　飼い主が記録した内容で、獣医師の確認を受けたものではありません。</p></section>';

    html += cardHtml(cardData(pet));

    /* 無料プランは直近3か月まで。隠すのではなく「ここから先がある」と見せる（ADR-034） */
    const bookFrom = isPaid() ? '' : toLocalInput(new Date(Date.now() - 92 * 86400000)).slice(0, 10);
    const inRange = (d) => !bookFrom || String(d).slice(0, 10) >= bookFrom;
    const hiddenN = bookFrom ? db.logs.filter((l) => l.petId === pet.id && !inRange(l.datetime)).length
      + db.visits.filter((v) => v.petId === pet.id && !inRange(v.date)).length : 0;
    /* ワクチン・予防・健診は数に入れない（下で期間を切らずに出すため） */

    const ws = logsSorted(db.logs.filter((l) => l.petId === pet.id && l.category === 'weight' && l.value && inRange(l.datetime))).reverse().map((l) => ({ d: l.datetime, w: +l.value }));
    html += '<section class="card"><h2>体重の推移</h2>' + (ws.length >= 2 ? weightChartSvg(ws) : '<p class="empty">体重の記録が2回以上になるとグラフを表示します。</p>') +
      (ws.length ? '<table class="shared-table"><thead><tr><th>日付</th><th>体重</th></tr></thead><tbody>' + ws.slice().reverse().slice(0, 24).map((p) => '<tr><td>' + esc(fmtShort(p.d).split(' ')[0]) + (p.d.slice(0, 4) !== String(new Date().getFullYear()) ? '（' + p.d.slice(0, 4) + '）' : '') + '</td><td>' + esc(String(p.w)) + ' kg</td></tr>').join('') + '</tbody></table>' : '') + '</section>';

    /* 体温（T02）：日時と数値を並べるだけ。高い・低いの判定や色分けはしない */
    const temps = logsSorted(db.logs.filter((l) => l.petId === pet.id && l.category === 'bodytemp' && l.value && inRange(l.datetime)));
    if (temps.length) html += '<section class="card"><h2>体温の記録</h2><table class="shared-table"><thead><tr><th>日時</th><th>体温</th><th>メモ</th></tr></thead><tbody>' +
      temps.slice(0, 30).map((l) => '<tr><td>' + esc(fmtShort(l.datetime)) + '</td><td>' + esc(l.value) + '℃</td><td>' + esc(l.memo || '') + '</td></tr>').join('') + '</tbody></table></section>';
    const visits = db.visits.filter((v) => v.petId === pet.id && inRange(v.date)).sort((a, b) => (a.date < b.date ? 1 : -1));
    html += '<section class="card"><div class="row-between"><h2>受診の記録</h2><button type="button" class="btn ghost small no-print" data-action="newVisit">＋ 追加</button></div>' + (visits.length ? '<table class="shared-table"><thead><tr><th>日付</th><th>病院・理由</th><th>先生に言われたこと・処方</th></tr></thead><tbody>' +
      visits.map((v) => '<tr><td>' + esc(v.date.replace(/-/g, '/')) + '</td><td>' + esc(visitHospitalName(v)) + (v.reason ? '<br>' + esc(v.reason) : '') + '</td><td>' + esc(v.vetSaid || '') + ((v.meds || []).length ? '<br><small>処方：' + esc(v.meds.map((m) => m.name + (m.days ? ' ' + m.days + '日分' : '')).join('、')) + '</small>' : '') + '</td></tr>').join('') + '</tbody></table>' : '<p class="empty">受診の記録はまだありません。</p>') + '</section>';

    /* ワクチン・予防・健診は年単位の情報で、次の時期の判断に関わるので期間で切らない（無料でも全部出す） */
    const care = db.care.filter((c) => c.petId === pet.id).sort((a, b) => (a.date < b.date ? 1 : -1));
    html += '<section class="card"><div class="row-between"><h2>ワクチン・予防・健康診断</h2><button type="button" class="btn ghost small no-print" data-action="newCare">＋ 追加</button></div>' +
      '<p class="muted small no-print">予定を「完了」にすると自動でここに残ります。過去の分は「＋ 追加」で入力できます。</p>' +
      (care.length ? '<table class="shared-table"><thead><tr><th>日付</th><th>種類</th><th>内容</th></tr></thead><tbody>' + care.map((c) => '<tr><td>' + esc(c.date.replace(/-/g, '/')) + '</td><td>' + esc(careLabel(c.type)) + '</td><td>' + esc(c.title || '') + (c.memo ? '<br><small>' + esc(c.memo) + '</small>' : '') + ' <button type="button" class="link no-print" data-action="editCare" data-id="' + esc(c.id) + '">編集</button></td></tr>').join('') + '</tbody></table>' : '<p class="empty">まだ記録はありません。</p>') + '</section>';

    const memos = db.memos.filter((m) => m.petId === pet.id && inRange(m.createdAt)).slice().reverse();
    if (memos.length) html += '<section class="card"><h2>問診メモの履歴</h2><ul class="book-list">' + memos.slice(0, 30).map((m) => '<li>' + esc(fmtDateTime(m.createdAt)) + '　' + esc(m.summary || '') + '</li>').join('') + '</ul></section>';
    /* 無料プランで、3か月より前にも記録があるとき。隠していることを正直に出す */
    if (hiddenN) {
      html += '<section class="card book-more no-print"><h2>' + ic('book', 'h-ic') + ' これより前の記録が' + hiddenN + '件あります</h2>' +
        '<p class="muted small">無料プランの手帳は直近3か月ぶんです。記録そのものは消えていません。「記録」の画面ではこれまでどおり全部見られますし、バックアップにも入っています。</p>' +
        '<div class="form-actions"><button type="button" class="btn ghost block" data-nav="logs">「記録」で全部見る</button>' +
        '<button type="button" class="btn ghost block" data-nav="plans">手帳をフルで使う（プロプラン）</button></div></section>';
    }
    return html;
  }
  function careFormHtml(c) {
    return '<form data-form="care" novalidate><input type="hidden" name="id" value="' + esc(c.id || '') + '">' +
      '<label>日付<input type="date" name="date" max="' + todayStr() + '" value="' + esc(c.date || '') + '"></label>' +
      '<label>種類<select name="type">' + optionsHtml(CARE_TYPES, c.type || 'vaccine') + '</select></label>' +
      '<label>内容<input name="title" maxlength="60" value="' + esc(c.title || '') + '" placeholder="例：混合ワクチン、狂犬病予防注射"></label>' +
      '<label>メモ<input name="memo" maxlength="200" value="' + esc(c.memo || '') + '" placeholder="例：〇〇動物病院"></label>' +
      '<p class="form-error" hidden></p><div class="form-actions"><button type="submit" class="btn primary block">保存する</button>' +
      (c.id ? '<button type="button" class="btn danger-ghost block" data-action="deleteCare" data-id="' + esc(c.id) + '">削除</button>' : '') + '</div></form>';
  }
  function saveCareForm(form) {
    const f = new FormData(form);
    const pet = activePet();
    const date = String(f.get('date') || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return showFormError(form.querySelector('.form-error'), '日付を入力してください。');
    const data = { date: date, type: CARE_TYPES.some((x) => x.id === f.get('type')) ? f.get('type') : 'other', title: String(f.get('title') || '').trim().slice(0, 60), memo: String(f.get('memo') || '').trim().slice(0, 200) };
    const id = f.get('id');
    if (commit(() => {
      if (id) { const c = db.care.find((x) => x.id === id); if (c) Object.assign(c, data); }
      else db.care.push(Object.assign({ id: uid(), petId: pet.id, source: 'manual' }, data));
    })) { closeSheet(); toast('保存しました'); rerender(); }
  }
  function exportBook() {
    const pet = activePet();
    if (!pet) return;
    const own = (arr) => arr.filter((x) => x.petId === pet.id);
    const book = { app: 'PAWCARE', kind: 'book', format: 1, exportedAt: new Date().toISOString(),
      data: { pets: [pet], logs: own(db.logs), visits: own(db.visits), care: own(db.care), foods: own(db.foods), memos: own(db.memos), reminders: own(db.reminders) } };
    download('pawcare-book-' + pet.name + '-' + todayStr() + '.json', JSON.stringify(book, null, 2), 'application/json');
  }
  /* 手帳ファイルの取り込み：今のデータは消さず、同じIDの記録は追加しない */
  function mergeBook(parsed) {
    const n = normalizeDb(parsed.data);
    const pet = n.pets[0];
    if (!pet) { toast('手帳ファイルにうちの子の情報がありません'); return; }
    const exists = getPet(pet.id);
    if (!confirm(exists ? '「' + exists.name + '」に手帳の記録を追加します。今の記録は消えません。よろしいですか？' : '「' + pet.name + '」を新しい子として追加します。よろしいですか？')) return;
    let added = 0;
    if (commit(() => {
      if (!exists) db.pets.push(pet);
      ['logs', 'visits', 'care', 'foods', 'memos', 'reminders'].forEach((k) => {
        const ids = new Set(db[k].map((x) => x.id));
        n[k].forEach((x) => { if (!ids.has(x.id)) { db[k].push(x); added += 1; } });
      });
      db.settings.activePetId = pet.id;
    })) { toast(pet.name + 'の手帳を取り込みました（' + added + '件追加）'); go('book'); }
  }

  /* ============================================================
   * がんばり（EXP・レベル・勲章）
   * 飼い主の「行動」だけを数える。ペットの健康には点数をつけない。
   * EXPは保存せず、毎回いまのデータから計算する（記録を消せばEXPも減る）
   * ============================================================ */
  const LEVEL_TITLES = [[1, 'はじめての記録係'], [3, '見守り上手'], [5, '記録マスター'], [8, '獣医さんの名パートナー'], [12, 'うちの子の名マネージャー'], [18, 'ことぽすとの伝説']];
  function dayList() {
    return Array.from(new Set(db.logs.map((l) => l.datetime.slice(0, 10)))).sort();
  }
  function streaks() {
    const days = dayList();
    let max = 0, run = 0, prev = null;
    days.forEach((d) => {
      const cur = parseLocal(d);
      if (prev && Math.round((cur - prev) / 86400000) === 1) run += 1; else run = 1;
      if (run > max) max = run;
      prev = cur;
    });
    const set = new Set(days);
    let current = 0;
    const c = new Date(); c.setHours(0, 0, 0, 0);
    if (!set.has(toLocalInput(c).slice(0, 10))) c.setDate(c.getDate() - 1); /* 今日まだでも昨日までの連続は途切れない */
    while (set.has(toLocalInput(c).slice(0, 10))) { current += 1; c.setDate(c.getDate() - 1); }
    return { current: current, max: max, days: days.length };
  }
  function weekKey(dt) {
    const d = parseLocal(dt); const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    t.setDate(t.getDate() - ((t.getDay() + 6) % 7));
    return toLocalInput(t).slice(0, 10);
  }
  function gameStats() {
    const st = streaks();
    const weightWeeks = new Set(db.logs.filter((l) => l.category === 'weight').map((l) => weekKey(l.datetime))).size;
    const kindsByDay = {};
    const memoByDay = {};
    db.logs.forEach((l) => {
      const d = l.datetime.slice(0, 10);
      (kindsByDay[d] = kindsByDay[d] || new Set()).add(l.category);
      if ((l.memo && l.memo.trim()) || (l.ingest && l.ingest.what)) memoByDay[d] = Math.min(5, (memoByDay[d] || 0) + 1);
    });
    const richDays = Object.keys(kindsByDay).filter((d) => kindsByDay[d].size >= 3).length;
    const perfectDays = perfectDayCount();
    const memoPts = Object.keys(memoByDay).reduce((a, d) => a + memoByDay[d], 0);
    const careDone = db.care.filter((c) => c.source === 'reminder').length + db.logs.filter((l) => l.category === 'medicine').length;
    const prepDone = db.pets.length && db.pets.every((p) => cardDone(p)) ? 1 : 0;
    const settingsDone = (db.settings.hospital.phone ? 1 : 0) + (db.settings.night.phone ? 1 : 0);
    const items = [
      ['記録した日', st.days, 10], ['今日のお世話パーフェクト（1頭1日ごと）', perfectDays, 20], ['1日に3種類以上記録した日', richDays, 5], ['メモつきの記録（1日5件まで）', memoPts, 2],
      ['体重を測った週', weightWeeks, 20], ['服薬・予防・健診の実施', careDone, 10], ['受診の記録', db.visits.length, 30],
      ['問診メモの保存', db.memos.length, 15], ['もしもカードの完成（全頭）', prepDone, 50], ['病院の電話番号の登録', settingsDone, 25]
    ];
    const exp = items.reduce((a, i) => a + i[1] * i[2], 0);
    return { exp: exp, items: items, streak: st, weightWeeks: weightWeeks, perfectDays: perfectDays };
  }
  function levelOf(exp) {
    /* レベルnに必要な累計EXP = 50 × (n-1) × n */
    let lv = 1;
    while (50 * lv * (lv + 1) <= exp) lv += 1;
    const base = 50 * (lv - 1) * lv, next = 50 * lv * (lv + 1);
    let title = LEVEL_TITLES[0][1];
    LEVEL_TITLES.forEach((t) => { if (lv >= t[0]) title = t[1]; });
    return { lv: lv, title: title, cur: exp - base, need: next - base };
  }
  const MEDALS = [
    { id: 'first', icon: 'paw', name: 'はじめの一歩', how: '最初の記録をつける', ok: (g) => db.logs.length >= 1 },
    { id: 's3', icon: 'flame', name: '3日連続', how: '3日続けて記録する', ok: (g) => g.streak.max >= 3 },
    { id: 's7', icon: 'flame', name: '7日連続', how: '7日続けて記録する', ok: (g) => g.streak.max >= 7 },
    { id: 's30', icon: 'crown', name: '30日連続', how: '30日続けて記録する', ok: (g) => g.streak.max >= 30 },
    { id: 'perfect1', icon: 'star', name: 'はじめてのパーフェクト', how: '今日のお世話を全部記録する', ok: (g) => g.perfectDays >= 1 },
    { id: 'perfect7', icon: 'star', name: 'パーフェクト7回', how: '今日のお世話パーフェクトを7回', ok: (g) => g.perfectDays >= 7 },
    { id: 'weight4', icon: 'weight', name: '体重番長', how: '4つの週で体重を記録する', ok: (g) => g.weightWeeks >= 4 },
    { id: 'card', icon: 'card', name: 'そなえ上手', how: '全頭のもしもカードを完成させる', ok: () => db.pets.length && db.pets.every((p) => cardDone(p)) },
    { id: 'phones', icon: 'phone', name: '連絡先ばっちり', how: 'かかりつけと夜間の病院を登録する', ok: () => !!(db.settings.hospital.phone && db.settings.night.phone) },
    { id: 'memo', icon: 'stetho', name: '問診メモデビュー', how: '問診メモを保存する', ok: () => db.memos.length >= 1 },
    { id: 'visit', icon: 'hospital', name: '受診記録デビュー', how: '受診の記録をつける', ok: () => db.visits.length >= 1 },
    { id: 'care3', icon: 'vaccine', name: '予防の達人', how: 'ワクチン・予防・健診を3回記録する', ok: () => db.care.length >= 3 },
    { id: 'log100', icon: 'book', name: '記録100件', how: '記録を100件つける', ok: () => db.logs.length >= 100 },
    { id: 'lv5', icon: 'star', name: '記録マスター', how: 'レベル5になる', ok: (g) => levelOf(g.exp).lv >= 5 },
    { id: 'tour', icon: 'pin', name: 'ことぽすと博士', how: '使い方チュートリアルの8つのクエストをクリアする', ok: () => questState().done }
  ];
  const PET_LINES = ['今日も見ててくれてありがとう！', 'きみの記録、先生にちゃんと伝わるよ', 'いっしょにいられてうれしいな', 'ごはんの時間、楽しみにしてるね', 'そばにいてくれると安心するよ', 'また明日もよろしくね'];
  function petLine(pet) {
    const i = (new Date().getDate() + pet.name.length) % PET_LINES.length;
    return PET_LINES[i];
  }
  function renderGame() {
    const g = gameStats();
    const L = levelOf(g.exp);
    const pet = activePet();
    let html = '<h1 class="page-title">' + ic('ribbon') + ' がんばり記録</h1>';
    html += '<section class="card game-hero"><p class="gh-lv">Lv.' + L.lv + '</p><p class="gh-title">' + esc(L.title) + '</p><div class="gb-track big"><span style="width:' + Math.round(L.cur / L.need * 100) + '%"></span></div><p class="muted small">次のレベルまで ' + (L.need - L.cur) + ' EXP（合計 ' + g.exp + ' EXP）</p>' +
      '<p>' + ic('flame') + ' いまの連続記録：<strong>' + g.streak.current + '日</strong>（最長 ' + g.streak.max + '日）</p>' + (pet ? '<p class="gh-say">' + esc(pet.name) + '「' + esc(petLine(pet)) + '」</p>' : '') + '</section>';
    html += '<section class="card"><h2>勲章</h2><div class="medals">' + MEDALS.map((m) => {
      const ok = m.ok(g);
      return '<div class="medal' + (ok ? ' got' : '') + '"><span class="m-icon" aria-hidden="true">' + ic(m.icon) + '</span><span class="m-name">' + esc(m.name) + '</span><span class="m-how">' + (ok ? '獲得済み' : esc(m.how)) + '</span></div>';
    }).join('') + '</div></section>';
    html += '<section class="card"><h2>EXPのもらい方</h2><table class="shared-table exp-table"><thead><tr><th>やったこと</th><th>1回</th><th>いままで</th></tr></thead><tbody>' +
      g.items.map((i) => '<tr><td>' + esc(i[0]) + '</td><td class="num">' + i[2] + ' EXP</td><td class="num">' + i[1] + '回</td></tr>').join('') + '</tbody></table>' +
      '<p class="muted small">EXPは記録した「日数」や「丁寧さ」で増えます。同じ日にたくさん記録しても増えすぎないようにしています。正確な記録ほど、先生に役立ちます。</p></section>';
    return html;
  }
  /* 新しく取った勲章・レベルアップをお知らせ（画面を描くたびに確認） */
  function toastWhenFree(msg, actions, tries) {
    tries = tries || 0;
    if (!$toast.hidden && toastActions.length && tries < 8) { setTimeout(() => toastWhenFree(msg, actions, tries + 1), 1500); return; }
    toast(msg, actions);
  }
  function checkGameNews() {
    if (!storageOk || !db.pets.length || !celebrationAllowed()) return;
    const g = gameStats();
    const L = levelOf(g.exp);
    const got = MEDALS.filter((m) => m.ok(g)).map((m) => m.id);
    const seen = db.game;
    if (!seen) { db.game = { medals: got, lv: L.lv }; persist(); return; } /* 初回は今の状態を静かに記録 */
    const fresh = got.filter((id) => seen.medals.indexOf(id) < 0);
    const lvUp = L.lv > seen.lv;
    if (!fresh.length && !lvUp) return;
    db.game = { medals: Array.from(new Set(seen.medals.concat(got))), lv: Math.max(L.lv, seen.lv) };
    persist();
    const m = fresh.length ? MEDALS.find((x) => x.id === fresh[0]) : null;
    const msg = m ? '勲章「' + m.name + '」を獲得！' + (lvUp ? '（Lv.' + L.lv + 'にアップ）' : '') : 'レベルアップ！ Lv.' + L.lv + '「' + L.title + '」';
    setTimeout(() => toastWhenFree(msg, [{ label: '見る', fn: () => go('game') }]), 300);
    /* お祝いの紙吹雪は、危険の案内や緊急の画面が出ていないときだけ */
    const ap = activePet();
    setTimeout(() => { if (celebrationAllowed(ap)) M.confetti(); }, 250);
  }

  /* ============================================================
   * 料金プラン（ADR-012・料金は ADR-044）。課金はクラウド化のあと。今は案内と準備中の表示だけ
   * ============================================================ */
  /* 定期購入の最終確認（特定商取引法 第12条の6）で必ず出す内容 */
  const PLAN_PRICE = {
    pro: { month: { yen: 600, label: '月600円（税込）', cycle: '1か月ごと' }, year: { yen: 6000, label: '年6,000円（税込）', cycle: '1年ごと' } },
    family: { month: { yen: 980, label: '月980円（税込）', cycle: '1か月ごと' }, year: { yen: 9800, label: '年9,800円（税込）', cycle: '1年ごと' } }
  };
  const PLANS = [
    { id: 'free', name: '無料', price: '0円', note: '命に関わる機能と、記録のバックアップは、ずっと無料です',
      items: ['毎日の記録・ワンタップ記録', '緊急時の案内・電話の読み上げメモ', '病院に渡すQRの要点', 'もしもカード・問診メモ',
        'クラウドバックアップ（端末で暗号にしてから預ける）', 'AIにたのむ（お試し・月5回）', 'ごはんチェック（計算）', '健康手帳（直近3か月）'] },
    { id: 'pro', name: 'プロ', price: '月600円（税込）／年6,000円（税込）', note: 'AIが、記録と「先生への伝え方」を毎日手伝います',
      items: ['無料プランのすべて', 'AIにたのむ（月300回）', '話して記録・記録から探す・病院メモを作る・聞くことリスト',
        'フードの成分の読み取りと量のめやす', '飲み合わせメモ（先生と薬局に見せる一覧）', '健康手帳のフル版・PDFの書き出し', 'うちの子の登録数は無制限', '広告なし'] },
    { id: 'family', name: 'ファミリー', price: '月980円（税込）／年9,800円（税込）', note: '家族4人で、同じ子を一緒に見守る',
      items: ['プロのすべて', '家族4人で共有（自動で同期）', '服薬の担当を決める・家族へのお知らせ'] }
  ];
  /* 病院からのお手紙の受け取りは、ずっと無料（ADR-063）。病院とつながる機能が出ているときだけ書く */
  function planItems(p) {
    return p.id === 'free' && POST && POST.enabled() ? p.items.concat(['病院からのお手紙の受け取り']) : p.items;
  }
  /* プランごとの申し込みボタン。売るのは今のところプロだけ（ファミリーは同期の設計が先） */
  function planBuyHtml(id) {
    if (id === 'free') return '';
    if (!billingOpen()) return '';
    if (id !== 'pro') return '<p class="muted small">準備中です。先行販売はプロプランのみです。</p>';
    if (currentPlan() === 'pro') return '<p class="tag ok">ご利用中です</p><button type="button" class="btn ghost block" data-action="acPortal">解約・お支払いの変更</button>';
    return '<div class="btn-row"><button type="button" class="btn primary" data-action="acBuy" data-plan="pro" data-period="month">月額ではじめる</button>' +
      '<button type="button" class="btn ghost" data-action="acBuy" data-plan="pro" data-period="year">年額ではじめる</button></div>' +
      '<p class="muted small">自動で更新されます。いつでもアプリから解約できます。</p>';
  }
  /* アカウント画面（v1.27）：メールでログイン・いまのプラン・解約 */
  let exchanging = false;
  function renderAccount() {
    if (!SERVER_READY) return '<h1 class="page-title">アカウント</h1>' + comingSoonHtml('メールでログイン', '2027年1月に始める予定です。いまの機能は、ログインなしでそのままお使いいただけます。');
    const q = (location.hash.split('?')[1] || '');
    const a = account();
    /* メールのリンクから戻ってきたとき：合言葉をログインの札に替える */
    const m = /(?:^|&)c=([^&]+)/.exec(q);
    if (m && AC && !exchanging) {
      exchanging = true;
      AC.exchange(decodeURIComponent(m[1])).then((res) => {
        applyAuth(res);
        history.replaceState(null, '', location.pathname + location.search + '#/account');
        toast('ログインしました');
      }).catch((err) => {
        history.replaceState(null, '', location.pathname + location.search + '#/account?e=expired');
        if (err && err.code === 'offline') toast('いまサーバーにつながりません');
      }).then(() => { exchanging = false; rerender(); });
      return '<h1 class="page-title">アカウント</h1><section class="card"><p>確認しています…</p></section>';
    }
    if (signedIn()) refreshEntitlement(/(?:^|&)paid=1/.test(q));
    const plan = currentPlan();
    let html = '<h1 class="page-title">' + ic('card', 'h-ic') + ' アカウント</h1>';
    if (!billingOpen()) {
      return html + '<section class="card"><h2>準備中です</h2>' +
        '<p>有料プランはまだ受け付けていません。いまの機能は、ログインなしでそのままお使いいただけます。</p>' +
        '<p class="muted small">ことぽすとは、記録を端末の中だけに残す作りです。有料プランを始めても、健康の記録をサーバーに送ることはありません。</p>' +
        '<button type="button" class="btn ghost block" data-nav="plans">料金プランを見る</button></section>';
    }
    if (/(^|&)e=expired/.test(q)) html += '<div class="alert warn">ログインのリンクの期限が切れています。もう一度お送りします。</div>';
    if (/(^|&)paid=1/.test(q)) html += '<div class="alert ok">お申し込みありがとうございます。反映までに少し時間がかかることがあります。</div>';
    if (!signedIn()) {
      html += '<section class="card"><h2>メールでログイン</h2>' +
        '<p class="muted small">パスワードはありません。入力したメールに、ログイン用のリンクをお送りします。機種を変えても、同じメールでプランを引き継げます。</p>' +
        '<form data-form="acLogin"><label class="field"><span>メールアドレス</span>' +
        '<input type="email" name="email" inputmode="email" autocomplete="email" required maxlength="254" value="' + esc(a.email) + '"></label>' +
        '<button type="submit" class="btn primary block">ログインのリンクを送る</button></form>' +
        '<p class="muted small">サーバーに保存するのは、メールアドレスとお支払いの状態だけです。<strong>ペットの健康の記録は、この端末の中だけ</strong>に残ります。</p></section>';
    } else {
      html += '<section class="card"><div class="row-between"><h2>' + esc(a.email) + '</h2><span class="tag' + (plan === 'free' ? '' : ' ok') + '">' +
        (plan === 'pro' ? 'プロ' : plan === 'family' ? 'ファミリー' : '無料') + 'プラン</span></div>';
      const e = a.ent;
      if (e && e.periodEnd) {
        const d = new Date(e.periodEnd * 1000);
        html += '<p class="muted small">' + (e.status === 'canceled' ? '利用できるのは ' : '次のお支払いは ') + (d.getMonth() + 1) + '月' + d.getDate() + '日' + (e.status === 'canceled' ? ' までです。' : ' の予定です。') + '</p>';
      }
      html += '<div class="form-actions">' +
        (plan === 'free' ? '<button type="button" class="btn primary block" data-nav="plans">プランを見る</button>'
          : '<button type="button" class="btn ghost block" data-action="acPortal">解約・お支払いの変更</button>') +
        '<button type="button" class="btn ghost block" data-action="acLogout">ログアウト</button></div></section>';
    }
    html += '<section class="card"><h2>よくある質問</h2>' +
      '<details><summary>解約はどうしますか？</summary><p class="small">このページの「解約・お支払いの変更」から、いつでも解約できます。解約しても、次の更新日までは使えます。日割りの返金はありません。</p></details>' +
      '<details><summary>機種を変えたら？</summary><p class="small">新しい端末で同じメールでログインすれば、プランは引き継がれます。<strong>記録そのものは引き継がれません</strong>（端末の中にしかないため）。設定の「バックアップ」で書き出して、新しい端末で読み込んでください。</p></details>' +
      '<details><summary>ログインしないと使えませんか？</summary><p class="small">いいえ。無料の機能と、緊急時の案内など命に関わる機能は、ログインなしでこれまでどおり使えます。</p></details></section>';
    return html;
  }
  /* 申し込みの最終確認（特定商取引法 第12条の6）。これを出してからStripeへ送る */
  function openBuyConfirm(plan, period) {
    const pr = (PLAN_PRICE[plan] || {})[period];
    if (!pr) return;
    const name = plan === 'pro' ? 'プロプラン' : 'ファミリープラン';
    openSheet('お申し込みの内容', '<dl class="kp-dl buy-dl">' +
      '<dt>内容</dt><dd>' + esc(name) + '（' + esc(pr.cycle) + 'の自動更新）</dd>' +
      '<dt>料金</dt><dd><strong>' + esc(pr.label) + '</strong></dd>' +
      '<dt>支払い時期・方法</dt><dd>お申し込み時にクレジットカードで決済し、以降は' + esc(pr.cycle) + 'に同じ額を自動で決済します。</dd>' +
      '<dt>いつから使えるか</dt><dd>決済が完了した時点からすぐに使えます。</dd>' +
      '<dt>解約</dt><dd>アプリの「アカウント」からいつでも解約できます。解約しても期間の終わりまで使えます。<strong>日割りの返金はありません。</strong></dd>' +
      '<dt>価格の変更</dt><dd>変更するときは、事前にアプリとメールでお知らせします。</dd>' +
      '</dl><p class="muted small">カード番号はStripe（ストライプ）社の画面で入力します。ことぽすとはカード番号を受け取りません。</p>' +
      '<button type="button" class="btn primary block" data-action="acCheckout" data-plan="' + esc(plan) + '" data-period="' + esc(period) + '">この内容で申し込む</button>' +
      '<button type="button" class="btn ghost block" data-close-sheet>やめる</button>');
  }
  /* プランの案内（v2.2）：プランを横にめくるスライドで見せる。
     上の「無料・プロ・ファミリー」は 1つを選ぶボタン（role="radiogroup" ＋ role="radio" ＋ aria-checked）で、
     めくると選択が、選ぶとスライドが動く。申し込みは選んだプランのものだけ下に出す。最初は今のプラン */
  let planSel = '';
  /* クラウドファンディングの案内（募集期間中だけ）。ホームや緊急時の画面には出さない */
  function crowdfundOpen() { const c = D.CROWDFUND; return !!(c && c.url && todayStr() <= c.until); }
  function crowdfundHtml() {
    if (!crowdfundOpen()) return '';
    const c = D.CROWDFUND, d = c.until.split('-');
    return '<div class="crowdfund"><p class="small"><strong>クラウドファンディング実施中</strong>（' + Number(d[1]) + '月' + Number(d[2]) + '日まで）。プロ・ファミリーのプランの利用分が、お礼（リターン）にあります。</p>' +
      '<a class="btn ghost block" target="_blank" rel="noopener" href="' + esc(c.url) + '">' + ic('star') + ' 応援する（CAMPFIRE）</a></div>';
  }
  function planIdx() {
    const cur = currentPlan();
    const id = PLANS.some((p) => p.id === planSel) ? planSel : (PLANS.some((p) => p.id === cur) ? cur : 'free');
    return Math.max(0, PLANS.findIndex((p) => p.id === id));
  }
  function plansHtml() {
    const cur = currentPlan(), si = planIdx();
    const tagOf = (p) => (p.id === cur ? '<span class="tag ok">利用中</span>' : p.id === 'free' ? '' : '<span class="tag warn">準備中</span>');
    return '<div class="plan-pick" role="radiogroup" aria-label="プランをえらぶ">' + PLANS.map((p, i) =>
      '<button type="button" role="radio" aria-checked="' + (i === si) + '" tabindex="' + (i === si ? '0' : '-1') + '" aria-controls="plan-' + p.id + '" data-action="planPick" data-plan="' + p.id + '">' + esc(p.name) + '</button>').join('') + '</div>' +
      '<div class="plan-track" id="planTrack" aria-label="プランの一覧（横にめくれます）">' + PLANS.map((p, i) =>
        '<article class="plan-slide plan plan-' + p.id + '" id="plan-' + p.id + '" aria-label="' + (i + 1) + ' / ' + PLANS.length + '　' + esc(p.name) + 'プラン">' +
        '<div class="pc-head"><h2>' + esc(p.name) + '</h2>' + tagOf(p) + '</div><p class="plan-price">' + esc(p.price) + '</p><p class="muted small">' + esc(p.note) + '</p>' +
        '<ul class="plan-items">' + planItems(p).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></article>').join('') + '</div>' +
      '<div class="plan-dots" aria-hidden="true">' + PLANS.map((p, i) => '<i class="' + (i === si ? 'on' : '') + '"></i>').join('') + '</div>' +
      '<div id="planBuy" class="plan-buy" aria-live="polite">' + planBuyHtml(PLANS[si].id) + '</div>' +
      '<p class="notice-small">無料プランには広告（PRと表示）が出ます。広告の収益は、サーバーとAIの費用にあてています。有料プランでは広告を出しません。<br>プロ・ファミリーは準備中です' + (crowdfundOpen() ? '（クラウドファンディングで先に受け付けています）' : '') + '。価格は予定で、変わることがあります。<br>AIは病気の診断や治療の指示はしません。</p>' + crowdfundHtml();
  }
  /* 選んだプランを画面に反映（描き直さない：めくっている途中の位置がとばないように） */
  function planShow(i, scroll) {
    const tr = document.getElementById('planTrack'); if (!tr) return;
    i = (i + PLANS.length) % PLANS.length; planSel = PLANS[i].id;
    document.querySelectorAll('.plan-pick [role=radio]').forEach((b, k) => { b.setAttribute('aria-checked', k === i); b.tabIndex = k === i ? 0 : -1; });
    document.querySelectorAll('.plan-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
    const buy = document.getElementById('planBuy'); if (buy) buy.innerHTML = planBuyHtml(planSel);
    if (scroll) { const sl = tr.children[i]; tr.scrollTo({ left: sl.offsetLeft - tr.offsetLeft - (tr.clientWidth - sl.offsetWidth) / 2, behavior: window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  }
  function setupPlans() {
    const tr = document.getElementById('planTrack'); if (!tr) return;
    const si = planIdx(), sl = tr.children[si];
    tr.scrollLeft = sl.offsetLeft - tr.offsetLeft - (tr.clientWidth - sl.offsetWidth) / 2;
    let t = null;
    tr.addEventListener('scroll', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const mid = tr.scrollLeft + tr.clientWidth / 2;
        let best = 0, bd = Infinity;
        [...tr.children].forEach((c, k) => { const d = Math.abs(c.offsetLeft - tr.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = k; } });
        if (PLANS[best].id !== planSel || !planSel) planShow(best, false);
      }, 90);
    }, { passive: true });
  }
  /* すがたの選択（v1.24）：絵そのものを見て選べるようにする */
  function lookSw(pet, A, s) {
    return '<div class="swatches look-sw" role="radiogroup">' + A.LOOKS[pet.species].map((o) => {
      const sample = Object.assign({}, pet, { avatar: Object.assign({}, pet.avatar, { look: o.id }) });
      return '<button type="button" role="radio" aria-checked="' + (s.look === o.id) + '" class="sw' + (s.look === o.id ? ' on' : '') + '" data-action="avSet" data-k="look" data-v="' + esc(o.id) + '">' +
        A.html(sample, { size: 56, static: true, label: o.label }) + esc(o.label) + '</button>';
    }).join('') + '</div>';
  }
  /* ============================================================
   * 受診の「その後どうなったか」（v1.28）
   * 記録→受診→その後 がつながるのは飼い主の手元だけ。将来のデータベースの土台になる。
   * ============================================================ */
  const OUTCOMES = [['better', 'よくなった'], ['same', '変わらない'], ['worse', '悪くなった'], ['again', 'また受診した']];
  function outcomeDue(pet) {
    const from = toLocalInput(new Date(Date.now() - 30 * 86400000)).slice(0, 10);
    const to = toLocalInput(new Date(Date.now() - 3 * 86400000)).slice(0, 10);
    return db.visits.filter((v) => v.petId === pet.id && !v.outcome && v.date >= from && v.date <= to)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
  }
  function outcomeAskHtml(pet) {
    const v = outcomeDue(pet);
    if (!v) return '';
    const d = v.date.slice(5).replace('-', '月') + '日';
    return '<section class="card outcome-ask"><h2>' + esc(d) + 'の受診のあと、どうなりましたか？</h2>' +
      '<p class="muted small">あとから先生に伝えるときに役立ちます。1回だけお聞きします。</p>' +
      '<div class="oc-row">' + OUTCOMES.map((o) =>
        '<button type="button" class="btn ghost small" data-action="setOutcome" data-id="' + esc(v.id) + '" data-state="' + o[0] + '">' + esc(o[1]) + '</button>').join('') +
      '</div><button type="button" class="link" data-action="setOutcome" data-id="' + esc(v.id) + '" data-state="skip">いまは答えない</button></section>';
  }

  /* ============================================================
   * クラウドバックアップ（v1.28・無料）
   * 端末で暗号にしてから預ける。合言葉は端末の中だけ＝サーバーは中身を読めない。
   * ============================================================ */
  const BK = window.PAWCARE_BACKUP;
  let bkBusy = false;
  function bkInfo() { return (db.settings && db.settings.cloudBackup) || { at: 0, bytes: 0 }; }
  function bkSave(patch) {
    return commit(() => { db.settings.cloudBackup = Object.assign({ at: 0, bytes: 0 }, db.settings.cloudBackup || {}, patch); });
  }
  function bkPush(manual) {
    if (!BK || !signedIn() || bkBusy) return;
    bkBusy = true;
    BK.push(account().session, JSON.stringify(db)).then((r) => {
      bkSave({ at: Math.floor(Date.now() / 1000), bytes: r.bytes || 0 });
      if (manual) toast('預けました');
    }).catch((e) => {
      if (manual) toast(e && e.code === 'nokey' ? '合言葉をもう一度決めてください' : e && e.code === 'bad_blob' ? 'データが大きすぎます' : '預けられませんでした');
    }).then(() => { bkBusy = false; if (manual) rerender(); });
  }
  /* 記録が変わったら、1日1回まで自動で預ける */
  function bkAuto() {
    if (!BK || !signedIn() || !bkInfo().at) return;
    if (Math.floor(Date.now() / 1000) - bkInfo().at < 86400) return;
    bkPush(false);
  }
  function cloudBackupHtml() {
    if (!SERVER_READY) return comingSoonHtml('クラウドバックアップ', '2027年1月に始める予定です。それまでは、「ファイルに書き出す」でバックアップを保存してください。');
    if (!BK || !AC) return '';
    const inf = bkInfo();
    const h = '<section class="card"><h2>' + ic('card', 'h-ic') + ' クラウドバックアップ <span class="tag ok">無料</span></h2>';
    if (!signedIn()) {
      return h + '<p class="muted small">端末が壊れても記録を戻せるように、暗号にしてから預けます。<strong>中身はことぽすとにも読めません。</strong>使うにはメールでのログインが必要です。</p>' +
        '<button type="button" class="btn ghost block" data-nav="account">メールでログインする</button></section>';
    }
    if (!inf.at) {
      return h + '<p class="muted small">端末が壊れても記録を戻せるように、暗号にしてから預けます。<strong>中身はことぽすとにも読めません。</strong></p>' +
        '<form data-form="bkSetup"><label class="field"><span>合言葉（8文字以上）</span>' +
        '<input type="password" name="pass" minlength="8" maxlength="128" autocomplete="new-password" required></label>' +
        '<p class="notice-small">この合言葉は端末の中だけに保存されます。<strong>忘れると、こちらでも元に戻せません。</strong>紙に控えておいてください。</p>' +
        '<button type="submit" class="btn primary block">はじめる</button></form>' +
        '<button type="button" class="btn ghost block" data-action="bkRestore">別の端末で預けたぶんを取り出す</button></section>';
    }
    const d = new Date(inf.at * 1000);
    return h + '<p class="small">最後に預けたのは ' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') +
      '（' + Math.max(1, Math.round(inf.bytes / 1024)) + 'KB）です。</p>' +
      '<div class="form-actions"><button type="button" class="btn primary block" data-action="bkPush">いま預ける</button>' +
      '<button type="button" class="btn ghost block" data-action="bkRestore">預けたぶんを取り出す</button>' +
      '<button type="button" class="btn ghost block" data-action="bkOff">やめる（預けたぶんを消す）</button></div>' +
      '<p class="muted small">記録を変えたときに、1日1回まで自動で預けます。</p></section>';
  }

  /* ============================================================
   * AIエージェント（v1.28）
   * 送るのは「いま必要な記録の抜粋」だけ。会話は端末にもサーバーにも残さない。
   * ============================================================ */
  const AI = window.PAWCARE_AI;
  let aiState = { task: '', messages: [], busy: false, used: null, cap: null, err: '' };
  function aiReady() { return !!(AI && AC && signedIn()); }
  function aiConsented() { const c = db.settings && db.settings.aiConsent; return !!(c && c.agreed); }
  function petContextText(pet) {
    const sp = speciesOf(pet.species);
    const sex = (D.SEXES || []).reduce((a, x) => (x.id === pet.sex ? x.label : a), '');
    return '【うちの子】' + pet.name + '／' + sp.label + (pet.breed ? '（' + pet.breed + '）' : '') +
      (sex ? '／' + sex : '') + (pet.birthday ? '／' + ageText(pet.birthday) : '') + (pet.weight ? '／' + pet.weight + 'kg' : '');
  }
  function logsContextText(pet) {
    const from = toLocalInput(new Date(Date.now() - 60 * 86400000)).slice(0, 10);
    const list = logsSorted(db.logs.filter((l) => l.petId === pet.id && l.datetime.slice(0, 10) >= from)).slice(0, 80);
    if (!list.length) return '【最近の記録】ありません。';
    let out = '【最近の記録（新しい順）】\n', n = 0;
    for (const l of list) {
      const c = categoryOf(l.category);
      const line = l.datetime.slice(5, 16).replace('T', ' ') + ' ' + c.label + (l.value ? ' ' + valueText(l.category, l.value, true) : '') + (l.memo ? ' ' + l.memo : '') + '\n';
      if (n + line.length > 8000) break;
      out += line; n += line.length;
    }
    return out;
  }
  function aiBuildFirst(task, text, pet) {
    let body = task.lead + (text || '（入力なし）') + '\n\n';
    if (task.needPet || task.needLogs) body += petContextText(pet) + '\n';
    if (task.needLogs) body += logsContextText(pet);
    return body;
  }
  function aiSend(text) {
    const pet = activePet();
    if (!pet || !aiReady() || aiState.busy) return;
    const task = AI.taskOf(aiState.task);
    const first = !aiState.messages.length;
    const content = first ? aiBuildFirst(task, text, pet) : text;
    aiState.messages.push({ role: 'user', content: content, shown: text });
    aiState.busy = true; aiState.err = '';
    rerender();
    AI.chat(account().session, aiState.messages.map((m) => ({ role: m.role, content: m.content })))
      .then((r) => {
        aiState.messages.push({ role: 'assistant', content: r.text, shown: r.text });
        aiState.used = r.used; aiState.cap = r.cap;
      })
      .catch((e) => {
        aiState.messages.pop();
        aiState.err = e && e.code === 'quota' ? 'quota' : e && e.code === 'ai_not_configured' ? 'notready'
          : e && e.status === 401 ? 'login' : e && e.code === 'offline' ? 'offline' : 'error';
        if (e && typeof e.used === 'number') { aiState.used = e.used; aiState.cap = e.cap; }
      })
      .then(() => { aiState.busy = false; rerender(); });
  }
  /* 残り回数。使い切ったときだけ、1回だけ静かにプランを案内する */
  function aiLeft() {
    if (aiState.used === null || aiState.cap === null) return null;
    return Math.max(0, aiState.cap - aiState.used);
  }
  function aiLeftHtml() {
    const left = aiLeft();
    if (left === null) return '';
    if (left > 0) return '<p class="ai-left">今月あと<strong>' + left + '回</strong>つかえます</p>';
    return '<section class="card ai-out"><h2>今月のぶんを使いきりました</h2>' +
      '<p class="muted small">来月1日にまた' + aiState.cap + '回つかえます。記録・緊急時の案内など、ほかの機能はそのままお使いいただけます。</p>' +
      (currentPlan() === 'free' ? '<button type="button" class="btn ghost block" data-nav="plans">プロプランだと月300回つかえます</button>' : '') + '</section>';
  }
  function renderAI() {
    if (!SERVER_READY) return '<h1 class="page-title">AIにたのむ</h1>' + comingSoonHtml('AIにたのむ', '2027年1月に始める予定です。それまでは、ワンタップ記録と「体調が気になる」（問診メモ）をお使いください。');
    const pet = activePet();
    let html = '<h1 class="page-title">' + ic('stetho', 'h-ic') + ' AIにたのむ</h1>';
    if (!pet) return html + '<section class="card"><p>まず、うちの子を登録してください。</p><button type="button" class="btn primary block" data-action="newPet">＋ うちの子を登録</button></section>';
    if (!AI || !AC) return html + '<section class="card"><p>この版ではまだ使えません。</p></section>';
    if (!signedIn()) {
      return html + '<section class="card"><h2>メールでログインすると使えます</h2>' +
        '<p class="muted small">AIはサーバーごしに動くため、ログインが必要です。無料プランでも<strong>月5回まで</strong>お試しいただけます。</p>' +
        '<button type="button" class="btn primary block" data-nav="account">メールでログインする</button></section>';
    }
    if (!aiConsented()) {
      return html + '<section class="card"><h2>はじめに、ひとつだけ確認させてください</h2>' +
        '<p>たのんだときだけ、記録の一部をAIの会社（Anthropic）に送ります。ことぽすとのサーバーは、送った内容を<strong>保存しません</strong>。</p>' +
        privacyMore('<ul class="plan-items"><li>送るもの：うちの子のプロフィールと、最近60日の記録の抜粋</li>' +
        '<li>送る道すじ：この端末 → ことぽすとのサーバー（保存しない）→ AIの会社（Anthropic）</li>' +
        '<li>送るとき：AIにたのんだときだけです。ふだんは送りません</li>' +
        '<li>AIを使わなければ、何も送られません</li></ul>' +
        '<p class="small">くわしくは <button type="button" class="link" data-nav="legal">プライバシーポリシー</button> をご覧ください。</p>', '送るものをくわしく見る') +
        '<p class="small">同意しなくても、記録・緊急時の案内など、ほかの機能はすべて使えます。</p>' +
        '<button type="button" class="btn primary block" data-action="aiConsent">わかりました。AIを使います</button>' +
        '<button type="button" class="btn ghost block" data-nav="home">やめておく</button></section>';
    }
    const task = aiState.task ? AI.taskOf(aiState.task) : null;
    if (!task) {
      html += '<section class="card"><h2>何をしますか？</h2><div class="ai-tasks">' +
        AI.TASKS.map((t) => '<button type="button" class="tile" data-action="aiPick" data-task="' + esc(t.id) + '">' +
          '<span class="tile-ic" aria-hidden="true">' + ic(t.icon) + '</span>' + esc(t.label) + '</button>').join('') +
        '</div></section>' +
        '<p class="notice-small">病気の判断とお薬の量には答えません。不安なときは動物病院へ。</p>';
      html += aiLeftHtml();
      return html;
    }
    html += '<section class="card"><div class="row-between"><h2>' + esc(task.label) + '</h2>' +
      '<button type="button" class="link" data-action="aiReset">やめる</button></div>';
    html += '<div class="ai-log">' + aiState.messages.map((m) =>
      '<div class="ai-msg ' + (m.role === 'user' ? 'me' : 'ai') + '">' + esc(m.shown || '').replace(/\n/g, '<br>') + '</div>').join('') +
      (aiState.busy ? '<div class="ai-msg ai busy">考えています…</div>' : '') + '</div>';
    if (aiState.err) {
      const msg = { quota: '', notready: 'いまAIの準備中です。',
        login: 'もう一度ログインしてください。', offline: 'いまサーバーにつながりません。', error: 'うまくいきませんでした。もう一度お試しください。' }[aiState.err];
      if (msg) html += '<div class="alert warn">' + esc(msg) + '</div>';
    }
    if (!aiState.busy) {
      html += '<form data-form="aiSend"><label class="field"><span class="sr-only">AIへのお願い</span>' +
        '<textarea name="text" rows="3" maxlength="2000" placeholder="' + esc(task.hint) + '"></textarea></label>' +
        '<button type="submit" class="btn primary block">' + (aiState.messages.length ? '送る' : 'たのむ') + '</button></form>';
    }
    html += '</section>';
    html += aiLeftHtml();
    html += '<p class="notice-small">AIの答えは下書きです。病気の判断はしていません。気になるときは動物病院にご相談ください。</p>';
    return html;
  }

  /* 着せかえ（v1.11）：選んだ値は一覧のidだけを保存する */
  function renderAvatar() {
    const A = window.PAWCARE_AVATAR;
    const pet = activePet();
    if (!pet) { location.hash = '#/home'; return ''; }
    const s = A.settings(pet);
    const bg = A.find(A.BG, s.bg);
    const sw = (k, list, colors) => '<div class="swatches" role="radiogroup">' + list.map((o) =>
      '<button type="button" role="radio" aria-checked="' + (s[k] === o.id) + '" class="sw' + (colors ? ' color' : '') + (!colors && o.a ? ' tint' : '') + (s[k] === o.id ? ' on' : '') + '" data-action="avSet" data-k="' + k + '" data-v="' + o.id + '"' +
      (colors ? ' style="--sw:' + o.hex + '" aria-label="' + esc(o.label) + '"><span></span>' : (o.a ? ' style="--sw:' + o.a + '">' : '>') + esc(o.label)) + '</button>').join('') + '</div>';
    return '<h1 class="page-title">' + ic('palette', 'h-ic') + ' きせかえ</h1>' +
      '<section class="stage small" style="--bg-a:' + bg.a + ';--bg-b:' + bg.b + '"><div class="av-btn">' + A.html(pet, { size: 160, label: pet.name + 'のアバター' }) + '</div><div class="stage-name"><h1>' + esc(pet.name) + '</h1></div></section>' +
      '<section class="card avatar-edit">' +
      (!A.photoUrl(pet) && A.LOOKS[pet.species] && A.LOOKS[pet.species].length > 1 ? '<h2>すがた</h2>' + lookSw(pet, A, s) : '') +
      (A.look(pet).acc && !A.photoUrl(pet) ? '<p class="small muted">このすがたは、はじめから小物をつけています。</p>' : '<h2>アクセサリー</h2>' + sw('acc', A.ACCS) +
      (s.acc !== 'none' ? '<h2>' + (s.acc === 'crown' ? '宝石の色' : 'アクセサリーの色') + '</h2>' + sw('accColor', A.COLORS, true) : '')) +
      '<h2>はいけい</h2>' + sw('bg', A.BG) + '</section>' +
      '<section class="card avatar-photo"><h2>アイコンの写真</h2>' +
      (pet.photoId && PH && PH.urlSync(pet.photoId)
        ? '<div class="av-photo-row"><img class="av-photo" src="' + esc(PH.urlSync(pet.photoId)) + '" alt="' + esc(pet.name) + 'の写真"><p class="small">ホームやうちの子の一覧で、この写真が' + esc(pet.name) + 'のすがたになります。</p></div>' +
          '<label class="btn ghost block file-btn">写真を変える<input type="file" accept="image/*" data-avatar-input class="sr-only"></label>' +
          '<button type="button" class="btn ghost block" data-action="clearPetPhoto">イラストに戻す</button>'
        : '<p class="small">うちの子の写真を、ホームで動くすがたや一覧のアイコンにできます。写真の上にもアクセサリーをのせられます。</p>' +
          '<label class="btn ghost block file-btn">' + ic('camera') + ' 写真をえらぶ<input type="file" accept="image/*" data-avatar-input class="sr-only"></label>') +
      '<p class="muted small">写真はこの端末の中にだけ保存されます。共有のQRやバックアップには入りません。</p></section>' +
      '<button type="button" class="btn primary block" data-nav="home">できた！</button>' +
      '<button type="button" class="btn ghost block" data-action="shareAvatar">' + ic('camera') + ' この子をじまんする</button>';
  }

  /* じまん画像：アバター・名前・レベル・連続記録だけを載せる（健康の情報は入れない） */
  function avatarImageBlob(pet) {
    const A = window.PAWCARE_AVATAR;
    const bg = A.find(A.BG, A.settings(pet).bg);
    const g = gameStats(), L = levelOf(g.exp);
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const grd = c.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, bg.a); grd.addColorStop(1, bg.b);
    c.fillStyle = grd; c.fillRect(0, 0, W, H);
    return new Promise((resolve, reject) => {
      A.draw(c, pet, (W - 760) / 2, 170, 760).then(() => {
        const font = '"Hiragino Maru Gothic ProN", "Hiragino Sans", "Noto Sans JP", sans-serif';
        c.textAlign = 'center'; c.fillStyle = '#3D3436';
        c.font = 'bold 92px ' + font; c.fillText(pet.name, W / 2, 1060, W - 120);
        c.font = 'bold 50px ' + font; c.fillStyle = '#5b6b67';
        c.fillText('Lv.' + L.lv + (g.streak.current ? '　連続' + g.streak.current + '日 記録中' : '') , W / 2, 1150, W - 120);
        c.font = 'bold 40px ' + font; c.fillStyle = '#1F5C46'; c.fillText('ことぽすと', W / 2, 1270);
        cv.toBlob((b) => b ? resolve(b) : reject(new Error('画像を作れませんでした')), 'image/png');
      }).catch(() => reject(new Error('画像を作れませんでした')));
    });
  }

  /* 飼い方のめやす（v1.10）：動物ごとの基本の環境＋品種ごとの由来・歴史 */
  /* ============================================================
   * 使い方チュートリアル（ADR-051）
   * ============================================================ */
  function questState() {
    const t = db.settings.tour || { q: {}, hide: false, lock: false };
    const q = t.q || {};
    const ok = (n) => !!q[n] || (n === 1 && db.pets.length > 0);
    const cleared = QUESTS.filter((m) => ok(m.n));
    const cur = QUESTS.find((m) => !ok(m.n)) || null;
    return { n: cleared.length, all: QUESTS.length, done: !cur, cur: cur, ok: ok, hide: !!t.hide, lock: !!t.lock && !!cur };
  }
  /* 画面に案内を出すか：鍵のある人はいつも、これまでの人は「はじめる」を押したあと */
  function questShowing() {
    const st = questState();
    return db.pets.length > 0 && !st.done && (st.lock || (questFollow && !st.hide));
  }
  function tourLocked(v) {
    const st = questState();
    if (!st.lock || TOUR_LOCKABLE.indexOf(v) < 0) return false;
    return !(v === 'reminders' && st.cur && st.cur.n === 8);
  }
  function viewName(v) { return { weight: '体重', nutrition: 'ごはん', reminders: '予定', visits: '受診の記録', book: '健康手帳', guide: '飼い方のめやす', avatar: 'きせかえ' }[v] || ''; }
  function questGoBtn(m, label, cls) {
    return '<button type="button" class="' + (cls || 'btn primary') + '" data-action="tourGo" data-to="' + m.n + '">' + esc(label) + '</button>';
  }
  function questDots(st) {
    return '<div class="q-dots" aria-hidden="true">' + QUESTS.map((m) => '<span class="' + (st.ok(m.n) ? 'done' : st.cur && st.cur.n === m.n ? 'now' : '') + '">' + (st.ok(m.n) ? ic('check') : m.n) + '</span>').join('') + '</div>';
  }
  function lockedPageHtml(v) {
    const st = questState();
    return '<section class="card locked-page"><p class="lp-ic" aria-hidden="true">' + ic('lock') + '</p><h1>「' + esc(viewName(v)) + '」はまだひらいていません</h1>' +
      '<p>使い方チュートリアルの8つのクエストをクリアすると、ひらきます。</p>' +
      (st.cur ? '<p class="muted small">いまのクエスト：' + st.cur.n + '「' + esc(st.cur.title) + '」</p>' + questGoBtn(st.cur, 'クエストへ ›', 'btn primary block') : '') +
      '<button type="button" class="btn ghost block" data-nav="tour">クエストマップ</button>' +
      '<p class="muted small">緊急時・問診・もしもカード・記録・設定は、いつでも使えます。</p></section>';
  }
  /* 画面の中の「まだひらいていない画面への入口」に鍵の印をつける */
  function decorateLocks() {
    $app.querySelectorAll('[data-nav]').forEach((el) => {
      const lk = tourLocked(el.dataset.nav);
      el.classList.toggle('is-locked', lk);
      const b = el.querySelector(':scope > .lock-badge');
      if (lk && !b) el.insertAdjacentHTML('beforeend', '<span class="lock-badge" aria-hidden="true">' + ic('lock') + '</span>');
      else if (!lk && b) b.remove();
      if (lk) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled');
    });
  }
  /* 「ここをタップ」の指さし。いまのクエストと画面から、押してほしい所をひとつ選ぶ */
  function questSpotTarget() {
    const st = questState();
    const show = st.cur && (st.cur.n === 1 ? !db.pets.length : questShowing());
    if (!show) return null;
    const sheetOpen = !$sheet.hidden;
    const inSheet = (sel) => $sheetBody.querySelector(sel);
    const v = currentView;
    switch (st.cur.n) {
      case 1: return sheetOpen ? inSheet('form[data-form=pet] button[type=submit]') : $app.querySelector('[data-action=newPet]');
      case 2: return sheetOpen ? inSheet('[data-action=quick]') : (v === 'home' ? document.getElementById('fab') : document.querySelector('.bottom-nav [data-nav=home]'));
      case 3: return sheetOpen ? null : (v === 'logs' ? $app.querySelector('.log-item') : document.querySelector('.bottom-nav [data-nav=logs]'));
      case 4: return sheetOpen ? null : (v === 'interview' ? $app.querySelector('.iv-card .choice, .iv-card .iv-symptoms .chip') : document.querySelector('.bottom-nav [data-nav=interview]'));
      case 5: return sheetOpen ? inSheet('form[data-form=share] button[type=submit]') : (v === 'pets' ? $app.querySelector('[data-action=openShare]') : document.querySelector('.bottom-nav [data-nav=pets]'));
      case 6: return sheetOpen ? null : (v === 'home' ? $app.querySelector('.card-tile') : null);
      case 7: return sheetOpen ? null : document.querySelector('.header-emergency');
      case 8: return sheetOpen ? inSheet('form[data-form=reminder] button[type=submit]') : (v === 'reminders' ? $app.querySelector('[data-action=newReminder]') : v === 'home' ? $app.querySelector('[data-nav=reminders]') : null);
    }
    return null;
  }
  function applyQuestSpot() {
    document.querySelectorAll('.spot').forEach((e) => e.classList.remove('spot'));
    document.querySelectorAll('.tap-tag').forEach((e) => e.remove());
    const el = questSpotTarget();
    if (!el) return;
    el.classList.add('spot');
    if (getComputedStyle(el).position === 'static') el.classList.add('spot-rel');
    el.insertAdjacentHTML('beforeend', '<span class="tap-tag" aria-hidden="true">ここをタップ</span>');
  }
  /* クエストをクリアする。順番どおり、いまのクエストだけ */
  function questDone(n) {
    const st = questState();
    if (!storageOk || !st.cur || st.cur.n !== n) return;
    if (!commit(() => { if (!db.settings.tour) db.settings.tour = { q: {}, hide: false, lock: false }; db.settings.tour.q[n] = Date.now(); })) return;
    const st2 = questState();
    /* 緊急時・問診・もしもカードの画面では、お祝いもお知らせも出さない */
    const calm = !celebrationAllowed();
    if (st2.done) {
      if (calm) questFinalePending = true; else setTimeout(showQuestFinale, 500);
    } else if (!calm) {
      setTimeout(() => {
        if (!celebrationAllowed()) return;
        /* 次の行き先は「ここをタップ」とホームの札で伝える（お知らせ欄は勲章などのために空けておく） */
        M.stamp('QUEST ' + n + ' クリア！');
      }, 250);
    }
    setTimeout(() => { if ($sheet.hidden) rerender(); else applyQuestSpot(); }, 0);
  }
  function questGo(n) {
    const m = QUESTS.find((x) => x.n === n);
    if (!m) return;
    questFollow = true;
    if (!$sheet.hidden) closeSheet();
    if (m.go === 'interview' && iv && iv.step === STEP_TITLES.length - 1 && iv.savedId) iv = null;
    go(m.go);
  }
  function showQuestFinale() {
    if (document.querySelector('.quest-finale')) return;
    const pet = activePet();
    const A = window.PAWCARE_AVATAR;
    const box = document.createElement('div');
    box.className = 'quest-finale'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'チュートリアル クリア');
    box.innerHTML = '<div class="qf-inner"><p class="qf-kicker">ALL CLEAR</p>' + (pet && A ? '<div class="qf-av">' + A.html(pet, { size: 120, label: pet.name + 'のアバター' }) + '</div>' : '') +
      '<span class="paw-stamp" aria-hidden="true">' + M.pawStamp + '</span><h2>ことぽすと、使いこなせたね</h2><p>8つのクエストを全部クリア。すべての画面がひらきました。<br>勲章「ことぽすと博士」を獲得！</p>' +
      (pet ? '<p class="qf-say">' + esc(pet.name) + '「ぼくの記録、よろしくね。」</p>' : '') +
      '<button type="button" class="btn primary block" data-action="questFinaleClose">はじめる</button></div>';
    document.body.appendChild(box);
    questFollow = false;
    box.querySelector('button').focus();
    /* はんこはダイアログの右上に1つだけ。押す瞬間に音と振動 */
    setTimeout(() => { if (document.querySelector('.quest-finale') && celebrationAllowed()) { M.sound('stamp', soundOn()); if (hapticOn()) M.haptic('stamp'); } }, 860);
    rerender();
  }
  function questBarHtml() {
    const st = questState();
    if (!st.cur) return '';
    const here = st.cur.go === currentView;
    return '<section class="quest-bar" aria-label="使い方チュートリアル"><p class="qb-kicker">QUEST ' + st.cur.n + ' / ' + st.all + '</p><p class="qb-title">' + esc(st.cur.title) + '</p>' +
      '<p class="qb-guide"><span class="qb-ic" aria-hidden="true">' + ic('paw') + '</span>' + esc(here && st.cur.here ? st.cur.here : st.cur.guide) + '</p><div class="tb-actions">' +
      (here ? '<button type="button" class="btn primary small" data-action="questScroll">タップする場所を見る ↓</button>' : questGoBtn(st.cur, 'クエストの場所へ ›', 'btn primary small')) + '<button type="button" class="link small" data-nav="tour">クエストマップ</button></div></section>';
  }
  function questTileHtml() {
    const st = questState();
    if (st.hide && !st.lock) return '';
    if (st.done) {
      return '<section class="tile wide quest-tile done"><p class="qt-kicker">ALL CLEAR</p><h3>' + ic('crown') + ' ことぽすと、使いこなせたね</h3>' + questDots(st) +
        '<div class="tt-actions"><button type="button" class="btn ghost small" data-nav="tour">クエストマップ</button><button type="button" class="link small" data-action="tourHide">ホームに出さない</button></div></section>';
    }
    return '<section class="tile wide quest-tile"><p class="qt-kicker">使い方チュートリアル　QUEST ' + st.cur.n + ' / ' + st.all + '</p><h3>' + esc(st.cur.title) + '</h3>' +
      '<p class="qt-desc">' + esc(st.cur.desc) + '</p>' + questDots(st) +
      '<div class="tt-actions">' + (st.cur.n === 2 ? '<button type="button" class="btn primary small" data-action="quickSheet">＋を押してみる ›</button>' : questGoBtn(st.cur, 'つづける ›', 'btn primary small')) + '<button type="button" class="link small" data-nav="tour">クエストマップ</button>' +
      (st.lock ? '' : '<button type="button" class="link small" data-action="tourHide">ホームに出さない</button>') + '</div></section>';
  }
  function renderTour() {
    const st = questState();
    let html = '<h1 class="page-title">' + ic('pin', 'h-ic') + ' クエストマップ</h1>';
    html += '<section class="card"><p>8つのクエストで、ことぽすとの使い方をひと通り体験できます。<strong>やってみるとクリア</strong>、クリアすると次のクエストへ進めます。</p>' +
      '<div class="gb-track big"><span style="width:' + Math.round(st.n / st.all * 100) + '%"></span></div><p class="muted small">' + st.n + ' / ' + st.all + (st.done ? '　ALL CLEAR！' : '') + '</p></section>';
    if (!db.pets.length) html += '<p class="muted small">ホームの「＋ うちの子を登録」から始めましょう。</p>';
    html += '<ol class="tour-list">' + QUESTS.map((m) => {
      const ok = st.ok(m.n), now = st.cur && st.cur.n === m.n;
      return '<li class="tour-item' + (ok ? ' done' : now ? ' now' : ' locked') + '"><span class="ti-ic" aria-hidden="true">' + (ok ? ic('check') : now ? m.n : ic('lock')) + '</span><span class="ti-txt"><b>' + esc(m.title) + '</b><small>' + esc(m.desc) + '</small></span>' +
        (now && db.pets.length ? questGoBtn(m, 'いく', 'btn primary small') : !ok ? '<span class="ti-lock">まだ</span>' : '') +
        '<span class="sr-only">' + (ok ? '（クリア）' : now ? '（いまのクエスト）' : '（まだ）') + '</span></li>';
    }).join('') + '</ol>';
    if (st.lock) html += '<p class="muted small">はじめての方は、8つのクエストをクリアすると「体重」「ごはん」「予定」「受診の記録」「健康手帳」「飼い方のめやす」「きせかえ」がひらきます。緊急時・問診・もしもカード・記録・設定は、いつでも使えます。</p>' +
      '<p class="small"><button type="button" class="link small" data-action="tourUnlockAll">チュートリアルをとばして、ぜんぶひらく</button></p>';
    else html += '<p class="small"><button type="button" class="link small" data-action="' + (st.hide ? 'tourShow' : 'tourHide') + '">' + (st.hide ? 'ホームにクエストを出す' : 'ホームにクエストを出さない') + '</button></p>';
    return html;
  }

  function renderGuide() {
    const C = window.PAWCARE_CARE;
    const pet = activePet();
    if (!guideSel.species) { guideSel.species = pet ? pet.species : 'dog'; guideSel.breed = pet && C.BREEDS[pet.species] && C.BREEDS[pet.species][pet.breed] ? pet.breed : ''; }
    const sp = guideSel.species;
    const breeds = Object.keys(C.BREEDS[sp] || {});
    const g = C.get(sp, guideSel.breed);
    const sLabel = speciesOf(sp).label;
    let html = '<h1 class="page-title">' + ic('guide', 'h-ic') + ' 飼い方のめやす</h1>';
    html += '<section class="card"><div class="guide-pick"><label>動物<select data-guide="species">' + optionsHtml(D.SPECIES, sp) + '</select></label>' +
      '<label>品種<select data-guide="breed">' + optionsHtml(breeds.map((b) => ({ id: b, label: b })), guideSel.breed, '（動物の基本だけ見る）') + '</select></label></div>' +
      (pet ? '<p class="small muted">はじめは「' + esc(pet.name) + '」の種類・品種を表示しています。</p>' : '') + '</section>';
    const rows = [['temp', '温度', g.temp], ['water', '湿度', g.humid], ['bowl', 'ごはん', g.food], ['bed', 'すみか', g.bed], ['paw', 'くらし', g.habit]];
    html += '<section class="card guide-env"><h2>' + esc(guideSel.breed || sLabel) + 'の暮らしのめやす</h2><dl class="guide-dl">' +
      rows.map((r) => '<div><dt><span class="care-ic" aria-hidden="true">' + ic(r[0]) + '</span>' + esc(r[1]) + '</dt><dd>' + esc(r[2]) + '</dd></div>').join('') + '</dl></section>';
    if (g.breed) {
      html += '<section class="card guide-breed"><h2>' + esc(guideSel.breed) + 'について</h2>' +
        (g.breed.care ? '<p class="label">気をつけたいこと</p><p>' + esc(g.breed.care) + '</p>' : '') +
        '<p class="label">原産・ルーツ</p><p>' + esc(g.breed.origin) + '</p>' +
        privacyMore('<p>' + esc(g.breed.history) + '</p>', guideSel.breed + 'の歴史（読みもの）') + '</section>';
    }
    /* ADR-055：歴史は読みものなので、たたむ */
    html += privacyMore('<p>' + esc(g.history) + '</p>', sLabel + 'と人の歴史（読みもの）');
    html += '<p class="small muted guide-note">一般的なめやすです。体調が気になるときは、動物病院に相談してください。</p>' +
      privacyMore('<p>獣医師による監修を準備中です。年齢・季節・体調・個体によって、合う環境は変わります。</p>' +
        (D.DOG_CAT.indexOf(sp) < 0 ? '<p>' + esc(sLabel) + 'は、お店や病院によって勧める環境が違うこともあります。迎えたお店や、' + esc(sLabel) + 'を診られる動物病院でも確認してください。</p>' : ''), 'このめやすについて');
    return html;
  }

  function renderAbout() { return PG ? PG.aboutHtml() : ''; }
  function renderLegal() { return PG ? PG.legalHtml() : ''; }
  function renderPlans() { return '<h1 class="page-title">' + ic('star', 'h-ic') + ' プラン</h1>' + plansHtml(); }
  function upsellHtml(kind) {
    const t = kind === 'family' ? [ic('family'), 'ファミリープラン（準備中）なら、家族4人で記録を自動で共有できます。'] : [ic('star'), 'プロプラン（準備中）なら、AIがフードの写真から成分を読み取り、毎日のごはんを見守ります。'];
    return '<button type="button" class="upsell" data-nav="plans"><span class="nr-ic" aria-hidden="true">' + t[0] + '</span><span>' + esc(t[1]) + '</span><span class="chev" aria-hidden="true">›</span></button>';
  }

  /* 広告枠（無料プランだけ・必ず「PR」表示・命に関わる画面やAIの結果には出さない） */
  const AD_SLOTS = ['home', 'logs'];
  function adSlotHtml(slot) {
    /* 1画面に1枠だけ。記録の中身には連動させず、「場面」だけでしぼる（ADR-034） */
    const pet = activePet();
    const fresh = !!(pet && pet.createdAt && Date.now() - Date.parse(pet.createdAt) < 60 * 86400000);
    const fits = (a) => !a.when || a.when === 'always' || (a.when === 'newPet' && fresh);
    const ads = (D.ADS || []).filter((a) => a.slots && a.slots.indexOf(slot) >= 0 && /^https:\/\//.test(a.url) && fits(a));
    if (AD_SLOTS.indexOf(slot) < 0 || !ads.length || currentPlan() !== 'free') return '';
    const a = ads[(new Date().getDate()) % ads.length];
    return '<a class="card ad-card" href="' + esc(a.url) + '" target="_blank" rel="sponsored noopener noreferrer"><span class="ad-label">PR</span><span class="ad-title">' + esc(a.title) + '</span><span class="muted small">' + esc(a.text || '') + '</span><span class="ad-sponsor">提供：' + esc(a.sponsor || '') + '</span></a>';
  }
  /* ============================================================
   * アカウントと課金（v1.27）
   * ・サーバーが持つのは「このメールの人のプラン」だけ。健康の記録は送らない。
   * ・札（エンタイトルメント）は控え。切れても無料の機能と命に関わる機能は必ず使える。
   * ============================================================ */
  const AC = window.PAWCARE_ACCOUNT;
  /* サーバー（api.kotopost.jp）を用意するまで、ログイン・AI・クラウドバックアップは「準備中」と出す（ADR-038）。
   * 用意できたら下の false を true にするだけで、元の画面に戻る。
   * 画面のテストでは window.PAWCARE_SERVER_READY = true を先に入れて、サーバーありの動きも確かめる。 */
  const SERVER_READY = false || window.PAWCARE_SERVER_READY === true;
  function comingSoonHtml(title, text) {
    return '<section class="card"><h2>' + esc(title) + ' <span class="tag warn">準備中</span></h2><p class="muted small">' + esc(text) + '</p></section>';
  }
  const ENT_GRACE_DAYS = 14;   /* 圏外が続いても、この日数までは前の札で使える */
  /* 事業者の情報（氏名・所在地・電話）が入るまで、申し込みの導線は出さない。
   * 特定商取引法の表記がそろっていない状態で売り始めないための歯止め。 */
  function billingOpen() {
    if (!SERVER_READY) return false;
    const o = PG && PG.OWNER;
    return !!(AC && o && o.name && o.address && o.phone);
  }
  function account() { return (db.settings && db.settings.account) || { email: '', session: '', ent: null, at: 0 }; }
  function signedIn() { return !!account().session; }
  function currentPlan() {
    const a = account();
    const e = a.ent;
    if (!e || (e.plan !== 'pro' && e.plan !== 'family')) return 'free';
    const t = Math.floor(Date.now() / 1000);
    if (e.exp && t > e.exp + ENT_GRACE_DAYS * 86400) return 'free';
    return e.plan;
  }
  function isPaid() { return currentPlan() !== 'free'; }
  function saveAccount(patch) {
    return commit(() => {
      const a = Object.assign({ email: '', session: '', ent: null, at: 0 }, db.settings.account || {}, patch);
      db.settings.account = a;
    });
  }
  function applyAuth(res) {
    const e = res && res.entitlement;
    return saveAccount({
      email: String((res && res.email) || ''),
      session: String((res && res.session) || ''),
      ent: e ? { plan: e.plan, status: e.status, periodEnd: e.periodEnd || 0, exp: e.exp || 0 } : null,
      at: Math.floor(Date.now() / 1000)
    });
  }
  /* 1日に1回、静かに札を更新する（失敗しても何も言わない） */
  let refreshing = false;
  function refreshEntitlement(force) {
    const a = account();
    if (!AC || !a.session || refreshing) return;
    const t = Math.floor(Date.now() / 1000);
    if (!force && a.at && t - a.at < 86400) return;
    refreshing = true;
    AC.refresh(a.session).then((res) => { applyAuth(res); rerender(); })
      .catch((err) => { if (err && err.status === 401) saveAccount({ session: '', ent: null }); })
      .then(() => { refreshing = false; });
  }

  /* ============================================================
   * イベント処理
   * ============================================================ */
  const actions = {
    closeBanner: () => { $banner.hidden = true; },
    tourGo: (el) => questGo(+el.dataset.to),
    questScroll: () => { const el = document.querySelector('#app .spot, #sheet .spot'); if (el) el.scrollIntoView({ block: 'center', behavior: M.reduced() ? 'auto' : 'smooth' }); },
    questFinaleClose: () => { const b = document.querySelector('.quest-finale'); if (b) b.remove(); document.querySelectorAll('.confetti').forEach((x) => x.remove()); },
    tourUnlockAll: () => { if (commit(() => { db.settings.tour.lock = false; })) { rerender(); questFollow = false; applyQuestSpot(); toast('すべての画面をひらきました'); } },
    tourHide: () => { if (commit(() => { db.settings.tour.hide = true; })) { rerender(); questFollow = false; applyQuestSpot(); toast('使い方チュートリアルは「設定」からいつでも開けます'); } },
    tourShow: () => { if (commit(() => { db.settings.tour.hide = false; })) { rerender(); toast('ホームにクエストを出しました'); } },
    newPet: () => openPetForm({}),
    editPet: (el) => openPetForm(getPet(el.dataset.id)),
    deletePet: (el) => {
      const p = getPet(el.dataset.id);
      if (!p) return;
      const n = db.logs.filter((l) => l.petId === p.id).length;
      if (!confirm(p.name + 'を削除しますか？\n記録' + n + '件と予定も一緒に削除されます。この操作は取り消せません。')) return;
      if (commit(() => {
        db.pets = db.pets.filter((x) => x.id !== p.id);
        db.logs = db.logs.filter((l) => l.petId !== p.id);
        db.reminders = db.reminders.filter((r) => r.petId !== p.id);
        db.foods = db.foods.filter((f) => f.petId !== p.id);
        db.visits = db.visits.filter((v) => v.petId !== p.id);
        db.care = db.care.filter((c) => c.petId !== p.id);
        db.milestones = db.milestones.filter((c) => c.petId !== p.id);
        if (db.settings.activePetId === p.id) db.settings.activePetId = db.pets[0] ? db.pets[0].id : null;
      })) { toast('削除しました'); rerender(); }
    },
    selectPet: (el) => { if (commit(() => { db.settings.activePetId = el.dataset.id; })) rerender(); },
    aiPick: (el) => { aiState = { task: el.dataset.task, messages: [], busy: false, used: aiState.used, cap: aiState.cap, err: '' }; rerender(); },
    aiReset: () => { aiState = { task: '', messages: [], busy: false, used: aiState.used, cap: aiState.cap, err: '' }; rerender(); },
    aiConsent: () => { if (commit(() => { db.settings.aiConsent = { agreed: true, at: new Date().toISOString() }; })) rerender(); },
    setOutcome: (el) => {
      const v = db.visits.find((x) => x.id === el.dataset.id);
      if (!v) return;
      const st = el.dataset.state;
      if (['better', 'same', 'worse', 'again', 'skip'].indexOf(st) < 0) return;
      if (commit(() => { v.outcome = { state: st, memo: '', at: new Date().toISOString() }; })) {
        if (st !== 'skip') toast('ありがとうございます');
        rerender();
      }
    },
    bkPush: () => bkPush(true),
    bkOff: () => {
      if (!confirm('預けたぶんを消します。端末の記録は消えません。よろしいですか？')) return;
      BK.remove(account().session).catch(() => {});
      BK.forget();
      bkSave({ at: 0, bytes: 0 });
      toast('預けたぶんを消しました'); rerender();
    },
    bkRestore: () => {
      openSheet('預けたぶんを取り出す', '<p class="small">別の端末で預けたデータを、この端末に戻します。<strong>いまこの端末にある記録は、取り出したもので置き換わります。</strong></p>' +
        '<form data-form="bkRestore"><label class="field"><span>合言葉</span><input type="password" name="pass" required maxlength="128" autocomplete="current-password"></label>' +
        '<button type="submit" class="btn primary block">取り出す</button></form>' +
        '<p class="notice-small">合言葉を忘れた場合、こちらでも元に戻せません。</p>');
    },
    acBuy: (el) => openBuyConfirm(el.dataset.plan, el.dataset.period),
    acCheckout: (el) => {
      if (!AC) return;
      if (!signedIn()) { closeSheet(); toast('先にメールでログインしてください'); go('account'); return; }
      el.disabled = true; el.textContent = 'お支払いの画面を開いています…';
      AC.checkout(account().session, el.dataset.plan, el.dataset.period)
        .then((r) => { if (r && /^https:\/\/(checkout\.stripe\.com|billing\.stripe\.com)\//.test(r.url)) location.href = r.url; else toast('お支払いの画面を開けませんでした'); })
        .catch((err) => {
          el.disabled = false; el.textContent = 'この内容で申し込む';
          toast(err && err.status === 401 ? 'もう一度ログインしてください' : 'いまお申し込みできません。時間をおいてお試しください');
        });
    },
    acPortal: (el) => {
      if (!AC || !signedIn()) { go('account'); return; }
      el.disabled = true;
      AC.portal(account().session)
        .then((r) => { if (r && /^https:\/\/billing\.stripe\.com\//.test(r.url)) location.href = r.url; else toast('画面を開けませんでした'); })
        .catch(() => { el.disabled = false; toast('いま開けません。時間をおいてお試しください'); });
    },
    acLogout: () => {
      const a = account();
      if (AC && a.session) AC.logout(a.session).catch(() => {});
      saveAccount({ session: '', ent: null, at: 0 });
      toast('ログアウトしました');
      rerender();
    },
    quickSheet: () => openQuickSheet(),
    quick: (el) => {
      const pet = activePet();
      if (!pet) return openPetForm({});
      const cat = el.dataset.cat;
      if (el.closest('#sheet')) closeSheet();
      if (cat === 'weight') return openLogForm({ category: 'weight', value: pet.weight || '' });
      const log = { id: uid(), petId: pet.id, category: cat, datetime: nowLocal(), memo: '', value: '', createdAt: new Date().toISOString() };
      const wasPerfect = dailyState(pet).perfect;
      if (!commit(() => { db.logs.push(log); })) return;
      questDone(2);
      if (cat !== 'ingest' && REACT[cat]) avReact = { petId: pet.id, text: REACT[cat], kind: REACT_KIND[cat] || 'joy', until: Date.now() + 5000 };
      /* 演出ははんこ1つだけ（コンボ・「+1」は出さない・2026-12-13 オーナー指示） */
      if (cat !== 'ingest') { M.sound('tick', soundOn()); if (hapticOn()) M.haptic('success'); }
      rerender();
      if (cat !== 'ingest') {
        const st = dailyState(pet);
        if (celebrationAllowed(pet) && !(!wasPerfect && st.perfect)) M.stamp(categoryOf(cat).label + '、記録したよ！' + (st.goal.indexOf(cat) >= 0 ? ' ' + st.done.length + '/' + st.goal.length : ''));
      }
      if (cat !== 'ingest' && !wasPerfect && dailyState(pet).perfect && !homeDangerBanner(pet)) { setTimeout(() => { if (celebrationAllowed(pet)) celebratePerfect(pet); }, 450); return; }
      if (cat === 'ingest') {
        openIngestSheet(log);
        return;
      }
      if (cat === 'ingest_old') {
        const h = db.settings.hospital;
        openSheet('誤食の疑いを記録しました', '<div class="alert danger"><strong>有害なものを食べた可能性がある場合は、様子を見ずに今すぐ動物病院へ連絡してください。</strong><p>何を・どれくらい・いつ食べたかを伝えられるよう、パッケージや残りがあれば手元に置いてください。</p>' +
          '<div class="btn-row">' + (h.phone ? '<a class="btn danger small" href="tel:' + esc(h.phone.replace(/[^\d+]/g, '')) + '">' + ic('phone') + ' ' + esc(h.name || 'かかりつけ') + 'に電話</a>' : '') +
          '<button type="button" class="btn danger-ghost small" data-nav="emergency">緊急時の案内を開く</button></div></div>' +
          '<button type="button" class="btn ghost block" data-action="editLog" data-id="' + esc(log.id) + '">何を食べたかメモする</button>');
        return;
      }
      toast('✓ ' + log.datetime.slice(11, 16) + ' ' + categoryOf(cat).label + 'を記録', [
        { label: 'メモ・時刻', fn: () => openLogForm(db.logs.find((l) => l.id === log.id)) },
        { label: '取消', fn: () => { if (commit(() => { db.logs = db.logs.filter((l) => l.id !== log.id); })) { toast('取り消しました'); rerender(); } } }
      ]);
    },
    newLog: () => {
      if (!db.pets.length) return openPetForm({});
      openLogForm(logFilter.petId !== 'all' && currentView === 'logs' ? { petId: logFilter.petId } : {});
    },
    editLog: (el) => { const l = db.logs.find((x) => x.id === el.dataset.id); if (!l) return; if (currentView === 'logs') setTimeout(() => questDone(3), 0); if (l.category === 'ingest' && !el.dataset.basic) openIngestSheet(l); else openLogForm(Object.assign({}, l)); },
    editCard: () => { const p = activePet(); if (p) openSheet('もしもカードを編集', cardFormHtml(p)); },
    cardImage: () => { cardImage(); },
    sendCard: () => openSendCard(),
    importCardPet: () => { if (linkCache.data && linkCache.data.pet) importPetProfile(linkCache.data.pet); },
    addMedRow: (el) => { const box = el.form.querySelector('.med-rows'); const i = box.children.length; box.insertAdjacentHTML('beforeend', '<div class="med-row"><input name="med_name_' + i + '" maxlength="60" placeholder="薬の名前"><input name="med_how_' + i + '" maxlength="100" placeholder="先生に言われた飲ませ方"><div class="two-col"><label class="small">開始<input type="date" name="med_from_' + i + '"></label><label class="small">終了（空欄＝続く）<input type="date" name="med_to_' + i + '"></label></div></div>'); },
    addVisitMedRow: (el) => { const box = el.form.querySelector('.med-rows'); const i = box.children.length; box.insertAdjacentHTML('beforeend', '<div class="med-row"><input name="vm_name_' + i + '" maxlength="60" placeholder="薬の名前"><input name="vm_how_' + i + '" maxlength="100" placeholder="飲ませ方（言われたとおりに）"><label class="small">日数<input name="vm_days_' + i + '" type="number" inputmode="numeric" min="1" max="365"></label></div>'); },
    newVisit: () => openSheet('受診の記録', visitFormHtml({ date: todayStr(), hospital: 'regular' })),
    editVisit: (el) => { const v = db.visits.find((x) => x.id === el.dataset.id); if (v) openSheet('受診の記録', visitFormHtml(v)); },
    deleteVisit: (el) => { if (!confirm('この受診の記録を削除しますか？')) return; if (commit(() => { db.visits = db.visits.filter((v) => v.id !== el.dataset.id); })) { closeSheet(); rerender(); } },
    medReminder: (el) => medReminderFromVisit(el.dataset.visit, +el.dataset.idx),
    medReminderFromVisit: (el) => medReminderFromVisit(el.dataset.visit, +el.dataset.idx),
    postRekey: () => rekeyPost(),
    nextVisitReminder: (el) => { const v = db.visits.find((x) => x.id === el.dataset.id); if (v && v.nextDate) openReminderForm({ petId: v.petId, type: 'checkup', title: '次回の受診', dueAt: v.nextDate + 'T09:00', repeat: 'none', memo: v.reason ? '前回：' + v.reason : '', hint: '時刻は病院の予約に合わせて変更してください。' }); },
    handoff: () => openHandoff(),
    copyHandoff: () => { const t = $sheetBody.querySelector('.handoff-text'); if (t) copyText(t.textContent); },
    shareHandoff: () => { const t = $sheetBody.querySelector('.handoff-text'); if (t) shareText('ことぽすと 引き継ぎ', t.textContent); },
    shareLinkAs: (el) => { const i = $sheetBody.querySelector('.share-url'); if (i) shareText(el.dataset.title || 'ことぽすと', i.value); },
    doImport: (el) => doImport(el.dataset.target),
    recordIngest: () => { const i = document.getElementById('toxicInput'); recordIngestFrom(i ? i.value.trim() : ''); },
    editLogBasic: (el) => { const l = db.logs.find((x) => x.id === el.dataset.id); if (l) openLogForm(Object.assign({}, l)); },
    swipeDeleteLog: (el) => {
      const l = db.logs.find((x) => x.id === el.dataset.id); if (!l) return;
      if (!commit(() => { db.logs = db.logs.filter((x) => x.id !== l.id); })) return;
      rerender();
      toast(categoryOf(l.category).label + 'の記録を削除しました', [{ label: '元に戻す', fn: () => { if (commit(() => { db.logs.push(l); })) { toast('元に戻しました'); rerender(); } } }]);
      /* 写真は「元に戻す」が出ているあいだは残し、そのあとで消す */
      if (l.photos && l.photos.length) sweepPhotos(8000);
    },
    deleteLog: (el) => {
      if (!confirm('この記録を削除しますか？')) return;
      if (commit(() => { db.logs = db.logs.filter((l) => l.id !== el.dataset.id); })) { pendingPhotos = []; closeSheet(); sweepPhotos(); toast('削除しました'); rerender(); }
    },
    viewPhoto: (el) => showPhoto(el.dataset.photoId),
    closePhoto: () => closePhotoViewer(),
    removeLogPhoto: (el) => { const f = el.closest('form'); if (f) setPhotoField(f, photoIdsIn(f).filter((x) => x !== el.dataset.photoId)); },
    clearPetPhoto: () => {
      const pet = activePet(); if (!pet || !pet.photoId) return;
      const old = pet.photoId;
      if (commit(() => { delete pet.photoId; })) { PH.remove([old]); toast('イラストに戻しました'); rerender(); }
    },
    clearFilter: () => { logFilter.petId = 'all'; logFilter.date = ''; logFilter.category = 'all'; rerender(); },
    exportCsv: () => exportCsv(filteredLogs()),
    exportAllCsv: () => exportCsv(db.logs),
    exportJson: exportJson,
    editHospital: (el) => openSheet(el.dataset.kind === 'night' ? '夜間・救急の動物病院' : 'かかりつけの動物病院', hospitalFormHtml(el.dataset.kind)),
    copyPhoneScript: () => { const p = activePet(); if (p) copyText(phoneScript(p)); },
    loadSample: loadSample,
    wipe: () => {
      if (!confirm('すべてのうちの子・記録・問診メモ・設定を削除します。\n先にバックアップを書き出すことをおすすめします。続けますか？')) return;
      if (!confirm('本当に削除しますか？この操作は取り消せません。')) return;
      db = emptyDb();
      iv = null;
      persist();
      toast('すべてのデータを削除しました');
      go('home');
    },
    startInterview: () => { iv = newInterview(); iv.step = 1; go('interview'); },
    ivNext: () => {
      if (iv.step === 2 && !iv.a.symptoms.length && !iv.a.symptomOther.trim()) { toast('症状を1つ以上選ぶか、様子を入力してください'); return; }
      iv.fresh = false;
      iv.step = Math.min(iv.step + 1, STEP_TITLES.length - 1);
      if (iv.step === 8 && !triageQuestions().length) iv.step++;
      ivSave(); render();
    },
    ivBack: () => {
      iv.step = Math.max(iv.step - 1, ivFirstStep());
      if (iv.step === 8 && !triageQuestions().length) iv.step = Math.max(iv.step - 1, ivFirstStep());
      ivSave(); render();
    },
    ivGoExtra: () => { iv.step = 8; render(); },
    ivRestart: () => { iv = newInterview(); ivClearDraft(); render(); },
    ivResume: () => { const d = ivDraft(); if (!d) return; iv = { step: d.step, a: d.a }; render(); },
    ivDiscard: () => { ivClearDraft(); iv = newInterview(); render(); toast('下書きを消しました'); },
    ivSymptom: (el) => { setTimeout(() => questDone(4), 0);
      const v = el.dataset.value;
      iv.fresh = false;
      const i = iv.a.symptoms.indexOf(v);
      if (i >= 0) iv.a.symptoms.splice(i, 1); else iv.a.symptoms.push(v);
      rerender();
    },
    copyMemo: () => copyText(buildMemo(iv.a)),
    shareMemo: () => shareText('ことぽすと 問診メモ', buildMemo(iv.a)),
    saveMemo: () => {
      const p = getPet(iv.a.petId);
      const memo = { id: uid(), petId: iv.a.petId, petName: p ? p.name : '', createdAt: nowLocal(), summary: iv.a.symptoms.join('、') || iv.a.symptomOther.slice(0, 30), text: buildMemo(iv.a), answers: Object.assign({}, iv.a, { symptoms: iv.a.symptoms.slice() }) };
      if (commit(() => { db.memos.push(memo); if (db.memos.length > 50) db.memos.shift(); })) { iv.savedId = memo.id; toast('問診メモを保存しました'); rerender(); }
    },
    viewMemo: (el) => {
      const m = db.memos.find((x) => x.id === el.dataset.id);
      if (!m) return;
      openSheet('問診メモ', '<pre class="memo">' + esc(m.text) + '</pre><div class="form-actions"><button type="button" class="btn primary block" data-action="copySavedMemo" data-id="' + esc(m.id) + '">コピー</button>' +
        '<button type="button" class="btn danger-ghost block" data-action="deleteMemo" data-id="' + esc(m.id) + '">このメモを削除</button></div>');
    },
    copySavedMemo: (el) => { const m = db.memos.find((x) => x.id === el.dataset.id); if (m) copyText(m.text); },
    planPick: (el) => { const i = PLANS.findIndex((p) => p.id === el.dataset.plan); if (i >= 0) planShow(i, true); },
    whPeriod: (el) => { whPeriod = ['month', 'year', 'all'].indexOf(el.dataset.p) >= 0 ? el.dataset.p : 'year'; rerender(); },
    whShare: () => openWeightShare(),
    whNative: () => {
      const pet = activePet(); if (!pet) return;
      const set = weightSet(pet, whPeriod);
      try {
        const f = whBlob ? new File([whBlob], 'kotopost-weight.png', { type: 'image/png' }) : null;
        if (f && navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f], text: whText(pet, set) }).catch(() => {}); return; }
      } catch (e) { /* 共有に対応していない端末 */ }
      if (navigator.share) { navigator.share({ text: whText(pet, set) }).catch(() => {}); return; }
      toast('この端末では画像の共有ができません。「画像を保存」をお使いください');
    },
    whIg: () => {
      const pet = activePet(); if (!pet) return;
      try {
        const f = whBlob ? new File([whBlob], 'kotopost-weight.png', { type: 'image/png' }) : null;
        if (f && navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f] }).catch(() => {}); return; }
      } catch (e) { /* 共有に対応していない端末 */ }
      toast('画像を長押しで保存して、Instagramで投稿してください');
    },
    whCopy: () => { const pet = activePet(); if (pet) copyText(whText(pet, weightSet(pet, whPeriod))); },
    newMilestone: () => openSheet('できごとを書き足す', milestoneFormHtml({})),
    editMilestone: (el) => { const m = db.milestones.find((x) => x.id === el.dataset.id); if (m) openSheet('できごとを直す', milestoneFormHtml(m)); },
    deleteMilestone: (el) => {
      if (!confirm('このできごとを消しますか？')) return;
      if (commit(() => { db.milestones = db.milestones.filter((x) => x.id !== el.dataset.id); })) { closeSheet(); rerender(); toast('消しました'); }
    },
    emClose: () => { if (history.length > 1 && lastNonEmView) history.back(); else go('home'); },
    emChap: (el) => {
      const tr = document.getElementById('emTrack'); if (!tr || !tr.firstElementChild) return;
      const i = +el.dataset.to;
      tr.scrollTo({ left: i * (tr.firstElementChild.offsetWidth + 12), behavior: M.reduced() ? 'auto' : 'smooth' });
    },
    copyLatestMemo: () => { const m = db.memos[db.memos.length - 1]; if (m) copyText(m.text); },
    newFood: () => openSheet('食品を追加', foodFormHtml({})),
    editFood: (el) => { const f = db.foods.find((x) => x.id === el.dataset.id); if (f) openSheet('食品を編集', foodFormHtml(f)); },
    deleteFood: (el) => { if (!confirm('この食品を削除しますか？')) return; if (commit(() => { db.foods = db.foods.filter((f) => f.id !== el.dataset.id); })) { closeSheet(); rerender(); } },
    toxicCheck: () => toxicCheck(),
    exportBook: () => exportBook(),
    openBook: (el) => { if (commit(() => { db.settings.activePetId = el.dataset.id; })) go('book'); },
    newCare: () => openSheet('ワクチン・予防・健康診断の記録', careFormHtml({ date: todayStr(), type: 'vaccine' })),
    editCare: (el) => { const c = db.care.find((x) => x.id === el.dataset.id); if (c) openSheet('ワクチン・予防・健康診断の記録', careFormHtml(c)); },
    deleteCare: (el) => { if (!confirm('この記録を削除しますか？')) return; if (commit(() => { db.care = db.care.filter((c) => c.id !== el.dataset.id); })) { closeSheet(); rerender(); } },
    dailyReminder: () => openDailyReminder(),
    editDaily: () => { const p = activePet(); if (p) openSheet('今日のお世話の項目', editDailyHtml(p)); },
    resetDaily: () => { const p = activePet(); if (p && commit(() => { delete p.daily; })) { closeSheet(); rerender(); } },
    setTheme: (el) => { if (commit(() => { db.settings.theme = el.value === 'light' ? 'light' : 'dark'; })) { applyTheme(); rerender(); } },
    toggleResearch: () => { if (commit(() => { db.settings.research = researchAgreed() ? { agreed: false, at: null, v: RESEARCH_TERMS_V } : { agreed: true, at: new Date().toISOString(), v: RESEARCH_TERMS_V }; })) { rerender(); toast(researchAgreed() ? 'ご協力ありがとうございます。いつでもやめられます。' : '協力をやめました。'); } },
    toggleHaptic: () => { if (commit(() => { db.settings.haptic = hapticOn() ? 'off' : 'on'; })) { rerender(); if (hapticOn()) M.haptic('success'); } },
    toggleCount: () => { if (commit(() => { db.settings.count = db.settings.count === 'off' ? 'on' : 'off'; })) { rerender(); toast(db.settings.count === 'off' ? '数えないようにしました。次に開いたときから送りません。' : '協力ありがとうございます。次に開いたときから数えます。'); } },
    toggleSound: () => { if (commit(() => { db.settings.sound = soundOn() ? 'off' : 'on'; })) { rerender(); if (soundOn()) M.sound('tick', true); } },
    dailyIcs: () => { setTimeout(() => questDone(8), 0); const i = document.getElementById('dailyTime'); const t = i && /^\d\d:\d\d$/.test(i.value) ? i.value : '20:00'; commit(() => { db.settings.dailyTime = t; }); downloadIcs(dailyReminderObj(t)); },
    dailyGoogle: () => { setTimeout(() => questDone(8), 0); const i = document.getElementById('dailyTime'); const t = i && /^\d\d:\d\d$/.test(i.value) ? i.value : '20:00'; commit(() => { db.settings.dailyTime = t; }); window.open(googleCalendarUrl(dailyReminderObj(t)), '_blank', 'noopener'); },
    jumpTo: (el) => { const t = document.getElementById(el.dataset.id); if (t) t.scrollIntoView({ behavior: M.reduced() ? 'auto' : 'smooth', block: 'start' }); },
    setFilter: (el) => { logFilter[el.dataset.kind] = el.dataset.value; render(); },
    petTap: (el) => {
      const A = window.PAWCARE_AVATAR;
      const pet = activePet(); if (!pet) return;
      const b = document.getElementById('avBubble');
      const st = el.closest('.stage');
      if (st && st.classList.contains('calm')) return;
      avLineIdx++;
      const useful = avatarLines(pet, false);
      if (b) b.textContent = avLineIdx % 2 ? A.TAP[Math.floor(Math.random() * A.TAP.length)] : useful[(avLineIdx / 2) % useful.length];
      el.classList.remove('jump'); void el.offsetWidth; el.classList.add('jump');
      M.sound('tap', soundOn()); if (hapticOn()) M.haptic('light');
      const h = document.createElement('span'); h.className = 'heart'; h.innerHTML = ic('paw'); h.setAttribute('aria-hidden', 'true');
      el.appendChild(h); setTimeout(() => h.remove(), 1000);
    },
    avSet: (el) => {
      const pet = activePet(); if (!pet) return;
      const A = window.PAWCARE_AVATAR;
      const lists = { look: A.LOOKS[pet.species] || A.LOOKS.other, accColor: A.COLORS, acc: A.ACCS, bg: A.BG };
      const k = el.dataset.k, v = el.dataset.v;
      if (!lists[k] || !lists[k].some((o) => o.id === v)) return;
      if (commit(() => { pet.avatar = Object.assign({}, pet.avatar, { [k]: v }); })) rerender();
    },
    cardMore: () => openSheet('もしもカード：そのほか', '<div class="form-actions">' +
      '<button type="button" class="btn ghost block" data-action="sendCard">家族・預け先に送る</button>' +
      '<button type="button" class="btn ghost block" data-action="cardPrint">印刷</button></div>'),
    cardPrint: () => { closeSheet(); setTimeout(() => window.print(), 50); },
    shareAvatar: (el) => {
      const pet = activePet(); if (!pet) return;
      M.withLoading(el, avatarImageBlob(pet)).then((blob) => {
        const file = new File([blob], 'pawcare-' + pet.name + '.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          return navigator.share({ files: [file], text: pet.name + 'の記録をことぽすとでつけています #ことぽすと' }).catch(() => {});
        }
        const u = URL.createObjectURL(blob);
        openSheet('じまん画像', '<img class="share-img" src="' + u + '" alt="' + esc(pet.name) + 'のじまん画像"><p class="small muted">画像を長押し（パソコンは右クリック）で保存して、SNSに投稿できます。健康の記録は画像に入りません。</p>' +
          '<a class="btn primary block" download="pawcare-' + esc(pet.name) + '.png" href="' + u + '">画像を保存</a>');
      }).catch((e) => toast(e.message));
    },
    openPrep: () => { const p = activePet(); if (p) openSheet('もしもの準備', preparednessHtml(p).replace(/^<section class="card prep">/, '<section class="prep">')); },
    pickSpecies: (el) => {
      const form = el.closest('form');
      const sel = form.querySelector('select[name=species]');
      sel.value = el.dataset.value;
      form.querySelectorAll('.species-btn').forEach((b) => b.classList.toggle('active', b === el));
      form.querySelector('.breed-wrap').innerHTML = breedSelectHtml(el.value || el.dataset.value, '');
    },
    newReminder: () => openReminderForm({}),
    editReminder: (el) => { const r = db.reminders.find((x) => x.id === el.dataset.id); if (r) openReminderForm(Object.assign({}, r)); },
    deleteReminder: (el) => {
      if (!confirm('この予定を削除しますか？\n（カレンダーに登録済みの予定は、カレンダー側で削除してください）')) return;
      if (commit(() => { db.reminders = db.reminders.filter((r) => r.id !== el.dataset.id); })) { closeSheet(); toast('予定を削除しました'); rerender(); }
    },
    doneReminder: (el) => doneReminder(el.dataset.id),
    calendarReminder: (el) => { const r = db.reminders.find((x) => x.id === el.dataset.id); if (r) addToCalendar(r); },
    downloadIcs: (el) => { const r = db.reminders.find((x) => x.id === el.dataset.id); if (r) downloadIcs(r); },
    openShare: (el) => openShareSheet(el.dataset.id),
    shareInterview: () => openShareSheet(iv.a.petId, buildMemo(iv.a)),
    copyShareUrl: () => { const i = $sheetBody.querySelector('.share-url'); if (i) copyText(i.value); },
    shareShareUrl: () => { const i = $sheetBody.querySelector('.share-url'); if (i) shareText('ことぽすと 受診用サマリー', i.value); },
    printView: () => window.print(),
    deleteMemo: (el) => {
      if (!confirm('この問診メモを削除しますか？')) return;
      if (commit(() => { db.memos = db.memos.filter((m) => m.id !== el.dataset.id); })) { closeSheet(); rerender(); }
    }
  };

  document.addEventListener('click', (e) => {
    const toastBtn = e.target.closest('[data-toast-action]');
    if (toastBtn) {
      const a = toastActions[+toastBtn.dataset.toastAction];
      $toast.hidden = true;
      if (a) a.fn();
      return;
    }
    const nav = e.target.closest('[data-nav]');
    if (nav && tourLocked(nav.dataset.nav)) {
      e.preventDefault();
      const st = questState();
      M.shake(nav);
      toast('「' + viewName(nav.dataset.nav) + '」は、使い方チュートリアルのクエストをクリアするとひらきます', st.cur ? [{ label: 'クエストへ', fn: () => questGo(st.cur.n) }] : []);
      return;
    }
    if (nav) {
      e.preventDefault();
      if (!$sheet.hidden) closeSheet();
      if (nav.dataset.nav === 'interview' && iv && iv.step === STEP_TITLES.length - 1 && iv.savedId) iv = null;
      go(nav.dataset.nav);
      return;
    }
    if (e.target.closest('[data-close-sheet]')) { closeSheet(); return; }
    /* 横にずらした記録：ずらした直後・開いている間のタップは閉じるだけ */
    const sr = e.target.closest('.swipe-row');
    if (sr && !e.target.closest('.swipe-del') && (sr.dataset.justSwiped || sr.classList.contains('open'))) { if (!sr.dataset.justSwiped) M.closeSwipes(); return; }
    const act = e.target.closest('[data-action]');
    if (act && actions[act.dataset.action] && act.tagName !== 'INPUT') {
      e.preventDefault();
      actions[act.dataset.action](act);
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    const type = form.dataset.form;
    if (!type) return;
    e.preventDefault();
    if (type === 'log') saveLogForm(form);
    else if (type === 'pet') savePetForm(form);
    else if (type === 'milestone') saveMilestoneForm(form);
    else if (type === 'reminder') saveReminderForm(form);
    else if (type === 'share') createShare(form);
    else if (type === 'food') saveFoodForm(form);
    else if (type === 'card') saveCardForm(form);
    else if (type === 'sendcard') createCardLink(form);
    else if (type === 'ingest') saveIngestForm(form);
    else if (type === 'visit') saveVisitForm(form);
    else if (type === 'handoff') createHandoff(form);
    else if (type === 'care') saveCareForm(form);
    else if (type === 'aiSend') {
      const t = String(form.text.value || '').trim();
      if (!t && aiState.messages.length) return;
      aiSend(t);
    }
    else if (type === 'bkSetup') {
      const pass = String(form.pass.value || '');
      if (pass.length < 8) { toast('合言葉は8文字以上にしてください'); return; }
      const btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
      BK.setup(pass).then(() => BK.push(account().session, JSON.stringify(db)))
        .then((r) => { bkSave({ at: Math.floor(Date.now() / 1000), bytes: r.bytes || 0 }); toast('預けました'); rerender(); })
        .catch(() => { if (btn) btn.disabled = false; toast('預けられませんでした'); });
    }
    else if (type === 'bkRestore') {
      const pass = String(form.pass.value || '');
      const btn = form.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
      BK.pull(account().session, pass).then((r) => {
        if (r.empty) { toast('預けたぶんがありません'); closeSheet(); return; }
        let raw;
        try { raw = JSON.parse(r.text); } catch (e) { throw Object.assign(new Error('bad'), { code: 'bad' }); }
        if (!commit(() => { db = normalizeDb(raw); })) throw new Error('save');
        return BK.setup(pass).then(() => { closeSheet(); toast('取り出しました'); location.hash = '#/home'; rerender(); });
      }).catch((e) => {
        if (btn) btn.disabled = false;
        toast(e && e.code === 'badpass' ? '合言葉が違います' : e && e.code === 'offline' ? 'いまサーバーにつながりません' : '取り出せませんでした');
      });
    }
    else if (type === 'acLogin') {
      const email = String(form.email.value || '').trim();
      if (!AC) { toast('この版では受け付けできません'); return; }
      const btn = form.querySelector('button[type=submit]');
      if (btn) { btn.disabled = true; btn.textContent = '送信中…'; }
      AC.requestLogin(email).then(() => {
        openSheet('メールをお送りしました', '<p>' + esc(email) + ' に、ログイン用のリンクを送りました。<strong>15分以内</strong>にリンクを開いてください。</p>' +
          '<p class="muted small">届かないときは、迷惑メールのフォルダもご確認ください。</p><button type="button" class="btn primary block" data-close-sheet>閉じる</button>');
        saveAccount({ email: email });
      }).catch((err) => {
        toast(err && err.code === 'too_many' ? '少し時間をおいてから、もう一度お試しください' : err && err.code === 'offline' ? 'いまサーバーにつながりません' : 'メールアドレスをご確認ください');
      }).then(() => { if (btn) { btn.disabled = false; btn.textContent = 'ログインのリンクを送る'; } });
    }
    else if (type === 'daily') {
      const p = activePet(); if (!p) return;
      const q = D.QUICK[p.species] || D.QUICK.other;
      const picked = q.filter((c) => form.querySelector('[name="d_' + c + '"]') && form.querySelector('[name="d_' + c + '"]').checked);
      if (!picked.length || picked.length > 6) return showFormError(form.querySelector('.form-error'), '1〜6こ選んでください。');
      if (commit(() => { p.daily = picked; })) { closeSheet(); toast('今日のお世話の項目を変えました'); rerender(); }
    }
    else if (type === 'hospital') {
      const f = new FormData(form);
      const data = { name: String(f.get('name') || '').trim(), phone: String(f.get('phone') || '').trim(), note: String(f.get('note') || '').trim() };
      if (data.phone && !/^[\d+\-() ]{3,20}$/.test(data.phone)) return showFormError(form.querySelector('.form-error'), '電話番号は数字とハイフンで入力してください。');
      const kind = f.get('kind') === 'night' ? 'night' : 'hospital';
      if (commit(() => { db.settings[kind] = data; })) { closeSheet(); toast('保存しました'); rerender(); }
    }
  });

  function handleInput(e) {
    const el = e.target;
    if (el.name === 'when' && el.form && el.form.dataset.form === 'ingest') {
      el.form.querySelector('.ingest-time').hidden = el.value !== 'time';
      return;
    }
    if (el.dataset.nutri) {
      const pet = activePet();
      if (pet && commit(() => { pet.nutri = Object.assign({}, pet.nutri, { [el.dataset.nutri]: el.checked }); })) rerender();
      return;
    }
    if (el.dataset.filter) {
      logFilter[el.dataset.filter] = el.value;
      rerender();
      return;
    }
    if (el.dataset.iv && iv) {
      const key = el.dataset.iv;
      iv.a[key] = el.type === 'checkbox' ? el.checked : el.value;
      questDone(4);
      if (el.type === 'radio') {
        if (key === 'petId') commit(() => { db.settings.activePetId = el.value; });
        rerender();
      }
      return;
    }
    if (el.dataset.guide) {
      if (el.dataset.guide === 'species') { guideSel.species = el.value; guideSel.breed = ''; } else guideSel.breed = el.value;
      rerender();
      return;
    }
    if (el.dataset.change === 'species') {
      el.form.querySelector('.breed-wrap').innerHTML = breedSelectHtml(el.value, '');
      el.form.querySelectorAll('.species-btn').forEach((b) => b.classList.toggle('active', b.dataset.value === el.value));
      return;
    }
    if (el.dataset.change === 'sharePet') {
      const latest = latestMemoFor(el.value);
      const box = el.form.querySelector('.share-memo');
      const own = pendingShareMemo && iv && iv.a.petId === el.value;
      box.hidden = !(own || latest);
      box.querySelector('span').textContent = (own ? '今作成した問診メモ' : latest ? '最新の問診メモ（' + fmtDateTime(latest.createdAt) + '）' : '') + 'を含める';
      return;
    }
    if (el.dataset.change === 'breed') {
      const other = el.form.querySelector('.breed-other');
      other.hidden = el.value !== 'その他';
      if (!other.hidden) other.querySelector('input').focus();
      return;
    }
    if (el.name === 'type' && el.form && el.form.dataset.form === 'reminder') {
      const t = el.form.querySelector('input[name=title]');
      t.placeholder = '例：' + reminderTypeOf(el.value).label;
      return;
    }
    if (el.name === 'category' && el.form && el.form.dataset.form === 'log') {
      el.form.querySelector('.weight-field').hidden = el.value !== 'weight';
      const bt = el.form.querySelector('.bodytemp-field'); if (bt) bt.hidden = el.value !== 'bodytemp';
      return;
    }
    if (el.dataset.actionChange === 'toggleSound') { actions.toggleSound(); return; }
    if (el.dataset.actionChange === 'toggleHaptic') { actions.toggleHaptic(); return; }
    if (el.dataset.actionChange === 'toggleResearch') { actions.toggleResearch(); return; }
    if (el.dataset.actionChange === 'setTheme') { actions.setTheme(el); return; }
    if (el.dataset.actionChange === 'whVet') { whWithVet = el.checked; openWeightShare(); return; }
    if (el.dataset.tq) { iv.a.extra[el.dataset.tq] = el.value; rerender(); return; }
    if (el.hasAttribute('data-photo-input')) { addLogPhoto(el); return; }
    if (el.hasAttribute('data-avatar-input')) { setPetPhoto(el); return; }
    if (el.dataset.actionChange === 'importJson') {
      importJson(el.files && el.files[0]);
      el.value = '';
    }
  }
  document.addEventListener('change', handleInput);
  document.addEventListener('input', (e) => {
    /* テキスト入力は再描画せず値だけ保持する（入力中のフォーカスを失わないため） */
    const el = e.target;
    if (el.dataset.iv && iv && el.type !== 'radio' && el.type !== 'checkbox') iv.a[el.dataset.iv] = el.value;
    if (el.hasAttribute('data-ingest-check')) updateIngestToxic();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$sheet.hidden) closeSheet(); });
  /* ラジオのカード：矢印キーで前後のカードを選ぶ（WAI-ARIA の radiogroup の決まり） */
  document.addEventListener('keydown', (e) => {
    const r = e.target && e.target.closest && e.target.closest('.plan-pick [role=radio]');
    if (!r) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const list = [...r.parentNode.querySelectorAll('[role=radio]')];
    const nx = list[(list.indexOf(r) + step + list.length) % list.length];
    planShow(list.indexOf(nx), true); nx.focus();
  });
  window.addEventListener('hashchange', render);
  window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY) { loadDb(); rerender(); } });

  /* ============================================================
   * 起動
   * ============================================================ */
  loadDb();
  render();
  /* 写真（v2.5）：アイコンの写真を読み込んでから描き直す。使われていない写真は片づける */
  if (PH) {
    const petPh = db.pets.map((p) => p.photoId).filter(Boolean);
    if (petPh.length) PH.preload(petPh).then(() => { if (!pendingPhotos.length && $sheet.hidden) rerender(); });
    sweepPhotos(1500);
  }
  /* 病院からのお手紙（v2.3）：起動時と、画面に戻ってきたときに見に行く */
  checkPosts();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkPosts(); });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => { /* オフライン機能なしで動作継続 */ });
    });
  }

  /* テスト用の参照（本番動作には影響しない） */
  window.__PAWCARE__ = { version: APP_VERSION, getDb: () => db, buildMemo: buildMemo };
})();
