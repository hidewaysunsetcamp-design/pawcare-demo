/* ことぽすと AIエージェント（v1.28）
 * ・サーバー（api.kotopost.jp）ごしにAIを呼ぶ。鍵は端末に持たない。
 * ・送るのは「いま必要な記録の抜粋」だけ。全部は送らない。サーバーは保存しない。
 * ・診断はしない。やることは、記録する・探す・メモを整える・聞くことを作る、の4つ。 */
(function () {
  'use strict';

  var API = 'https://api.kotopost.jp';

  function req(path, session, body, method) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 45000) : null;
    return fetch(API + path, {
      method: method || 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw Object.assign(new Error(j.error || 'error'), { code: j.error || 'error', status: r.status, used: j.used, cap: j.cap });
        return j;
      });
    }, function () { if (timer) clearTimeout(timer); throw Object.assign(new Error('offline'), { code: 'offline' }); });
  }

  /* 画面ごとの入口。label＝ボタンの文字、hint＝入力欄の案内、build＝最初に送る文 */
  var TASKS = [
    { id: 'log', label: '話して記録', icon: 'note',
      hint: '例：昨日の夜10時ごろ、黄色いのを吐いた',
      lead: '次の話し言葉を、記録の下書き（日時・種類・メモ）に変えてください。足りないところは質問してください。\n\n' },
    { id: 'ask', label: '記録から探す', icon: 'logs',
      hint: '例：最近いつ吐いた？ ここ1か月の体重は？',
      lead: '下の記録の中から探して、短く答えてください。記録に無いことは「記録にありません」と答えてください。\n\n', needLogs: true },
    { id: 'memo', label: '病院メモを作る', icon: 'stetho',
      hint: '先生に伝えたいことを、思いつくまま書いてください',
      lead: '次の内容と記録から、動物病院で先生に見せるメモを作ってください。時系列で、短い文で。病名や判断は書かないでください。\n\n', needLogs: true },
    { id: 'ask_vet', label: '聞くことリスト', icon: 'interview',
      hint: '気になっていることがあれば書いてください（空でも可）',
      lead: '下の記録を見て、次の診察で先生に聞くとよいことを、箇条書きで5つまで挙げてください。\n\n', needLogs: true },
    { id: 'food', label: 'ごはんを見る', icon: 'bowl',
      hint: 'フードの名前と、袋に書いてある成分を入力してください',
      lead: '次のフードの成分を整理し、この子の体重に対する一般的な給与量のめやすを示してください。処方食の場合は、先生の指示を優先するよう伝えてください。\n\n', needPet: true },
    { id: 'meds', label: '飲み合わせメモ', icon: 'med',
      hint: 'いま飲んでいる薬・サプリ・フードを書いてください',
      lead: '次の内容を、動物病院と薬局にそのまま見せられる一覧に整えてください。飲み合わせの可否は判定せず、先生に確認すべき点を箇条書きにしてください。\n\n' }
  ];

  function taskOf(id) { for (var i = 0; i < TASKS.length; i++) if (TASKS[i].id === id) return TASKS[i]; return TASKS[0]; }

  window.PAWCARE_AI = {
    API: API, TASKS: TASKS, taskOf: taskOf,
    status: function (session) { return req('/v1/ai/status', session, null, 'GET'); },
    chat: function (session, messages) { return req('/v1/ai/chat', session, { messages: messages }); }
  };
})();
