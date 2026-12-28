/* سيرة الحبيب ﷺ — جسر الويب (PWA)
   بيقدّم نفس الواجهة اللي التطبيق الأصلي بيستخدمها (window.Android) لكن على المتصفح:
   مشغّل صوت واحد، حفظ الموضع، المفضلة، تحديث القائمة من النت، وتنزيل للاستماع من غير نت. */
(function () {
  "use strict";

  /* الكتالوج بقى ملف في المستودع (manifest.txt) — مفيش توكن ولا وسيط.
     صفحة تليجراف القديمة باقية كخطة بديلة لو GitHub وقع أو الملف رجع فاضي. */
  var FEED_URL = "https://raw.githubusercontent.com/haythem251190/seerah/main/manifest.txt";
  var FEED_FALLBACK = "https://api.telegra.ph/getPage/seerah-manifest-12-25?return_content=true";
  var AUDIO_CACHE = "seerah-audio-v2";
  var AUDIO_PATH = "__seerah_audio__/";
  var VER = "1.20";

  /* ---------- نافذة الحفظ ----------
     التطبيق بيحفظ ١٠ حلقات قبل الحلقة اللي المستخدم واقف عليها و١٠ بعدها (٢١ كحد أقصى)،
     واللي برّه النافذة بيتمسح أوتوماتيك لو كان اتحمّل تلقائي.
     اللي المستخدم بيحمّله بإيده (pinned) مبيتمسحش أوتوماتيك أبدًا. */
  var WIN_BEFORE = 10;
  var WIN_AFTER = 10;

  /* ---------- تخزين ---------- */
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  function Jget(k, d) { try { var v = JSON.parse(LS.get(k, "")); return v === null || v === undefined ? d : v; } catch (e) { return d; } }
  function Jset(k, v) { LS.set(k, JSON.stringify(v)); }

  /* ---------- حالة ---------- */
  var state = { n: parseInt(LS.get("last_n", "0"), 10) || 0, playing: false, speed: 1, notify: false, status: "idle" };
  var queue = [];
  var dlMeta = Jget("dl", {});          /* {n: {bytes, v, at}} */
  var pending = [];
  var pumping = false;
  var lastError = "";
  var lastDl = { url: "", code: 0, step: "", bytes: 0, total: 0, error: "" };
  var lastFeed = "";   /* repo أو telegraph — مين اللي جاب الكتالوج آخر مرة */

  var audio = new Audio();
  audio.preload = "metadata";
  audio.setAttribute("playsinline", "");
  audio.setAttribute("webkit-playsinline", "");

  function emit(o) { try { if (window.__native) window.__native(o); } catch (e) {} }
  function online() { return navigator.onLine !== false; }
  function audioURL(n) { return new URL(AUDIO_PATH + n + ".m4a", location.href).href; }
  function isDl(n) { return !!dlMeta[n]; }

  function autoCacheOn() { return LS.get("autocache", "1") !== "0"; }
  function isPinned(n) { var m = dlMeta[n]; return !!m && m.pin !== false; }

  /* حلقات مسحها المستخدم بإيده — مش بننزّلها تلقائي تاني */
  var skip = [];
  try { skip = JSON.parse(LS.get("skipdl", "[]")) || []; } catch (e) { skip = []; }
  function skipHas(n) { return skip.indexOf(Number(n)) >= 0; }
  function skipAdd(n) { n = Number(n); if (!skipHas(n)) { skip.push(n); LS.set("skipdl", JSON.stringify(skip)); } }
  function skipDrop(n) { n = Number(n); var i = skip.indexOf(n); if (i >= 0) { skip.splice(i, 1); LS.set("skipdl", JSON.stringify(skip)); } }

  /* أكبر رقم حلقة عندنا — من الكتالوج أو من الطابور */
  function maxN() {
    var eps = (typeof EPISODES !== "undefined" && EPISODES) || [];
    var mx = 0, i;
    for (i = 0; i < eps.length; i++) if (eps[i].n > mx) mx = eps[i].n;
    for (i = 0; i < queue.length; i++) if (queue[i].n > mx) mx = queue[i].n;
    return mx;
  }

  /* النافذة: من max(١، n-١٠) لـ min(آخر حلقة، n+١٠) */
  function winRange(anchor) {
    var mx = maxN();
    if (!anchor || !mx) return null;
    return { from: Math.max(1, anchor - WIN_BEFORE), to: Math.min(mx, anchor + WIN_AFTER) };
  }

  /* ---------- قائمة الحلقات من النت ---------- */
  function parseFeed(j) {
    var out = [];
    if (!j || j.ok !== true || !j.result || !j.result.content) return out;
    j.result.content.forEach(function (block) {
      var kids = block.children || [];
      for (var i = 0; i < kids.length; i++) if (typeof kids[i] !== "string") return;
      var p = kids.join("").split("|");
      /* ٥ حقول = الحلقة من غير غلاف · ٦ حقول = الحقل السادس هو صورة الغلاف */
      if (p.length !== 5 && p.length !== 6) return;
      var n = parseInt(p[0], 10), b = parseInt(p[3], 10), d = parseInt(p[4], 10), u = p[2];
      if (!(n > 0) || !p[1].trim() || !/^https:\/\/files\.catbox\.moe\/[A-Za-z0-9]+\.m4a$/.test(u)) return;
      if (!(b > 10000) || !(d > 0)) return;
      out.push({ n: n, title: p[1], url: u, bytes: b, duration_sec: d, cover: (p[5] || "").trim() });
    });
    return out;
  }

  /* ملف المستودع: سطر لكل حلقة، نفس الصيغة رقم|عنوان|لينك|حجم|مدة (+ غلاف اختياري) */
  function parseText(txt) {
    var out = [];
    String(txt || "").split("\n").forEach(function (line) {
      line = line.replace(/\r$/, "").trim();
      if (!line || line.charAt(0) === "#") return;
      var p = line.split("|");
      if (p.length !== 5 && p.length !== 6) return;
      var n = parseInt(p[0], 10), b = parseInt(p[3], 10), d = parseInt(p[4], 10), u = p[2].trim();
      if (!(n > 0) || !p[1].trim() || !/^https:\/\/files\.catbox\.moe\/[A-Za-z0-9]+\.m4a$/.test(u)) return;
      if (!(b > 10000) || !(d > 0)) return;
      out.push({ n: n, title: p[1].trim(), url: u, bytes: b, duration_sec: d, cover: (p[5] || "").trim() });
    });
    return out;
  }

  function fetchRepoFeed() {
    return fetch(FEED_URL, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).then(function (t) {
      var rows = parseText(t);
      if (!rows.length) throw new Error("feed empty");
      lastFeed = "repo";
      return rows;
    });
  }

  function fetchTelegraphFeed() {
    return fetch(FEED_FALLBACK, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      var rows = parseFeed(j);
      if (!rows.length) throw new Error("feed empty");
      lastFeed = "telegraph";
      return rows;
    });
  }

  function refresh(manual) {
    state.status = "checking";
    emit({ type: "sync" });
    return fetchRepoFeed().catch(function () {
      /* GitHub وقع أو الملف فاضي — بنرجع لصفحة تليجراف القديمة */
      return fetchTelegraphFeed();
    }).then(function (rows) {
      var prev = Jget("catalog", { episodes: [] }).episodes || [];
      var byN = {}, i;
      for (i = 0; i < prev.length; i++) byN[prev[i].n] = prev[i];
      for (i = 0; i < rows.length; i++) byN[rows[i].n] = rows[i];
      var eps = Object.keys(byN).map(function (k) { return byN[k]; }).sort(function (a, b) { return a.n - b.n; });
      LS.set("catalog", JSON.stringify({ episodes: eps, at: Date.now() }));
      state.status = "ok";
      pruneWindow(state.n);
      fillWindow(state.n);
      emit({ type: "catalog" });
      emit({ type: "sync" });
      var top = eps[eps.length - 1];
      if (prev.length && eps.length > prev.length && top) notifyNew(top.title, top.n);
      return eps;
    }).catch(function (e) {
      state.status = "error";
      lastError = String(e && e.message || e);
      emit({ type: "sync" });
    });
  }

  function notifyNew(title, n) {
    if (!state.notify) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    var body = "الحلقة " + n + " · " + title;
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready.then(function (reg) {
          reg.showNotification("حلقة جديدة في السيرة", { body: body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "seerah-new" });
        }).catch(function () {});
        return;
      }
    } catch (e) {}
    try { new Notification("حلقة جديدة في السيرة", { body: body }); } catch (e) {}
  }

  /* ---------- المشغّل ---------- */
  var pendingSeek = 0;

  function posKey(n) { return "pos_" + n; }
  function savePos() {
    var n = state.n;
    if (!n) return;
    var pos = Math.round((audio.currentTime || 0) * 1000);
    var dur = Math.round((audio.duration || 0) * 1000);
    if (pos > 3000) LS.set("heard", JSON.stringify(addHeard(n)));
    if (dur && pos > dur - 4000) { LS.set(posKey(n), "0"); return; }   /* خلصت — نبدأ من الأول */
    if (pos > 3000) LS.set(posKey(n), String(pos));
  }
  function addHeard(n) {
    var a = [];
    try { a = JSON.parse(LS.get("heard", "[]")) || []; } catch (e) { a = []; }
    if (a.indexOf(n) < 0) a.push(n);
    return a;
  }

  var SINGLE = !!window.SEERAH_SINGLE;
  var blobURLs = {};

  function primeBlob(n) {
    if (blobURLs[n] || !window.caches) return Promise.resolve();
    return caches.open(AUDIO_CACHE).then(function (c) { return c.match(key(n)); }).then(function (r) {
      if (!r) return null;
      return r.blob().then(function (b) { blobURLs[n] = URL.createObjectURL(b); });
    }).catch(function () {});
  }

  /* بنجهّز آخر الحلقات المنزّلة عشان تشتغل بضغطة واحدة من غير نت */
  function primeAll() {
    var ns = Object.keys(dlMeta).map(Number).sort(function (a, b) { return (dlMeta[b].at || 0) - (dlMeta[a].at || 0); }).slice(0, 4);
    ns.reduce(function (p, n) { return p.then(function () { return primeBlob(n); }); }, Promise.resolve());
  }

  function setSrc(n, url) {
    /* لو الحلقة متنزّلة، بنقراها من الكاش (تشتغل من غير نت) */
    var src = url;
    if (isDl(n)) {
      if (SINGLE) { if (blobURLs[n]) src = blobURLs[n]; else primeBlob(n); }
      else if (navigator.serviceWorker && navigator.serviceWorker.controller) src = audioURL(n);
    }
    state.srcLocal = src !== url;
    if (audio.getAttribute("src") !== src) {
      audio.setAttribute("src", src);
      try { audio.load(); } catch (e) {}
    }
    return src;
  }

  function play(n, title, series, url) {
    if (!url) { emit({ type: "state", n: state.n, playing: false, error: "الحلقة دي مش متاحة" }); return; }
    var changed = state.n !== n;
    var fresh = !audio.getAttribute("src");
    state.n = n;
    LS.set("last_n", String(n));
    /* المستخدم اتحرك لحلقة تانية — نزحزح النافذة حوالين الحلقة الجديدة */
    pruneWindow(n);
    fillWindow(n);
    state.title = title || state.title;
    if (changed || fresh) {
      /* بنكمّل من آخر موضع محفوظ للحلقة (زي التطبيق الأصلي) */
      pendingSeek = (parseInt(LS.get(posKey(n), "0"), 10) || 0) / 1000;
      setSrc(n, url);
    } else if (audio.duration && audio.currentTime >= audio.duration - 0.5) {
      try { audio.currentTime = 0; } catch (e) {}
    }
    if (pendingSeek > 0 && audio.readyState >= 1) { try { audio.currentTime = pendingSeek; } catch (e) {} pendingSeek = 0; }
    audio.playbackRate = state.speed || 1;
    var p = audio.play();
    if (p && p.catch) p.catch(function (e) {
      state.playing = false;
      lastError = (e && e.name) || "play failed";
      emit({ type: "state", n: state.n, playing: false, pos: audio.currentTime * 1000, dur: (audio.duration || 0) * 1000, error: e && e.name === "NotAllowedError" ? "اضغط تشغيل تاني — المتصفح محتاج ضغطة منك" : "مش قادر أشغّل الصوت" });
    });
    mediaSession(n, title);
    emitState();
  }

  function emitState(extra) {
    var o = {
      type: "state", n: state.n, playing: !audio.paused && !audio.ended,
      pos: (audio.currentTime || 0) * 1000, dur: (audio.duration || 0) * 1000,
      speed: audio.playbackRate || 1, prepared: audio.readyState >= 2
    };
    if (extra) for (var k in extra) o[k] = extra[k];
    emit(o);
  }

  function mediaSession(n, title) {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || ("الحلقة " + n),
        artist: "سيرة الحبيب ﷺ",
        album: "سيرة الحبيب ﷺ",
        artwork: [{ src: "icons/icon-512.png", sizes: "512x512", type: "image/png" }]
      });
      navigator.mediaSession.setActionHandler("play", function () { audio.play(); });
      navigator.mediaSession.setActionHandler("pause", function () { audio.pause(); });
      navigator.mediaSession.setActionHandler("nexttrack", function () { step(1); });
      navigator.mediaSession.setActionHandler("previoustrack", function () { step(-1); });
      navigator.mediaSession.setActionHandler("seekto", function (d) { if (d && d.seekTime != null) audio.currentTime = d.seekTime; });
    } catch (e) {}
  }

  function step(dir) {
    if (!queue.length) return;
    var i = -1;
    for (var k = 0; k < queue.length; k++) if (queue[k].n === state.n) i = k;
    var next = queue[i + dir];
    if (!next) return;
    play(next.n, next.title, "سيرة الحبيب ﷺ", next.url);
  }

  audio.addEventListener("loadedmetadata", function () {
    if (pendingSeek > 0) { try { audio.currentTime = pendingSeek; } catch (e) {} pendingSeek = 0; }
    emitState();
  });
  audio.addEventListener("play", function () { state.playing = true; emitState(); });
  audio.addEventListener("playing", function () { emitState(); });
  audio.addEventListener("pause", function () { state.playing = false; savePos(); emitState(); });
  audio.addEventListener("timeupdate", function () {
    emitState();
    if (!audio.lastSave || Date.now() - audio.lastSave > 5000) { audio.lastSave = Date.now(); savePos(); }
  });
  audio.addEventListener("ended", function () {
    savePos(); LS.set(posKey(state.n), "0");
    state.playing = false;
    emitState();
    step(1);
  });
  audio.addEventListener("error", function () {
    var n = state.n;
    /* لو الحلقة كانت من الكاش ووقفت، جرّب من النت */
    if (state.srcLocal && online()) {
      var e = queue.filter(function (x) { return x.n === n; })[0];
      if (e) { state.srcLocal = false; audio.setAttribute("src", e.url); audio.play().catch(function () {}); return; }
    }
    lastError = "audio error " + (audio.error ? audio.error.code : "?");
    state.playing = false;
    emitState({ error: online() ? "مش قادر أشغّل الحلقة — جرّب تاني" : "مفيش نت والحلقة دي مش محفوظة" });
  });
  audio.addEventListener("stalled", function () { if (!audio.paused) emitState(); });
  window.addEventListener("online", function () { emit({ type: "files" }); });
  window.addEventListener("offline", function () { emit({ type: "files" }); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) savePos(); });

  /* ---------- التنزيل ---------- */
  function key(n) { return new Request(new URL(AUDIO_PATH + n + ".m4a", location.href).href, { method: "GET" }); }

  /* pin = المستخدم داس تحميل بإيده → الحلقة بتتثبّت ومبيتمسحهاش النافذة */
  function enqueueDownloads(json, pin) {
    var ns = [];
    var manual = pin !== false;
    try { ns = JSON.parse(json) || []; } catch (e) {}
    ns.forEach(function (n) {
      n = Number(n);
      if (manual) skipDrop(n);
      if (isDl(n)) {
        if (manual && !isPinned(n)) { dlMeta[n].pin = true; Jset("dl", dlMeta); emit({ type: "files" }); }
        return;
      }
      if (pending.some(function (x) { return x.n === n; })) return;
      pending.push({ n: n, pin: manual });
    });
    pump();
  }

  function epOf(n) {
    var eps = (typeof EPISODES !== "undefined" && EPISODES) || [];
    for (var i = 0; i < eps.length; i++) if (eps[i].n === n) return eps[i];
    return null;
  }

  function pump() {
    if (pumping) return;
    pumping = true;
    (function next() {
      if (!pending.length) { pumping = false; emit({ type: "files" }); return; }
      var job = pending.shift();
      /* تنزيل تلقائي بقى برّه النافذة (المستخدم اتحرك) — مش محتاجينه */
      if (job.pin === false) {
        var r = winRange(state.n);
        if (!r || job.n < r.from || job.n > r.to || isDl(job.n)) { next(); return; }
      }
      downloadOne(job.n, job.pin).then(function () { next(); }, function (e) {
        lastDl.error = String(e && e.message || e);
        emit({ type: "dl", n: job.n, error: lastDl.error });
        next();
      });
    })();
  }

  function downloadOne(n, pin) {
    var e = epOf(n);
    if (!e || !e.u) return Promise.reject(new Error("مفيش لينك للحلقة"));
    lastDl = { url: e.u, code: 0, step: "fetch", bytes: 0, total: e.b || 0, error: "" };
    return fetch(e.u, { cache: "no-store" }).then(function (r) {
      lastDl.code = r.status;
      if (!r.ok) throw new Error("HTTP " + r.status);
      var total = Number(r.headers.get("content-length")) || e.b || 0;
      lastDl.total = total;
      if (!r.body || !r.body.getReader) {
        return r.blob().then(function (b) { return store(n, e, b, pin); });
      }
      var reader = r.body.getReader(), chunks = [], got = 0, lastPct = -1;
      lastDl.step = "stream";
      return (function read() {
        return reader.read().then(function (res) {
          if (res.done) {
            var blob = new Blob(chunks, { type: "audio/x-m4a" });
            return store(n, e, blob, pin);
          }
          chunks.push(res.value); got += res.value.length;
          lastDl.bytes = got;
          var pct = total ? Math.min(99, Math.round(got / total * 100)) : -1;
          if (pct !== lastPct) { lastPct = pct; emit({ type: "dl", n: n, pct: pct }); }
          return read();
        });
      })();
    });
  }

  function store(n, e, blob, pin) {
    if (e.b && Math.abs(blob.size - e.b) > 1024) throw new Error("الحجم مش مكتمل");
    var cache = null;
    var put = (window.caches ? caches.open(AUDIO_CACHE).then(function (c) { cache = c; return c.put(key(n), new Response(blob, { headers: { "Content-Type": "audio/x-m4a", "Content-Length": String(blob.size) } })); }) : Promise.resolve());
    return put.then(function () {
      dlMeta[n] = { bytes: blob.size, v: e.v || 1, at: Date.now(), pin: pin !== false };
      Jset("dl", dlMeta);
      lastDl.step = "done";
      primeBlob(n);
      emit({ type: "dl", n: n, pct: 100 });
      emit({ type: "dl", n: n, done: true });
      emit({ type: "files" });
      /* اتحمّلت تلقائي وبقت برّه النافذة — بنشيلها فورًا */
      if (pin === false) pruneWindow(state.n);
    });
  }

  /* مسح ملف محفوظ من غير أي كلام — بيستخدمه المسح التلقائي والمسح بإيد المستخدم */
  function removeStored(n) {
    n = Number(n);
    if (!dlMeta[n]) return false;
    delete dlMeta[n];
    Jset("dl", dlMeta);
    if (blobURLs[n]) { try { URL.revokeObjectURL(blobURLs[n]); } catch (e) {} delete blobURLs[n]; }
    if (window.caches) caches.open(AUDIO_CACHE).then(function (c) { return c.delete(key(n)); }).catch(function () {});
    return true;
  }

  /* المسح التلقائي: كل حلقة تلقائية برّه النافذة — ما عدا الحلقة اللي بتشتغل دلوقتي */
  function pruneWindow(anchor) {
    var r = winRange(anchor);
    if (!r) return 0;
    var removed = 0;
    Object.keys(dlMeta).forEach(function (k) {
      var n = Number(k);
      if (n === state.n) return;        /* ممنوع نمسح حلقة هو بيسمعها */
      if (isPinned(n)) return;          /* اللي حمّله بإيده بيفضل */
      if (n < r.from || n > r.to) { removeStored(n); removed++; }
    });
    if (removed) emit({ type: "files" });
    return removed;
  }

  /* الحفظ التلقائي: بننزّل حلقات النافذة حوالين الحلقة اللي هو واقف عليها */
  function fillWindow(anchor) {
    if (!autoCacheOn() || !online()) return;
    try { if (navigator.connection && navigator.connection.saveData) return; } catch (e) {}
    var r = winRange(anchor);
    if (!r) return;
    var order = [anchor], i;
    for (i = 1; i <= WIN_AFTER; i++) order.push(anchor + i);
    for (i = 1; i <= WIN_BEFORE; i++) order.push(anchor - i);
    var added = false;
    order.forEach(function (n) {
      if (n < r.from || n > r.to) return;
      if (isDl(n) || skipHas(n)) return;
      var e = epOf(n);
      if (!e || !e.u) return;
      if (pending.some(function (x) { return x.n === n; })) return;
      pending.push({ n: n, pin: false });
      added = true;
    });
    if (added) pump();
  }

  function listDownloads() {
    var files = [], total = 0, pinned = 0;
    Object.keys(dlMeta).forEach(function (k) {
      var n = Number(k);
      var pin = isPinned(n);
      files.push({ n: n, bytes: dlMeta[k].bytes || 0, pin: pin, at: dlMeta[k].at || 0 });
      total += dlMeta[k].bytes || 0;
      if (pin) pinned++;
    });
    files.sort(function (a, b) { return a.n - b.n; });
    return JSON.stringify({
      files: files, total: total, pinned: pinned, auto: files.length - pinned,
      anchor: state.n || 0, window: winRange(state.n), autoCache: autoCacheOn()
    });
  }

  function deleteDownload(n) {
    n = Number(n);
    if (state.n === n && state.srcLocal) { audio.pause(); audio.removeAttribute("src"); }
    removeStored(n);
    skipAdd(n);            /* مسحها بإيده — مش هننزّلها تلقائي تاني */
    emit({ type: "files" });
  }

  /* مسح المحفوظ: "all" = كله ما عدا الحلقة اللي بتشتغل، "auto" = التلقائي بس */
  function clearSaved(mode) {
    var keep = state.n;
    var gone = 0;
    Object.keys(dlMeta).forEach(function (k) {
      var n = Number(k);
      if (n === keep) return;
      if (mode === "auto" && isPinned(n)) return;
      if (removeStored(n)) gone++;
    });
    if (mode === "all") { skip = []; LS.set("skipdl", "[]"); LS.set("autocache", "0"); }
    emit({ type: "files" });
    return gone;
  }

  /* ---------- الواجهة البرمجية اللي app.js بينادي عليها ---------- */
  window.Android = {
    ver: function () { return VER; },
    online: online,
    play: play,
    toggle: function () {
      if (!audio.getAttribute("src")) { emitState({ error: "اختار حلقة الأول" }); return; }
      if (audio.paused) { var p = audio.play(); if (p && p.catch) p.catch(function () { emitState({ error: "المتصفح محتاج ضغطة منك" }); }); }
      else audio.pause();
    },
    seekTo: function (ms) {
      var s = Math.max(0, (ms || 0) / 1000);
      if (audio.readyState >= 1 && isFinite(audio.duration)) { try { audio.currentTime = Math.min(s, audio.duration - 0.5); } catch (e) {} }
      else pendingSeek = s;
      emitState();
    },
    setSpeed: function (s) { state.speed = Number(s) || 1; audio.playbackRate = state.speed; },
    posOf: function (n) { return parseInt(LS.get(posKey(n), "0"), 10) || 0; },
    getState: function () {
      var n = state.n || 0;
      var hasSrc = !!audio.getAttribute("src");
      var pos = hasSrc ? (audio.currentTime || 0) * 1000 : (n ? (parseInt(LS.get(posKey(n), "0"), 10) || 0) : 0);
      var e = n ? epOf(n) : null;
      var dur = (audio.duration || 0) * 1000 || (e && e.d ? e.d * 1000 : 0);
      return JSON.stringify({ n: n, playing: hasSrc && !audio.paused, pos: pos, dur: dur, speed: audio.playbackRate || 1 });
    },
    heard: function () { return LS.get("heard", "[]"); },
    setQueue: function (json) { try { queue = JSON.parse(json) || []; } catch (e) { queue = []; } },
    cachedCatalog: function () { return LS.get("catalog", ""); },
    syncState: function () {
      var permitted = (typeof Notification !== "undefined") ? (Notification.permission === "granted") : false;
      return JSON.stringify({ notify: state.notify && permitted, permitted: permitted, status: state.status });
    },
    syncNow: function () { refresh(true); },
    setNewNotifications: function (on) {
      if (!on) { state.notify = false; emit({ type: "sync" }); return; }
      if (typeof Notification === "undefined") { emit({ type: "sync" }); return; }
      Notification.requestPermission().then(function (p) {
        state.notify = p === "granted";
        emit({ type: "sync" });
      }, function () { emit({ type: "sync" }); });
    },
    listDownloads: listDownloads,
    /* معلومات لوحة التحكم المخفية */
    catalogInfo: function () {
      var at = 0;
      try { var c = Jget("catalog", null); if (c && c.at) at = c.at; } catch (e) {}
      return JSON.stringify({
        ver: VER, count: maxN(), at: at, status: state.status, feed: lastFeed,
        saved: Object.keys(dlMeta).length, autoCache: autoCacheOn()
      });
    },
    /* مسح كل الكاش: service worker + caches + المحفوظ (لوحة التحكم بس) */
    clearAllCaches: function () {
      var jobs = [];
      try { audio.pause(); audio.removeAttribute("src"); state.srcLocal = false; } catch (e) {}
      Object.keys(blobURLs).forEach(function (k) { try { URL.revokeObjectURL(blobURLs[k]); } catch (e) {} delete blobURLs[k]; });
      dlMeta = {}; Jset("dl", dlMeta);
      skip = []; LS.set("skipdl", "[]");
      LS.del("catalog");
      LS.set("autocache", "0");   /* مش عايزين نرجع ننزّل النافذة كلها تاني بعد المسح */
      lastDl = { url: "", code: 0, step: "", bytes: 0, total: 0, error: "" };
      if (window.caches && caches.keys) {
        jobs.push(caches.keys().then(function (ks) {
          return Promise.all(ks.map(function (k) { return caches.delete(k); }));
        }));
      }
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.unregister(); }));
        }));
      }
      emit({ type: "files" });
      return Promise.all(jobs).then(function () { return true; }).catch(function () { return false; });
    },
    enqueueDownloads: enqueueDownloads,
    deleteDownload: deleteDownload,
    clearSaved: clearSaved,
    setAutoCache: function (on) {
      LS.set("autocache", on ? "1" : "0");
      if (on) fillWindow(state.n);
      emit({ type: "files" });
    },
    stale: function (n, v) { var m = dlMeta[Number(n)]; return !!m && (m.v || 1) !== (v || 1); },
    setTheme: function (dark) { LS.set("theme", dark ? "dark" : "light"); },
    copy: function (text) {
      var done = function () { emit({ type: "copied" }); };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, done); return; }
      } catch (e) {}
      try {
        var t = document.createElement("textarea");
        t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
        document.body.appendChild(t); t.select(); document.execCommand("copy"); document.body.removeChild(t); done();
      } catch (e) {}
    },
    diag: function () {
      var est = "";
      var o = {
        v: VER, sdk: "متصفح", model: navigator.userAgent.indexOf("Safari") > -1 && navigator.userAgent.indexOf("Chrome") < 0 ? "Safari" : "Chrome",
        fg: SINGLE ? "ملف واحد" : (navigator.serviceWorker && navigator.serviceWorker.controller ? "شغالة" : "لسه"),
        notif: typeof Notification !== "undefined" && Notification.permission === "granted",
        dlUrl: lastDl.url, dlCode: lastDl.code, dlStep: lastDl.step, dlBytes: lastDl.bytes, dlTotal: lastDl.total,
        filesOnDisk: Object.keys(dlMeta).length,
        src: audio.currentSrc || audio.getAttribute("src") || "—",
        lastError: lastError || "—",
        state: "readyState " + audio.readyState + " · network " + audio.networkState + " · " + (audio.paused ? "واقف" : "بيشتغل")
      };
      if (lastDl.error) o.dlError = lastDl.error;
      return JSON.stringify(o);
    },
    testPlay: function (n, url) {
      var say = function (step, ok, msg) { emit({ type: "diag", step: step, ok: ok, msg: msg }); };
      say("شبكة", online(), online() ? "النت موجود" : "مفيش نت");
      fetch(url, { headers: { Range: "bytes=0-1" } }).then(function (r) {
        say("لينك", r.ok, "HTTP " + r.status);
        return r.arrayBuffer();
      }).then(function (b) {
        say("حجم", b.byteLength === 2, b.byteLength + " بايت من أول الملف");
        state.n = 0; state.speed = 1;
        play(n, "اختبار", "سيرة الحبيب ﷺ", url);
        say("تشغيل", true, "طلبنا التشغيل");
        setTimeout(function () { say("صوت", audio.readyState >= 2, "readyState " + audio.readyState + (audio.error ? " · خطأ " + audio.error.code : "")); }, 2500);
      }).catch(function (e) { say("شبكة", false, String(e && e.message || e)); });
    }
  };

  /* ---------- تسجيل خدمة الويب ---------- */
  if (!SINGLE && "serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js", { scope: "./" }).then(function (reg) {
        if (reg.waiting) reg.waiting.postMessage({ type: "skip" });
      }).catch(function () {});
      navigator.serviceWorker.addEventListener("controllerchange", function () { emit({ type: "files" }); });
    });
  }

  /* أول ما الصفحة تفتح: نجيب القائمة من النت (لو النت موجود) + نجهّز المحفوظ */
  window.addEventListener("load", function () {
    if (online()) refresh(false);
    primeAll();
    pruneWindow(state.n);
    fillWindow(state.n);
  });
})();
