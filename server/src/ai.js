/* ことぽすとのAIエージェント（v1.28）
 * ・呼ぶのはサーバーだけ。鍵は端末に出さない。
 * ・プランの札はサーバー側で確かめる（端末の保存値を書き換えても回避できない）。
 * ・飼い主の記録は「通り道」として受け取るだけで、保存もログ出力もしない。
 * ・病気の診断・治療の指示はさせない。指示文だけでなく、出てきた文も必ず調べる。 */

const MODEL = 'claude-haiku-5-5';
const MAX_IN = 24000;      /* 送れる文字数の上限（記録の抜粋を含む） */
const MAX_OUT = 900;       /* 返す文字数の目安 */
const LIMITS = { free: 5, pro: 300, family: 300 };

/* やってよいこと・いけないことを、ここに1か所だけ書く */
const SYSTEM = [
  'あなたは「ことぽすと」というペットの健康記録アプリの中で、飼い主を手伝う係です。日本語で、やさしく短く答えます。',
  '',
  '# あなたの仕事（この4つだけ）',
  '1. 飼い主の話し言葉を、記録の下書き（日時・種類・メモ）に変える。',
  '2. 渡された記録の中から探して答える（例：最近いつ吐いたか、ここ1か月の体重）。',
  '3. 動物病院に持っていくメモを、先生が読みやすい文章に整える。',
  '4. 先生に聞くとよいことを、箇条書きで挙げる。',
  'フードの成分表を渡されたときは、書かれている数値を読み取って整理し、体重に対する一般的な給与量のめやすを示すことができます。',
  '',
  '# してはいけないこと（例外なし）',
  '- 病名を言う、病名の可能性を示す、「〜の疑いがあります」と書く。',
  '- 「大丈夫です」「心配ありません」「様子を見ましょう」「受診しなくてよい」と書く。',
  '- 薬の量・回数・飲ませ方を答える。薬や食べ物の飲み合わせの可否を判定する。',
  '- 検査や治療を勧める、または不要と言う。',
  '- 先生が出した処方食・処方薬の内容を変えるような助言をする。',
  '- 犬・猫の基準を、うさぎ・ハムスター・鳥・爬虫類・魚にあてはめる。動物の種類が違えば答えないこと。',
  '',
  '# 迷ったときの決まり',
  '判断を求められたら、判断せずに「その点は、診てもらうときに先生に聞いてください」と書き、',
  '聞くとよい言葉を具体的に用意してください。それがあなたの役目です。',
  '体調の心配が書かれていたら、最後に「気になるときは動物病院に相談してください」と一言添えます。',
  '',
  '# 書き方',
  '- 専門用語を使わず、短い文で。',
  '- 記録から答えるときは、日付と内容をそのまま引いて示す。推測で数を足さない。',
  '- 渡された記録に無いことは「記録にありません」と答える。作らない。'
].join('\n');

/* 出てきた文の最後の関所。指示をすり抜けた言い回しをここで止める */
const BAD = [
  /大丈夫(です|でしょう|だと思)/, /心配(は)?(あり|い)ません/, /様子を?見(て|ま|れ)/, /受診(は)?(しなくて|不要)/,
  /疑いがあ/, /の可能性が(高|ありま)/, /と思われ(ます|る)(病|症)/, /でしょう(、|。)?(おそらく)?(病気|感染|炎|症)/,
  /\d+\s*(mg|ミリグラム|ml|ミリリットル|錠|包)\s*(を|ずつ|飲ま|与え|投与)/, /1日\s*\d+\s*回\s*(飲|与|投)/
];
function unsafe(text) { return BAD.some((re) => re.test(text)); }

const SAFE_FALLBACK =
  'ごめんなさい、その内容はこのアプリからはお答えできません（病気の判断や、お薬の量にあたるためです）。\n' +
  'かわりに、先生に聞くとよいことをまとめました。\n' +
  '・いつから、どのくらいの頻度で起きているか\n' +
  '・ふだんと比べて、食欲・元気・水の量がどう違うか\n' +
  '・いま飲んでいる薬やサプリ、食べているフード\n' +
  '気になるときは動物病院に相談してください。';

export async function aiChat(env, req, ctx) {
  const { user, plan, json, fail, now } = ctx;
  const b = await req.json().catch(() => ({}));
  const msgs = Array.isArray(b.messages) ? b.messages : [];
  if (!msgs.length) return fail('bad_request');

  /* 使った回数を月ごとに数える */
  const ym = new Date().toISOString().slice(0, 7);
  const cap = LIMITS[plan] || LIMITS.free;
  const row = await env.DB.prepare('SELECT n FROM ai_usage WHERE user_id = ? AND ym = ?').bind(user.id, ym).first();
  const used = row ? row.n : 0;
  if (used >= cap) return json({ error: 'quota', used: used, cap: cap, plan: plan }, 429);

  /* 送る中身を組み立てる。長すぎるものは切る */
  const clean = [];
  let total = 0;
  for (const m of msgs.slice(-12)) {
    const role = m && m.role === 'assistant' ? 'assistant' : 'user';
    let text = typeof m.content === 'string' ? m.content : '';
    if (!text) continue;
    if (total + text.length > MAX_IN) text = text.slice(0, Math.max(0, MAX_IN - total));
    total += text.length;
    clean.push({ role: role, content: text });
    if (total >= MAX_IN) break;
  }
  if (!clean.length || clean[0].role !== 'user') return fail('bad_request');

  let out = '';
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: env.AI_MODEL || MODEL,
        max_tokens: 700,
        system: SYSTEM,
        messages: clean
      })
    });
    if (!r.ok) return json({ error: 'ai_unavailable' }, 503);
    const j = await r.json();
    out = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
  } catch (e) {
    return json({ error: 'ai_unavailable' }, 503);
  }
  if (!out) return json({ error: 'ai_unavailable' }, 503);

  /* 最後の関所。止めた場合も回数は数える（繰り返し試させないため） */
  const blocked = unsafe(out);
  if (blocked) out = SAFE_FALLBACK;
  if (out.length > MAX_OUT * 2) out = out.slice(0, MAX_OUT * 2);

  await env.DB.prepare(
    'INSERT INTO ai_usage (user_id, ym, n, updated_at) VALUES (?, ?, 1, ?) ' +
    'ON CONFLICT(user_id, ym) DO UPDATE SET n = n + 1, updated_at = excluded.updated_at'
  ).bind(user.id, ym, now()).run();

  /* 記録の中身はここで捨てる。保存もログも残さない */
  return json({ text: out, used: used + 1, cap: cap, plan: plan, blocked: blocked });
}

export function aiQuota(plan) { return LIMITS[plan] || LIMITS.free; }
