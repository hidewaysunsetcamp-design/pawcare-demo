/* ことぽすと アカウント・課金（v1.27）
 * サーバー（api.kotopost.jp）との行き来だけを受け持つ。保存は app.js の commit() を通す。
 * ・健康の記録はここでも送らない。送るのはメールアドレスと、ログインの札だけ。
 * ・サーバーが使えないとき（未設定・圏外）は、持っている札のまま静かに動く。 */
(function () {
  'use strict';

  var API = 'https://api.kotopost.jp';
  var TIMEOUT = 12000;

  function req(path, opts) {
    opts = opts || {};
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT) : null;
    var head = { 'content-type': 'application/json' };
    if (opts.session) head.authorization = 'Bearer ' + opts.session;
    return fetch(API + path, {
      method: opts.method || 'POST',
      headers: head,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw Object.assign(new Error(j.error || 'error'), { code: j.error || 'error', status: r.status });
        return j;
      });
    }, function (e) {
      if (timer) clearTimeout(timer);
      throw Object.assign(new Error('offline'), { code: 'offline' });
    });
  }

  /* 札の中身を読む（署名はサーバーしか確かめられない。これは控えとして使うだけ） */
  function readEnt(token) {
    try {
      var p = String(token || '').split('.')[0];
      var s = atob(p.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((p.length + 3) % 4));
      var o = JSON.parse(decodeURIComponent(escape(s)));
      if (!o || typeof o !== 'object') return null;
      return { plan: o.plan === 'pro' || o.plan === 'family' ? o.plan : 'free', status: String(o.st || ''), periodEnd: Number(o.pe) || 0, exp: Number(o.exp) || 0 };
    } catch (e) { return null; }
  }

  window.PAWCARE_ACCOUNT = {
    API: API,
    readEnt: readEnt,
    requestLogin: function (email) { return req('/v1/auth/request', { body: { email: email } }); },
    exchange: function (code) { return req('/v1/auth/exchange', { body: { code: code } }); },
    refresh: function (session) { return req('/v1/auth/refresh', { session: session }); },
    logout: function (session) { return req('/v1/auth/logout', { session: session }); },
    checkout: function (session, plan, period) { return req('/v1/billing/checkout', { session: session, body: { plan: plan, period: period } }); },
    portal: function (session) { return req('/v1/billing/portal', { session: session }); }
  };
})();
