/* 돈모아 AI DonMoa AI — Service Worker
   v1.1.0: HTML·JS·CSS 는 항상 네트워크 우선(실패·타임아웃 시 캐시).
   앱을 새로 올렸을 때 폰 브라우저가 옛 app.js 를 계속 쓰는 문제를 막는다.
   Gemini API 등 외부 요청은 건드리지 않는다. */
var CACHE = 'donmoa-v1.1.0';
var NET_TIMEOUT = 6000;
var SHELL = [
  './',
  'index.html',
  'styles.css',
  'engine.js',
  'app.js',
  'manifest.json',
  'privacy.html',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'icon-180.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }).catch(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function fetchNet(req, ms) {
  if (typeof AbortController === 'undefined') return fetch(req);
  return new Promise(function (resolve, reject) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () {
      try { ctrl.abort(); } catch (e) {}
      reject(new Error('network timeout'));
    }, ms);
    fetch(req, { signal: ctrl.signal }).then(function (res) {
      clearTimeout(timer); resolve(res);
    }, function (err) {
      clearTimeout(timer); reject(err);
    });
  });
}

function matchCache(req) {
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    var u = new URL(req.url);
    return caches.match(u.origin + u.pathname);
  });
}

function putCache(req, res) {
  if (!res || res.status !== 200) return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
}

function isAppCode(req, url) {
  var d = req.destination;
  if (d === 'document' || d === 'script' || d === 'style' || d === 'worker') return true;
  return /\.(?:html|js|css|json|webmanifest)$/i.test(url.pathname);
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate' || isAppCode(req, url)) {
    e.respondWith(
      fetchNet(req, NET_TIMEOUT).then(function (res) {
        putCache(req, res);
        return res;
      }).catch(function () {
        return matchCache(req).then(function (hit) {
          if (hit) return hit;
          return req.mode === 'navigate' ? caches.match('index.html') : Response.error();
        });
      })
    );
    return;
  }

  e.respondWith(
    matchCache(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') putCache(req, res);
        return res;
      });
    })
  );
});
