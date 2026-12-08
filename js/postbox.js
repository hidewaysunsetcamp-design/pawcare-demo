/* 病院からのお手紙を受け取るポスト（v2.3）。
 * ペットごとの「合鍵」（推測できない43文字）を知っている人だけが、そのペットあての手紙を読める。
 * サーバーには合鍵のハッシュしか置かない。飼い主の記録はここからは送らない（受け取るだけ）。 */
(function () {
  'use strict';
  const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
  function cfg() { return window.PAWCARE_CLOUD || {}; }
  function enabled() {
    const c = cfg();
    return !!(c.clinicLink && typeof c.url === 'string' && /^https:\/\/[^/]+/.test(c.url) && typeof c.anonKey === 'string' && c.anonKey);
  }
  function newKey() {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    return window.PAWCARE_SHARE.b64urlEncode(b);
  }
  async function rpc(name, body) {
    const c = cfg();
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 5000) : null;
    try {
      const res = await fetch(c.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: c.anonKey, Authorization: 'Bearer ' + c.anonKey },
        body: JSON.stringify(body),
        signal: ctl ? ctl.signal : undefined,
        cache: 'no-store'
      });
      if (!res.ok) return null; /* 失敗は null（「手紙がない」と区別する） */
      if (res.status === 204) return true;
      return await res.json();
    } catch (e) {
      return null; /* 圏外・時間切れ：何もしない */
    } finally { if (timer) clearTimeout(timer); }
  }
  async function fetchPosts(key, after) {
    if (!enabled() || !KEY_RE.test(key || '')) return [];
    const r = await rpc('post_fetch', { key: key, after: Math.max(0, Math.floor(+after || 0)) });
    if (!Array.isArray(r)) return null; /* 圏外・失敗 */
    return r.filter((x) => x && typeof x === 'object' && Number.isInteger(x.seq) && x.seq > 0);
  }
  async function ack(key, upto) {
    if (!enabled() || !KEY_RE.test(key || '') || !(upto > 0)) return;
    await rpc('post_ack', { key: key, upto: Math.floor(upto) });
  }
  /* 合鍵を作り直したとき、古い合鍵でのつながりを病院の側でも外す（届かなくても、新しい合鍵には古い手紙は届かない） */
  async function revoke(key) {
    if (!enabled() || !KEY_RE.test(key || '')) return false;
    return (await rpc('post_revoke', { key: key })) !== null; /* できたら true */
  }
  /* 合鍵のハッシュ（共有リンクに入れるのはこちら。合鍵そのものは端末から出さない） */
  async function keyHash(key) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  window.PAWCARE_POST = { enabled: enabled, newKey: newKey, fetch: fetchPosts, ack: ack, revoke: revoke, keyHash: keyHash, KEY_RE: KEY_RE };
})();
