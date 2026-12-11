/* ことぽすと アバター（v1.11→v1.12でイラストに差し替え）
 * ホームで動く「うちの子」。動物ごとのイラストに、着せかえのアクセサリーを重ねる。
 * ・設定値はすべて下の一覧のidで持ち、一覧にない値は既定値に戻す（SVGに外部の文字列を入れない）。
 * ・セリフは記録の状況から決まった文を選ぶだけ。病気の判断や「大丈夫」といった言葉は使わない（ADR-007）。 */
(function () {
  'use strict';

  /* v1.12：オーナー提供のイラスト（img/avatars/*.webp）に差し替え。
   * 「すがた」は動物ごとの絵の種類、アクセサリーは頭の上に重ねるSVG。設定値は一覧のidだけ保存する。 */
  /* v1.24：オーナー提供の線画シート（犬5・猫5・うさぎ3・ハムスター3・鳥3・魚3）に差し替え。
   * head は「頭のてっぺんの位置（320×320の絵の中の座標）とアクセサリーの大きさ」。すがたごとに持つ。 */
  var LOOKS = {
    dog: [
      { id: 'base', label: 'たれみみ', file: 'dog', head: [160, 10, 1.2] },
      { id: 'curly', label: 'もこもこ', file: 'dog_curly', head: [160, 10, 1.07] },
      { id: 'slim', label: 'すらっと', file: 'dog_slim', head: [160, 10, 1.11] },
      { id: 'brown', label: 'たちみみ', file: 'dog_brown', head: [160, 29, 1.04] },
      { id: 'fluff', label: 'ふわふわ', file: 'dog_fluff', head: [160, 13, 1.22] }
    ],
    cat: [
      { id: 'base', label: 'まるねこ', file: 'cat', head: [160, 15, 1.22] },
      { id: 'fluff', label: 'ふわふわ', file: 'cat_fluff', head: [160, 16, 1.22] },
      { id: 'ear', label: 'とんがりみみ', file: 'cat_ear', head: [160, 43, 1.13] },
      { id: 'round', label: 'まんまる', file: 'cat_round', head: [160, 38, 1.22] },
      { id: 'slim', label: 'すらり', file: 'cat_slim', head: [76, 52, .72] }
    ],
    rabbit: [
      { id: 'base', label: 'たちみみ', file: 'rabbit', head: [160, 40, .8] },
      { id: 'lop', label: 'たれみみ', file: 'rabbit_lop', head: [160, 10, 1.21] },
      { id: 'fluff', label: 'もこもこ', file: 'rabbit_fluff', head: [160, 43, .92] }
    ],
    hamster: [
      { id: 'base', label: 'まるっと', file: 'hamster', head: [160, 33, 1.08] },
      { id: 'seed', label: 'たねもぐもぐ', file: 'hamster_seed', head: [160, 27, 1.04] },
      { id: 'fluff', label: 'ふわふわ', file: 'hamster_fluff', head: [160, 21, 1.15] }
    ],
    bird: [
      { id: 'base', label: 'セキセイ', file: 'bird', head: [160, 10, .8] },
      { id: 'buncho', label: 'ぶんちょう', file: 'bird_buncho', head: [160, 11, .95] },
      { id: 'okame', label: 'オカメ', file: 'bird_okame', head: [160, 10, .8] }
    ],
    fish: [
      { id: 'base', label: 'きんぎょ', file: 'fish', head: [258, 88, .8] },
      { id: 'angel', label: 'エンゼル', file: 'fish_angel', head: [230, 80, .85] },
      { id: 'betta', label: 'ベタ', file: 'fish_betta', head: [232, 78, .85] }
    ],
    reptile: [
      { id: 'base', label: 'ヤモリ', file: 'reptile', head: [160, 19, 1.22] },
      { id: 'turtle', label: 'カメ', file: 'reptile_turtle', head: [160, 10, 1.08] },
      { id: 'snake', label: 'ヘビ', file: 'reptile_snake', head: [160, 10, 1.12] }
    ],
    squirrel: [
      { id: 'base', label: 'ふさみみ', file: 'squirrel', head: [160, 14, 1.22] },
      { id: 'round', label: 'まるみみ', file: 'squirrel_round', head: [160, 10, 1.2] },
      { id: 'acorn', label: 'どんぐり', file: 'squirrel_acorn', head: [160, 10, 1.13] }
    ],
    insect: [
      { id: 'base', label: 'カブトムシ', file: 'insect', head: [160, 10, .97] },
      { id: 'stag', label: 'クワガタ', file: 'insect_stag', head: [160, 80, .84] },
      { id: 'butterfly', label: 'チョウ', file: 'insect_butterfly', head: [160, 52, 1.22] }
    ],
    other: [
      { id: 'base', label: 'ハリネズミ', file: 'other', head: [160, 20, 1.22] },
      { id: 'ferret', label: 'フェレット', file: 'other_ferret', head: [160, 12, .95] },
      { id: 'guinea', label: 'モルモット', file: 'other_guinea', head: [160, 10, 1.22] }
    ]
  };
  /* すがたに head がないときの既定値（いまは全種類に head があるが、念のため残す） */
  var HEAD = {
    dog: [168, 46, 1.35], cat: [132, 52, 1.2], rabbit: [152, 106, 1.05], hamster: [160, 36, 1.35], bird: [128, 30, 1.2],
    reptile: [228, 126, .95], fish: [126, 106, 1.05], squirrel: [112, 94, 1.05], insect: [160, 82, 1.2], other: [156, 78, 1.3]
  };
  /* v2.5：うちの子の写真（端末の中にだけある）。あれば丸い写真を絵のかわりに使う */
  function photoUrl(pet) { var P = window.PAWCARE_PHOTOS; return pet && pet.photoId && P ? P.urlSync(pet.photoId) : ''; }
  var PHOTO_HEAD = [160, 34, 1.05];
  function headOf(pet) { if (photoUrl(pet)) return PHOTO_HEAD; var lk = look(pet); return (lk && lk.head) || HEAD[spOf(pet)]; }
  var COLORS = [
    { id: 'red', label: 'あか', hex: '#E8705F' }, { id: 'pink', label: 'ピンク', hex: '#F5A6BC' }, { id: 'blue', label: 'あお', hex: '#6FAEDB' },
    { id: 'green', label: 'みどり', hex: '#7CC47A' }, { id: 'yellow', label: 'きいろ', hex: '#F2CF4A' }, { id: 'purple', label: 'むらさき', hex: '#A98FDB' }
  ];
  var ACCS = [{ id: 'none', label: 'なし' }, { id: 'ribbon', label: 'リボン' }, { id: 'hat', label: 'パーティー帽' }, { id: 'crown', label: 'おうかん' }];
  var BG = [
    { id: 'sky', label: 'そら', a: '#E6F0EC', b: '#FFFFFF' }, { id: 'grass', label: 'はらっぱ', a: '#E3EDE6', b: '#F6FAF8' },
    { id: 'sunset', label: 'ゆうやけ', a: '#FFE9E2', b: '#FFF6F2' }, { id: 'night', label: 'よぞら', a: '#CBD8D1', b: '#EDF2EF' },
    { id: 'water', label: 'みずべ', a: '#DEEAE9', b: '#F3F9F8' }
  ];
  var DEFAULT_ACC = { dog: 'none', cat: 'none', rabbit: 'ribbon', hamster: 'none', bird: 'none', reptile: 'none', fish: 'none', squirrel: 'none', insect: 'none', other: 'none' };

  function find(list, id, dflt) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return dflt !== undefined ? find(list, dflt) : list[0]; }
  function spOf(pet) { return LOOKS[pet && pet.species] ? pet.species : 'other'; }
  function settings(pet) {
    var sp = spOf(pet);
    var a = (pet && pet.avatar) || {};
    return {
      look: find(LOOKS[sp], a.look, 'base').id, acc: find(ACCS, a.acc, DEFAULT_ACC[sp]).id,
      accColor: find(COLORS, a.accColor, 'pink').id, bg: find(BG, a.bg, 'sunset').id
    };
  }
  function look(pet) { var s = settings(pet); return find(LOOKS[spOf(pet)], s.look); }

  var INK = '#1F5C46';
  var SW = 'stroke="' + INK + '" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"';
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    var t = f < 0 ? 0 : 255, p = Math.abs(f);
    var c = function (v) { return Math.round((t - v) * p + v); };
    return '#' + ((1 << 24) + (c(r) << 16) + (c(g) << 8) + c(b)).toString(16).slice(1);
  }
  /* 頭の上のアクセサリー（320×320のSVG。絵の上に重ねる） */
  function accSvg(pet) {
    var s = settings(pet), lk = look(pet);
    if (s.acc === 'none' || (lk.acc && !photoUrl(pet))) return '';
    var h = headOf(pet), c = find(COLORS, s.accColor).hex, dk = shade(c, -0.3);
    var g;
    if (s.acc === 'ribbon') g = '<path d="M0 0 l-26 -16 v32 z M0 0 l26 -16 v32 z" fill="' + c + '" ' + SW + '/><circle r="8" fill="' + dk + '" ' + SW + '/>';
    else if (s.acc === 'hat') g = '<path d="M-24 6 L0 -60 L24 6 Z" fill="' + c + '" ' + SW + '/><path d="M-14 -16 L12 -24 M-8 -36 L7 -41" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cy="-62" r="9" fill="#F7D95C" ' + SW + '/>';
    else g = '<path d="M-30 6 L-26 -28 L-12 -10 L0 -36 L12 -10 L26 -28 L30 6 Z" fill="#F7D95C" ' + SW + '/><circle cy="-4" r="6" fill="' + c + '"/>';
    return '<g class="av-acc" transform="translate(' + h[0] + ' ' + (h[1] + 2) + ') scale(' + h[2] + ')">' + g + '</g>';
  }
  function imgUrl(pet) { return photoUrl(pet) || 'img/avatars/' + look(pet).file + '.webp'; }

  /* アバターのHTML。opts.static=true で動きなし */
  function html(pet, opts) {
    opts = opts || {};
    var size = opts.size || 140, sp = spOf(pet);
    return '<span class="av av-' + sp + (photoUrl(pet) ? ' av-photo' : '') + (opts.static ? '' : ' av-live') + '" style="width:' + size + 'px;height:' + size + 'px" role="img" aria-label="' + (opts.label || 'うちの子のアバター').replace(/[<>"&]/g, '') + '">' +
      '<span class="av-shadow" aria-hidden="true"></span><span class="av-body"><img src="' + imgUrl(pet) + '" alt="" width="' + size + '" height="' + size + '" draggable="false">' +
      '<svg class="av-over" viewBox="0 0 320 320" aria-hidden="true">' + accSvg(pet) + '</svg></span></span>';
  }
  /* 画像用：キャンバスに描く */
  function draw(ctx, pet, x, y, size) {
    var load = function (src) { return new Promise(function (ok, ng) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = ng; i.src = src; }); };
    var over = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="' + size + '" height="' + size + '">' + accSvg(pet) + '</svg>';
    return Promise.all([load(imgUrl(pet)), load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(over))]).then(function (im) {
      if (photoUrl(pet)) {
        /* 写真は丸く切り抜いて、白いふちをつける（ホームの見た目と同じ） */
        var r = size * 0.44, cx = x + size / 2, cy = y + size * 0.54;
        ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
        ctx.drawImage(im[0], cx - r, cy - r, r * 2, r * 2); ctx.restore();
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = size * 0.025; ctx.strokeStyle = '#fff'; ctx.stroke();
      } else ctx.drawImage(im[0], x, y, size, size);
      ctx.drawImage(im[1], x, y, size, size);
    });
  }
  var FILES = []; Object.keys(LOOKS).forEach(function (k) { LOOKS[k].forEach(function (l) { FILES.push('img/avatars/' + l.file + '.webp'); }); });

  /* セリフの候補を、記録の状況から優先度順に選ぶ。ctxは app.js から渡す（今日の記録・連続日数など） */
  function lines(pet, ctx) {
    var out = [];
    var add = function (t) { if (t) out.push(t); };
    if (ctx.calm) return ['ここにいるよ。上の案内を先に見てね。'];
    var h = ctx.hour;
    var has = function (c) { return ctx.quick.indexOf(c) >= 0; };
    if (ctx.due) add(ctx.due + 'の予定、わすれないでね。');
    if (ctx.daily && ctx.daily.goal.length) {
      if (ctx.daily.perfect) add('今日のお世話、パーフェクト！ ありがとう！');
      else if (ctx.daily.done.length && ctx.daily.left <= 2) add('今日のお世話、あと' + ctx.daily.left + 'つ！ がんばろ〜');
    }
    if (ctx.tourNext) add('つぎは「' + ctx.tourNext + '」を見に行ってみよ？ 探検ミッションだよ！');
    if (has('food') && !ctx.today.food) add(h < 11 ? 'おはよう！ 朝ごはん、記録してくれる？' : '今日のごはん、記録してくれる？');
    if (has('temp') && !ctx.today.temp && (pet.species === 'reptile' || pet.species === 'insect')) add('今日のおへやの温度、はかってみて？');
    if (has('tank') && ctx.daysSince.tank > 7 && (pet.species === 'fish' || pet.species === 'reptile' || pet.species === 'hamster' || pet.species === 'bird')) add('おそうじ・水換え、そろそろかな？');
    if (has('weight') && ctx.daysSince.weight > 30) add('そろそろ体重、はかってみない？');
    if (has('walk') && !ctx.today.walk && h >= 15 && h < 20) add('お散歩いきたいな〜！');
    if (ctx.streak >= 3) add(ctx.streak + '日つづけて記録してくれてるね。ありがとう！');
    if (ctx.prepLeft > 0) add('もしもの準備、あと' + ctx.prepLeft + 'つ。いっしょにやろう！');
    if (ctx.today.count >= 3) add('今日もいっぱい見てくれてうれしいな。');
    if (ctx.today.food) add('ごはん、おいしかった〜！');
    if (h >= 21 || h < 4) add('おやすみ前に、今日のようすを残しておこうね。');
    else if (h < 10) add('おはよう！ 今日もよろしくね。');
    add('なでなでしてくれる？');
    return out;
  }
  var TAP = ['えへへ、くすぐったい！', 'だいすき！', 'もっとあそぼ！', 'うれしいな〜', 'ずっといっしょだよ'];

  window.PAWCARE_AVATAR = { LOOKS: LOOKS, COLORS: COLORS, ACCS: ACCS, BG: BG, settings: settings, look: look, imgUrl: imgUrl, photoUrl: photoUrl, html: html, draw: draw, FILES: FILES, lines: lines, TAP: TAP, find: find };
})();
