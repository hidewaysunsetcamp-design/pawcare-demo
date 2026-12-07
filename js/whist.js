/* 体重のあゆみ（v2 2026-12-07）
 *
 * 体重の線を「走ったコースをたどる」ように左から描き、出来事の地点では少しゆっくりにして知らせる。
 * 株のチャートのように、これから先の線は前もって見せない（値の札が線の先を走る）。
 * 共有用の画像（1080×1350）もここで描く。
 *
 * 画面の文字は app.js 側で esc() を通してから渡す。ここで innerHTML に入れるのは、
 * app.js が作ったHTMLと、数字・アイコンの名前（決まった一覧）だけ。
 */
(function (global) {
  'use strict';
  var I = global.PAWCARE_ICONS;
  var ICONS = ['cake', 'hospital', 'vaccine', 'groom', 'home', 'star', 'paw', 'sprout', 'heart'];
  function ic(n) { return I ? I.svg(ICONS.indexOf(n) >= 0 || I.has(n) ? n : 'star') : ''; }
  function reduced() { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function fmt(dt, y) { return (y ? dt.getFullYear() + '年' : '') + (dt.getMonth() + 1) + '月' + dt.getDate() + '日'; }
  function kgAt(pts, dt) {
    for (var i = 1; i < pts.length; i++) {
      if (pts[i][0] >= dt) { var a = pts[i - 1], b = pts[i]; var f = (dt - a[0]) / ((b[0] - a[0]) || 1); return a[1] + (b[1] - a[1]) * f; }
    }
    return pts[pts.length - 1][1];
  }

  /* root の中の決まった要素（data-wh="…"）を使って動かす。set = { pts:[[Date,kg]], ev:[{d,i,t,k}], y:bool } */
  function mount(root, set) {
    var q = function (n) { return root.querySelector('[data-wh="' + n + '"]'); };
    var fig = q('fig'), svg = q('svg');
    var geo = null, raf = 0, prog = 0, lastEv = -2, playing = false, alive = true;
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    function draw() {
      if (!alive || !fig.isConnected) return;
      var W = fig.clientWidth, H = fig.clientHeight; if (!W) return;
      var L = 36, R = 12, T = 80, B = 24, pts = set.pts, t0 = +pts[0][0], t1 = +pts[pts.length - 1][0];
      var ks = pts.map(function (p) { return p[1]; });
      var lo = Math.min.apply(null, ks), hi = Math.max.apply(null, ks), pad = (hi - lo) * 0.15 || 0.1; lo -= pad; hi += pad;
      var X = function (t) { return L + (W - L - R) * ((t - t0) / ((t1 - t0) || 1)); }, Y = function (k) { return T + (H - T - B) * (1 - (k - lo) / (hi - lo)); };
      var P = pts.map(function (p) { return [X(+p[0]), Y(p[1])]; });
      var d = 'M' + P[0][0].toFixed(1) + ' ' + P[0][1].toFixed(1);
      for (var i = 0; i < P.length - 1; i++) {
        var p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
        d += ' C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ' ' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ' ' + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ' ' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
      }
      var ticks = [lo + pad, (lo + hi) / 2, hi - pad];
      var xl = [pts[0][0], pts[Math.floor(pts.length / 2)][0], pts[pts.length - 1][0]];
      svg.innerHTML = '<defs><linearGradient id="whG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF7A59" stop-opacity=".28"/><stop offset="1" stop-color="#FF7A59" stop-opacity="0"/></linearGradient>' +
        '<clipPath id="whClip"><rect data-wh="clip" x="0" y="0" width="0" height="' + H + '"/></clipPath></defs>' +
        ticks.map(function (k) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(k) + '" y2="' + Y(k) + '" class="wh-grid"/><text x="' + (L - 6) + '" y="' + (Y(k) + 4) + '" text-anchor="end" class="wh-tick">' + k.toFixed(1) + '</text>'; }).join('') +
        xl.map(function (dt, j) { return '<text x="' + X(+dt) + '" y="' + (H - 6) + '" text-anchor="' + ['start', 'middle', 'end'][j] + '" class="wh-tick">' + (set.y ? dt.getFullYear() + '/' + (dt.getMonth() + 1) : (dt.getMonth() + 1) + '/' + dt.getDate()) + '</text>'; }).join('') +
        '<line data-wh="hl" x1="' + L + '" x2="' + L + '" y1="0" y2="0" stroke="#E85D3D" stroke-width="1.2" stroke-dasharray="3 4" opacity=".6"/>' +
        '<path d="' + d + ' L' + P[P.length - 1][0] + ' ' + (H - B) + ' L' + P[0][0] + ' ' + (H - B) + 'Z" fill="url(#whG)" clip-path="url(#whClip)"/>' +
        '<path data-wh="path" d="' + d + '" fill="none" stroke="#FF7A59" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<circle data-wh="halo" r="12" fill="#FF7A59" opacity=".18"/><circle data-wh="dot" r="6.5" fill="#fff" stroke="#E85D3D" stroke-width="3.5"/>';
      fig.querySelectorAll('.wmk,.wtag').forEach(function (m) { m.remove(); });
      var tag = document.createElement('div'); tag.className = 'wtag'; tag.setAttribute('data-wh', 'tag'); tag.setAttribute('aria-hidden', 'true'); fig.appendChild(tag);
      var path = q('path'), len = path.getTotalLength();
      var px = -99, lv = 0;
      var evs = set.ev.map(function (e, j) {
        var x = X(+(e.at || e.d)), y = Y(kgAt(pts, e.at || e.d));
        lv = (x - px < 30) ? lv + 1 : 0; px = x;
        var m = document.createElement('button'); m.type = 'button';
        m.className = 'wmk' + (e.k ? ' ' + e.k : ''); m.style.left = x + 'px'; m.style.top = Math.max(36, y - lv * 32) + 'px';
        m.innerHTML = ic(e.i); m.setAttribute('aria-label', fmt(e.d, true) + ' ' + e.t); m.tabIndex = -1;
        m.onclick = function () { jump(j); };
        fig.appendChild(m);
        return { x: x, m: m, e: e };
      });
      geo = { path: path, len: len, t0: t0, t1: t1, W: W, L: L, R: R, evs: evs, lenAtX: function (x) { var a = 0, b = len; for (var k = 0; k < 22; k++) { var mid = (a + b) / 2; if (path.getPointAtLength(mid).x < x) a = mid; else b = mid; } return b; } };
      path.style.strokeDasharray = len;
      lastEv = -2; paint(prog);
    }
    function paint(f) {
      if (!geo) return; prog = f;
      var g = geo, l = g.len * f, pt = g.path.getPointAtLength(l);
      g.path.style.strokeDashoffset = g.len - l;
      q('clip').setAttribute('width', pt.x);
      ['dot', 'halo'].forEach(function (n) { q(n).setAttribute('cx', pt.x); q(n).setAttribute('cy', pt.y); });
      var hl = q('hl'); hl.setAttribute('x2', pt.x); hl.setAttribute('y1', pt.y); hl.setAttribute('y2', pt.y);
      var dt = new Date(g.t0 + (g.t1 - g.t0) * ((pt.x - g.L) / ((g.W - g.L - g.R) || 1)));
      var kgNow = kgAt(set.pts, dt);
      var tg = q('tag'); tg.style.left = pt.x + 'px'; tg.style.top = pt.y + 'px'; tg.classList.toggle('left', pt.x > g.W - 70); tg.textContent = kgNow.toFixed(2) + 'kg';
      q('kg').textContent = kgNow.toFixed(2);
      q('bar').style.width = (f * 100) + '%';
      var last = -1;
      g.evs.forEach(function (v, i) { var on = pt.x >= v.x - 1; v.m.classList.toggle('on', on); if (on) last = i; });
      root.querySelectorAll('[data-wh-j]').forEach(function (li, i) { li.classList.toggle('on', i <= last); li.classList.toggle('cur', i === last); });
      if (last !== lastEv) {
        lastEv = last; var e = last >= 0 ? set.ev[last] : null;
        q('text').textContent = e ? e.t : 'ここからスタート';
        var b = q('bub'); b.innerHTML = ic(e ? e.i : 'paw'); b.classList.remove('pop'); void b.offsetWidth; if (e && !reduced()) b.classList.add('pop');
      }
      var ev = last >= 0 ? set.ev[last] : null;
      q('date').textContent = ev ? fmt(ev.d, true) : (f === 0 ? fmt(set.pts[0][0], true) + 'から' : fmt(dt, true));
      setBtn();
    }
    function setBtn() {
      var btn = q('play'); if (!btn) return;
      btn.classList.toggle('playing', playing);
      btn.querySelector('span').textContent = playing ? '止める' : (prog >= 0.999 ? 'もう一度たどる' : '最初からたどる');
      btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    }
    function stop() { cancelAnimationFrame(raf); playing = false; setBtn(); }
    function play() {
      cancelAnimationFrame(raf); lastEv = -2;
      if (!geo) draw();
      if (!geo) return;
      if (reduced()) { playing = false; paint(1); return; }
      var dur = { month: 2200, year: 3600, all: 4600 }[set.period] || 3600;
      var stops = geo.evs.map(function (v) { return geo.lenAtX(v.x) / geo.len; });
      var speed = function (f) { var s = 1; stops.forEach(function (sf) { var dd = Math.abs(f - sf); if (dd < 0.025) s = Math.min(s, 0.25 + dd * 30); }); return s; };
      var f = 0, tPrev = null;
      playing = true;
      function step(t) {
        if (!alive || !fig.isConnected) { playing = false; return; }
        if (tPrev === null) tPrev = t;
        var dt = t - tPrev; tPrev = t;
        f = Math.min(1, f + dt / dur * speed(f));
        if (f >= 1) playing = false;
        paint(f);
        if (f < 1) raf = requestAnimationFrame(step);
      }
      paint(0); raf = requestAnimationFrame(step);
    }
    function jump(i) { if (!geo) return; stop(); paint(geo.lenAtX(geo.evs[i].x) / geo.len); }
    root.querySelectorAll('[data-wh-j]').forEach(function (li) { li.addEventListener('click', function (e) { if (e.target.closest('[data-action]')) return; jump(+li.getAttribute('data-wh-j')); }); });
    var pb = q('play'); if (pb) pb.addEventListener('click', function () { if (playing) stop(); else play(); });
    var ro = global.ResizeObserver ? new ResizeObserver(function () { if (fig.isConnected) draw(); else { alive = false; ro.disconnect(); } }) : null;
    if (ro) ro.observe(fig);
    draw(); play();
    return { stop: stop, play: play, jump: jump, state: function () { return { playing: playing, prog: prog }; }, destroy: function () { alive = false; cancelAnimationFrame(raf); if (ro) ro.disconnect(); } };
  }

  /* 共有用の画像。opts = { name, period, withVet } */
  function card(set, opts) {
    var c = document.createElement('canvas'); c.width = 1080; c.height = 1350; var g = c.getContext('2d');
    var pts = set.pts, ev = set.ev.filter(function (e) { return opts.withVet || e.k !== 'vet'; });
    var F = '"Zen Maru Gothic","Hiragino Maru Gothic ProN",sans-serif';
    var gr = g.createLinearGradient(0, 0, 0, 1350); gr.addColorStop(0, '#FFF1E6'); gr.addColorStop(1, '#FAF6EF'); g.fillStyle = gr; g.fillRect(0, 0, 1080, 1350);
    g.fillStyle = '#1F5C46'; g.font = '900 44px ' + F; g.fillText('ことぽすと', 80, 110);
    g.fillStyle = '#6E6A5E'; g.font = '700 40px ' + F; g.fillText(opts.name + 'の体重のあゆみ（' + opts.period + '）', 80, 200);
    var a = pts[0][1], z = pts[pts.length - 1][1], dv = z - a;
    g.fillStyle = '#2B2B28'; g.font = '900 150px ' + F; g.fillText(z.toFixed(2), 80, 370); var w = g.measureText(z.toFixed(2)).width;
    g.font = '900 56px ' + F; g.fillText('kg', 90 + w, 370);
    g.fillStyle = '#E85D3D'; g.font = '900 48px ' + F; g.fillText((dv >= 0 ? '+' : '−') + Math.abs(dv).toFixed(2) + 'kg（' + a.toFixed(2) + 'kgから）', 80, 450);
    var L = 80, R = 1000, T = 560, B = 1040, t0 = +pts[0][0], t1 = +pts[pts.length - 1][0];
    var ks = pts.map(function (p) { return p[1]; }); var lo = Math.min.apply(null, ks), hi = Math.max.apply(null, ks), pd = (hi - lo) * 0.12 || 0.1; lo -= pd; hi += pd;
    var X = function (t) { return L + (R - L) * ((t - t0) / ((t1 - t0) || 1)); }, Y = function (k) { return T + (B - T) * (1 - (k - lo) / (hi - lo)); };
    var ag = g.createLinearGradient(0, T, 0, B); ag.addColorStop(0, 'rgba(255,122,89,.30)'); ag.addColorStop(1, 'rgba(255,122,89,0)');
    var line = function () { g.beginPath(); pts.forEach(function (p, i) { var x = X(+p[0]), y = Y(p[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); };
    line(); g.lineTo(R, B); g.lineTo(L, B); g.closePath(); g.fillStyle = ag; g.fill();
    line(); g.strokeStyle = '#FF7A59'; g.lineWidth = 9; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
    var col = { big: '#F59E0B', vet: '#5B9BD5', now: '#E85D3D' };
    var placed = ev.map(function (e) { var x = X(+(e.at || e.d)), y = Y(kgAt(pts, e.at || e.d)); return [x - 24, y - 24, 48, 48]; });
    ev.forEach(function (e) {
      var x = X(+(e.at || e.d)), y = Y(kgAt(pts, e.at || e.d));
      g.beginPath(); g.arc(x, y, 16, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 8; g.strokeStyle = col[e.k] || '#FF7A59'; g.stroke();
      var t = e.s || e.t.slice(0, 8); g.font = '900 36px ' + F; var tw = g.measureText(t).width + 40, th = 60;
      var bx = Math.min(Math.max(x - tw / 2, 40), 1040 - tw), by = y - 92;
      for (var k = 0; k < 6; k++) { if (!placed.some(function (r) { return bx < r[0] + r[2] + 8 && bx + tw + 8 > r[0] && by < r[1] + r[3] + 8 && by + th + 8 > r[1]; })) break; by -= th + 12; }
      placed.push([bx, by, tw, th]);
      g.strokeStyle = col[e.k] || '#FF7A59'; g.lineWidth = 4; g.beginPath(); g.moveTo(x, y - 18); g.lineTo(x, by + th); g.stroke();
      g.fillStyle = col[e.k] || '#FF7A59'; g.beginPath(); if (g.roundRect) g.roundRect(bx, by, tw, th, 30); else g.rect(bx, by, tw, th); g.fill();
      g.fillStyle = '#fff'; g.fillText(t, bx + 20, by + 43);
    });
    g.fillStyle = '#6E6A5E'; g.font = '700 34px ' + F; g.fillText('#ことぽすと　#うちの子の記録', 80, 1180);
    g.fillStyle = '#1F5C46'; g.font = '700 30px ' + F; g.fillText('うちの子の“いつも”を、先生へ。', 80, 1250);
    return c;
  }

  global.PAWCARE_WHIST = { mount: mount, card: card, kgAt: kgAt, fmt: fmt, ICONS: ICONS };
})(window);
