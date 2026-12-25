/* 開いた人数だけを数える（ADR-061）。
 * Cloudflare Web Analytics（無料・クッキーなし）。名前・記録の中身・入力した内容は送らない。
 * 送らない場面：トークンが空のとき／設定で「数えない」にしたとき／病院への共有リンク（#/view/…：中身がリンクに入っている）を開いたとき。
 * spa:false：開いたときの1回だけ数える（画面の移動は数えない＝共有リンクの中身が送られない）。 */
(function () {
  'use strict';
  // Cloudflare の「サイトのトークン」（公開してよい値。docs/ops/analytics-setup.md）
  var override = 'KP_ANALYTICS_TOKEN' in window; // テスト用の差しかえ
  var TOKEN = override ? window.KP_ANALYTICS_TOKEN : 'd4e14f67d8264690a2cd20d52df197a1';
  if (!TOKEN) return;
  // 本番のアドレス（kotopost.jp）だけで数える。手元の確認（localhost）や旧アドレスでは数えない
  if (!override && !/(^|\.)kotopost\.jp$/.test(location.hostname)) return;
  try {
    var raw = localStorage.getItem('pawcare.v1');
    var s = raw ? (JSON.parse(raw) || {}).settings : null;
    if (s && s.count === 'off') return;
  } catch (e) { /* 読めなければ既定（数える）のまま */ }
  if (/^#\/?view\//.test(location.hash || '')) return;
  var el = document.createElement('script');
  el.defer = true;
  el.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  el.setAttribute('data-cf-beacon', JSON.stringify({ token: String(TOKEN), spa: false }));
  el.id = 'kp-count';
  document.head.appendChild(el);
})();
