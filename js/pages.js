/* 紹介ページ・フッター・運営情報と規約（v1.20）
 *
 * ■ 役割
 *   はじめて来た人に「何ができるアプリか」「いくらか」「データはどこにあるか」を伝え、
 *   運営者情報・利用規約・プライバシーポリシー・問い合わせ先への入口を全ページに置く。
 *
 * ■ 守ること
 *   - 病気の診断・治療の指示はしない。効果を断定しない（CLAUDE.md 1）。
 *   - 「データは他の端末と同期されない」案内を消さない（CLAUDE.md 5）。
 *   - 運営者の氏名・住所は、この公開リポジトリに書かない。OWNER の空欄はオーナーが入れる。
 *   - 有料プランは「準備中」の表示を外さない。
 */
(function (global) {
  'use strict';

  /* オーナーに入れてもらう欄。空のままなら画面に「準備中」と出る */
  /* オーナーが記入する欄。有料プランを売る前に、name・address・phone・representative を必ず埋めること。
   * 特定商取引法では「請求があったら開示します」という書き方は原則として認められていない。 */
  var OWNER = {
    name: '',          /* 販売事業者（個人なら本名。屋号だけは不可） */
    address: '',       /* 所在地 */
    phone: '',         /* つながる電話番号 */
    representative: '',/* 運営責任者名 */
    email: 'kotopost.jp@gmail.com',
    established: ''    /* 開設日 */
  };

  var TBD = '<span class="tbd">（準備中）</span>';
  function val(v) { return v ? esc(v) : TBD; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var FEATURES = [
    { ic: 'bolt', t: 'ワンタップ記録', b: 'ごはん・お水・トイレ・元気・お薬・体重。様子を見たその場で1タップ。続けるハードルを、いちばん低くしました。', n: '記録はホーム画面に一本化' },
    { ic: 'note', t: '問診まとめ', b: '病院で聞かれることを、順番に答えるだけ。毎日の記録は自動で反映され、答えに合わせて質問が増えます。', n: '途中で閉じても続きから' },
    { ic: 'shield', t: 'もしもカード＆緊急時の案内', b: '持病・アレルギー・かかりつけを1枚にまとめた「もしもカード」と、誤食などの緊急時の案内を、すぐ開ける場所に。', n: '家族との共有を想定した設計' }
  ];

  var STEPS = [
    { t: 'うちの子を登録', b: '名前・種類・年齢を入れるだけ。複数頭も登録できます。' },
    { t: '毎日ワンタップ', b: '様子を見たらタップ。カレンダーに色が付いていくので、抜けた日もすぐ分かります。' },
    { t: '病院でそのまま見せる', b: '問診まとめを開いて先生へ。QRコードでも渡せます。説明が短く、正確になります。' }
  ];

  var FAQ = [
    ['登録やログインは必要ですか？', '必要ありません。開いたその日から使えます。ログイン機能は、端末を替えても記録が残るように、これから作ります。'],
    ['記録したデータはどこに保存されますか？', 'いまは、お使いの端末のブラウザの中だけに保存されます。ほかの端末とは同期されません。機種変更のときは、設定画面からバックアップファイルを書き出して引き継いでください。'],
    ['犬と猫、両方に使えますか？', '使えます。犬・猫のほかに、うさぎ・ハムスター・鳥・爬虫類・魚・リス・昆虫にも対応しています。ただし、危険な様子の案内など一部の内容は犬・猫向けです。'],
    ['病気の診断はしてくれますか？', 'しません。見た様子を整理して、先生に伝えやすくするアプリです。診断や治療は、動物病院にご相談ください。'],
    ['お金はかかりますか？', '無料で使えます。緊急時の案内・電話・もしもカード・QRは、これからもずっと無料のままにします。有料プランは準備中です。']
  ];

  var PLANS = [
    { id: 'free', name: 'フリー', price: '¥0', per: '／ずっと無料', lead: '1頭の毎日の記録に。', items: ['ペット登録 1頭', 'ワンタップ記録・カレンダー', '問診まとめ', 'もしもカード・緊急時の案内'], now: true },
    { id: 'pro', name: 'プロ', price: '¥600', per: '／月', lead: '多頭飼いと、記録の振り返りに。', items: ['フリーの全機能', 'ペット登録の上限アップ', '記録の振り返り・検索の強化', '問診まとめの保存枠アップ'], rec: true },
    { id: 'family', name: 'ファミリー', price: '¥980', per: '／月', lead: '家族みんなで見守るために。', items: ['プロの全機能', '家族メンバーとの共有', 'もしもカードの共有', 'お世話の担当分け'] }
  ];

  var ICONS = {
    bolt: '<path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5Z"/>',
    note: '<path d="M6 3h8l4 4v14H6V3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 12h6M9 16h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    shield: '<path d="M12 3 5 6v6c0 4.2 2.9 7.9 7 9 4.1-1.1 7-4.8 7-9V6l-7-3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m9 12 2 2 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    check: '<path d="m5 12 4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
  };
  function icon(name, cls) {
    return '<svg class="pg-ic ' + (cls || '') + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  /* 紹介ページ（#/about） */
  function aboutHtml() {
    var h = '<section class="pg-hero">' +
      '<p class="pg-badge">' + icon('check') + 'ペットの健康記録アプリ</p>' +
      '<h1 class="pg-h1">うちの子の<span class="hl">「いつも」</span>を、<br>先生へ<span class="hl-t">ちゃんと届ける。</span></h1>' +
      '<p class="pg-lead">ごはん・トイレ・元気の様子はワンタップで記録。動物病院で聞かれることを問診で整理して、そのまま先生に見せられます。「なんとなく元気がない」を、伝わる記録に。</p>' +
      '<div class="pg-ctas"><button type="button" class="btn primary" data-action="newPet">無料ではじめる</button>' +
      '<button type="button" class="btn ghost" data-action="loadSample">サンプルで試す</button></div>' +
      '<ul class="pg-trust">' +
      ['ログイン不要ですぐ使える', 'データは端末の中に保存', '緊急時の機能はずっと無料'].map(function (t) {
        return '<li>' + icon('check', 'ok') + esc(t) + '</li>';
      }).join('') + '</ul>' +
      '<div class="pg-hero-art" aria-hidden="true">' +
      ['dog', 'cat', 'rabbit', 'bird'].map(function (f) {
        return '<img src="img/avatars/' + f + '.webp" alt="" width="84" height="84" loading="lazy">';
      }).join('') + '</div></section>';

    h += '<section class="pg-sec"><p class="pg-eyebrow">できること</p><h2>できることは、3つに絞りました</h2>' +
      '<p class="pg-sub">多機能より「毎日続くこと」。記録する、まとめる、備える。この3つだけを、迷わず使える形にしています。</p>' +
      '<div class="pg-cards">' + FEATURES.map(function (f) {
        return '<div class="pg-card"><span class="pg-card-ic">' + icon(f.ic) + '</span><h3>' + esc(f.t) + '</h3><p>' + esc(f.b) + '</p>' +
          '<p class="pg-note">' + icon('check', 'ok') + esc(f.n) + '</p></div>';
      }).join('') + '</div></section>';

    h += '<section class="pg-sec alt"><p class="pg-eyebrow">使い方</p><h2>使い方は、登録なしで3ステップ</h2>' +
      '<p class="pg-sub">アプリのインストールも、アカウント登録も要りません。開いたら、その日から記録が始まります。</p>' +
      '<ol class="pg-steps">' + STEPS.map(function (s, i) {
        return '<li><span class="pg-num">' + (i + 1) + '</span><div><h3>' + esc(s.t) + '</h3><p>' + esc(s.b) + '</p></div></li>';
      }).join('') + '</ol></section>';

    h += '<section class="pg-sec"><p class="pg-eyebrow">料金</p><h2>料金は、トップから見える場所に</h2>' +
      '<p class="pg-sub">まずは無料で十分に使えます。頭数が増えたら、家族で共有したくなったら、そのときに。</p>' +
      plansCards() +
      '<p class="pg-fine">命に関わる機能（緊急時の案内・電話・もしもカード・QRの要点）は、有料プランができたあとも無料のままにします。</p></section>';

    h += '<section class="pg-sec alt"><p class="pg-eyebrow">よくある質問</p><h2>よくある質問</h2><div class="pg-faq">' +
      FAQ.map(function (q) {
        return '<details><summary>' + esc(q[0]) + '</summary><p>' + esc(q[1]) + '</p></details>';
      }).join('') + '</div></section>';

    h += '<section class="pg-cta"><h2>今日の「いつも」から、記録をはじめよう。</h2>' +
      '<p>登録は名前と種類だけ。1分で終わります。</p>' +
      '<button type="button" class="btn primary block" data-action="newPet">無料ではじめる</button></section>';
    return h;
  }

  function plansCards() {
    return '<div class="pg-plans">' + PLANS.map(function (p) {
      return '<div class="pg-plan' + (p.rec ? ' rec' : '') + '">' + (p.rec ? '<span class="pg-rec">おすすめ</span>' : '') +
        '<h3>' + esc(p.name) + '</h3><p class="pg-price">' + esc(p.price) + '<small>' + esc(p.per) + '</small></p>' +
        '<p class="pg-plan-lead">' + esc(p.lead) + '</p><ul>' +
        p.items.map(function (i) { return '<li>' + icon('check', 'ok') + esc(i) + '</li>'; }).join('') + '</ul>' +
        (p.now ? '<button type="button" class="btn primary block" data-action="newPet">無料ではじめる</button>'
               : '<p class="pg-soon">◆ 有料プランは準備中です</p>') + '</div>';
    }).join('') + '</div>';
  }

  /* 運営情報・規約（#/legal）。本文は下書き（弁護士の確認前） */
  function legalHtml() {
    var h = '<h1 class="page-title">運営情報・規約</h1>' +
      '<nav class="set-index" aria-label="このページの目次">' +
      [['lg-about', '運営者情報'], ['lg-terms', '利用規約'], ['lg-billing', '有料プランの利用条件'], ['lg-privacy', 'プライバシーポリシー'], ['lg-contact', 'お問い合わせ'], ['lg-tokushoho', '特定商取引法に基づく表記']]
        .map(function (x) { return '<button type="button" class="chip" data-action="jumpTo" data-id="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</nav>' +
      '<p class="draft-note">利用規約とプライバシーポリシーは下書きです。正式公開の前に、専門家の確認を受けます。</p>';

    h += '<section class="card" id="lg-about"><h2>運営者情報</h2><dl class="kv">' +
      '<dt>サービス名</dt><dd>ことぽすと（KOTOPOST）</dd>' +
      '<dt>運営者</dt><dd>' + val(OWNER.name) + '</dd>' +
      '<dt>運営責任者</dt><dd>' + val(OWNER.representative) + '</dd>' +
      '<dt>所在地</dt><dd>' + val(OWNER.address) + '</dd>' +
      '<dt>連絡先</dt><dd><a href="mailto:' + esc(OWNER.email) + '">' + esc(OWNER.email) + '</a></dd>' +
      '</dl></section>';

    h += '<section class="card" id="lg-terms"><h2>利用規約</h2><ol class="lg-list">' + [
      ['目的', 'この規約は、ことぽすと（以下「本サービス」）の利用条件を定めるものです。本サービスを使われた方は、この規約に同意したものとします。'],
      ['本サービスの性質', '本サービスは、飼い主の方が見た様子を記録し、整理して動物病院に伝えるための道具です。<strong>病気の診断や治療の指示は行いません。</strong>体調に不安があるときは、必ず動物病院にご相談ください。本サービスの内容をもとに受診を見合わせるなどの判断は、なさらないでください。'],
      ['データの保存', '記録は、お使いの端末のブラウザの中に保存されます。ほかの端末とは同期されません。端末の故障・買い替え・ブラウザのデータ消去によって、記録が失われることがあります。大切な記録は、設定画面からバックアップを書き出して保管してください。'],
      ['禁止事項', '法令に反する行為、本サービスの運営を妨げる行為、ほかの方の権利を侵害する行為はご遠慮ください。'],
      ['免責', '本サービスは現状のまま提供されます。運営者は、本サービスの利用によって生じた損害について、故意または重大な過失がある場合を除き、責任を負いません。'],
      ['規約の変更', 'この規約は変更することがあります。変更したときは、本ページでお知らせします。'],
      ['準拠法', 'この規約は日本法に従って解釈されます。']
    ].map(function (x) { return '<li><strong>' + x[0] + '</strong><p>' + x[1] + '</p></li>'; }).join('') + '</ol></section>';

    h += '<section class="card" id="lg-billing"><h2>有料プランの利用条件</h2>' +
      '<ol class="terms-list">' +
      '<li><strong>料金と自動更新</strong>　有料プランは、1か月または1年ごとの自動更新です。各期間のはじめに、表示した金額（税込）をクレジットカードで決済します。</li>' +
      '<li><strong>解約</strong>　アプリの「アカウント」からいつでも解約できます。解約した場合も、お支払い済みの期間の終わりまではご利用いただけます。日割りでの返金はありません。</li>' +
      '<li><strong>支払いができなかったとき</strong>　カードの有効期限切れなどで決済できない場合、一定期間ののち有料の機能を停止します。記録そのものは端末に残り、無料の機能はそのままお使いいただけます。</li>' +
      '<li><strong>価格の変更</strong>　価格を変える場合は、適用の30日前までにアプリとメールでお知らせします。変更に同意いただけない場合は、適用前に解約できます。</li>' +
      '<li><strong>命に関わる機能</strong>　緊急時の案内・電話の読み上げメモ・病院に渡すQRの要点・もしもカードは、料金プランにかかわらず、いつでも無料でお使いいただけます。</li>' +
      '<li><strong>サービスの終了</strong>　やむを得ずサービスを終了する場合は、3か月前までにお知らせし、未提供分を返金します。終了後も、お手元の端末のデータと書き出したバックアップは残ります。</li>' +
      '<li><strong>医療ではありません</strong>　有料プランを含め、ことぽすとは病気の診断・治療の指示を行いません。体調に不安があるときは動物病院にご相談ください。</li>' +
      '</ol></section>';

    /* プライバシーポリシー（ADR-052）：要点は見える場所に、詳しい説明は項目ごとに「タップで開く」 */
    var fold = function (t, body) { return '<details class="pv-more"><summary>' + t + '</summary><div class="pv-body">' + body + '</div></details>'; };
    h += '<section class="card" id="lg-privacy"><h2>プライバシーポリシー</h2>' +
      '<p class="label">ひと目でわかるまとめ</p><ul class="pv-sum">' +
      '<li>記録・写真・メモは、この端末の中だけに保存します。</li>' +
      '<li>外に出るのは、あなたが送る操作をしたときだけです。</li>' +
      '<li>あなたやうちの子がわかる形で、ほかの会社に売ったり渡したりしません。</li></ul>' +
      '<p class="small">項目をタップすると、くわしい説明が開きます。</p>' +
      fold('集めていない情報', '<p>本サービスは、ふだんの記録のためのサーバーを持ちません。ペットの記録・写真・メモ・病院の連絡先は、お使いの端末の中だけに保存され、運営者に送られることはありません。</p>' +
        '<p>端末の記録は、設定の「すべてのデータを削除」でいつでも消せます。ブラウザの履歴・サイトデータを消したときも消えます。</p>') +
      fold('外部に送られるもの', '<p>次の操作をしたときだけ、情報が外に渡ります。</p><ul>' +
        '<li><strong>電話・共有ボタン</strong>：お使いの端末の電話アプリや、共有先のアプリに情報が渡ります。</li>' +
        '<li><strong>Googleカレンダーに追加</strong>：ペット名・予定名・メモがGoogleに送られます。</li>' +
        '<li><strong>近くの動物病院を探す</strong>：Googleマップで検索します。検索語は「動物病院」などの決まった言葉だけです。</li>' +
        '<li><strong>文字の形（フォント）</strong>：見出しの文字を Google Fonts から読み込むため、端末の通信情報（IPアドレスなど）が Google に渡ります。記録の内容は渡りません。</li></ul>') +
      fold('共有リンク', '<p>病院への共有リンクを作ると、その内容はリンクの文字列そのものに含まれます（サーバーには保存されません）。リンクを知っている人は内容を見られるため、送る相手にご注意ください。</p>' +
        '<p>LINE・メールで送ると、そのアプリの送信履歴にも残ります。</p>') +
      fold('AIについて', '<p><strong>AIにたのんだときだけ</strong>、うちの子のプロフィールと最近60日の記録の抜粋が、当方のサーバーを通ってAIの提供会社（Anthropic社）に送られます。当方のサーバーはその内容を保存しません。AIを使わなければ送られません。</p>') +
      fold('バックアップについて', '<p><strong>クラウドバックアップ</strong>では、記録をお使いの端末で暗号にしてから預かります。暗号を解く合言葉は端末の中だけにあり、当方は中身を読めません。合言葉を忘れた場合、当方でも元に戻せません。</p>') +
      fold('研究・開発への協力', '<p>設定画面で同意された方の記録を、将来、ペットの医療の研究とアプリの改良に使わせていただくことがあります。個人やどのご家庭のペットかが分かる形で、第三者に提供・販売することはありません。外部に出すのは、多数の記録をまとめた統計だけです。同意は任意で、いつでも取り消せます。</p>') +
      fold('有料プランでサーバーに置くもの', '<p>メールでログインしていただいた場合に限り、<strong>メールアドレス</strong>と<strong>お支払いの状態（プラン名・契約の状態・次の更新日）</strong>を当方のサーバー（Cloudflare）に保存します。カード情報はStripe社が預かり、当方は受け取りません。</p>' +
        '<p><strong>ペットの健康の記録・問診の内容・もしもカードは、サーバーに送りません。</strong>これらはお使いの端末の中だけに残ります。</p>') +
      fold('アカウントの削除', '<p>アカウントの削除をご希望の場合は、お問い合わせ先までご連絡ください。メールアドレスと契約の記録を消します（法令で保存が必要な取引記録を除きます）。</p>') +
      fold('お問い合わせ', '<p>このポリシーについてのご質問は、下の連絡先までお願いします。</p>') +
      '</section>';

    h += '<section class="card" id="lg-contact"><h2>お問い合わせ</h2>' +
      '<p>ご意見・ご要望・不具合のご連絡は、こちらまでお願いします。</p>' +
      '<p><a class="btn ghost block" href="mailto:' + esc(OWNER.email) + '?subject=' + encodeURIComponent('ことぽすと お問い合わせ') + '">' + esc(OWNER.email) + 'にメールする</a></p>' +
      '<p class="muted small">動物の体調についてのご相談にはお答えできません。かかりつけの動物病院にご相談ください。</p></section>';

    h += '<section class="card" id="lg-tokushoho"><h2>特定商取引法に基づく表記</h2>' +
      (OWNER.name && OWNER.address && OWNER.phone ? '' : '<p class="notice-small">有料プランの販売開始までに、この欄の事業者名・所在地・電話番号を記入します。記入までは有料プランを販売しません。</p>') +
      '<dl class="kv"><dt>販売事業者</dt><dd>' + val(OWNER.name) + '</dd>' +
      '<dt>運営責任者</dt><dd>' + val(OWNER.representative) + '</dd>' +
      '<dt>所在地</dt><dd>' + val(OWNER.address) + '</dd>' +
      '<dt>電話番号</dt><dd>' + val(OWNER.phone) + '</dd>' +
      '<dt>連絡先</dt><dd><a href="mailto:' + esc(OWNER.email) + '">' + esc(OWNER.email) + '</a>（お問い合わせはメールでお願いします）</dd>' +
      '<dt>販売価格</dt><dd>プロプラン 月額600円（税込）／年額6,000円（税込）<br>ファミリープラン 月額980円（税込）／年額9,800円（税込）※準備中</dd>' +
      '<dt>商品代金以外の必要料金</dt><dd>インターネットの通信料はお客様のご負担となります。</dd>' +
      '<dt>お支払い方法</dt><dd>クレジットカード（Stripe社の決済画面でお支払いいただきます。カード番号を当方が受け取ることはありません）</dd>' +
      '<dt>お支払い時期</dt><dd>お申し込み時にお支払いいただき、以降は契約期間（1か月または1年）ごとに自動で更新し、同額を決済します。</dd>' +
      '<dt>提供時期</dt><dd>お支払いの手続きが完了した時点から、すぐにご利用いただけます。</dd>' +
      '<dt>解約</dt><dd>アプリの「アカウント」からいつでも解約できます。解約しても、お支払い済みの期間の終わりまでご利用いただけます。</dd>' +
      '<dt>返品・返金</dt><dd>サービスの性質上、お支払い後の日割りでの返金はお受けできません。当方の都合でサービスを終了する場合は、未提供分を返金します。</dd>' +
      '<dt>動作環境</dt><dd>最新のSafari・Chrome・Edge・Firefox。データは端末のブラウザ内に保存します。</dd>' +
      '</dl></section>';
    return h;
  }

  /* 全ページ共通のフッター */
  function footerHtml() {
    var link = function (nav, label, act) {
      return '<button type="button" class="pg-flink" data-' + (act ? 'action' : 'nav') + '="' + nav + '">' + esc(label) + '</button>';
    };
    return '<footer class="pg-foot"><div class="pg-foot-grid">' +
      '<div><h4>サービス</h4>' + link('about', 'できること') + link('about', '使い方') + link('plans', '料金プラン') + link('about', 'よくある質問') + '</div>' +
      '<div><h4>サポート</h4>' + link('legal', 'お問い合わせ') + link('settings', 'データについて') + link('guide', '飼い方のめやす') + '</div>' +
      '<div><h4>運営情報</h4>' + link('legal', '運営者情報') + link('legal', '利用規約') + link('legal', 'プライバシーポリシー') + link('legal', '特定商取引法に基づく表記') + '</div>' +
      '</div><div class="pg-foot-bottom"><span>© ことぽすと</span>' +
      '<span>ことぽすとは診断・治療をしません。体調が気になるときは、動物病院へ。</span></div></footer>';
  }

  global.PAWCARE_PAGES = {
    OWNER: OWNER,
    aboutHtml: aboutHtml,
    legalHtml: legalHtml,
    footerHtml: footerHtml,
    plansCards: plansCards
  };
})(window);
