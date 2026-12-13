// Carnet : outils communs, navigation, fenêtres, compte.
window.C = (() => {
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toast = (m) => { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove("on"), 2600); };
async function api(path, opts = {}) {
  const r = await fetch("/api" + path, { method: opts.method || "GET", headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: "same-origin", cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && !path.startsWith("/auth") && path !== "/me") { location.reload(); throw new Error("Session expirée"); }
  if (!r.ok) { const e = new Error(d.error || "Le serveur ne répond pas. Réessaie."); e.status = r.status; throw e; }
  return d;
}
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };

/* ---- icônes ---- */
const P = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  agenda: '<rect x="3" y="4.5" width="18" height="17" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"/>',
  projects: '<path d="M3 7.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  messages: '<path d="M21 12a8 8 0 0 1-11.8 7L3 21l2-6A8 8 0 1 1 21 12z"/>',
  memories: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  habits: '<path d="M12 21s-7-4.5-7-11a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 6.5-7 11-7 11z"/>',
  vault: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 10h18M7 15h4"/>',
  friends: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.6c2.6.1 4.6 1.9 5.3 4.9"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>', share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
  camera: '<path d="M4 8a2 2 0 0 1 2-2h1.5l1.5-2h6l1.5 2H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>', bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', sync: '<path d="M20 11a8 8 0 0 0-14-4.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.5l2-2.5M20 20v-5h-5"/>',
  logo: '<rect x="4" y="2.5" width="16" height="19" rx="3"/><path d="M8 2.5v19M11.5 8h5M11.5 12h5"/>',
};
const icon = (k, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k] || ""}</svg>`;

/* ---- dates ---- */
const pad = (n) => String(n).padStart(2, "0");
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dstr(new Date());
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return dstr(d); };
const monday = (s) => { const d = parse(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return dstr(d); };
const fmtDay = (s, o = { weekday: "long", day: "numeric", month: "long" }) => parse(s).toLocaleDateString("fr-FR", o);
const fmtShort = (s) => parse(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const rel = (s) => { const t = today(); if (s === t) return "aujourd’hui"; if (s === add(t, 1)) return "demain"; if (s === add(t, -1)) return "hier"; const n = Math.round((parse(s) - parse(t)) / 864e5); if (n > 0 && n < 7) return fmtDay(s, { weekday: "long" }); return fmtShort(s); };
const daysUntil = (s) => Math.round((parse(s) - parse(today())) / 864e5);
const money = (c) => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const evDay = (ev) => (ev.allDay ? ev.start.slice(0, 10) : dstr(new Date(ev.start)));

/* ---- personnes ---- */
const initials = (u) => ((u?.first || "?")[0] + (u?.last || "")[0]).toUpperCase();
const av = (u, size = 30) => `<span class="av" title="${esc(u?.name || "")}" style="background:${esc(u?.color || "#999")};width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px">${esc(initials(u))}</span>`;

/* ---- fenêtres ---- */
let modalStack = [];
function modal(html, { wide = false, onClose } = {}) {
  const m = document.createElement("div");
  m.className = "modal";
  m.innerHTML = `<div class="sheet ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(m);
  const close = () => { m.remove(); modalStack = modalStack.filter((x) => x !== m); onClose && onClose(); };
  m.close = close;
  m.addEventListener("mousedown", (e) => { if (e.target === m) close(); });
  m.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
  modalStack.push(m);
  setTimeout(() => { const f = m.querySelector("[autofocus],input.f,textarea.f"); if (f && innerWidth > 700) f.focus(); }, 30);
  return m;
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && modalStack.length) modalStack[modalStack.length - 1].close(); });
const mh = (title) => `<div class="mh"><h2>${esc(title)}</h2><button class="ib" data-close aria-label="Fermer">${icon("close")}</button></div>`;
function confirmBtn(btn, label = "Confirmer ?") {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = 1; const old = btn.innerHTML; btn.textContent = label;
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.innerHTML = old; } }, 3000);
  return false;
}
function lightbox(src, caption) {
  const m = document.createElement("div"); m.className = "lightbox";
  m.innerHTML = `<div><img src="${esc(src)}" alt="${esc(caption || "")}">${caption ? `<p>${esc(caption)}</p>` : ""}</div>`;
  m.onclick = () => m.remove(); document.body.appendChild(m);
}

/* ---- photos et fichiers ---- */
function pickFiles({ accept = "image/*", multiple = false } = {}) {
  return new Promise((ok) => { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = multiple; i.onchange = () => ok([...i.files]); i.click(); });
}
async function fileToPayload(file) {
  if (/^image\//.test(file.type) && !/gif/.test(file.type)) {
    const img = await new Promise((ok, ko) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error("Image illisible")); im.src = u; });
    const max = 1600, sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement("canvas"); cv.width = Math.round(img.naturalWidth * sc); cv.height = Math.round(img.naturalHeight * sc);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    const data = cv.toDataURL("image/jpeg", 0.82).split(",")[1];
    return { mime: "image/jpeg", name: file.name.replace(/\.[^.]+$/, "") + ".jpg", data };
  }
  if (file.size > 3 * 1024 * 1024) throw new Error("Fichier trop lourd (3 Mo maximum).");
  const data = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = ko; r.readAsDataURL(file); });
  return { mime: file.type || "application/octet-stream", name: file.name, data };
}
const fileUrl = (id) => `/api/files/${id}`;

/* ---- état ---- */
const S = { me: null, counts: {}, friends: null, calendars: null };
async function loadFriends(force) { if (!S.friends || force) S.friends = await api("/friends"); return S.friends; }
async function loadCalendars(force) { if (!S.calendars || force) S.calendars = (await api("/calendars")).calendars; return S.calendars; }

/* ---- navigation ---- */
const VIEWS = {};
const NAV = [["", "today", "Aujourd’hui"], ["agenda", "agenda", "Agenda"], ["taches", "tasks", "Tâches"], ["projets", "projects", "Projets"], ["messages", "messages", "Messages"],
  ["souvenirs", "memories", "Souvenirs"], ["habitudes", "habits", "Habitudes"], ["coffre", "vault", "Papiers & abonnements"], ["amis", "friends", "Amis"], ["reglages", "settings", "Réglages"]];
function shell() {
  const u = S.me;
  $("#root").innerHTML = `<div class="shell">
    <nav class="side" aria-label="Navigation">
      <a class="brand" href="#">${icon("logo")}Carnet</a>
      ${NAV.map(([h, ic, label], i) => `${i === 5 || i === 8 ? '<div class="sep"></div>' : ""}<a class="nav" href="#${h}" data-nav="${h}">${icon(ic)}<span>${label}</span>${h === "messages" ? '<span class="badge" data-badge="unread" hidden></span>' : h === "amis" ? '<span class="badge" data-badge="requests" hidden></span>' : ""}</a>`).join("")}
      <a class="me" href="#reglages">${av(u, 34)}<span><b>${esc(u.first)}</b><br><span class="xs mu">${esc(u.email)}</span></span></a>
    </nav>
    <main id="main" tabindex="-1"></main>
    <nav class="tabbar" aria-label="Navigation">
      ${NAV.slice(0, 4).map(([h, ic, label]) => `<a href="#${h}" data-nav="${h}">${icon(ic)}<span>${label === "Aujourd’hui" ? "Jour" : label}</span></a>`).join("")}
      <button id="moreBtn">${icon("more")}<span>Plus</span><span class="badge" data-badge="all" hidden></span></button>
    </nav></div>`;
  $("#moreBtn").onclick = () => {
    const m = modal(`${mh("Plus")}<div class="stack">${NAV.slice(4).map(([h, ic, label]) => `<a class="nav" href="#${h}" data-close>${icon(ic)}<span>${label}</span>${h === "messages" ? '<span class="badge" data-badge="unread" hidden></span>' : h === "amis" ? '<span class="badge" data-badge="requests" hidden></span>' : ""}</a>`).join("")}</div>`);
    paintBadges(m);
  };
}
function paintBadges(scope = document) {
  const c = S.counts;
  $$("[data-badge]", scope).forEach((b) => { const k = b.dataset.badge; const n = k === "all" ? (c.unread || 0) + (c.requests || 0) : c[k] || 0; b.hidden = !n; b.textContent = n > 99 ? "99+" : n; });
}
async function refreshCounts() {
  try { const d = await api("/me"); if (!d.user) return location.reload(); S.me = d.user; S.vapid = d.vapid; S.emailReady = d.emailReady; S.counts = { unread: d.unread, requests: d.requests, activity: d.activity }; paintBadges(); } catch {}
}
let current = null;
async function route() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  const [name, ...args] = h.split("/");
  const key = name || "";
  const v = VIEWS[key] || VIEWS[""];
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === (VIEWS[key] ? key : "")));
  if (current?.leave) current.leave();
  [...modalStack].forEach((m) => m.close());
  current = v;
  const main = $("#main");
  main.innerHTML = `<p class="mu">Chargement…</p>`;
  try { await v.render(main, args); } catch (e) { main.innerHTML = `<div class="empty">${esc(e.message || "Erreur")}</div>`; }
  if (innerWidth < 860) scrollTo(0, 0);
}
addEventListener("hashchange", route);

/* ---- connexion ---- */
function authView(mode = "login") {
  const su = mode === "signup";
  $("#root").innerHTML = `<div class="auth"><div class="card">
    <h1>${icon("logo")}Carnet</h1>
    <p class="mu">Ton agenda, tes listes, tes projets et tes souvenirs, à partager avec tes amis.</p>
    <div class="seg" style="margin:14px 0 16px;display:flex"><button style="flex:1" data-m="login" aria-pressed="${!su}">Se connecter</button><button style="flex:1" data-m="signup" aria-pressed="${su}">Créer un compte</button></div>
    <form id="af" class="stack">
      ${su ? `<div class="grid2"><label class="fl">Prénom<input class="f" name="first" autocomplete="given-name" required maxlength="40"></label><label class="fl">Nom<input class="f" name="last" autocomplete="family-name" required maxlength="40"></label></div>` : ""}
      <label class="fl">Adresse e-mail<input class="f" name="email" type="email" autocomplete="email" required></label>
      <label class="fl">Mot de passe${su ? " (8 caractères minimum)" : ""}<input class="f" name="password" type="password" autocomplete="${su ? "new-password" : "current-password"}" required minlength="${su ? 8 : 1}"></label>
      <p id="aerr" class="sm" style="color:var(--bad);margin:0;min-height:20px" role="alert"></p>
      <button class="btn" style="height:46px">${su ? "Créer mon compte" : "Se connecter"}</button>
    </form></div></div>`;
  $$("[data-m]").forEach((b) => (b.onclick = () => authView(b.dataset.m)));
  $("#af").onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const b = e.target.querySelector("button"); b.disabled = true;
    try { await api(su ? "/auth/signup" : "/auth/login", { method: "POST", body: f }); location.hash = ""; location.reload(); }
    catch (x) { $("#aerr").textContent = x.message; b.disabled = false; }
  };
}

/* ---- notifications ---- */
const b64 = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
async function pushState() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) return "on";
  return Notification.permission === "denied" ? "denied" : "off";
}
async function enablePush() {
  if (!S.vapid) throw new Error("Les notifications ne sont pas encore configurées sur le serveur.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications refusées. Autorise-les dans les réglages du navigateur.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(S.vapid) });
  await api("/push/subscribe", { method: "POST", body: { subscription: sub.toJSON(), ua: navigator.userAgent.slice(0, 180) } });
}
async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) { await api("/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
}

/* ---- démarrage ---- */
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  let d;
  try { d = await api("/me"); } catch { $("#root").innerHTML = `<div class="auth"><div class="card"><h1>Carnet</h1><p class="mu">Le serveur ne répond pas. Vérifie ta connexion.</p><button class="btn" onclick="location.reload()">Réessayer</button></div></div>`; return; }
  if (!d.user) return authView(location.hash === "#inscription" ? "signup" : "login");
  S.me = d.user; S.vapid = d.vapid; S.emailReady = d.emailReady; S.counts = { unread: d.unread, requests: d.requests, activity: d.activity };
  shell(); paintBadges(); route();
  setInterval(refreshCounts, 30000);
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.url) location.hash = e.data.url.replace(/^\/?#?/, ""); });
}

return { $, $$, esc, api, safe, toast, icon, pad, dstr, today, parse, add, monday, fmtDay, fmtShort, fmtTime, rel, daysUntil, money, evDay, av, initials,
  modal, mh, confirmBtn, lightbox, pickFiles, fileToPayload, fileUrl, S, loadFriends, loadCalendars, VIEWS, route, refreshCounts, paintBadges,
  pushState, enablePush, disablePush, start };
})();
