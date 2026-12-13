// Agenda : mois, semaine, jour, liste ; agendas partagés et calendriers iCloud.
(() => {
const { $, $$, esc, api, safe, toast, icon, pad, dstr, today, parse, add, monday, fmtDay, fmtShort, fmtTime, evDay, av, modal, mh, confirmBtn, S, loadCalendars, VIEWS } = C;
const COLORS = ["#e8734a", "#4a90e2", "#3fb68b", "#9b6bd6", "#e5a93c", "#e0577a", "#3aa7b8", "#6b7280"];
let view = innerWidth < 700 ? "liste" : "semaine", ref = today();
const hidden = () => new Set(S.me.prefs.hiddenCals || []);

function range() {
  if (view === "mois") { const d = parse(ref); const first = dstr(new Date(d.getFullYear(), d.getMonth(), 1)); const s = monday(first); return [s, add(s, 42)]; }
  if (view === "semaine") { const s = monday(ref); return [s, add(s, 7)]; }
  if (view === "jour") return [ref, add(ref, 1)];
  return [ref, add(ref, 30)];
}
const toIso = (day) => parse(day).toISOString();
function title() {
  const d = parse(ref);
  if (view === "mois") return d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  if (view === "semaine") { const s = monday(ref), e = add(s, 6); return `${fmtShort(s)} – ${fmtShort(e)} ${parse(e).getFullYear()}`; }
  if (view === "jour") return fmtDay(ref, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return "À venir";
}
function step(n) {
  if (view === "mois") { const d = parse(ref); return dstr(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
  if (view === "semaine") return add(ref, 7 * n);
  if (view === "jour") return add(ref, n);
  return add(ref, 30 * n);
}
// Jours couverts par un événement (pour le mois et les journées entières).
function spanDays(ev) {
  const s = evDay(ev);
  let e = ev.allDay ? add(ev.end.slice(0, 10), -1) : dstr(new Date(new Date(ev.end).getTime() - 1));
  if (e < s) e = s;
  const out = []; for (let d = s; d <= e && out.length < 60; d = add(d, 1)) out.push(d);
  return out;
}

VIEWS.agenda = {
  async render(el, args) {
    if (args[0] && /^\d{4}-\d{2}-\d{2}$/.test(args[0])) ref = args[0];
    if (args[1]) view = args[1];
    el.innerHTML = `<div class="calbar">
      <button class="ib" id="pv" aria-label="Précédent">${icon("left")}</button><button class="ib" id="nx" aria-label="Suivant">${icon("right")}</button>
      <button class="btn gh sm" id="td">Aujourd’hui</button><h2 id="ct">${esc(title())}</h2>
      <div class="seg">${["jour", "semaine", "mois", "liste"].map((v) => `<button data-v="${v}" aria-pressed="${v === view}">${v[0].toUpperCase() + v.slice(1)}</button>`).join("")}</div>
      <button class="btn" id="ne">${icon("plus")}Événement</button></div>
      <div class="calwrap"><div id="cv"><p class="mu">Chargement…</p></div><aside class="calside" id="cs"></aside></div>`;
    $("#pv", el).onclick = () => { ref = step(-1); VIEWS.agenda.render(el, []); };
    $("#nx", el).onclick = () => { ref = step(1); VIEWS.agenda.render(el, []); };
    $("#td", el).onclick = () => { ref = today(); VIEWS.agenda.render(el, []); };
    $$("[data-v]", el).forEach((b) => (b.onclick = () => { view = b.dataset.v; VIEWS.agenda.render(el, []); }));
    $("#ne", el).onclick = () => editEvent(null, { day: view === "mois" ? (ref.slice(0, 7) === today().slice(0, 7) ? today() : ref) : ref }, () => VIEWS.agenda.render(el, []));
    const [cals, evs] = await Promise.all([loadCalendars(true), api(`/events?from=${encodeURIComponent(toIso(range()[0]))}&to=${encodeURIComponent(toIso(range()[1]))}`)]);
    const hid = hidden();
    const events = evs.events.filter((e) => !hid.has(e.cal));
    const reload = () => VIEWS.agenda.render(el, []);
    side($("#cs", el), cals, reload);
    const cv = $("#cv", el);
    if (view === "mois") month(cv, events, reload);
    else if (view === "liste") list(cv, events, reload);
    else week(cv, events, reload, view === "jour" ? 1 : 7);
  },
};

function month(cv, events, reload) {
  const [s] = range(), m = parse(ref).getMonth();
  const byDay = {};
  for (const ev of events) for (const d of spanDays(ev)) (byDay[d] = byDay[d] || []).push(ev);
  let h = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."].map((d) => `<div class="wd">${d}</div>`).join("");
  for (let i = 0; i < 42; i++) {
    const d = add(s, i), evs = (byDay[d] || []).sort((a, b) => (b.allDay - a.allDay) || (a.start < b.start ? -1 : 1));
    h += `<div class="cell ${parse(d).getMonth() !== m ? "out" : ""} ${d === today() ? "today" : ""}" data-day="${d}"><span class="n">${parse(d).getDate()}</span>
      ${evs.slice(0, 3).map((e) => `<div class="ev ${e.allDay ? "full" : ""}" style="--c:${esc(e.color)}" data-ev="${e.id}|${e.start}">${e.allDay ? "" : esc(fmtTime(e.start)) + " "}${esc(e.title)}</div>`).join("")}
      ${evs.length > 3 ? `<span class="more">+${evs.length - 3} autre${evs.length > 4 ? "s" : ""}</span>` : ""}</div>`;
  }
  cv.innerHTML = `<div class="month">${h}</div>`;
  cv.onclick = (e) => {
    const ev = e.target.closest("[data-ev]"); if (ev) return openEvent(events, ev.dataset.ev, reload);
    const c = e.target.closest("[data-day]"); if (!c) return;
    if (innerWidth < 700) { ref = c.dataset.day; view = "jour"; return VIEWS.agenda.render($("#main"), []); }
    editEvent(null, { day: c.dataset.day }, reload);
  };
}
function list(cv, events, reload) {
  const byDay = {};
  for (const ev of events) for (const d of spanDays(ev)) if (d >= ref) (byDay[d] = byDay[d] || []).push(ev);
  const days = Object.keys(byDay).sort();
  cv.innerHTML = days.length ? `<div class="agenda-list">${days.map((d) => `<div class="d ${d === today() ? "today" : ""}"><div class="dl">${esc(parse(d).toLocaleDateString("fr-FR", { weekday: "short" }))}<b>${parse(d).getDate()}</b>${esc(parse(d).toLocaleDateString("fr-FR", { month: "short" }))}</div>
    <div>${byDay[d].sort((a, b) => (b.allDay - a.allDay) || (a.start < b.start ? -1 : 1)).map((e) => evLine(e)).join("")}</div></div>`).join("")}</div>`
    : `<div class="empty">Rien dans les 30 prochains jours. Ajoute un événement ou relie un calendrier (iCloud, Gmail, école…).</div>`;
  cv.onclick = (e) => { const ev = e.target.closest("[data-ev]"); if (ev) openEvent(events, ev.dataset.ev, reload); };
}
function evLine(e) {
  return `<div class="evline" style="--c:${esc(e.color)}" data-ev="${e.id}|${e.start}"><span class="bar"></span><span class="t">${e.allDay ? "Journée" : esc(fmtTime(e.start)) + " – " + esc(fmtTime(e.end))}</span>
    <span style="flex:1"><b>${esc(e.title)}</b>${e.location ? `<br><span class="sm mu">${esc(e.location)}</span>` : ""}</span><span class="xs mu">${esc(e.calName)}</span></div>`;
}
const HOUR = 48;
function week(cv, events, reload, n) {
  const s = n === 1 ? ref : monday(ref);
  const days = Array.from({ length: n }, (_, i) => add(s, i));
  const allDay = events.filter((e) => e.allDay || (new Date(e.end) - new Date(e.start)) >= 864e5);
  const timed = events.filter((e) => !allDay.includes(e));
  const head = `<div class="wh"></div>` + days.map((d) => `<div class="wh ${d === today() ? "today" : ""}" data-gd="${d}">${esc(parse(d).toLocaleDateString("fr-FR", { weekday: "short" }))}<b>${parse(d).getDate()}</b></div>`).join("");
  const ad = `<div class="alld"><div class="xs mu" style="padding:6px 4px;text-align:right">journée</div>${days.map((d) => `<div style="padding:3px;border-left:1px solid var(--ln);display:grid;gap:2px">${allDay.filter((e) => spanDays(e).includes(d)).map((e) => `<div class="ev full" style="--c:${esc(e.color)}" data-ev="${e.id}|${e.start}">${esc(e.title)}</div>`).join("")}</div>`).join("")}</div>`;
  const cols = days.map((d) => {
    const evs = timed.filter((e) => dstr(new Date(e.start)) === d).sort((a, b) => (a.start < b.start ? -1 : 1));
    // Placement côte à côte des événements qui se chevauchent.
    const lanes = []; const place = [];
    for (const e of evs) { const st = new Date(e.start), en = new Date(e.end); let li = lanes.findIndex((end) => end <= st); if (li < 0) { li = lanes.length; lanes.push(en); } else lanes[li] = en; place.push([e, li]); }
    const nl = Math.max(1, lanes.length);
    return `<div class="col" data-col="${d}">${place.map(([e, li]) => { const st = new Date(e.start), en = new Date(e.end); const top = (st.getHours() + st.getMinutes() / 60) * HOUR; const h = Math.max(22, ((en - st) / 3600e3) * HOUR - 2);
      return `<div class="ev" style="--c:${esc(e.color)};top:${top}px;height:${h}px;left:calc(${(li / nl) * 100}% + 2px);width:calc(${100 / nl}% - 4px)" data-ev="${e.id}|${e.start}"><b>${esc(e.title)}</b><small>${esc(fmtTime(e.start))}${e.location ? " · " + esc(e.location) : ""}</small></div>`; }).join("")}
      ${d === today() ? `<div class="now" style="top:${(new Date().getHours() + new Date().getMinutes() / 60) * HOUR}px"></div>` : ""}</div>`;
  }).join("");
  cv.innerHTML = `<div class="week ${n === 1 ? "d1" : ""}">${head}${ad}<div class="body" id="wb"><div class="hours">${Array.from({ length: 24 }, (_, h) => `<div>${h ? pad(h) + ":00" : ""}</div>`).join("")}</div>${cols}</div></div>`;
  const wb = $("#wb", cv); wb.scrollTop = 7.5 * HOUR;
  cv.onclick = (e) => {
    const ev = e.target.closest("[data-ev]"); if (ev) return openEvent(events, ev.dataset.ev, reload);
    const gd = e.target.closest("[data-gd]"); if (gd) { ref = gd.dataset.gd; view = "jour"; return VIEWS.agenda.render($("#main"), []); }
    const col = e.target.closest("[data-col]"); if (!col) return;
    const y = e.clientY - col.getBoundingClientRect().top; const mins = Math.max(0, Math.min(23 * 60 + 30, Math.round((y / HOUR) * 2) * 30));
    editEvent(null, { day: col.dataset.col, time: `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}` }, reload);
  };
}
function side(el, cals, reload) {
  const hid = hidden();
  const mine = cals.filter((c) => c.role === "owner"), shared = cals.filter((c) => c.role !== "owner");
  const byOwner = {}; for (const c of shared) (byOwner[c.owner?.id] = byOwner[c.owner?.id] || { u: c.owner, list: [] }).list.push(c);
  const item = (c) => `<div class="calitem" style="--c:${esc(c.color)}"><input type="checkbox" ${hid.has(c.id) ? "" : "checked"} data-vis="${c.id}" aria-label="Afficher ${esc(c.name)}">
    <span title="${esc(c.name)}">${esc(c.name)}${c.kind === "ics" ? ' <span class="xs mu">relié</span>' : ""}${c.members.length ? ` <span class="xs mu">· partagé</span>` : ""}${c.role === "busy" ? ` <span class="xs mu">· disponibilités</span>` : ""}</span>
    ${c.syncError ? `<span title="${esc(c.syncError)}" style="color:var(--bad)">⚠</span>` : ""}<button class="ib" style="width:30px;height:30px" data-cal="${c.id}" aria-label="Réglages de ${esc(c.name)}">${icon("more")}</button></div>`;
  el.innerHTML = `<div class="card"><h3>Mes agendas</h3>${mine.map(item).join("")}
    ${Object.values(byOwner).map((g) => `<h3 style="margin-top:14px">${av(g.u, 22)} Agenda de ${esc(g.u?.first || "")}</h3>${g.list.map(item).join("")}`).join("")}
    <div class="stack" style="margin-top:12px;gap:8px"><button class="btn sm" id="sa">${icon("share")}Partager mon agenda</button><button class="btn gh sm" id="ac">${icon("plus")}Nouvel agenda</button><button class="btn gh sm" id="ai">${icon("link")}Relier un calendrier</button></div></div>`;
  el.onchange = safe(async (e) => {
    const v = e.target.closest("[data-vis]"); if (!v) return;
    const h = hidden(); v.checked ? h.delete(Number(v.dataset.vis)) : h.add(Number(v.dataset.vis));
    S.me.prefs.hiddenCals = [...h]; await api("/me", { method: "PATCH", body: { prefs: { hiddenCals: [...h] } } }); reload();
  });
  el.onclick = (e) => { const b = e.target.closest("[data-cal]"); if (b) calSettings(cals.find((c) => c.id == b.dataset.cal), reload); };
  $("#ac", el).onclick = () => newCalendar(false, reload);
  $("#sa", el).onclick = () => shareAll(mine, reload);
  $("#ai", el).onclick = () => newCalendar(true, reload);
}
async function shareAll(mine, reload) {
  const fr = (await C.loadFriends(true)).friends;
  const level = (uid) => { const rs = mine.map((c) => c.members.find((m) => m.id === uid)?.role).filter(Boolean); return rs.length ? (rs.includes("busy") && !rs.includes("view") && !rs.includes("edit") ? "busy" : "view") : null; };
  const m = modal(`${mh("Partager mon agenda")}
    <p class="mu" style="margin:0 0 12px">Tes amis verront ton agenda dans le leur, et il se mettra à jour tout seul, y compris tes calendriers reliés (iCloud, Gmail, école…). Tu choisis ce qu’ils voient :</p>
    <ul class="sm" style="margin:0 0 14px;padding-left:18px"><li><b>Tout voir</b> : titres, lieux et notes de tes événements.</li><li><b>Disponibilités seulement</b> : des créneaux « Occupé », sans aucun détail.</li></ul>
    ${fr.length ? `<div class="stack">${fr.map((u) => { const lv = level(u.id); return `<div class="row" style="gap:10px">${av(u)}<span style="flex:1">${esc(u.name)}${lv ? `<br><span class="xs mu">${lv === "busy" ? "voit tes disponibilités" : "voit ton agenda"}</span>` : ""}</span>
      <select class="f" style="width:auto;height:34px" data-lv="${u.id}"><option value="view" ${lv === "view" ? "selected" : ""}>Tout voir</option><option value="busy" ${lv === "busy" ? "selected" : ""}>Disponibilités seulement</option></select>
      <button class="btn sm" data-go="${u.id}">${lv ? "Mettre à jour" : "Partager"}</button>${lv ? `<button class="lnk mu sm" data-stop="${u.id}">Arrêter</button>` : ""}</div>`; }).join("")}</div>`
      : `<div class="empty">Ajoute d’abord des amis dans <a href="#amis" data-close>Amis</a>.</div>`}
    <p class="xs mu" style="margin:14px 0 0">Ça partage tous tes agendas actuels. Pour un réglage agenda par agenda, utilise les « ⋯ » à côté de chacun.</p>
    <div class="mf"><button class="btn gh" data-close>Fermer</button></div>`, { onClose: reload });
  m.onclick = safe(async (e) => {
    const g = e.target.closest("[data-go]"), s = e.target.closest("[data-stop]");
    if (g) { const role = $(`[data-lv="${g.dataset.go}"]`, m).value; await api("/calendars/share-all", { method: "POST", body: { userId: Number(g.dataset.go), role } }); toast(role === "busy" ? "Disponibilités partagées" : "Agenda partagé"); m.close(); }
    if (s) { if (!confirmBtn(s, "Sûr ?")) return; await api("/calendars/unshare-all", { method: "POST", body: { userId: Number(s.dataset.stop) } }); toast("Partage arrêté"); m.close(); }
  });
}
function colorPicker(name, cur) {
  return `<div class="row">${COLORS.map((c) => `<label style="cursor:pointer"><input type="radio" name="${name}" value="${c}" ${cur === c ? "checked" : ""} hidden><span class="dot" style="width:26px;height:26px;background:${c};outline:${cur === c ? "2px solid var(--ink)" : "0"};outline-offset:2px"></span></label>`).join("")}</div>`;
}
function bindColors(m, name) { $$(`input[name=${name}]`, m).forEach((r) => (r.onchange = () => $$(`input[name=${name}]+span`, m).forEach((s) => (s.style.outline = s.previousElementSibling.checked ? "2px solid var(--ink)" : "0")))); }
// Sources de calendriers qu'on peut relier par un lien d'abonnement (.ics / iCal) : chacune avec son aide.
const SOURCES = [
  { id: "icloud", label: "iCloud (Apple)", name: "iCloud", ph: "webcal://p…-caldav.icloud.com/published/2/…", help: `
    <li><b>Sur iPhone</b> : app Calendrier → <b>Calendriers</b> (en bas) → <b>ⓘ</b> à côté du calendrier → active <b>Calendrier public</b> → <b>Partager le lien</b> → <b>Copier</b>.</li>
    <li><b>Sur Mac</b> : app Calendrier → clic droit sur le calendrier → <b>Partager le calendrier…</b> → coche <b>Calendrier public</b> → copie l’adresse <code>webcal://…</code>.</li>
    <li><b>Sur icloud.com</b> : Calendrier → icône de partage à côté du calendrier → <b>Calendrier public</b> → copier le lien.</li>` },
  { id: "google", label: "Gmail (Google Agenda)", name: "Gmail", ph: "https://calendar.google.com/calendar/ical/…/basic.ics", help: `
    <li>Sur ordinateur, ouvre <b>calendar.google.com</b>.</li>
    <li>À gauche, passe la souris sur le calendrier → <b>⋮</b> → <b>Paramètres et partage</b>.</li>
    <li>Tout en bas : <b>Adresse secrète au format iCal</b> → copie le lien (il finit par <code>basic.ics</code>).</li>` },
  { id: "outlook", label: "Outlook / Hotmail / adresse pro", name: "Outlook", ph: "https://outlook.live.com/owa/calendar/…/calendar.ics", help: `
    <li>Ouvre <b>outlook.live.com</b> (ou <b>outlook.office.com</b> pour une adresse d’école ou de travail).</li>
    <li><b>Paramètres</b> (roue dentée) → <b>Calendrier</b> → <b>Calendriers partagés</b>.</li>
    <li><b>Publier un calendrier</b> : choisis le calendrier et <b>Peut afficher tous les détails</b> → <b>Publier</b> → copie le lien <b>ICS</b>.</li>` },
  { id: "catho", label: "Catho de Lille (Hyperplanning)", name: "Catho de Lille", ph: "https://…/hp/Telechargements/ical/Edt_….ics?…", help: `
    <li>Connecte-toi à <b>Hyperplanning</b> et ouvre ton emploi du temps.</li>
    <li>Cherche le bouton <b>Exporter</b>, <b>S’abonner</b> ou l’icône <b>iCal</b> (au-dessus ou à côté de la grille).</li>
    <li>Choisis l’abonnement (pas le téléchargement d’un fichier) et copie le <b>lien</b>.</li>` },
  { id: "edhec", label: "EDHEC", name: "EDHEC", ph: "https://…", help: `
    <li>Ouvre ton emploi du temps EDHEC (pour EDHEC Online : <b>Online Campus → Schedule &amp; Grades</b>, puis <b>My Schedule</b>).</li>
    <li>Cherche <b>Synchroniser</b>, <b>Export</b>, <b>Subscribe</b> ou <b>iCal</b> : c’est le lien qui sert à l’ajouter à Outlook ou Google.</li>
    <li>Copie ce <b>lien</b> (pas un fichier téléchargé).</li>` },
  { id: "autre", label: "Autre lien", name: "", ph: "https://… ou webcal://…", help: `
    <li>Tout service qui propose un <b>lien d’abonnement iCal / ICS</b> marche : école, club, appli de sport, Airbnb…</li>
    <li>Copie le lien qui commence par <code>https://</code> ou <code>webcal://</code>.</li>` },
];
function sourceHelp(src) {
  return `<div class="card" style="padding:12px 14px;box-shadow:none"><b class="sm">Où trouver le lien ?</b>
  <ol class="sm" style="margin:8px 0 0;padding-left:20px;line-height:1.7">${src.help}</ol>
  <p class="xs mu" style="margin:8px 0 0">Il faut un <b>lien</b>, pas un fichier <code>.ics</code> téléchargé (un fichier ne se mettrait jamais à jour). Garde-le pour toi : il donne accès au calendrier. Carnet le relit tout seul (toutes les 15 minutes environ quand tu ouvres l’agenda, et chaque heure sinon).</p></div>`;
}
function newCalendar(ics, reload) {
  let src = SOURCES[0];
  const m = modal(`${mh(ics ? "Relier un calendrier" : "Nouvel agenda")}<form class="stack" id="cf">
    ${ics ? `<div class="fl">D’où vient ce calendrier ?<div class="row" id="srcs" style="flex-wrap:wrap;gap:6px">${SOURCES.map((s, i) => `<button type="button" class="btn ${i ? "gh" : ""} sm" data-src="${s.id}">${esc(s.label)}</button>`).join("")}</div></div>` : ""}
    <label class="fl">Nom<input class="f" name="name" required maxlength="60" value="${ics ? esc(src.name) : ""}" placeholder="${ics ? "Mon calendrier" : "Coloc, Sport, Famille…"}" autofocus></label>
    ${ics ? `<label class="fl">Lien du calendrier<input class="f" name="icsUrl" required placeholder="${esc(src.ph)}"></label><div id="hlp">${sourceHelp(src)}</div>` : `<p class="mu sm" style="margin:0">Tu pourras ensuite le partager avec des amis (agenda de colocation, de couple, d’asso…).</p>`}
    <div class="fl">Couleur${colorPicker("color", ics ? COLORS[1] : COLORS[2])}</div>
    <div class="mf"><button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${ics ? "Relier" : "Créer"}</button></div></form>`);
  bindColors(m, "color");
  if (ics) $$("[data-src]", m).forEach((b, i) => (b.onclick = () => {
    const f = $("#cf", m), prev = src; src = SOURCES[i];
    $$("[data-src]", m).forEach((x) => x.classList.toggle("gh", x !== b));
    if (!f.name.value || f.name.value === prev.name) f.name.value = src.name;
    f.icsUrl.placeholder = src.ph; $("#hlp", m).innerHTML = sourceHelp(src);
    const radios = $$("input[name=color]", m); const r = radios[(i + 1) % radios.length]; if (r) { r.checked = true; r.onchange(); }
  }));
  $("#cf", m).onsubmit = safe(async (e) => {
    e.preventDefault(); const f = e.target; const b = $("button:last-child", f); b.disabled = true; b.textContent = ics ? "Lecture du calendrier…" : "Création…";
    try { const r = await api("/calendars", { method: "POST", body: { name: f.name.value, color: f.color.value, icsUrl: ics ? f.icsUrl.value : undefined } }); m.close(); toast(r.warning || (ics ? "Calendrier relié ✓" : "Agenda créé")); reload(); }
    finally { b.disabled = false; b.textContent = ics ? "Relier" : "Créer"; }
  });
}
function calSettings(c, reload) {
  const owner = c.role === "owner";
  const m = modal(`${mh(c.name)}<div class="stack">
    ${owner ? `<form class="stack" id="cf"><label class="fl">Nom<input class="f" name="name" maxlength="60" value="${esc(c.name)}"></label>
      ${c.kind === "ics" ? `<label class="fl">Lien du calendrier<input class="f" name="icsUrl" value="${esc(c.icsUrl || "")}"></label>` : ""}
      <div class="fl">Couleur${colorPicker("color", c.color)}</div><button class="btn" style="justify-self:start">Enregistrer</button></form>` : `<p class="mu" style="margin:0">Agenda de ${esc(c.owner?.name || "")} · ${c.role === "view" ? "lecture seule" : "tu peux le modifier"}.</p>`}
    ${c.kind === "ics" ? `<div class="row"><span class="sm ${c.syncError ? "" : "mu"}" style="flex:1;${c.syncError ? "color:var(--bad)" : ""}">${c.syncError ? "⚠ " + esc(c.syncError) : c.lastSync ? "Synchronisé " + new Date(c.lastSync).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "Jamais synchronisé"}</span><button class="btn gh sm" id="sy">${icon("sync")}Synchroniser</button></div>
      <p class="xs mu" style="margin:0">Ce calendrier est relié par un lien : modifie ses événements là où il se trouve (iCloud, Gmail, école…), Carnet se met à jour tout seul.</p>` : ""}
    ${owner ? `<div><div class="row" style="margin-bottom:6px"><b style="flex:1">Partagé avec</b><button class="btn gh sm" id="sh">${icon("share")}Partager</button></div>
      ${c.members.length ? c.members.map((u) => `<div class="row" style="padding:4px 0">${av(u, 26)}<span style="flex:1">${esc(u.name)}</span><span class="chip">${{ view: "voit les détails", busy: "disponibilités", edit: "peut modifier" }[u.role] || ""}</span></div>`).join("") : `<p class="mu sm" style="margin:0">Personne pour l’instant.</p>`}</div>` : ""}
    <div class="mf"><button class="btn danger left" id="dl">${icon("trash")}${owner ? "Supprimer l’agenda" : "Ne plus suivre"}</button><button class="btn gh" data-close>Fermer</button></div></div>`);
  if (owner) {
    bindColors(m, "color");
    $("#cf", m).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target; await api(`/calendars/${c.id}`, { method: "PATCH", body: { name: f.name.value, color: f.color.value, icsUrl: f.icsUrl?.value } }); m.close(); toast("Enregistré"); reload(); });
    $("#sh", m).onclick = () => { m.close(); C.shareDialog({ title: `Partager « ${c.name} »`, members: c.members, roles: c.kind === "ics" ? [["view", "Voir les détails"], ["busy", "Disponibilités seulement"]] : true, add: (uid, role) => api(`/calendars/${c.id}/share`, { method: "POST", body: { userId: uid, role } }), remove: (uid) => api(`/calendars/${c.id}/share/${uid}`, { method: "DELETE" }), done: reload }); };
  }
  const sy = $("#sy", m); if (sy) sy.onclick = safe(async () => { sy.disabled = true; try { await api(`/calendars/${c.id}/sync`, { method: "POST" }); toast("Calendrier à jour"); m.close(); reload(); } finally { sy.disabled = false; } });
  const dl = $("#dl", m); dl.onclick = safe(async () => { if (!confirmBtn(dl)) return; await api(`/calendars/${c.id}`, { method: "DELETE" }); m.close(); reload(); });
}
function openEvent(events, key, reload) {
  const [id, start] = key.split("|"); const e = events.find((x) => x.id == id && x.start === start);
  if (!e) return;
  if (e.editable) return editEvent(e, {}, reload);
  const m = modal(`${mh(e.title)}<div class="stack">
    <div class="row"><span class="dot" style="background:${esc(e.color)}"></span><span>${esc(e.calName)}</span></div>
    <p style="margin:0;text-transform:capitalize">${esc(fmtDay(evDay(e)))}${e.allDay ? "" : ` · ${esc(fmtTime(e.start))} – ${esc(fmtTime(e.end))}`}</p>
    ${e.location ? `<p style="margin:0">📍 ${esc(e.location)}</p>` : ""}${e.notes ? `<p class="mu" style="margin:0;white-space:pre-wrap">${esc(e.notes)}</p>` : ""}
    <p class="xs mu" style="margin:0">${e.busy ? "Ton ami partage seulement ses disponibilités : tu vois qu’il est pris, sans les détails." : e.role === "owner" && e.ics ? "Événement d’un calendrier relié : modifie-le là où il se trouve (iCloud, Gmail, école…), Carnet se mettra à jour." : e.role !== "owner" ? "Agenda partagé par un ami, en lecture seule." : "Agenda en lecture seule."}</p>
    <div class="mf"><button class="btn gh" data-close>Fermer</button></div></div>`);
}
async function editEvent(e, { day, time } = {}, reload) {
  const cals = (await loadCalendars()).filter((c) => c.kind !== "ics" && (c.role === "owner" || c.role === "edit"));
  const isNew = !e;
  const toLocal = (iso) => { const d = new Date(iso); return [dstr(d), `${pad(d.getHours())}:${pad(d.getMinutes())}`]; };
  let sd = day || today(), st = time || "09:00", ed = sd, et;
  if (e) {
    // Pour une répétition, on modifie la série entière (à partir de sa première date).
    const base = e.freq ? e.seriesStart : e.start, dur = new Date(e.end) - new Date(e.start);
    if (e.allDay) { sd = base.slice(0, 10); ed = add(dstr(new Date(new Date(base).getTime() + dur)).slice(0, 10), -1); if (ed < sd) ed = sd; }
    else { [sd, st] = toLocal(base); [ed, et] = toLocal(new Date(new Date(base).getTime() + dur).toISOString()); }
  }
  if (!et) { const [h, mi] = st.split(":").map(Number); const x = h * 60 + mi + 60; et = `${pad(Math.min(23, Math.floor(x / 60)))}:${pad(x >= 24 * 60 ? 59 : x % 60)}`; }
  const R = [["", "Pas de rappel"], ["0", "À l’heure"], ["10", "10 min avant"], ["30", "30 min avant"], ["60", "1 h avant"], ["1440", "La veille"]];
  const rem = e ? (e.remind === null ? "" : String(e.remind)) : String(S.me.prefs.remindMin ?? 30);
  const m = modal(`${mh(isNew ? "Nouvel événement" : "Modifier l’événement")}<form class="stack" id="ef">
    <label class="fl">Titre<input class="f" name="title" required maxlength="200" value="${esc(e?.title || "")}" autofocus></label>
    <div class="grid2"><label class="fl">Agenda<select class="f" name="cal">${cals.map((c) => `<option value="${c.id}" ${(e ? e.cal : cals[0]?.id) === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
      <label class="row" style="align-self:end;height:42px;gap:8px"><input type="checkbox" name="allDay" ${e?.allDay ? "checked" : ""}> Toute la journée</label></div>
    <div class="grid2"><label class="fl">Début<div class="row" style="flex-wrap:nowrap"><input class="f" type="date" name="sd" value="${sd}" required><input class="f" type="time" name="st" value="${st}" data-t style="width:120px"></div></label>
      <label class="fl">Fin<div class="row" style="flex-wrap:nowrap"><input class="f" type="date" name="ed" value="${ed}" required><input class="f" type="time" name="et" value="${et}" data-t style="width:120px"></div></label></div>
    <label class="fl">Lieu<input class="f" name="location" maxlength="200" value="${esc(e?.location || "")}"></label>
    <div class="grid2"><label class="fl">Répétition<select class="f" name="freq"><option value="">Aucune</option>${[["daily", "Tous les jours"], ["weekly", "Toutes les semaines"], ["monthly", "Tous les mois"], ["yearly", "Tous les ans"]].map(([v, l]) => `<option value="${v}" ${e?.freq === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="fl" id="un">Jusqu’au (facultatif)<input class="f" type="date" name="until" value="${esc(e?.until || "")}"></label></div>
    <label class="fl">Rappel<select class="f" name="remind">${R.map(([v, l]) => `<option value="${v}" ${rem === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <label class="fl">Notes<textarea class="f" name="notes" maxlength="4000">${esc(e?.notes || "")}</textarea></label>
    ${e?.freq ? `<p class="xs mu" style="margin:0">Cet événement se répète : les changements s’appliquent à toute la série.</p>` : ""}
    <div class="mf">${isNew ? "" : `<button type="button" class="btn danger left" id="dl">${icon("trash")}Supprimer</button>`}<button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${isNew ? "Ajouter" : "Enregistrer"}</button></div></form>`);
  const f = $("#ef", m);
  const sync = () => { $$("[data-t]", m).forEach((x) => (x.hidden = f.allDay.checked)); $("#un", m).hidden = !f.freq.value; };
  f.allDay.onchange = sync; f.freq.onchange = sync; sync();
  f.sd.onchange = () => { if (f.ed.value < f.sd.value) f.ed.value = f.sd.value; };
  if (!cals.length) { $(".mf", m).innerHTML = `<p class="mu">Aucun agenda modifiable. Crée-en un d’abord.</p>`; return; }
  f.onsubmit = safe(async (ev) => {
    ev.preventDefault();
    let start, end;
    if (f.allDay.checked) { start = f.sd.value + "T00:00:00Z"; end = add(f.ed.value < f.sd.value ? f.sd.value : f.ed.value, 1) + "T00:00:00Z"; }
    else { start = new Date(`${f.sd.value}T${f.st.value || "09:00"}`).toISOString(); end = new Date(`${f.ed.value}T${f.et.value || "10:00"}`).toISOString(); if (end <= start) end = new Date(new Date(start).getTime() + 3600e3).toISOString(); }
    const body = { calendarId: Number(f.cal.value), title: f.title.value, allDay: f.allDay.checked, start, end, location: f.location.value, notes: f.notes.value,
      freq: f.freq.value || null, until: f.freq.value ? f.until.value || null : null, remind: f.remind.value === "" ? null : Number(f.remind.value) };
    if (isNew) await api("/events", { method: "POST", body }); else await api(`/events/${e.id}`, { method: "PATCH", body });
    m.close(); toast(isNew ? "Événement ajouté" : "Enregistré"); reload && reload();
  });
  const dl = $("#dl", m);
  if (dl) dl.onclick = safe(async () => { if (!confirmBtn(dl, e.freq ? "Supprimer toute la série ?" : "Supprimer ?")) return; await api(`/events/${e.id}`, { method: "DELETE" }); m.close(); reload && reload(); });
}
C.editEvent = editEvent; C.openEvent = openEvent; C.evLine = evLine;
})();
