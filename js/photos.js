/* ことぽすと 写真（v2.5）
 * 記録に添える写真と、うちの子のアイコンの写真を、この端末の中（IndexedDB）にだけ置く。
 * ・localStorage には写真の番号（ph_…）だけを入れる。写真そのものは共有リンク・QR・バックアップに入らない。
 * ・保存する前に縮める（記録の写真は長い辺1280px、アイコンは正方形400px。JPEG）。
 * ・番号は決まった形（ph_＋英小文字と数字）だけを受け付ける。 */
(function () {
  'use strict';

  var DB_NAME = 'pawcare-photos', STORE = 'p';
  var ID_RE = /^ph_[a-z0-9]{8,24}$/;
  var urls = {};      /* 番号 → 表示用のURL（読み込んだものを覚えておく） */
  var dbp = null;

  function isId(v) { return typeof v === 'string' && ID_RE.test(v); }
  function newId() {
    var a = new Uint8Array(10);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return 'ph_' + Array.prototype.map.call(a, function (b) { return (b % 36).toString(36); }).join('');
  }

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('この端末では写真を保存できません')); return; }
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('写真の保存場所を開けませんでした')); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode), st = t.objectStore(STORE), out;
        out = fn(st);
        t.oncomplete = function () { resolve(out && 'result' in out ? out.result : undefined); };
        t.onerror = t.onabort = function () { reject(t.error || new Error('写真を保存できませんでした')); };
      });
    });
  }

  /* 画像を読み込んで縮める。square のときは真ん中を正方形に切り出す */
  function shrink(file, maxSide, square) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('画像のファイルを選んでください')); return; }
      var src = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var w = im.naturalWidth, h = im.naturalHeight, sx = 0, sy = 0, sw = w, sh = h, W, H;
        if (!w || !h) { URL.revokeObjectURL(src); reject(new Error('画像を読み込めませんでした')); return; }
        if (square) { var m = Math.min(w, h); sx = (w - m) / 2; sy = (h - m) / 2; sw = sh = m; W = H = Math.min(maxSide, m); }
        else { var k = Math.min(1, maxSide / Math.max(w, h)); W = Math.round(w * k); H = Math.round(h * k); }
        var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        var c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
        c.drawImage(im, sx, sy, sw, sh, 0, 0, W, H);
        URL.revokeObjectURL(src);
        cv.toBlob(function (b) { b ? resolve(b) : reject(new Error('画像を縮められませんでした')); }, 'image/jpeg', 0.8);
      };
      im.onerror = function () { URL.revokeObjectURL(src); reject(new Error('画像を読み込めませんでした')); };
      im.src = src;
    });
  }

  /* 画像ファイルを縮めて保存し、番号を返す */
  function add(file, opts) {
    opts = opts || {};
    return shrink(file, opts.max || 1280, !!opts.square).then(function (blob) {
      var id = newId();
      return tx('readwrite', function (st) { st.put({ id: id, blob: blob, at: Date.now() }); }).then(function () {
        urls[id] = URL.createObjectURL(blob);
        return id;
      });
    });
  }

  /* 表示用のURL。なければ null */
  function url(id) {
    if (!isId(id)) return Promise.resolve(null);
    if (urls[id]) return Promise.resolve(urls[id]);
    return tx('readonly', function (st) { return st.get(id); }).then(function (row) {
      if (!row || !row.blob) return null;
      if (!urls[id]) urls[id] = URL.createObjectURL(row.blob);
      return urls[id];
    }).catch(function () { return null; });
  }
  function urlSync(id) { return isId(id) && urls[id] ? urls[id] : ''; }
  function preload(ids) { return Promise.all((ids || []).filter(isId).map(url)); }

  function remove(ids) {
    ids = (ids || []).filter(isId);
    if (!ids.length) return Promise.resolve();
    ids.forEach(function (id) { if (urls[id]) { URL.revokeObjectURL(urls[id]); delete urls[id]; } });
    return tx('readwrite', function (st) { ids.forEach(function (id) { st.delete(id); }); }).catch(function () { /* 消せなくても動作は続ける */ });
  }

  /* どこからも使われていない写真を消す。keep は使っている番号の一覧 */
  function sweep(keep) {
    var k = {};
    (keep || []).forEach(function (id) { k[id] = 1; });
    return tx('readonly', function (st) { return st.getAllKeys(); }).then(function (all) {
      return remove((all || []).filter(function (id) { return !k[id]; }));
    }).catch(function () { /* 写真を使えない端末では何もしない */ });
  }

  /* 画面の <img data-photo="番号"> に写真を入れる。見つからない写真は隠す */
  function hydrate(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('img[data-photo]'), function (img) {
      if (img.getAttribute('src')) return;
      url(img.getAttribute('data-photo')).then(function (u) {
        if (u) img.src = u; else { img.hidden = true; var b = img.closest('.pthumb'); if (b) b.classList.add('missing'); }
      });
    });
  }

  window.PAWCARE_PHOTOS = { isId: isId, add: add, url: url, urlSync: urlSync, preload: preload, remove: remove, sweep: sweep, hydrate: hydrate, MAX_PER_LOG: 3 };
})();
