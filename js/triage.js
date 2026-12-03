/* 問診の追加質問エンジン（v1.19）
 *
 * ■ このファイルの役割
 *   飼い主さんの答えに応じて「次に聞くこと」を決め、
 *   「いま電話したほうがよいか」「病院に着くまでにできること」「先生に伝えること」を組み立てる。
 *
 * ■ 絶対に守ること（CLAUDE.md 1・獣医師法17条・疾病診断用プログラムは管理医療機器）
 *   - `internal`（想定している病気の名前）は、質問の出し分けにだけ使う。**画面には絶対に出さない。**
 *     tests/e2e.py が「問診の結果に病名が出ていないこと」を毎回確かめている。
 *   - 急ぎの段階は 'now'（いますぐ電話）と 'soon'（できるだけ早く相談）の2つだけ。
 *     「様子見でよい」「急がなくてよい」は作らない。迷ったら 'now' に寄せる。
 *   - 犬・猫向けの質問を、ほかの動物に広げない（species で絞る）。
 *   - `before`（着くまでにできること）は、獣医師の確認を受ける対象。D.WATCH と同じ扱い。
 */
(function (global) {
  'use strict';

  var D = global.PAWCARE_DATA;

  /* 質問。id は答えの保存キー。kind: 'yn'（はい／いいえ／わからない）か choices */
  var YN = ['はい', 'いいえ', 'わからない'];

  var RULES = [
    {
      id: 'gdv', internal: '胃拡張・胃捻転', watch: 'gdv', species: ['dog'],
      when: function (a) { return hasAny(a, ['嘔吐', '元気がない', '呼吸が荒い', '体を触ると痛がる']); },
      ask: [
        { id: 'gdvBelly', q: 'お腹が急にふくれて、張っていますか？', hint: 'とくに左側がふくらんで見えることがあります' },
        { id: 'gdvRetch', q: '吐こうとしても、何も出てきませんか？' }
      ],
      now: function (x) { return yes(x.gdvBelly) || yes(x.gdvRetch); },
      tell: ['お腹が張り始めたおおよその時刻', '直前に食べた量と、食べてからの時間']
    },
    {
      id: 'pyo', internal: '子宮蓄膿症', watch: 'pyometra', species: ['dog', 'cat'], femaleIntact: true,
      when: function (a) { return hasAny(a, ['水をたくさん飲む', '元気がない', '食欲がない', '嘔吐', 'おしっこの異常']); },
      ask: [
        { id: 'pyoSpay', q: '避妊手術（おなかの手術）は済んでいますか？' },
        { id: 'pyoDisch', q: '陰部から、膿やおりもののようなものが出ていますか？', hint: '出ないこともあります', unless: function (x) { return yes(x.pyoSpay); } },
        { id: 'pyoHeat', q: '最後の発情（生理）から、2〜3か月以内ですか？', unless: function (x) { return yes(x.pyoSpay); } }
      ],
      now: function (x) { return !yes(x.pyoSpay) && (yes(x.pyoDisch) || yes(x.pyoHeat)); },
      soon: function (x) { return !yes(x.pyoSpay); },
      tell: ['避妊手術をしているかどうか', '最後の発情（生理）の時期', '水を飲む量とおしっこの量の変化']
    },
    {
      id: 'blocked', internal: '尿閉', watch: 'blocked', species: ['cat'],
      when: function (a) { return hasAny(a, ['おしっこの異常', '元気がない', '嘔吐', '食欲がない', '体を触ると痛がる']); },
      ask: [
        { id: 'uriNone', q: 'トイレで力んでいるのに、おしっこが出ていませんか？' },
        { id: 'uriLast', q: '最後におしっこが出たのは、いつですか？', choices: ['数時間以内', '半日ほど前', '1日以上前', 'わからない'] }
      ],
      now: function (x) { return yes(x.uriNone) || x.uriLast === '1日以上前'; },
      tell: ['最後におしっこが出た時刻', 'トイレの砂の固まりの数・色（写真があると助かります）']
    },
    {
      id: 'fate', internal: '動脈血栓塞栓症', watch: 'fate', species: ['cat'],
      when: function (a) { return hasAny(a, ['足を引きずる', 'ふらつき', '震え', '呼吸が荒い', '体を触ると痛がる']); },
      ask: [
        { id: 'fateSudden', q: '急に後ろ足が動かなくなりましたか？' },
        { id: 'fateCold', q: '後ろ足の先（肉球）が、前足より冷たいですか？', unless: function (x) { return no(x.fateSudden); } }
      ],
      now: function (x) { return yes(x.fateSudden) || yes(x.fateCold); },
      tell: ['足が動かなくなった時刻', '心臓の病気を指摘されたことがあるか']
    },
    {
      id: 'heat', internal: '熱中症', aid: 'heat', species: null,
      when: function (a) { return hasAny(a, ['呼吸が荒い', 'ふらつき', '元気がない', '震え']); },
      ask: [
        { id: 'heatPlace', q: '暑い場所にいましたか？', hint: '車の中、炎天下、風通しの悪い部屋など' }
      ],
      now: function (x) { return yes(x.heatPlace); },
      tell: ['暑い場所にいた時間', '気づいたときの様子']
    },
    {
      id: 'toxin', internal: '中毒・異物誤飲', species: null,
      when: function (a) { return hasAny(a, ['誤食']); },
      ask: [
        { id: 'toxWhat', q: '食べたものが何か、分かりますか？', hint: 'パッケージがあれば持っていってください' },
        { id: 'toxWhen', q: '食べてから、どのくらい経っていますか？', choices: ['1時間以内', '1〜3時間', '半日以内', 'それ以上', 'わからない'] }
      ],
      now: function () { return true; },
      before: ['自分で吐かせようとしない（かえって危ないことがあります）', 'パッケージや、食べ残し・吐いた物を持っていく'],
      tell: ['食べたものの名前と、おおよその量', '食べた時刻']
    },
    {
      id: 'seizure', internal: 'けいれん発作', species: null,
      when: function (a) { return hasAny(a, ['けいれん']); },
      ask: [
        { id: 'seizNow', q: 'いま、けいれんが続いていますか？' },
        { id: 'seizLen', q: 'けいれんは、どのくらい続きましたか？', choices: ['1分以内', '1〜5分', '5分以上', '何度もくり返している', 'わからない'] }
      ],
      now: function () { return true; },
      before: ['口の中に手や物を入れない', '周りの固い物をどけて、落ちない場所に移す', '始まった時刻を見て、続いた時間をはかる', 'スマホで動画が撮れれば撮っておく'],
      tell: ['けいれんが始まった時刻と、続いた時間', '回数（くり返しているか）']
    },
    {
      id: 'bleed', internal: '出血・外傷', species: null,
      when: function (a) { return hasAny(a, ['出血・けが']); },
      ask: [
        { id: 'bleedStop', q: '清潔な布で押さえても、出血が止まりませんか？' }
      ],
      now: function (x) { return yes(x.bleedStop); },
      soon: function () { return true; },
      before: ['清潔な布やガーゼで、傷の上から押さえる', '傷口を強くこすったり、消毒液を大量にかけたりしない'],
      tell: ['けがをしたときの状況', '出血が始まった時刻']
    },
    {
      id: 'breath', internal: '呼吸困難', species: null,
      when: function (a) { return hasAny(a, ['呼吸が荒い', '咳']); },
      ask: [
        { id: 'brRest', q: '休んでいるときも、苦しそうに呼吸していますか？' },
        { id: 'brColor', q: '舌や歯ぐきの色が、紫っぽい・白っぽいですか？' }
      ],
      now: function (x) { return yes(x.brRest) || yes(x.brColor); },
      before: ['だっこや移動を最小限にして、静かにさせる', '涼しい場所で、体を締めつけない姿勢にする'],
      tell: ['1分間の呼吸の回数（胸の上下を数える）', '舌や歯ぐきの色']
    },
    {
      id: 'gi', internal: '脱水をともなう消化器症状', species: null,
      when: function (a) { return hasAny(a, ['嘔吐', '下痢', '血便', '吐き戻し']); },
      ask: [
        { id: 'giWater', q: '水を飲んでも、すぐ吐いてしまいますか？' },
        { id: 'giBlood', q: '吐いた物や便に、血が混じっていますか？' }
      ],
      now: function (x) { return yes(x.giWater) || yes(x.giBlood); },
      soon: function () { return true; },
      tell: ['吐いた回数・便の回数と、最後の時刻', '吐いた物や便の見た目（写真があると助かります）']
    },
    {
      id: 'eye', internal: '眼の急性疾患', species: null,
      when: function (a) { return hasAny(a, ['目やに・目の充血']); },
      ask: [
        { id: 'eyePain', q: '目を痛がって、開けられない様子ですか？' }
      ],
      now: function (x) { return yes(x.eyePain); },
      soon: function () { return true; },
      before: ['目をこすらせない（エリザベスカラーがあれば付ける）', '目薬は、指示されたもの以外は使わない'],
      tell: ['どちらの目か', '気づいた時刻']
    },
    {
      id: 'limp', internal: '整形外科・神経の異常', species: null,
      when: function (a) { return hasAny(a, ['足を引きずる', 'ふらつき']); },
      ask: [
        { id: 'limpWeight', q: 'その足に、体重をかけられない様子ですか？' },
        { id: 'limpFall', q: '落ちた・ぶつけたなど、思い当たることがありますか？' }
      ],
      now: function (x) { return yes(x.limpFall); },
      soon: function () { return true; },
      tell: ['どの足か', '引きずり始めた時刻ときっかけ']
    }
  ];

  function hasAny(a, list) {
    var s = (a && a.symptoms) || [];
    for (var i = 0; i < list.length; i++) if (s.indexOf(list[i]) >= 0) return true;
    return false;
  }
  function yes(v) { return v === 'はい'; }
  function no(v) { return v === 'いいえ'; }

  /* この子・この答えに当てはまるルール */
  function rulesFor(pet, a) {
    return RULES.filter(function (r) {
      if (r.species && (!pet || r.species.indexOf(pet.species) < 0)) return false;
      if (r.femaleIntact) {
        var sx = pet && pet.sex;
        if (sx === 'male' || sx === 'male_neutered' || sx === 'female_spayed') return false;
      }
      return r.when(a || {});
    });
  }

  /* 追加で聞く質問。unless が真になった質問は出さない */
  function questionsFor(pet, a, extra) {
    var x = extra || {}, out = [], seen = {};
    rulesFor(pet, a).forEach(function (r) {
      r.ask.forEach(function (q) {
        if (seen[q.id] || (q.unless && q.unless(x))) return;
        seen[q.id] = 1;
        out.push({ id: q.id, q: q.q, hint: q.hint || '', choices: q.choices || YN });
      });
    });
    return out;
  }

  /* 結果。level は 'now' か 'soon' の2つだけ */
  function assess(pet, a, extra) {
    var x = extra || {}, level = 'soon', before = [], tell = [], internal = [];
    var watchById = {}, aidById = {};
    (D && D.WATCH ? D.WATCH : []).forEach(function (w) { watchById[w.id] = w; });
    (D && D.FIRST_AID ? D.FIRST_AID : []).forEach(function (f) { aidById[f.id] = f; });

    rulesFor(pet, a).forEach(function (r) {
      var isNow = r.now && r.now(x);
      if (!isNow && !(r.soon && r.soon(x))) return;
      if (isNow) level = 'now';
      internal.push(r.internal);
      var w = r.watch && watchById[r.watch], f = r.aid && aidById[r.aid];
      push(before, r.before);
      push(before, w && w.before);
      push(before, f && f.steps);
      push(tell, r.tell);
    });

    var common = aidById.common;
    push(before, common && common.steps);

    var unanswered = questionsFor(pet, a, x).filter(function (q) { return !x[q.id]; }).map(function (q) { return q.q; });
    return { level: level, before: before, tell: tell, unanswered: unanswered, internal: internal };
  }

  function push(arr, items) {
    if (!items) return;
    items.forEach(function (s) { if (arr.indexOf(s) < 0) arr.push(s); });
  }

  global.PAWCARE_TRIAGE = {
    VERSION: 1,
    YN: YN,
    RULES: RULES,
    rulesFor: rulesFor,
    questionsFor: questionsFor,
    assess: assess
  };
})(window);
