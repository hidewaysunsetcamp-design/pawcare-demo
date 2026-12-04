/* ことぽすと クラウドバックアップ（v1.28）
 * 端末で暗号にしてから預ける。サーバーは中身を読めない（鍵は端末にしかない）。
 * 合言葉を忘れると、こちらでも戻せない。その警告を必ず出すこと。 */
(function () {
  'use strict';

  var API = 'https://api.kotopost.jp';
  var ITER = 210000;
  var KEYSTORE = 'pawcare.bk';   /* 端末に置く鍵。サーバーには送らない */

  function b64(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }
  function unb64(s) {
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function rand(n) { return crypto.getRandomValues(new Uint8Array(n)); }

  function deriveKey(pass, salt) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      });
  }
  function saveKey(key, salt) {
    return crypto.subtle.exportKey('raw', key).then(function (raw) {
      try { localStorage.setItem(KEYSTORE, JSON.stringify({ k: b64(raw), s: b64(salt) })); } catch (e) { /* 保存できなくても動く */ }
    });
  }
  function loadKey() {
    try {
      var o = JSON.parse(localStorage.getItem(KEYSTORE) || 'null');
      if (!o || !o.k || !o.s) return Promise.resolve(null);
      return crypto.subtle.importKey('raw', unb64(o.k), 'AES-GCM', true, ['encrypt', 'decrypt'])
        .then(function (key) { return { key: key, salt: unb64(o.s) }; });
    } catch (e) { return Promise.resolve(null); }
  }
  function forgetKey() { try { localStorage.removeItem(KEYSTORE); } catch (e) { /* 消せなくても動く */ } }

  function encrypt(key, text) {
    var iv = rand(12);
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(text))
      .then(function (ct) { return { blob: b64(ct), iv: b64(iv) }; });
  }
  function decrypt(key, blob, iv) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(blob))
      .then(function (pt) { return new TextDecoder().decode(pt); });
  }

  function req(path, session, body, method) {
    return fetch(API + path, {
      method: method || 'GET',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw Object.assign(new Error(j.error || 'error'), { code: j.error || 'error', status: r.status });
        return j;
      });
    }, function () { throw Object.assign(new Error('offline'), { code: 'offline' }); });
  }

  window.PAWCARE_BACKUP = {
    /* 合言葉から鍵を作って端末に置く。saltは新規かサーバーのものを使う */
    setup: function (pass, saltB64) {
      var salt = saltB64 ? unb64(saltB64) : rand(16);
      return deriveKey(pass, salt).then(function (key) {
        return saveKey(key, salt).then(function () { return { key: key, salt: salt }; });
      });
    },
    ready: loadKey,
    forget: forgetKey,
    /* いまのデータを暗号にして預ける */
    push: function (session, dbText) {
      return loadKey().then(function (k) {
        if (!k) throw Object.assign(new Error('nokey'), { code: 'nokey' });
        return encrypt(k.key, dbText).then(function (e) {
          return req('/v1/backup', session, { blob: e.blob, iv: e.iv, salt: b64(k.salt) }, 'PUT');
        });
      });
    },
    /* 預けたものを取り出して、元の文字列に戻す */
    pull: function (session, pass) {
      return req('/v1/backup', session, null, 'GET').then(function (r) {
        if (r.empty) return { empty: true };
        var p = pass ? deriveKey(pass, unb64(r.salt)).then(function (key) { return { key: key, salt: unb64(r.salt) }; }) : loadKey();
        return p.then(function (k) {
          if (!k) throw Object.assign(new Error('nokey'), { code: 'nokey' });
          return decrypt(k.key, r.blob, r.iv).then(function (text) {
            return { text: text, updatedAt: r.updatedAt, bytes: r.bytes };
          }, function () { throw Object.assign(new Error('badpass'), { code: 'badpass' }); });
        });
      });
    },
    remove: function (session) { return req('/v1/backup', session, null, 'DELETE'); },
    saltOf: function (session) { return req('/v1/backup', session, null, 'GET'); }
  };
})();
