/* ことぽすと 課金サーバー（Cloudflare Workers）
 * ここに置いてよいのは「誰が、いま、どのプランか」だけ。健康の記録は絶対に置かない。
 * 窓口は docs/billing/ARCHITECTURE.md の表のとおり。 */

import { aiChat, aiQuota } from './ai.js';
import { backupPut, backupGet, backupDelete } from './backup.js';

const JSON_H = { 'content-type': 'application/json; charset=utf-8' };
const SESSION_DAYS = 180;
const LOGIN_MIN = 15;
const ENT_DAYS = 7;          /* プランの札の有効期間。圏外でも使えるように長めにする */

/* ---------- 小さな道具 ---------- */
const now = () => Math.floor(Date.now() / 1000);
const enc = new TextEncoder();

function b64u(buf) {
  let s = '';
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64uToBytes(s) {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '='.repeat((4 - t.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function randToken() { return b64u(crypto.getRandomValues(new Uint8Array(32))); }
async function sha256(s) { return b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
/* 時間差で中身を当てられないように、長さと中身を一定時間で比べる */
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
function uid() { return b64u(crypto.getRandomValues(new Uint8Array(16))); }
function normEmail(v) {
  const s = String(v || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254 ? s : '';
}

function cors(env, req) {
  const o = req.headers.get('origin') || '';
  const ok = o === env.APP_ORIGIN;
  return {
    'access-control-allow-origin': ok ? o : env.APP_ORIGIN,
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-max-age': '86400',
    'vary': 'origin'
  };
}
function json(env, req, obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({}, JSON_H, cors(env, req)) });
}
function fail(env, req, code, status) { return json(env, req, { error: code }, status || 400); }

/* 何度も試されないようにする */
async function limited(env, key, max, windowSec) {
  const t = now();
  const row = await env.DB.prepare('SELECT n, reset_at FROM rate WHERE k = ?').bind(key).first();
  if (!row || row.reset_at < t) {
    await env.DB.prepare('INSERT INTO rate (k, n, reset_at) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = 1, reset_at = ?')
      .bind(key, t + windowSec, t + windowSec).run();
    return false;
  }
  if (row.n >= max) return true;
  await env.DB.prepare('UPDATE rate SET n = n + 1 WHERE k = ?').bind(key).run();
  return false;
}

/* ---------- プランの札（短い署名つきトークン） ---------- */
async function makeEntitlement(env, user, sub) {
  const body = {
    u: user.id,
    plan: sub && isLive(sub.status) ? sub.plan : 'free',
    st: sub ? sub.status : 'none',
    pe: sub ? sub.current_period_end || 0 : 0,
    exp: now() + ENT_DAYS * 86400,
    iat: now()
  };
  const payload = b64u(enc.encode(JSON.stringify(body)));
  const sig = b64u(await hmac(env.TOKEN_SECRET, payload));
  return { token: payload + '.' + sig, plan: body.plan, status: body.st, periodEnd: body.pe, exp: body.exp };
}
function isLive(status) { return status === 'active' || status === 'trialing'; }

/* ---------- ログイン ---------- */
async function userByEmail(env, email, create) {
  let u = await env.DB.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first();
  if (!u && create) {
    const id = uid();
    await env.DB.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').bind(id, email, new Date().toISOString()).run();
    u = { id: id, email: email };
  }
  return u;
}
async function subOf(env, userId) {
  return await env.DB.prepare('SELECT * FROM subs WHERE user_id = ?').bind(userId).first();
}
async function newSession(env, userId) {
  const tok = randToken();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(tok), userId, now() + SESSION_DAYS * 86400, now()).run();
  return tok;
}
async function sessionUser(env, token) {
  if (!token) return null;
  const row = await env.DB.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').bind(await sha256(token)).first();
  if (!row || row.expires_at < now()) return null;
  return await env.DB.prepare('SELECT id, email FROM users WHERE id = ?').bind(row.user_id).first();
}
function bearer(req) {
  const h = req.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

async function sendLoginMail(env, email, url) {
  const body = {
    from: env.MAIL_FROM,
    to: [email],
    subject: 'ことぽすと：ログイン用のリンク',
    text: 'ことぽすとにログインするには、15分以内に下のリンクを開いてください。\n\n' + url +
      '\n\n心あたりがないときは、このメールを捨ててください。リンクを開かなければ何も起きません。\n\nことぽすと'
  };
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  return r.ok;
}

/* ---------- Stripe ---------- */
async function stripe(env, path, params, method) {
  const r = await fetch('https://api.stripe.com/v1/' + path, {
    method: method || 'POST',
    headers: {
      authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: params ? new URLSearchParams(params).toString() : undefined
  });
  const j = await r.json();
  if (!r.ok) throw new Error((j && j.error && j.error.message) || 'stripe error');
  return j;
}
/* Stripeからの通知は、署名を確かめてからしか使わない */
async function verifyStripe(env, raw, header) {
  const parts = {};
  String(header || '').split(',').forEach((p) => { const i = p.indexOf('='); if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(now() - Number(parts.t)) > 300) return false;        /* 5分より古い通知は受けない */
  const expect = await hmac(env.STRIPE_WEBHOOK_SECRET, parts.t + '.' + raw);
  const got = new Uint8Array(parts.v1.match(/../g).map((h) => parseInt(h, 16)));
  return sameBytes(expect, got);
}
function planOfPrice(env, priceId) {
  if (priceId === env.PRICE_PRO_MONTH || priceId === env.PRICE_PRO_YEAR) return 'pro';
  if (priceId === env.PRICE_FAMILY_MONTH || priceId === env.PRICE_FAMILY_YEAR) return 'family';
  return 'free';
}
function priceOf(env, plan, period) {
  if (plan === 'pro') return period === 'year' ? env.PRICE_PRO_YEAR : env.PRICE_PRO_MONTH;
  if (plan === 'family') return period === 'year' ? env.PRICE_FAMILY_YEAR : env.PRICE_FAMILY_MONTH;
  return '';
}
async function saveSub(env, userId, patch) {
  const t = now();
  await env.DB.prepare(
    'INSERT INTO subs (user_id, customer_id, subscription_id, plan, status, current_period_end, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(user_id) DO UPDATE SET customer_id = excluded.customer_id, subscription_id = excluded.subscription_id, ' +
    'plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end, updated_at = excluded.updated_at'
  ).bind(userId, patch.customer_id || null, patch.subscription_id || null, patch.plan || 'free', patch.status || 'none', patch.current_period_end || null, t).run();
}

/* ログイン済みの人とそのプランを取り出す。AI・バックアップはここを必ず通す */
async function withUser(env, req) {
  const user = await sessionUser(env, bearer(req));
  if (!user) return null;
  const sub = await subOf(env, user.id);
  return { user: user, plan: sub && isLive(sub.status) ? sub.plan : 'free' };
}

/* ---------- 入口 ---------- */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });

    try {
      if (p === '/v1/health') return json(env, req, { ok: true });

      /* --- ログインのリンクを送る --- */
      if (p === '/v1/auth/request' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const email = normEmail(b.email);
        if (!email) return fail(env, req, 'bad_email');
        const ip = req.headers.get('cf-connecting-ip') || '0';
        if (await limited(env, 'm:' + email, 3, 300) || await limited(env, 'i:' + ip, 20, 3600)) return fail(env, req, 'too_many', 429);
        const tok = randToken();
        await env.DB.prepare('INSERT INTO login_tokens (token_hash, email, expires_at) VALUES (?, ?, ?)')
          .bind(await sha256(tok), email, now() + LOGIN_MIN * 60).run();
        const link = url.origin + '/v1/auth/verify?t=' + encodeURIComponent(tok);
        await sendLoginMail(env, email, link);
        /* そのメールが登録済みかどうかは、返事から分からないようにする */
        return json(env, req, { sent: true });
      }

      /* --- リンクを確かめ、アプリに合言葉つきで戻す --- */
      if (p === '/v1/auth/verify' && req.method === 'GET') {
        const tok = url.searchParams.get('t') || '';
        const row = tok ? await env.DB.prepare('SELECT * FROM login_tokens WHERE token_hash = ?').bind(await sha256(tok)).first() : null;
        if (!row || row.used_at || row.expires_at < now()) {
          return Response.redirect(env.APP_ORIGIN + '/#/account?e=expired', 302);
        }
        await env.DB.prepare('UPDATE login_tokens SET used_at = ? WHERE token_hash = ?').bind(now(), row.token_hash).run();
        const user = await userByEmail(env, row.email, true);
        /* 合言葉は1回だけ使える短い札。URLに長生きする札を載せない */
        const code = randToken();
        await env.DB.prepare('INSERT INTO login_tokens (token_hash, email, expires_at) VALUES (?, ?, ?)')
          .bind(await sha256('x:' + code), user.email, now() + 300).run();
        return Response.redirect(env.APP_ORIGIN + '/#/account?c=' + encodeURIComponent(code), 302);
      }

      /* --- 合言葉 → 継続の札＋プランの札 --- */
      if (p === '/v1/auth/exchange' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const code = String(b.code || '');
        const row = code ? await env.DB.prepare('SELECT * FROM login_tokens WHERE token_hash = ?').bind(await sha256('x:' + code)).first() : null;
        if (!row || row.used_at || row.expires_at < now()) return fail(env, req, 'expired', 401);
        await env.DB.prepare('UPDATE login_tokens SET used_at = ? WHERE token_hash = ?').bind(now(), row.token_hash).run();
        const user = await userByEmail(env, row.email, true);
        const tok = await newSession(env, user.id);
        const ent = await makeEntitlement(env, user, await subOf(env, user.id));
        return json(env, req, { session: tok, email: user.email, entitlement: ent });
      }

      /* --- 継続の札 → 新しいプランの札（札も作り直す） --- */
      if (p === '/v1/auth/refresh' && req.method === 'POST') {
        const tok = bearer(req);
        const user = await sessionUser(env, tok);
        if (!user) return fail(env, req, 'unauthorized', 401);
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(tok)).run();
        const fresh = await newSession(env, user.id);
        const ent = await makeEntitlement(env, user, await subOf(env, user.id));
        return json(env, req, { session: fresh, email: user.email, entitlement: ent });
      }

      if (p === '/v1/auth/logout' && req.method === 'POST') {
        const tok = bearer(req);
        if (tok) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(tok)).run();
        return json(env, req, { ok: true });
      }

      /* --- 買う画面へ --- */
      if (p === '/v1/billing/checkout' && req.method === 'POST') {
        const user = await sessionUser(env, bearer(req));
        if (!user) return fail(env, req, 'unauthorized', 401);
        const b = await req.json().catch(() => ({}));
        const price = priceOf(env, b.plan, b.period);
        if (!price) return fail(env, req, 'bad_plan');
        let sub = await subOf(env, user.id);
        let customer = sub && sub.customer_id;
        if (!customer) {
          const c = await stripe(env, 'customers', { email: user.email, 'metadata[user_id]': user.id });
          customer = c.id;
          await saveSub(env, user.id, { customer_id: customer, plan: 'free', status: 'none' });
        }
        const s = await stripe(env, 'checkout/sessions', {
          mode: 'subscription',
          customer: customer,
          'line_items[0][price]': price,
          'line_items[0][quantity]': '1',
          locale: 'ja',
          success_url: env.APP_ORIGIN + '/#/account?paid=1',
          cancel_url: env.APP_ORIGIN + '/#/plans',
          'subscription_data[metadata][user_id]': user.id,
          'metadata[user_id]': user.id,
          allow_promotion_codes: 'true'
        });
        return json(env, req, { url: s.url });
      }

      /* --- 解約・カードの変更 --- */
      if (p === '/v1/billing/portal' && req.method === 'POST') {
        const user = await sessionUser(env, bearer(req));
        if (!user) return fail(env, req, 'unauthorized', 401);
        const sub = await subOf(env, user.id);
        if (!sub || !sub.customer_id) return fail(env, req, 'no_customer');
        const s = await stripe(env, 'billing_portal/sessions', {
          customer: sub.customer_id, return_url: env.APP_ORIGIN + '/#/account', locale: 'ja'
        });
        return json(env, req, { url: s.url });
      }

      /* --- Stripeからの通知 --- */
      if (p === '/v1/stripe/webhook' && req.method === 'POST') {
        const raw = await req.text();
        if (!(await verifyStripe(env, raw, req.headers.get('stripe-signature')))) return new Response('bad signature', { status: 400 });
        const ev = JSON.parse(raw);
        /* 同じ通知が二度来ても一度しか効かないようにする */
        const dup = await env.DB.prepare('SELECT event_id FROM webhook_seen WHERE event_id = ?').bind(ev.id).first();
        if (dup) return new Response('ok');
        await env.DB.prepare('INSERT INTO webhook_seen (event_id, seen_at) VALUES (?, ?)').bind(ev.id, now()).run();

        const o = ev.data && ev.data.object;
        if (ev.type === 'customer.subscription.created' || ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
          const userId = (o.metadata && o.metadata.user_id) ||
            (await env.DB.prepare('SELECT user_id FROM subs WHERE customer_id = ?').bind(o.customer).first() || {}).user_id;
          if (userId) {
            const priceId = o.items && o.items.data && o.items.data[0] && o.items.data[0].price && o.items.data[0].price.id;
            const gone = ev.type === 'customer.subscription.deleted';
            await saveSub(env, userId, {
              customer_id: o.customer,
              subscription_id: o.id,
              plan: gone ? 'free' : planOfPrice(env, priceId),
              status: gone ? 'canceled' : o.status,
              current_period_end: o.current_period_end
            });
          }
        }
        return new Response('ok');
      }

      /* --- AIエージェント --- */
      if (p === '/v1/ai/chat' && req.method === 'POST') {
        if (!env.ANTHROPIC_API_KEY) return fail(env, req, 'ai_not_configured', 503);
        const u = await withUser(env, req);
        if (!u) return fail(env, req, 'unauthorized', 401);
        return await aiChat(env, req, {
          user: u.user, plan: u.plan, now: now,
          json: (o, st) => json(env, req, o, st),
          fail: (c, st) => fail(env, req, c, st)
        });
      }
      if (p === '/v1/ai/status' && req.method === 'GET') {
        const u = await withUser(env, req);
        if (!u) return fail(env, req, 'unauthorized', 401);
        const ym = new Date().toISOString().slice(0, 7);
        const row = await env.DB.prepare('SELECT n FROM ai_usage WHERE user_id = ? AND ym = ?').bind(u.user.id, ym).first();
        return json(env, req, { ready: !!env.ANTHROPIC_API_KEY, used: row ? row.n : 0, cap: aiQuota(u.plan), plan: u.plan });
      }

      /* --- バックアップ（中身は端末で暗号化済み。サーバーは読めない） --- */
      if (p === '/v1/backup') {
        const u = await withUser(env, req);
        if (!u) return fail(env, req, 'unauthorized', 401);
        const c = { user: u.user, plan: u.plan, now: now, json: (o, st) => json(env, req, o, st), fail: (x, st) => fail(env, req, x, st) };
        if (req.method === 'PUT' || req.method === 'POST') return await backupPut(env, req, c);
        if (req.method === 'GET') return await backupGet(env, req, c);
        if (req.method === 'DELETE') return await backupDelete(env, req, c);
      }

      return fail(env, req, 'not_found', 404);
    } catch (e) {
      /* 中の事情は外に出さない */
      return fail(env, req, 'server_error', 500);
    }
  },

  /* 使い終わった札を掃除する（毎日） */
  async scheduled(ev, env) {
    const t = now();
    await env.DB.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(t - 86400).run();
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t).run();
    await env.DB.prepare('DELETE FROM rate WHERE reset_at < ?').bind(t - 86400).run();
    await env.DB.prepare('DELETE FROM webhook_seen WHERE seen_at < ?').bind(t - 30 * 86400).run();
  }
};
