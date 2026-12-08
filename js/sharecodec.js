/* ことぽすと：共有リンクの中身（作成・読み取り・検証）。飼い主のアプリと病院の画面で共通。
 * 中身は URL の「#」以降に入れるので、サーバーには送られない（ADR-005）。
 * k：ポストの合鍵（病院とつながるとき。32バイトの乱数の base64url）／rs：研究への協力の同意（ADR-021） */
(function () {
  'use strict';
  var KEY_RE = /^[A-Za-z0-9_-]{43}$/;
  function b64urlEncode(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function encodePayload(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (window.CompressionStream) {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
        return 'z' + b64urlEncode(new Uint8Array(await new Response(stream).arrayBuffer()));
      } catch (e) { /* 非圧縮にフォールバック */ }
    }
    return 'j' + b64urlEncode(bytes);
  }
  async function decodePayload(s) {
    const kind = s.charAt(0);
    let bytes = b64urlDecode(s.slice(1));
    if (kind === 'z') {
      if (!window.DecompressionStream) throw new Error('unsupported');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else if (kind !== 'j') throw new Error('format');
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  function sanitizeShared(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const str = (v, max) => (typeof v === 'string' ? v.slice(0, max || 2000) : '');
    const num = (v) => (/^\d{1,3}(\.\d{1,3})?$/.test(String(v)) ? String(v) : '');
    const dt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
    const p = raw.p && typeof raw.p === 'object' ? raw.p : {};
    const bd = str(p.bd, 10);
    const logs = Array.isArray(raw.l) ? raw.l.filter((a) => Array.isArray(a) && dt.test(String(a[0]))).slice(0, 500) : [];
    return {
      c: dt.test(String(raw.c)) ? raw.c : '',
      x: Number.isFinite(raw.x) ? raw.x : 0,
      p: { n: str(p.n, 60) || '（名前なし）', s: str(p.s, 20), b: str(p.b, 60), bd: /^\d{4}-\d{2}-\d{2}$/.test(bd) ? bd : '', sx: str(p.sx, 20), w: num(p.w), m: str(p.m, 1000) },
      memo: str(raw.memo, 6000),
      q: raw.q && typeof raw.q === 'object' ? {
        sy: Array.isArray(raw.q.sy) ? raw.q.sy.filter((x) => typeof x === 'string').slice(0, 30).map((x) => x.slice(0, 40)) : [],
        so: str(raw.q.so, 500), on: str(raw.q.on, 40), od: str(raw.q.od, 200), fr: str(raw.q.fr, 40), du: str(raw.q.du, 200),
        ap: str(raw.q.ap, 40), wa: str(raw.q.wa, 40), en: str(raw.q.en, 60), br: str(raw.q.br, 60)
      } : null,
      lf: raw.lf && typeof raw.lf === 'object' ? { l: str(raw.lf.l, 400), f: str(raw.lf.f, 600) } : null,
      pv: raw.pv && typeof raw.pv === 'object' ? { d: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.pv.d)) ? raw.pv.d : '', h: str(raw.pv.h, 60), r: str(raw.pv.r, 200), s: str(raw.pv.s, 1000), m: Array.isArray(raw.pv.m) ? raw.pv.m.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 80)) : [] } : null,
      d: [1, 3, 7, 30].indexOf(+raw.d) >= 0 ? +raw.d : 0,
      l: logs.map((a) => [String(a[0]), str(a[1], 20), num(a[2]), str(a[3], 200)]),
      /* 病院とつながるための「合鍵のハッシュ」（v2.3）。合鍵そのものはリンクに入れない */
      kh: typeof raw.kh === 'string' && /^[0-9a-f]{64}$/.test(raw.kh) ? raw.kh : '',
      rs: raw.rs === true
    };
  }
  window.PAWCARE_SHARE = { encode: encodePayload, decode: decodePayload, sanitize: sanitizeShared, KEY_RE: KEY_RE, b64urlEncode: b64urlEncode };
})();
