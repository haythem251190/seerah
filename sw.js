/* سيرة الحبيب ﷺ — خدمة الويب (PWA)
   بتخزّن واجهة التطبيق عشان تفتح من غير نت، وبتقرا الحلقات المنزّلة من الكاش. */

var SHELL = "seerah-shell-v11";
var AUDIO = "seerah-audio-v2";
var SHELL_FILES = [
  "./",
  "index.html",
  "app.css",
  "web.css",
  "app.js",
  "web.js",
  "manifest.js",
  "manifest.webmanifest",
  "img/logo.png",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "fonts/Amiri-Regular.ttf",
  "fonts/Amiri-Bold.ttf",
  "fonts/Tajawal-Regular.ttf",
  "fonts/Tajawal-Medium.ttf",
  "fonts/Tajawal-Bold.ttf",
  "covers/default.jpg",
  "covers/cave.jpg",
  "covers/kaaba.jpg",
  "covers/elephant.jpg",
  "covers/birth.jpg",
  "covers/oasis.jpg",
  "covers/caravan.jpg",
  "covers/dawn.jpg",
  "covers/abyssinia.jpg",
  "covers/boycott.jpg",
  "covers/sorrow.jpg",
  "covers/nightjourney.jpg",
  "covers/tribes.jpg",
  "covers/hijra.jpg",
  "covers/medina.jpg",
  "covers/farewell.jpg"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(SHELL).then(function (c) {
      return Promise.all(SHELL_FILES.map(function (f) {
        return c.add(new Request(f, { cache: "reload" })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== SHELL && k !== AUDIO) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (e) {
  if (e.data && e.data.type === "skip") self.skipWaiting();
});

function parseRange(h, size) {
  var m = /bytes=(\d*)-(\d*)/.exec(h || "");
  if (!m) return null;
  var start = m[1] === "" ? null : parseInt(m[1], 10);
  var end = m[2] === "" ? null : parseInt(m[2], 10);
  if (start === null && end === null) return null;
  if (start === null) { start = Math.max(0, size - end); end = size - 1; }
  if (end === null || end >= size) end = size - 1;
  if (start > end || start >= size) return { invalid: true };
  return { start: start, end: end };
}

async function serveAudio(request) {
  var cache = await caches.open(AUDIO);
  var hit = await cache.match(new Request(request.url, { method: "GET" }));
  if (!hit) return fetch(request);
  var blob = await hit.blob();
  var range = parseRange(request.headers.get("range"), blob.size);
  var type = "audio/mp4";
  if (!range) {
    return new Response(blob, {
      status: 200,
      headers: { "Content-Type": type, "Content-Length": String(blob.size), "Accept-Ranges": "bytes" }
    });
  }
  if (range.invalid) {
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + blob.size } });
  }
  var part = blob.slice(range.start, range.end + 1, type);
  return new Response(part, {
    status: 206,
    headers: {
      "Content-Type": type,
      "Content-Length": String(part.size),
      "Content-Range": "bytes " + range.start + "-" + range.end + "/" + blob.size,
      "Accept-Ranges": "bytes"
    }
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.indexOf("/__seerah_audio__/") !== -1) {
    e.respondWith(serveAudio(req));
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then(function (r) {
        var copy = r.clone();
        caches.open(SHELL).then(function (c) { c.put("index.html", copy); });
        return r;
      }).catch(function () {
        return caches.match("index.html").then(function (r) { return r || caches.match("./"); });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (r) {
        if (r && r.ok && r.type === "basic") {
          var copy = r.clone();
          caches.open(SHELL).then(function (c) { c.put(req, copy); });
        }
        return r;
      });
    })
  );
});
