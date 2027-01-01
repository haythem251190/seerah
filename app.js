/* سيرة الحبيب ﷺ — app logic */

/* ====== إعدادات الصوت ======
   الحلقات بتتنزّل من النت مرة واحدة، وبعد كده بتشتغل من مساحة الأبلكيشن.
   اللينكات كلها في manifest.js: BASE + اسم الملف. */
const SERIES = "سيرة الحبيب ﷺ";
const BUILTIN = MANIFEST.episodes.map(e => ({ ...e, v: e.v || 1 }));
let EPISODES = BUILTIN.slice();
let cacheText = null;
let sync = {};
let heard = new Set();
let catalogReady = false;

function loadCatalog() {
  if (!Native || !Native.cachedCatalog) return;
  const txt = Native.cachedCatalog() || "";
  if (txt === cacheText) return;
  const byN = new Map(BUILTIN.map(e => [e.n, e]));
  const parsed = txt ? JSON.parse(txt).episodes : [];
  for (const e of parsed) {
    const old = byN.get(e.n);
    byN.set(e.n, {n:e.n, t:e.title, s:(old && old.s) || "", d:e.duration_sec, u:e.url, b:e.bytes, v:e.v || (old && old.v) || 1, c:e.cover || (old && old.c) || ""});
  }
  EPISODES = Array.from(byN.values()).sort((a, b) => a.n - b.n);
  cacheText = txt;
  if (Native.setQueue) Native.setQueue(JSON.stringify(EPISODES.map(e => ({ n:e.n, title:e.t, sub:SERIES + " · الحلقة " + e.n, url:e.u, file:"" }))));
}

function updateSync() {
  try { sync = JSON.parse((Native && Native.syncState && Native.syncState()) || "{}"); } catch (_) {}
  if (Native && Native.heard) { try { heard = new Set(JSON.parse(Native.heard())); } catch (_) {} }
  const button = $("#notifyNew");
  if (button) {
    button.textContent = sync.notify && sync.permitted !== false ? "إيقاف إشعارات الحلقات" : "تشغيل إشعارات الحلقات";
    button.setAttribute("aria-pressed", String(!!sync.notify && sync.permitted !== false));
  }
  const text = $("#notifyState");
  if (text) text.textContent = sync.notify && sync.permitted === false ? "اسمح بإشعارات التطبيق من إعدادات التليفون." : "لو حابب، يوصلك إشعار لما حلقة جديدة تخلص تنزيل.";
}

const ABOUT_LONG = `من قبل ما يتولد، لآخر يوم في حياته. مش محاضرة ولا تواريخ تتسمع، حكاية تتسمع.

تبدأ من أبرهة والفيل، وجدّه عبد المطلب وهو بيحفر زمزم، وأمه آمنة وهي حامل فيه. بعدين مولده، وحليمة اللي أخدته، وموت أمه وهو صغير، وبيت جده، وبعدها بيت عمه أبو طالب. رعي الغنم، والسفر مع القافلة، وسمعة الصادق الأمين، وجوازه من خديجة.

وبعدها غار حراء، وأول ما نزل جبريل عليه، وأول كلمة نزلت من القرآن. الدعوة في السر، وأول اللي آمنوا، والصد اللي قابله، وسنوات الحصار، وموت عمه وخديجة في سنة واحدة، ورحلة الطائف، والإسراء والمعراج، والبيعة، والهجرة.

والمدينة: بناء المسجد، والأخوّة، وغزوة بدر، وأحد، والخندق، وصلح الحديبية، وفتح مكة، وحجة الوداع، وآخر أيامه ﷺ.

كل حلقة تنتهي بدرس واحد نطلع بيه منها، من غير أرقام ولا إحصاءات. والصوت هادي ومتأني، يناسب الطريق والبيت وقبل النوم.`;

const ABOUT_SHORT = "سيرة النبي ﷺ كاملة بالعامية المصرية، من قبل مولده لآخر يوم في حياته، محكاية مش محاضرة. كل حلقة بدرس واحد نطلع بيه، وصوت هادي يناسب الطريق والبيت.";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

const Native = window.Android || null;
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));

const S = {
  screen: "home",
  cur: null,
  playing: false,
  pos: 0,
  dur: 0,
  speed: 1,
  filter: "all",
  q: "",
  files: {},
  dlTotal: 0,
  pinned: new Set(),
  autoCache: true,
  clearArm: false,
  admin: false,
  adminClearArm: false,
  favs: new Set(),
  pct: {},
};

/* ---------- theme ---------- */
const THEME_KEY = "theme";
function systemDark() {
  try { return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); } catch (e) { return false; }
}
function isDark() { return document.documentElement.getAttribute("data-theme") === "dark"; }
function applyTheme(mode, quiet) {
  const dark = mode ? mode === "dark" : systemDark();
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  const btn = document.getElementById("btnTheme");
  if (btn) btn.innerHTML = '<svg class="ico"><use href="#i-' + (dark ? "sun" : "moon") + '"/></svg>';
  if (Native && Native.setTheme) Native.setTheme(dark);
  if (!quiet) renderAll();
}
function toggleTheme() {
  const next = isDark() ? "light" : "dark";
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  applyTheme(next);
  toast(next === "dark" ? "الوضع الليلي اتشغّل" : "الوضع النهاري رجع", 1500);
}

/* ---------- helpers ---------- */
const pad2 = n => String(n).padStart(2, "0");
const fmt = s => {
  s = Math.max(0, Math.round(s || 0));
  const m = Math.floor(s / 60), x = s % 60;
  return m + ":" + pad2(x);
};
const mb = b => (b / 1048576).toFixed(1) + " ميجا";
const ep = n => EPISODES.find(e => e.n === n) || (isDl(n) ? {n, t:"الحلقة " + n, s:"", d:0, u:"", v:1} : null);
const epDur = n => (S.cur === n && S.dur > 0 ? S.dur : (ep(n) ? ep(n).d : 0));
const isFav = n => S.favs.has(n);
const isDl = n => !!S.files[n];
const isPinnedEp = n => S.pinned.has(n);
const urlFor = n => { const e = ep(n); return e && e.u ? e.u : ""; };
const epCover = n => { const e = ep(n); return e && e.c ? e.c : ""; };

/* عدد صحيح بالعربي: 1 حلقة واحدة · 2 حلقتين · 3-10 حلقات · 11+ حلقة */
function cnt(n) {
  if (n === 1) return "حلقة واحدة";
  if (n === 2) return "حلقتين";
  if (n >= 3 && n <= 10) return n + " حلقات";
  return n + " حلقة";
}
const avail = n => { const e = ep(n); return !!(e && (e.u || isDl(n))); };
const isNet = () => { try { return Native && Native.online ? !!Native.online() : !!navigator.onLine; } catch (_) { return false; } };
const escapeHtml = value => String(value || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const newBadge = n => !heard.has(n) ? '<span class="new-badge">جديد</span>' : '';

function loadFavs() {
  try { S.favs = new Set(JSON.parse(localStorage.getItem("favs") || "[]")); } catch (e) { S.favs = new Set(); }
}
function saveFavs() { localStorage.setItem("favs", JSON.stringify(Array.from(S.favs))); }

function toast(msg, ms) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), ms || 2600);
}

/* ---------- rendering ---------- */
function rowHtml(n) {
  const e = ep(n); if (!e) return "";
  const dl = isDl(n);
  const dur = epDur(n);
  const on = S.cur === n;
  const has = avail(n);
  const cover = epCover(n);
  return `<div class="ep${on ? " on" : ""}${has ? "" : " na"}" data-n="${n}">
    ${cover ? `<div class="ep-cover"><img src="${cover}" alt="" loading="lazy" decoding="async"><span class="ep-cover-n">${n}</span></div>` : `<div class="ep-num">${n}</div>`}
    <div class="ep-info">
      <div class="ep-t">${escapeHtml(e.t)}</div>
      <div class="ep-s">${e.s ? `<span>${escapeHtml(e.s)}</span><i class="dot"></i>` : ""}<span>${fmt(dur)}</span>${newBadge(n)}</div>
    </div>
    <button class="ep-btn play${has ? "" : " off"}" data-play="${n}" aria-label="تشغيل" ${has ? "" : "disabled"}><svg class="ico"><use href="#i-play"/></svg></button>
    ${!has ? `<span class="na-pill">لسه</span>`
      : dl ? `<button class="dl-pill done" data-dl="${n}" aria-label="محفوظة">
      <svg class="ico"><use href="#i-check"/></svg><span>محفوظة</span>
    </button>`
      : DLING.has(n) ? `<span class="dl-pill dling" data-pct="${n}" aria-label="بتنزّل"><span class="pct">${S.pct[n] != null ? S.pct[n] + "%" : "…"}</span></span>`
      : isNet() ? `<button class="dl-pill" data-dl="${n}" aria-label="تحميل">
      <svg class="ico"><use href="#i-download"/></svg><span>تحميل</span>
    </button>`
      : `<span class="dl-pill wait" aria-label="مستنية نت">مستنية نت</span>`}
  </div>`;
}

function filtered(list) {
  let out = list;
  if (S.filter === "fav") out = out.filter(n => isFav(n));
  if (S.filter === "dl") out = out.filter(n => isDl(n));
  if (S.filter === "new") out = out.filter(n => !heard.has(n));
  if (S.q.trim()) {
    const q = S.q.trim();
    out = out.filter(n => ep(n).t.includes(q) || ep(n).s.includes(q));
  }
  return out;
}

function renderLists() {
  const all = EPISODES.map(e => e.n);
  const list = filtered(all);
  const empty = `<div class="empty"><b>مفيش حلقات هنا</b>جرّب كلمة تانية أو غيّر التصفية</div>`;
  $("#epList").innerHTML = list.length ? list.map(rowHtml).join("") : empty;
  $("#epList2").innerHTML = list.length ? list.map(rowHtml).join("") : empty;
  $("#chipLabel").textContent = S.filter === "fav" ? "المفضلة" : S.filter === "dl" ? "المنزّلة" : S.filter === "new" ? "الجديدة" : "الكل";
  $("#epCount").textContent = cnt(EPISODES.length);

  const favs = filtered(all).filter(n => isFav(n));
  const favAll = all.filter(n => isFav(n));
  $("#favList").innerHTML = favAll.length ? favAll.map(rowHtml).join("")
    : `<div class="empty"><b>المفضلة فاضية</b>دوس على القلب في أي حلقة تحبها وتلاقيها هنا</div>`;
  $("#favCount").textContent = favAll.length ? cnt(favAll.length) : "";

  renderDownloads();
}

function renderDownloads() {
  const ns = Object.keys(S.files).map(Number).filter(n => isFinite(n)).sort((a, b) => a - b);
  const total = S.dlTotal || Object.values(S.files).reduce((a, b) => a + b, 0);
  let html = "";
  try {
    html = ns.map(n => {
      const e = ep(n) || { t: "الحلقة " + n, s: "" };
      return `<div class="ep" data-n="${n}">
      <div class="ep-num">${n}</div>
      <div class="ep-info">
        <div class="ep-t">${escapeHtml(e.t)}</div>
        <div class="ep-s"><span>${escapeHtml(e.s)}</span><i class="dot"></i><span>${mb(S.files[n])}</span><i class="pin-tag${isPinnedEp(n) ? "" : " auto"}">${isPinnedEp(n) ? "بإيدك" : "تلقائي"}</i></div>
      </div>
      <button class="ep-btn play" data-play="${n}" aria-label="تشغيل"><svg class="ico"><use href="#i-play"/></svg></button>
      ${isStale(n) ? `<button class="dl-pill" data-dl="${n}" aria-label="تحديث"><svg class="ico"><use href="#i-download"/></svg><span>تحديث</span></button>` : ""}
      <button class="ep-btn del" data-del="${n}" aria-label="مسح"><svg class="ico"><use href="#i-trash"/></svg></button>
    </div>`;
    }).join("");
  } catch (err) { html = ""; }
  if (!html) {
    const all = EPISODES.filter(e => e.u);
    const sz = all.reduce((a, e) => a + (e.b || 0), 0);
    html = `<div class="empty">
      <b>مفيش حلقات منزّلة</b>
      <span class="empty-line">مفيش حاجة ضاعت — الحلقات موجودة على النت وتنزل تاني في أي وقت.</span>
      <button class="btn-all" data-act="dlAll">نزّل الـ${all.length} حلقة${sz ? " · " + mb(sz) : ""}</button>
      <span class="empty-note">بتنزل مرة واحدة، وبعدها بتشتغل من غير نت.</span>
    </div>`;
  }
  $("#dlList").innerHTML = html;
  $("#dlTotal").textContent = ns.length ? cnt(ns.length) + " · " + mb(total) : "";
}

function renderNow() {
  const lastAvail = EPISODES.filter(e => avail(e.n)).map(e => e.n).pop();
  const latest = S.cur || lastAvail || EPISODES[EPISODES.length - 1].n;
  const e = ep(latest) || {t:"الحلقة " + latest};
  const dur = epDur(latest);
  const pos = S.cur === latest ? S.pos : 0;
  const pct = dur ? Math.min(100, pos / dur * 100) : 0;
  const dl = isDl(latest);
  const hasCard = avail(latest);
  const nowCover = epCover(latest);
  $("#nowCard").innerHTML = `
    <div class="nc-pattern"></div>
    ${nowCover ? `<div class="nc-cover" style="background-image:linear-gradient(180deg,rgba(6,32,25,.74),rgba(6,32,25,.9)),url('${nowCover}')"></div>` : ""}
    <svg class="nc-mosque" viewBox="0 0 210 170"><g fill="url(#goldG)">
      <path d="M150 170V96c0-9 6-14 14-14s14 5 14 14v74Z"/><path d="M128 170V112c0-7 5-11 11-11s11 4 11 11v58Z" opacity=".8"/>
      <path d="M40 170V88h5v-9l3-5 3 5v9h5v82Z" opacity=".9"/><path d="M0 170h210v-6H0Z" opacity=".5"/>
      <path d="M26 170c0-14-2-22-8-30 6 12 7 20 6 30Z" opacity=".6"/><path d="M34 170c1-16 3-24 9-31-6 12-8 20-7 31Z" opacity=".5"/>
    </g></svg>
    <div class="nc-tag"><i></i>${S.cur === latest ? "يُستمع الآن" : "آخر حلقة"}</div>
    <div class="nc-body">
      <div class="nc-text">
        <div class="nc-title">${escapeHtml(e.t)}</div>
        <div class="nc-meta">الحلقة ${latest} · ${fmt(dur)}</div>
      </div>
      <button class="nc-play" ${S.cur ? 'data-act="toggle"' : 'data-play="' + latest + '"'} aria-label="تشغيل"><svg class="ico"><use href="#i-${S.playing && S.cur === latest ? "pause" : "play"}"/></svg></button>
    </div>
    <div class="nc-actions">
      <button class="nc-icon ${isFav(latest) ? "fav" : ""}" data-fav="${latest}" aria-label="مفضلة"><svg class="ico" ${isFav(latest) ? 'style="fill:currentColor"' : ""}><use href="#i-heart"/></svg></button>
      <button class="nc-icon" data-act="share" aria-label="مشاركة"><svg class="ico"><use href="#i-share"/></svg></button>
      ${!hasCard ? `<span class="nc-soon">لسه ما اتسجلتش</span>`
        : dl ? `<button class="nc-dl done" data-dl="${latest}"><svg class="ico"><use href="#i-check"/></svg>محفوظة</button>`
        : DLING.has(latest) ? `<span class="nc-dl dling"><span class="pct">${S.pct[latest] != null ? S.pct[latest] + "%" : "…"}</span></span>`
        : isNet() ? `<button class="nc-dl" data-dl="${latest}"><svg class="ico"><use href="#i-download"/></svg>تحميل</button>`
        : `<span class="nc-dl wait">مستنية نت</span>`}
    </div>
    <div class="nc-prog">
      <div class="bar"><i style="width:${pct}%"></i><b style="left:${pct}%"></b></div>
      <div class="nc-times"><span>${fmt(pos)}</span><span>${fmt(dur)}</span></div>
    </div>`;
}

function renderMini() {
  const n = S.cur;
  const e = n ? ep(n) : null;
  $("#miniTitle").textContent = e ? e.t : "سيرة الحبيب ﷺ";
  $("#miniSub").textContent = e ? SERIES : "اختار حلقة وابدأ";
  $("#miniPlay").innerHTML = `<svg class="ico"><use href="#i-${S.playing ? "pause" : "play"}"/></svg>`;
  $("#miniSpeed").textContent = S.speed + "×";
  const dur = n ? epDur(n) : 0;
  $("#miniBar").style.width = (dur ? Math.min(100, S.pos / dur * 100) : 0) + "%";
}

function renderSheet() {
  const n = S.cur || EPISODES[EPISODES.length - 1].n;
  const e = ep(n) || {t:"الحلقة " + n,s:""};
  const dur = epDur(n);
  $("#shEp").textContent = "الحلقة " + n + " · " + SERIES;
  $("#shTitle").textContent = e.t;
  $("#shSub").textContent = e.s;
  $("#shPos").textContent = fmt(S.pos);
  $("#shDur").textContent = fmt(dur);
  const pct = dur ? Math.min(1000, Math.round(S.pos / dur * 1000)) : 0;
  const sk = $("#seek");
  sk.value = pct;
  sk.style.background = `linear-gradient(90deg,var(--gold) ${pct / 10}%,rgba(255,255,255,.2) ${pct / 10}%)`;
  $("#shPlay").innerHTML = `<svg class="ico"><use href="#i-${S.playing ? "pause" : "play"}"/></svg>`;
  $$("#speeds button").forEach(b => b.classList.toggle("on", Number(b.dataset.sp) === S.speed));
  $("#shFav").classList.toggle("on", isFav(n));
  const cover = epCover(n);
  const art = $("#shArtImg");
  if (art) art.src = cover || "img/logo.png";
  const artBox = $("#shArt");
  if (artBox) artBox.classList.toggle("has-cover", !!cover);
  /* خلفية المشغّل = غلاف الحلقة، ولو مفيش غلاف خلفية التطبيق الافتراضية */
  const bg = $("#shBg");
  if (bg) {
    const shot = cover || "covers/default.jpg";
    bg.style.backgroundImage = "linear-gradient(180deg,rgba(6,32,25,.60),rgba(6,32,25,.86) 42%,rgba(4,20,15,.96)), url('" + shot + "')";
  }
  const dlNow = isDl(n);
  $("#shDl").classList.toggle("on", dlNow);
  $("#shDl").innerHTML = `<svg class="ico"><use href="#i-${dlNow ? "check" : "download"}"/></svg><span>${dlNow ? "محفوظة · " + mb(S.files[n]) : "تحميل الحلقة"}</span>`;
}

function renderStats() {
  const list = EPISODES.filter(e => avail(e.n));
  const total = list.reduce((a, e) => a + e.d, 0);
  $("#stHours").textContent = total ? Math.max(1, Math.round(total / 3600)) : 0;
  $("#stCount").textContent = list.length;
  $("#epCount").textContent = cnt(list.length) + " متاحة";
}

function fillAbout() {
  const v = document.getElementById("afVer"), e = document.getElementById("afEps");
  if (v) v.textContent = Native && Native.ver ? String(Native.ver()) : "1.22";
  if (e) e.textContent = String(EPISODES.length);
}
function renderAll() {
  [renderStats, renderLists, renderNow, renderMini, renderSheet, renderDlStat, fillAbout, renderSettings, renderAdmin].forEach(f => {
    try { f(); } catch (e) { /* قسم واحد ما يوقعش الشاشة كلها */ }
  });
}

/* ---------- الأدمن المخفي ----------
   مفيش أي أثر في الواجهة: ٧ دوسات ورا بعض على اللوجو/العنوان بتفتح شاشة الكود. */
const ADMIN_CODE_KEY = "adminCode";
const ADMIN_DEFAULT = "7777";
let adminTaps = 0, adminTapAt = 0, adminPollT = 0;

function adminCode() {
  try { return localStorage.getItem(ADMIN_CODE_KEY) || ADMIN_DEFAULT; } catch (e) { return ADMIN_DEFAULT; }
}

function openCodeSheet() {
  openSheet("codeSheet");
  const inp = $("#codeInput");
  if (inp) { inp.value = ""; setTimeout(() => { try { inp.focus(); } catch (e) {} }, 260); }
}

function adminTap() {
  const now = Date.now();
  if (now - adminTapAt > 2500) adminTaps = 0;
  adminTapAt = now;
  adminTaps++;
  if (adminTaps >= 7) {
    adminTaps = 0;
    openCodeSheet();
  }
}

/* دوسة مطوّلة ٢ ثانية على العنوان = نفس شاشة الكود */
let adminPressT = 0, adminPressAt = null;
function adminPressStart(e) {
  adminPressAt = { x: (e && e.clientX) || 0, y: (e && e.clientY) || 0 };
  clearTimeout(adminPressT);
  adminPressT = setTimeout(() => { adminPressT = 0; openCodeSheet(); }, 2000);
}
function adminPressMove(e) {
  if (!adminPressAt) return;
  const dx = ((e && e.clientX) || 0) - adminPressAt.x;
  const dy = ((e && e.clientY) || 0) - adminPressAt.y;
  if (dx * dx + dy * dy > 400) adminPressEnd();
}
function adminPressEnd() { clearTimeout(adminPressT); adminPressT = 0; adminPressAt = null; }

/* لينك مباشر: /#admin بيفتح شاشة الكود (مش اللوحة) — والكود لسه مطلوب */
function checkAdminHash() {
  if ((location.hash || "").toLowerCase() !== "#admin") return;
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  if (S.admin) { go("admin"); renderAdmin(); return; }
  openCodeSheet();
}

function adminCodeOk() {
  const inp = $("#codeInput");
  const val = ((inp && inp.value) || "").trim();
  if (!val || val !== adminCode()) {
    if (inp) inp.value = "";
    toast("الكود غلط", 2000);
    return;
  }
  closeSheets();
  S.admin = true;
  go("admin");
  renderAdmin();
}

function fmtWhen(ms) {
  try { return new Date(ms).toLocaleString("ar-EG", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  catch (e) { return new Date(ms).toLocaleString(); }
}

function adminMsg(txt) { const el = $("#adMsg"); if (el) el.textContent = txt || ""; }

function renderAdmin() {
  if (!S.admin) return;
  const set = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
  let info = {};
  try { info = Native && Native.catalogInfo ? JSON.parse(Native.catalogInfo()) : {}; } catch (e) {}
  const ns = Object.keys(S.files).length;
  set("#adVer", Native && Native.ver ? String(Native.ver()) : "—");
  set("#adCount", String(EPISODES.length));
  set("#adAt", info.at ? fmtWhen(info.at) : "لسه");
  set("#adSaved", ns ? cnt(ns) + " · " + mb(S.dlTotal || 0) : "مفيش");
  set("#adAuto", S.autoCache ? "شغّال" : "متوقف");
  set("#adNet", isNet() ? "موجود" : "مقطوع");
  set("#adCodeState", adminCode() === ADMIN_DEFAULT ? "افتراضي (٧٧٧٧)" : "متغيّر");
  const stBox = $("#adStats");
  if (window.Stats && stBox && !stBox.firstChild) Stats.render(stBox);
  const clear = $("#adClearBtn");
  if (clear) clear.textContent = S.adminClearArm ? "متأكد؟ ده بيمسح الكاش كله" : "امسح الكاش";
}

function adminRefresh() {
  if (!Native || !Native.syncNow) return;
  if (!isNet()) { adminMsg("مفيش نت — التحديث محتاج اتصال"); toast("مفيش نت"); return; }
  adminMsg("بيحدّث…");
  Native.syncNow();
  let tries = 0;
  clearInterval(adminPollT);
  adminPollT = setInterval(() => {
    tries++;
    updateSync();
    renderAdmin();
    if (sync.status === "ok") {
      clearInterval(adminPollT);
      adminMsg("تم التحديث · " + EPISODES.length + " حلقة");
      renderAdmin();
      toast("الكتالوج اتحدّث", 2000);
    } else if (sync.status === "error") {
      clearInterval(adminPollT);
      adminMsg("فشل التحديث — جرّب تاني");
      renderAdmin();
    } else if (tries > 20) {
      clearInterval(adminPollT);
      adminMsg("التحديث بياخد وقت — جرّب تاني بعد شوية");
    }
  }, 1000);
}

function adminDownloadAll() {
  const all = EPISODES.filter(e => e.u);
  if (!all.length) { adminMsg("مفيش حلقات في الكتالوج"); return; }
  if (!isNet()) { adminMsg("مفيش نت"); toast("مستنية نت"); return; }
  const todo = all.filter(e => !isDl(e.n) || isStale(e.n));
  if (!todo.length) { adminMsg("كل الحلقات محفوظة خلاص"); toast("كل الحلقات محفوظة"); return; }
  if (!Native || !Native.enqueueDownloads) return;
  try { Native.enqueueDownloads(JSON.stringify(todo.map(e => e.n))); } catch (e) { adminMsg("مش قادر أبدأ التنزيل"); return; }
  adminMsg("بننزّل " + todo.length + " حلقة…");
  toast("بننزّل " + todo.length + " حلقة…", 2400);
  setTimeout(() => { refreshFiles(); renderAdmin(); }, 1500);
}

function adminClearCache() {
  if (!Native || !Native.clearAllCaches) { toast("مش متاح هنا"); return; }
  if (!S.adminClearArm) {
    S.adminClearArm = true;
    renderAdmin();
    toast("دوس تاني — ده بيمسح الكاش وكل المحفوظ", 3000);
    clearTimeout(S.adminClearT);
    S.adminClearT = setTimeout(() => { S.adminClearArm = false; renderAdmin(); }, 4000);
    return;
  }
  S.adminClearArm = false;
  adminMsg("بيمسح الكاش…");
  Promise.resolve(Native.clearAllCaches()).then(() => {
    toast("اتمسح — بنعيد تحميل الصفحة", 1800);
    setTimeout(() => location.reload(), 900);
  }).catch(() => { adminMsg("مش قادر أمسح الكاش"); renderAdmin(); });
}

function adminSaveCode() {
  const inp = $("#adCodeInput");
  const v = ((inp && inp.value) || "").trim();
  if (!/^\d{4,8}$/.test(v)) { toast("الكود لازم ٤ أرقام أو أكتر"); return; }
  try { localStorage.setItem(ADMIN_CODE_KEY, v); } catch (e) { toast("مش قادر أحفظ الكود"); return; }
  if (inp) inp.value = "";
  renderAdmin();
  toast("الكود اتغيّر", 2000);
}

function adminLogout() {
  S.admin = false;
  go("home");
  toast("خرجت من الأدمن", 1600);
}

/* ---------- المحفوظ على الموبايل (الإعدادات) ---------- */
function savedRow(n) {
  const e = ep(n) || { t: "الحلقة " + n };
  const pin = isPinnedEp(n);
  return `<div class="saved-row">
    <span class="sr-n">${n}</span>
    <span class="sr-t">${escapeHtml(e.t)}</span>
    <span class="sr-s">${mb(S.files[n] || 0)}</span>
    <i class="sr-tag${pin ? "" : " auto"}">${pin ? "بإيدك" : "تلقائي"}</i>
    <button class="sr-del" data-del="${n}" aria-label="امسح الحلقة ${n}"><svg class="ico"><use href="#i-trash"/></svg></button>
  </div>`;
}

function renderSettings() {
  const ns = Object.keys(S.files).map(Number).filter(n => isFinite(n)).sort((a, b) => a - b);
  const pinCount = ns.filter(isPinnedEp).length;
  const set = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
  set("#afSaved", ns.length ? cnt(ns.length) : "مفيش");
  set("#afSize", ns.length ? mb(S.dlTotal || 0) : "—");
  set("#afPin", pinCount ? cnt(pinCount) : "مفيش");
  set("#afAuto", S.autoCache ? "شغّال" : "متوقف");
  const btn = $("#afAutoBtn");
  if (btn) btn.textContent = S.autoCache ? "إيقاف الحفظ التلقائي" : "تشغيل الحفظ التلقائي";
  const clear = $("#afClearBtn");
  if (clear) clear.textContent = S.clearArm ? "متأكد؟ امسح " + cnt(ns.length) : "امسح المحفوظ";
  const box = $("#savedList");
  if (box) box.innerHTML = ns.length ? ns.map(savedRow).join("")
    : `<div class="saved-empty">مفيش حلقات محفوظة على الموبايل دلوقتي</div>`;
}

/* سطر صريح: بننزّل من النت، كام حلقة خلصت، وكام في المية للحلقة اللي بتتنزّل */
function renderDlStat() {
  const rec = EPISODES.filter(e => e.u);
  const got = rec.filter(e => isDl(e.n)).length;
  const n = Array.from(DLING)[0];
  const summary = "اتنزّل " + got + " من " + rec.length;
  const status = !isNet() ? "مستنية نت" : sync.status === "checking" ? "بنراجع الحلقات…" :
    n != null ? "الحلقة " + n + " · " + (S.pct[n] != null ? S.pct[n] + "%" : "في الطابور") :
    sync.status === "error" ? "تعذّر التحديث، القائمة المحفوظة شغّالة" : got === rec.length ? "جاهزة من غير نت" : "التنزيل على دفعات";
  for (const el of $$(".sync-text")) el.textContent = summary + " · " + status;
}

/* ---------- player control ---------- */
function setPlaying(p) { S.playing = p; renderNow(); renderMini(); renderSheet(); }

function playEpisode(n) {
  const e = ep(n);
  if (!e) return;
  if (!e.u && !isDl(n)) { toast("الحلقة " + n + " لسه ما اتسجلتش"); return; }
  /* التشغيل الأساسي بث مباشر من النت — مش مستني أي تنزيل.
     لو الحلقة متنزّلة، المشغل بيقراها من الملف ويشتغل من غير نت. */
  if (!isNet() && !isDl(n)) {
    toast("الحلقة دي لسه ما نزلتش — مستنية نت");
    showErr("مفيش نت والحلقة " + n + " لسه ما نزلتش");
    return;
  }
  hideErr();
  S.cur = n;
  /* لو الحلقة دي ليها موضع محفوظ، بنبدأ من نفس الثانية (المشغل بيقرا نفس الرقم) */
  let at = 0;
  try { if (Native && Native.posOf) at = (Native.posOf(n) || 0) / 1000; } catch (e) {}
  S.pos = at > 0 ? at : 0;
  S.dur = e.d || 0;
  if (Native) {
    Native.play(n, e.t, SERIES, urlFor(n));
    setPlaying(true);
  } else {
    fakePlay(n);
  }
  renderAll();
}

function togglePlay() {
  if (!S.cur) { playEpisode(EPISODES[0].n); return; }
  if (!S.playing && !isNet() && !isDl(S.cur)) { toast("الحلقة دي مستنية نت"); return; }
  if (Native) Native.toggle(); else fakeToggle();
  setPlaying(!S.playing);
}

function step(d) {
  const n = S.cur || EPISODES[0].n;
  const idx = EPISODES.findIndex(e => e.n === n);
  const next = EPISODES[idx + d];
  if (!next) { toast("دي آخر حلقة"); return; }
  playEpisode(next.n);
}

function setSpeed(s) {
  S.speed = s;
  if (Native) Native.setSpeed(s);
  if (S._fakeTimer) { clearInterval(S._fakeTimer); S._fakeTimer = startFakeTimer(); }
  renderMini(); renderSheet();
  toast("سرعة التشغيل " + s + "×", 1400);
}

function cycleSpeed() {
  const i = SPEEDS.indexOf(S.speed);
  setSpeed(SPEEDS[(i + 1) % SPEEDS.length]);
}

function seekTo(pct) {
  const dur = epDur(S.cur);
  const ms = Math.round(dur * 1000 * pct / 1000);
  S.pos = ms / 1000;
  if (Native) Native.seekTo(ms);
  renderNow(); renderMini(); renderSheet();
}

/* fake player for previewing in a browser (no native bridge) */
function startFakeTimer() {
  return setInterval(() => {
    if (!S.playing) return;
    S.pos += 0.5 * S.speed;
    if (S.dur === 0) S.dur = epDur(S.cur) || ep(S.cur).d;
    if (S.pos >= S.dur) { S.pos = 0; step(1); }
    renderNow(); renderMini(); renderSheet();
  }, 500);
}
function fakePlay(n) {
  S.cur = n; S.pos = 0; S.dur = ep(n).d; S.playing = true;
  if (S._fakeTimer) clearInterval(S._fakeTimer);
  S._fakeTimer = startFakeTimer();
}
function fakeToggle() {
  if (!S._fakeTimer) S._fakeTimer = startFakeTimer();
}

/* ---------- downloads ---------- */
const DLING = new Set();
function enqueue(list) {
  if ((!Native || !Native.enqueueDownloads) || !list.length) return false;
  try { Native.enqueueDownloads(JSON.stringify(list.map(e => e.n))); return true; } catch (_) { return false; }
}

function isStale(n) {
  const e = ep(n);
  if (!e || !e.u || !isDl(n)) return false;
  try { return !!(Native && Native.stale && Native.stale(n, e.v || 1)); } catch (err) { return false; }
}
/* زرار «نزّل الكل» في صفحة التحميلات الفاضية */
function downloadAll() {
  const all = EPISODES.filter(e => e.u && (!isDl(e.n) || isStale(e.n)));
  if (!all.length) { toast("كل الحلقات منزّلة"); return; }
  if (!isNet()) { toast("مستنية نت"); return; }
  if (enqueue(all)) {
    toast("بننزّل " + all.length + " حلقة…", 1800);
    renderLists(); renderDlStat();
  }
}

function download(n) {
  const e = ep(n);
  if (!e || !e.u) { toast("الحلقة دي لسه ما اتسجلتش"); return; }
  if (isDl(n) && !isStale(n)) { toast("الحلقة " + n + " محفوظة على الموبايل"); return; }
  if (!isNet()) { toast("مستنية نت"); return; }
  if (!enqueue([e])) return;
  renderLists(); renderDlStat();
  toast("بننزّل الحلقة " + n + "…");
}

function delDownload(n) {
  if (Native) Native.deleteDownload(n);
  delete S.files[n];
  S.pinned.delete(n);
  DLING.delete(n); delete S.pct[n];
  refreshFiles(); renderDlStat();
  toast("اتمسحت الحلقة " + n + " من الموبايل");
}

/* زرار «امسح المحفوظ» — دغرتين عشان محدش يمسح بالغلط */
function clearSaved() {
  if (!Native || !Native.clearSaved) return;
  const count = Object.keys(S.files).length;
  if (!count) { toast("مفيش حلقات محفوظة على الموبايل"); return; }
  if (!S.clearArm) {
    S.clearArm = true;
    renderSettings();
    toast("دوس تاني عشان نمسح " + cnt(count), 3000);
    clearTimeout(S.clearArmT);
    S.clearArmT = setTimeout(() => { S.clearArm = false; renderSettings(); }, 4000);
    return;
  }
  S.clearArm = false;
  clearTimeout(S.clearArmT);
  let gone = 0;
  try { gone = Number(Native.clearSaved("all")) || 0; } catch (e) {}
  refreshFiles(); renderAll(); renderDlStat();
  toast("اتمسح " + cnt(gone || count) + " · وقفنا الحفظ التلقائي — تقدر تشغله من هنا", 3200);
}

function toggleAutoCache() {
  if (!Native || !Native.setAutoCache) return;
  const next = !S.autoCache;
  try { Native.setAutoCache(next); } catch (e) {}
  S.autoCache = next;
  refreshFiles(); renderSettings();
  toast(next ? "الحفظ التلقائي شغّال" : "الحفظ التلقائي اتوقف — المحفوظ بيفضل زي ما هو", 2400);
}
function refreshFiles() {
  if (!Native) return;
  try {
    const o = JSON.parse(Native.listDownloads());
    S.files = {};
    S.pinned = new Set();
    (o.files || []).forEach(f => { S.files[f.n] = f.bytes; if (f.pin) S.pinned.add(f.n); });
    S.dlTotal = o.total || 0;
    S.autoCache = o.autoCache !== false;
  } catch (e) {}
  renderLists(); renderNow(); renderSettings();
}

/* ---------- favourites ---------- */
function toggleFav(n) {
  if (S.favs.has(n)) S.favs.delete(n); else S.favs.add(n);
  saveFavs();
  renderLists(); renderNow(); renderSheet();
  toast(S.favs.has(n) ? "الحلقة " + n + " في المفضلة" : "شيلناها من المفضلة", 1600);
}

function shareSeries() {
  const text = "سيرة الحبيب ﷺ\n" + ABOUT_SHORT;
  if (Native && Native.copy) {
    Native.copy(text);
    toast("اتنسخ وصف السيرة — الصقه في أي مكان تحب تشاركه فيه", 3000);
  } else {
    toast("اتنسخ وصف السيرة", 2000);
  }
}

/* ---------- navigation ---------- */
const SCREENS = ["home", "episodes", "downloads", "favs", "about", "admin"];
function paint(screen) {
  S.screen = screen;
  $$(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + screen));
  $$(".tab").forEach(t => t.classList.toggle("on", t.dataset.tab === screen));
  const v = $("#v-" + screen);
  if (v) v.scrollTop = 0;
}
function go(screen, opts) {
  if (screen === "admin" && !S.admin) screen = "home";
  if (SCREENS.indexOf(screen) < 0) screen = "home";
  const from = S.screen;
  paint(screen);
  if (from !== screen && (!opts || opts.push !== false)) {
    try { history.pushState({ scr: screen }, ""); } catch (e) {}
  }
}
/* الرجوع خطوة واحدة لورا في مسار التنقل — مش للرئيسية على طول */
function backStep() {
  if (S.screen !== "home" && history.state && history.state.scr) { history.back(); return true; }
  if (S.screen !== "home") { paint("home"); return true; }
  return false;
}
window.addEventListener("popstate", () => {
  const st = history.state;
  paint(st && st.scr && SCREENS.indexOf(st.scr) >= 0 ? st.scr : "home");
});

function openPlayer() {
  if (!S.cur) playEpisode(EPISODES[EPISODES.length - 1].n);
  $("#player").classList.add("on");
  renderSheet();
}
function closePlayer() { $("#player").classList.remove("on"); }

function openSheet(id) {
  closeSheets();
  $("#" + id).classList.add("on");
  $("#scrim").classList.add("on");
}
function closeSheets() {
  $$(".sheet.small").forEach(s => s.classList.remove("on"));
  $("#scrim").classList.remove("on");
}

/* ---------- تشخيص الصوت ---------- */
const DIAG = [];
let BUFFERING = false;
function showErr(msg) {
  const b = $("#errBar");
  if (!b) return;
  b.textContent = msg + " — اضغط للتفاصيل";
  b.hidden = false;
}
function hideErr() { const b = $("#errBar"); if (b) b.hidden = true; }

function renderDiag() {
  const box = $("#diagBody");
  if (!box) return;
  const L = [];
  const rec = EPISODES.filter(e => e.u).length;
  const got = EPISODES.filter(e => isDl(e.n)).length;
  L.push("الحلقات في المانيفست: " + EPISODES.length + " · منها مسجّلة: " + rec + " · متحمّلة: " + got);
  L.push("الاستضافة: " + ((EPISODES.find(e=>e.u)||{}).u || "—").replace(/[^/]+$/,""));
  L.push("النت: " + (isNet() ? "موجود" : "مقطوع"));
  if (!Native || !Native.diag) { box.textContent = L.join("\n") + "\n\nمفيش جسر أصلي — دي معاينة متصفح"; return; }
  let o = {};
  try { o = JSON.parse(Native.diag() || "{}"); } catch (e) { box.textContent = "مش قادر أقرا التشخيص"; return; }
  L.unshift("النسخة " + (o.v || "?") + " · " + (o.sdk || "?") + " · " + (o.model || "?"));
  L.push("الخدمة شغالة: " + (o.fg || "?") + " · الإشعارات: " + (o.notif ? "مسموحة" : "مقفولة"));
  L.push("آخر تنزيل: " + (o.dlUrl || "—"));
  L.push("ملفات على الجهاز: " + (o.filesOnDisk != null ? o.filesOnDisk : "—") + " · في الواجهة: " + Object.keys(S.files).length);
  L.push("الطلب: كود " + (o.dlCode || 0) + " · خطوة " + (o.dlStep || "—") + " · اتكتب " + (o.dlBytes || 0) + " من " + (o.dlTotal || 0) + " · فاضي " + (o.dlFree || 0) + " ميجا");
  if (o.dlError) L.push("خطأ التنزيل: " + o.dlError);
  L.push("آخر ملف بيتشغّل: " + (o.src || "—"));
  L.push("آخر خطأ: " + (o.lastError || "—"));
  L.push("حالة المشغل: " + (o.state || "—"));
  if (o.what) L.push("كود MediaPlayer: " + o.what + "/" + o.extra);
  if (DIAG.length) {
    L.push("— نتيجة الاختبار —");
    DIAG.forEach(d => L.push((d.ok ? "✓ " : "✗ ") + d.step + ": " + d.msg));
  }
  box.textContent = L.join("\n");
}

/* ---------- native events ---------- */
window.__native = function (o) {
  if (!catalogReady) return;
  if (o.type === "catalog" || o.type === "reload") {
    loadCatalog(); updateSync(); refreshFiles(); renderAll();
  } else if (o.type === "sync") {
    updateSync(); renderDlStat();
  } else if (o.type === "state") {
    if (o.buffering && !o.prepared) {
      BUFFERING = true;
      const ms = $("#miniSub");
      if (ms) ms.textContent = o.streaming ? "بنجهّز الصوت من النت…" : "بنجهّز…";
      return;
    }
    if (o.n) {
      BUFFERING = false;
      const changed = S.cur !== o.n;
      S.cur = o.n;
      S.playing = !!o.playing;
      S.pos = (o.pos || 0) / 1000;
      S.dur = (o.dur || 0) / 1000;
      if (o.speed) S.speed = o.speed;
      if (changed || (S.pos >= 3 && !heard.has(o.n))) {
        if (S.pos >= 3) heard.add(o.n);
        renderAll();
      } else { renderNow(); renderMini(); renderSheet(); }
    }
    if (o.error) { toast(o.error); showErr(o.error); }
    else if (o.playing && o.prepared) hideErr();
  } else if (o.type === "dl") {
    if (o.error || o.done) {
      DLING.delete(o.n); delete S.pct[o.n];
      if (o.done) refreshFiles();
      else renderLists();
      renderDlStat();
    } else if (o.pct >= 0) {
      S.pct[o.n] = o.pct;
      if (!DLING.has(o.n)) { DLING.add(o.n); renderLists(); }
      document.querySelectorAll('[data-pct="' + o.n + '"]')
        .forEach(b => { b.innerHTML = '<span class="pct">' + o.pct + '%</span>'; });
      renderDlStat();
    }
  } else if (o.type === "files") {
    refreshFiles();
  } else if (o.type === "diag") {
    DIAG.push({ step: o.step || "?", ok: !!o.ok, msg: o.msg || "" });
    if (o.ok === false) {
      if (BUFFERING) { /* لسه بيجهّز — مش خطأ */ }
      else showErr(o.step === "service" ? "الصوت بيتأخر في الشبكة — جرّب تاني" : "مشكلة في تشغيل الصوت");
    }
    if (o.step === "play" && o.ok) hideErr();
    renderDiag();
  }
};

window.__onBack = function () {
  if ($("#player").classList.contains("on")) { closePlayer(); return "handled"; }
  if ($("#scrim").classList.contains("on")) { closeSheets(); return "handled"; }
  return backStep() ? "handled" : "exit";
};

/* ---------- events ---------- */
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act],[data-play],[data-dl],[data-del],[data-fav],[data-tab],[data-f],[data-sp]");
  if (!el) return;

  if (el.dataset.tab) { go(el.dataset.tab); return; }
  if (el.dataset.play) { playEpisode(Number(el.dataset.play)); return; }
  if (el.dataset.dl) { download(Number(el.dataset.dl)); return; }
  if (el.dataset.del) { delDownload(Number(el.dataset.del)); return; }
  if (el.dataset.fav) { toggleFav(Number(el.dataset.fav)); return; }
  if (el.dataset.f) {
    S.filter = el.dataset.f;
    closeSheets(); renderLists();
    toast("بنعرض: " + (S.filter === "all" ? "كل الحلقات" : S.filter === "fav" ? "المفضلة" : S.filter === "dl" ? "المنزّلة" : "الجديدة"), 1500);
    return;
  }
  if (el.dataset.sp) { setSpeed(Number(el.dataset.sp)); return; }

  const a = el.dataset.act;
  if (a === "toggle") togglePlay();
  else if (a === "prev") step(-1);
  else if (a === "next") step(1);
  else if (a === "openPlayer") openPlayer();
  else if (a === "closePlayer") closePlayer();
  else if (a === "filter") openSheet("filterSheet");
  else if (a === "notif") { updateSync(); openSheet("notifSheet"); }
  else if (a === "syncNow") {
    if ((!Native || !Native.syncNow)) return;
    Native.syncNow();
    if (!isNet()) toast("هنحدّث أول ما النت يرجع");
    else { sync.status = "checking"; toast("بنراجع الحلقات…"); }
    renderDlStat();
  }
  else if (a === "notifyNew") {
    if (Native && Native.setNewNotifications) Native.setNewNotifications(!(sync.notify && sync.permitted !== false));
    updateSync();
  }
  else if (a === "theme") toggleTheme();
  else if (a === "about") { go("about"); }
  else if (a === "back") { if (!backStep()) paint("home"); }
  else if (a === "closeSheet") closeSheets();
  else if (a === "cycleSpeed") cycleSpeed();
  else if (a === "favSheet") toggleFav(S.cur || EPISODES.length);
  else if (a === "downloadSheet") download(S.cur || EPISODES.length);
  else if (a === "share" || a === "shareSheet") shareSeries();
  else if (a === "dlAll") downloadAll();
  else if (a === "clearSaved") clearSaved();
  else if (a === "toggleAuto") toggleAutoCache();
  else if (a === "codeOk") adminCodeOk();
  else if (a === "adminRefresh") adminRefresh();
  else if (a === "adminDownloadAll") adminDownloadAll();
  else if (a === "adminClearCache") adminClearCache();
  else if (a === "adminSaveCode") adminSaveCode();
  else if (a === "adminLogout") adminLogout();
  else if (a === "diag") { openSheet("diagSheet"); renderDiag(); }
  else if (a === "diagRefresh") renderDiag();
  else if (a === "diagTest") {
    if (!Native || !Native.testPlay) { toast("الاختبار ده جوه التطبيق بس"); return; }
    DIAG.length = 0;
    $("#diagBody").textContent = "بجرّب…";
    try { Native.testPlay(1, urlFor(1)); } catch (e) { showErr("الاختبار ما اشتغلش"); }
  }
});

$("#scrim").addEventListener("click", closeSheets);

["q", "q2"].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener("input", () => {
    S.q = el.value;
    const other = id === "q" ? "q2" : "q";
    const o = document.getElementById(other);
    if (o) o.value = el.value;
    renderLists();
  });
});

$("#seek").addEventListener("input", e => seekTo(Number(e.target.value)));

/* ---------- boot ---------- */
function boot() {
  const heroMid = $(".hero-mid");
  if (heroMid) {
    heroMid.addEventListener("click", adminTap);
    heroMid.addEventListener("pointerdown", adminPressStart);
    heroMid.addEventListener("pointermove", adminPressMove);
    heroMid.addEventListener("pointerup", adminPressEnd);
    heroMid.addEventListener("pointercancel", adminPressEnd);
    heroMid.addEventListener("pointerleave", adminPressEnd);
  }
  checkAdminHash();
  window.addEventListener("hashchange", checkAdminHash);
  const codeInp = $("#codeInput");
  if (codeInp) codeInp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); adminCodeOk(); } });
  loadFavs();
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
  applyTheme(saved, true);
  try {
    if (window.matchMedia) matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      let s2 = null; try { s2 = localStorage.getItem(THEME_KEY); } catch (e) {}
      if (!s2) applyTheme(null);
    });
  } catch (e) {}
  try { loadCatalog(); updateSync(); } catch (e) {}
  catalogReady = true;
  go(S.screen);
  $("#aboutBody").textContent = ABOUT_LONG;
  renderAll();
  /* المتاح = الحلقة اللي ليها ملف في المانيفست. التنزيل أوتوماتيك من النت. */
  renderAll();
  if (Native) {
    refreshFiles();
    try {
      const st = JSON.parse(Native.getState() || "{}");
      if (st.n) {
        S.cur = st.n;
        S.playing = !!st.playing;
        S.pos = (st.pos || 0) / 1000;
        S.dur = (st.dur || 0) / 1000 || (ep(st.n) ? ep(st.n).d : 0);
        if (S.pos > S.dur - 1) S.pos = 0;   /* كان خلصها — نبدأ من الأول */
      }
    } catch (e) {}
    renderAll();
  }

  /* preview hooks for screenshots: ?screen=downloads&sheet=player&state=playing */
  const p = new URLSearchParams(location.search);
  if (p.get("anim") === "0") document.documentElement.classList.add("noanim");
  if (p.get("theme")) applyTheme(p.get("theme"), true);
  if (p.get("pct")) p.get("pct").split(",").forEach(n => { DLING.add(Number(n)); S.pct[Number(n)] = Number(p.get("pctv") || 40); renderAll(); });
  if (p.get("fav")) p.get("fav").split(",").forEach(n => S.favs.add(Number(n)));
  if (p.get("dl")) p.get("dl").split(",").forEach(n => S.files[Number(n)] = 4.4 * 1048576);
  if (p.get("screen")) go(p.get("screen"));
  if (p.get("state") === "playing") {
    S.cur = Number(p.get("ep") || 4); S.pos = Number(p.get("pos") || 767); S.dur = ep(S.cur).d; S.playing = true;
    renderAll();
  }
  if (p.get("sheet") === "player") openPlayer();
  if (p.get("sheet") === "filter") openSheet("filterSheet");
  if (p.get("sheet") === "notif") openSheet("notifSheet");
  if (p.get("scroll")) { const sv = $("#v-" + S.screen); if (sv) setTimeout(() => { sv.scrollTop = Number(p.get("scroll")); }, 20); }
  renderAll();
}

window.addEventListener("online", () => { refreshFiles(); renderAll(); });
window.addEventListener("offline", renderAll);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && catalogReady) { loadCatalog(); updateSync(); refreshFiles(); renderAll(); }
});
document.addEventListener("DOMContentLoaded", boot);

/* ---------- عدّاد الاستخدام والتحميل ---------- */
if (window.Stats) {
  Stats.setup({ app: "seerah", ns: "haythem-seerah", repo: "seerah-app", match: "\\.apk$" });
  Stats.boot();
}
