/* 線のアイコン（v1.21）
 *
 * 絵文字は端末ごとに形が変わり、画面がちぐはぐに見える。
 * 記録の種類とボトムナビを、線の太さと角の丸みをそろえた1セットに置き換える。
 *
 * 使い方：I.svg('food')  → <svg …>…</svg>
 * 色は currentColor。大きさは CSS（.ico svg）で決める。
 */
(function (global) {
  'use strict';

  /* すべて 24×24、線の太さ1.9、角は丸。塗りはなし */
  var P = {
    /* 記録の種類 */
    food: '<path d="M4 12h16a8 8 0 0 1-16 0Z"/><path d="M9 8c0-1.5 1-1.5 1-3M14 8c0-1.5 1-1.5 1-3"/>',
    water: '<path d="M12 3.5s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z"/>',
    walk: '<path d="M13 4.5a1.4 1.4 0 1 0 0-.1Z"/><path d="M11 21l1.5-5-2.5-2.5.8-4.5 3.2 2 2.5 1"/><path d="m10.8 9-2.6 1.6L7 14"/><path d="m14 16 2 5"/>',
    stool: '<path d="M9 20h8a2.5 2.5 0 0 0 .4-5 2.5 2.5 0 0 0-1.6-3.4A2.5 2.5 0 0 0 13 8.6 2.4 2.4 0 0 0 10.4 6"/><path d="M9 20a3 3 0 0 1 0-6 2.5 2.5 0 0 1 .6-4.6"/>',
    urine: '<path d="M12 4.5s4.5 5 4.5 8.3a4.5 4.5 0 0 1-9 0C7.5 9.5 12 4.5 12 4.5Z"/><path d="M8 20h8"/>',
    vomit: '<path d="M7 5h10l-1 7a4 4 0 0 1-8 0L7 5Z"/><path d="M12 16v4M9.5 18.5 12 21l2.5-2.5"/>',
    regurgitate: '<path d="M7 5h10l-1 7a4 4 0 0 1-8 0L7 5Z"/><path d="M12 16v4"/>',
    med: '<rect x="3.5" y="8.5" width="17" height="7" rx="3.5" transform="rotate(-30 12 12)"/><path d="m10 6.8 4.5 8.4"/>',
    weight: '<path d="M6 7h12l-1.2 12.2a1.8 1.8 0 0 1-1.8 1.6H9a1.8 1.8 0 0 1-1.8-1.6L6 7Z"/><path d="M9.5 7a2.5 2.5 0 0 1 5 0"/>',
    mood: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    temp: '<path d="M10 14.8V5a2 2 0 1 1 4 0v9.8a4 4 0 1 1-4 0Z"/><path d="M12 9v6"/>',
    groom: '<path d="M7 3v8M11 3v8M15 3v8"/><path d="M5 11h14v3a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5v-3Z"/>',
    shed: '<path d="M12 3c3 3.5 4.5 6 4.5 8.5A4.5 4.5 0 0 1 12 16a4.5 4.5 0 0 1-4.5-4.5C7.5 9 9 6.5 12 3Z"/><path d="M12 16v5"/>',
    tank: '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 11h17"/><path d="M8 15.5c1.2-1 2.3-1 3.5 0s2.3 1 3.5 0"/>',
    ingest: '<path d="M12 3.6 21 19.4H3L12 3.6Z"/><path d="M12 10v4M12 16.6v.1"/>',
    note: '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M9 12h6M9 16h6"/>',
    /* ナビ・画面 */
    home: '<path d="m4 11 8-7 8 7v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20v-9Z"/><path d="M10 21v-6h4v6"/>',
    logs: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    interview: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4.5V3h6v1.5M9 11h6M9 15h4"/>',
    pets: '<ellipse cx="6.2" cy="11" rx="1.8" ry="2.3" transform="rotate(-18 6.2 11)"/><ellipse cx="10" cy="8" rx="1.9" ry="2.4" transform="rotate(-6 10 8)"/><ellipse cx="14" cy="8" rx="1.9" ry="2.4" transform="rotate(6 14 8)"/><ellipse cx="17.8" cy="11" rx="1.8" ry="2.3" transform="rotate(18 17.8 11)"/><path d="M12 13.4c2.9 0 5.4 2.2 5.4 4.5 0 1.4-1 2.3-2.4 2.3-1 0-1.9-.5-3-.5s-2 .5-3 .5c-1.4 0-2.4-.9-2.4-2.3 0-2.3 2.5-4.5 5.4-4.5Z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 14.5a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.3a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-2.8-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.5 13h-.3a2 2 0 1 1 0-4h.2A1.6 1.6 0 0 0 4.6 6.2l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 2.5v-.3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 2.8 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.3a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1.5Z"/>',
    emergency: '<path d="M12 3.6 21 19.4H3L12 3.6Z"/><path d="M12 10v4M12 16.6v.1"/>',
    phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7 2 2 0 0 1 6.5 3.5Z"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 14.5h4"/>',
    book: '<path d="M5 4.5h8a3 3 0 0 1 3 3V20a2.5 2.5 0 0 0-2.5-2H5V4.5Z"/><path d="M19 4.5v15.3"/>',
    hospital: '<path d="M4 20V9l8-5 8 5v11"/><path d="M12 11v5M9.5 13.5h5"/>',
    bell: '<path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 6h16s-2-1-2-6Z"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="m7.5 15 3.5-4 3 2.5L19 7"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    /* v1.26：絵文字をやめて単色SVGにそろえた分 */
    flame: '<path d="M12 21a6 6 0 0 0 6-6c0-4.1-3.4-6.4-5-9.7-.7 2.2-2 3.3-3.3 4.3C8 11 6 12.4 6 15a6 6 0 0 0 6 6Z"/><path d="M12 21a2.7 2.7 0 0 0 2.7-2.7c0-1.6-1.2-2.6-2.7-4.3-1.5 1.7-2.7 2.7-2.7 4.3A2.7 2.7 0 0 0 12 21Z"/>',
    palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.2a1.7 1.7 0 0 1 1.2-2.9H16A4.5 4.5 0 0 0 20.5 10c0-3.6-3.8-6.5-8.5-6.5Z"/><circle cx="7.6" cy="11.4" r=".9"/><circle cx="10" cy="7.8" r=".9"/><circle cx="14.4" cy="7.8" r=".9"/>',
    camera: '<path d="M4 8.6h2.8L8.2 6.5h7.6l1.4 2.1H20a1.6 1.6 0 0 1 1.6 1.6v7.6A1.6 1.6 0 0 1 20 19.4H4a1.6 1.6 0 0 1-1.6-1.6v-7.6A1.6 1.6 0 0 1 4 8.6Z"/><circle cx="12" cy="13.6" r="3.1"/>',
    stetho: '<path d="M6.5 3.2v4.4a3.8 3.8 0 0 0 7.6 0V3.2"/><path d="M5 3.2h3M12.6 3.2h3"/><path d="M10.3 11.4v2.9a4.4 4.4 0 0 0 8.8 0v-1.1"/><circle cx="19.1" cy="10.6" r="1.9"/>',
    clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.3V12l3.1 2"/>',
    family: '<circle cx="8.2" cy="7.8" r="2.7"/><circle cx="16.4" cy="9" r="2.1"/><path d="M3.6 19.6c0-2.9 2-4.9 4.6-4.9s4.6 2 4.6 4.9"/><path d="M14.6 15c2.4-.5 4.8 1 4.8 3.6"/>',
    guide: '<path d="M5.6 4.4h10a2 2 0 0 1 2 2v13.2h-10a2 2 0 0 1-2-2V4.4Z"/><path d="M17.6 19.6H7.2"/><path d="M11 4.4v6.2l2-1.4 2 1.4V4.4"/>',
    kit: '<rect x="3.4" y="8" width="17.2" height="11" rx="2"/><path d="M9 8V6.6A1.6 1.6 0 0 1 10.6 5h2.8A1.6 1.6 0 0 1 15 6.6V8"/><path d="M3.4 13h17.2M12 11.4v3.2"/>',
    bed: '<path d="M3.6 19V8.6"/><path d="M3.6 12.6h14a3 3 0 0 1 3 3V19"/><path d="M3.6 19h17"/><circle cx="7.8" cy="10" r="1.9"/>',
    star: '<path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.8l5.9-.9L12 3.6Z"/>',
    vaccine: '<path d="M14.6 3.9 20 9.3M17.6 6.9 9.9 14.6a2 2 0 0 0-.5.9l-.8 3 3-.8a2 2 0 0 0 .9-.5l7.7-7.7"/><path d="M4.2 19.8 7 17M12.4 12.1l1.8 1.8M14.8 9.7l1.8 1.8"/>',
    shield: '<path d="M12 3.4 19.4 6v5.4c0 4.1-2.9 7.7-7.4 9.2-4.5-1.5-7.4-5.1-7.4-9.2V6L12 3.4Z"/>',
    scissors: '<circle cx="6.4" cy="18.1" r="2.5"/><circle cx="6.4" cy="5.9" r="2.5"/><path d="M8.6 7.1 19.5 18.6M19.5 5.4 8.6 16.9"/>',
    pin: '<path d="M12 21.2v-6.4"/><path d="M8.2 3.6h7.6l-1 5.6 2.4 2.6v2.6H6.8v-2.6l2.4-2.6-1-5.6Z"/>',
    bowl: '<path d="M3.4 10.6h17.2a8.6 8.6 0 0 1-8.6 8 8.6 8.6 0 0 1-8.6-8Z"/><path d="M2.6 20.4h18.8"/><path d="M9 7.2c0-1.2 1.3-1.4 1.3-2.6M13.4 7.2c0-1.2 1.3-1.4 1.3-2.6"/>',
    /* v2（2026-12-07）：見本で使った分 */
    arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    cake: '<path d="M4 20h16M5 20v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6"/><path d="M5 15.5c1.2 1 2.3 1 3.5 0s2.3-1 3.5 0 2.3 1 3.5 0 2.3-1 3.5 0M12 12V9"/><path d="M12 6.6c.8-.8.8-1.7 0-2.6-.8.9-.8 1.8 0 2.6Z"/>',
    car: '<path d="M4 15.5v-3.2l2-5A1.7 1.7 0 0 1 7.6 6h8.8a1.7 1.7 0 0 1 1.6 1.3l2 5v3.2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z"/><path d="M4 12.3h16M7 16.5v2M17 16.5v2M7.5 14.3h.1M16.5 14.3h.1"/>',
    cat: '<path d="M5 19.5V12L4.2 5l4.3 3h7l4.3-3-.8 7v7.5Z"/><path d="M9.5 13v.1M14.5 13v.1M11 16h2"/>',
    clover: '<path d="M12 11c-3.5-.5-5-2.6-4.2-4.3S11 5 12 7.6c1-2.6 3.4-2.6 4.2-.9S15.5 10.5 12 11Z"/><path d="M11 12c-.5 3.5-2.6 5-4.3 4.2S5 13 7.6 12M13 12c.5 3.5 2.6 5 4.3 4.2S19 13 16.4 12"/><path d="M12 12c.5 3 1.5 5.5 3.5 8"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    crown: '<path d="M4 8l4 4 4-6 4 6 4-4-1.5 10h-13Z"/><path d="M5.5 20h13"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
    faceHappy: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 13a4 4 0 0 0 7.4 0Z"/><path d="M9 9.3v.6M15 9.3v.6"/>',
    faceLittle: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 15h5"/><path d="M9 9.5v.6M15 9.5v.6"/>',
    faceNo: '<circle cx="12" cy="12" r="8.5"/><path d="M9.3 15.8a3.2 3.2 0 0 1 5.4 0"/><path d="M8.3 9l2 1M15.7 9l-2 1"/>',
    faceOk: '<circle cx="12" cy="12" r="8.5"/><path d="M9.3 14a3.2 3.2 0 0 0 5.4 0"/><path d="M9 9.5v.6M15 9.5v.6"/>',
    faceTired: '<circle cx="12" cy="12" r="8.5"/><path d="M8 10.5c.7.6 1.6.6 2.3 0M13.7 10.5c.7.6 1.6.6 2.3 0M10.2 15.5h3.6"/>',
    flower: '<circle cx="12" cy="12" r="2.3"/><path d="M12 9.7C10 6 10.5 3.5 12 3.5s2 2.5 0 6.2ZM12 14.3c2 3.7 1.5 6.2 0 6.2s-2-2.5 0-6.2ZM9.7 12C6 14 3.5 13.5 3.5 12s2.5-2 6.2 0ZM14.3 12c3.7-2 6.2-1.5 6.2 0s-2.5 2-6.2 0Z"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.5M12 17v.1"/>',
    leaf: '<path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14"/><path d="M5 19l8-8"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2"/>',
    lungs: '<path d="M12 4v7.5M12 11.5 9.8 9.6M12 11.5l2.2-1.9"/><path d="M8.6 7.4C6 7.8 4 11.2 4 15.6 4 18 5.3 19 6.8 19 8.9 19 10 17.6 10 15.4V9c0-1-.5-1.7-1.4-1.6ZM15.4 7.4C18 7.8 20 11.2 20 15.6 20 18 18.7 19 17.2 19 15.1 19 14 17.6 14 15.4V9c0-1 .5-1.7 1.4-1.6Z"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
    pause: '<path d="M9 5.5v13M15 5.5v13"/>',
    paw: '<circle cx="5.6" cy="10.2" r="1.8"/><circle cx="9.3" cy="6.2" r="1.9"/><circle cx="14.7" cy="6.2" r="1.9"/><circle cx="18.4" cy="10.2" r="1.8"/><path d="M12 12.6c3 0 5.4 2.3 5.4 4.5 0 1.6-1.1 2.6-2.6 2.6-1.1 0-1.8-.5-2.8-.5s-1.7.5-2.8.5c-1.5 0-2.6-1-2.6-2.6 0-2.2 2.4-4.5 5.4-4.5Z"/>',
    play: '<path d="M8 5.5v13l10.5-6.5Z"/>',
    replay: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.7h3.7"/>',
    ribbon: '<path d="M10.6 11 5 7.8v6.4ZM13.4 11 19 7.8v6.4Z"/><circle cx="12" cy="11" r="1.5"/><path d="M10.8 12.3 9 19M13.2 12.3 15 19"/>',
    scarf: '<path d="M5 8c2 1.5 4.5 2 7 2s5-.5 7-2v2.2c-2 1.5-4.5 2-7 2s-5-.5-7-2Z"/><path d="M14 12.1V20l1.5-1 1.5 1v-8.5"/>',
    share: '<path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 12v6.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V12"/>',
    sparkle: '<path d="M11 3.5l1.8 4.9 4.9 1.8-4.9 1.8L11 16.9l-1.8-4.9-4.9-1.8 4.9-1.8Z"/><path d="M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z"/>',
    sprout: '<path d="M12 20v-8"/><path d="M12 12c0-3.5-2.5-5.5-6.5-5.5 0 3.5 2.5 5.5 6.5 5.5Z"/><path d="M12 14c0-3 2-5 5.5-5 0 3-2 5-5.5 5Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    trash: '<path d="M4.5 7h15M10 11v6M14 11v6"/><path d="M6.5 7l.8 12a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>'
  };

  /* アプリの記録カテゴリ → アイコン名。無いものは note にする */
  var BY_CAT = {
    food: 'food', water: 'water', walk: 'walk', stool: 'stool', urine: 'urine',
    vomit: 'vomit', regurgitate: 'regurgitate', med: 'med', medicine: 'med',
    weight: 'weight', bodytemp: 'temp', mood: 'mood', temp: 'temp', groom: 'groom', shed: 'shed',
    tank: 'tank', ingest: 'ingest', memo: 'note', note: 'note', other: 'note'
  };

  function svg(name, cls) {
    var d = P[name] || P.note;
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  function forCat(cat, cls) { return svg(BY_CAT[cat] || 'note', cls); }
  /* 予定の種類（リマインダー）も、同じ線のアイコンにそろえる */
  var BY_REMINDER = { vaccine: 'vaccine', medicine: 'med', prevent: 'shield', checkup: 'hospital', care: 'scissors', other: 'pin' };
  function forReminder(type, cls) { return svg(BY_REMINDER[type] || 'pin', cls); }
  function has(name) { return !!P[name]; }

  global.PAWCARE_ICONS = { svg: svg, forCat: forCat, forReminder: forReminder, has: has, NAMES: Object.keys(P) };
})(window);
