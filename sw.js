/* PAWCARE Service Worker：オフライン表示用。HTML/JS/CSSはネットワーク優先で常に最新を取得する */
const CACHE = 'pawcare-v2.16.2';
const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './css/v2.css',
  './js/vendor/qrcode.js',
  './js/data.js',
  './js/triage.js',
  './js/icons.js',
  './js/pages.js',
  './js/care.js',
  './js/account.js',
  './js/ai.js',
  './js/backup.js',
  './js/photos.js',
  './js/avatar.js',
  './js/motion.js',
  './js/whist.js', './js/sharecodec.js', './js/cloud-config.js', './js/postbox.js', './js/analytics.js',
  /* うちの子の絵：既定のすがただけ先に保存し、ほかのすがたは使ったときに保存する（v1.24） */
  './img/avatars/dog.webp',
  './img/avatars/cat.webp',
  './img/avatars/rabbit.webp',
  './img/avatars/hamster.webp',
  './img/avatars/bird.webp',
  './img/avatars/reptile.webp',
  './img/avatars/fish.webp',
  './img/avatars/squirrel.webp',
  './img/avatars/insect.webp',
  './img/avatars/other.webp',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pawcare-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  /* 病院の画面（clinic/）は患者さんの記録を扱うので、端末に残さない（いつもネットから読む） */
  if (new URL(req.url).pathname.indexOf('/clinic/') >= 0) return;
  /* ネットワーク優先：公開中の最新版を表示し、圏外のときだけキャッシュを使う */
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
