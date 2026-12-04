/* ことぽすとのバックアップ（v1.28）
 * 端末で暗号化してから送る。サーバーは中身を読めない（鍵は端末にしかない）。
 * 無料プランでも使える。命に関わる記録を守るための機能なので、料金で止めない。 */

const MAX_BLOB = 700 * 1024;   /* 暗号文の上限（D1の1行に収める） */

export async function backupPut(env, req, ctx) {
  const { user, json, fail, now } = ctx;
  const b = await req.json().catch(() => ({}));
  const blob = typeof b.blob === 'string' ? b.blob : '';
  const salt = typeof b.salt === 'string' ? b.salt.slice(0, 64) : '';
  const iv = typeof b.iv === 'string' ? b.iv.slice(0, 64) : '';
  /* base64以外は受け取らない。中身は読まないが、形だけは確かめる */
  if (!blob || !/^[A-Za-z0-9+/=]+$/.test(blob) || blob.length > MAX_BLOB) return fail('bad_blob');
  if (!salt || !iv) return fail('bad_blob');
  await env.DB.prepare(
    'INSERT INTO backups (user_id, blob, salt, iv, bytes, updated_at) VALUES (?, ?, ?, ?, ?, ?) ' +
    'ON CONFLICT(user_id) DO UPDATE SET blob = excluded.blob, salt = excluded.salt, iv = excluded.iv, ' +
    'bytes = excluded.bytes, updated_at = excluded.updated_at'
  ).bind(user.id, blob, salt, iv, blob.length, now()).run();
  return json({ ok: true, bytes: blob.length, updatedAt: now() });
}

export async function backupGet(env, req, ctx) {
  const { user, json } = ctx;
  const row = await env.DB.prepare('SELECT blob, salt, iv, bytes, updated_at FROM backups WHERE user_id = ?').bind(user.id).first();
  if (!row) return json({ empty: true });
  return json({ blob: row.blob, salt: row.salt, iv: row.iv, bytes: row.bytes, updatedAt: row.updated_at });
}

export async function backupDelete(env, req, ctx) {
  const { user, json } = ctx;
  await env.DB.prepare('DELETE FROM backups WHERE user_id = ?').bind(user.id).run();
  return json({ ok: true });
}
