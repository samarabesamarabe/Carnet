// Projets à plusieurs : voyages, événements, projets perso.
(() => {
const { $, $$, esc, api, safe, toast, icon, today, add, fmtDay, fmtShort, rel, daysUntil, money, av, modal, mh, confirmBtn, S, loadFriends, fileUrl, pickFiles, fileToPayload, VIEWS } = C;
const KINDS = { voyage: ["✈️", "Voyage"], projet: ["🛠️", "Projet"], evenement: ["🎉", "Événement"], autre: ["📌", "Autre"] };
const COLORS = ["#e8734a", "#4a90e2", "#3fb68b", "#9b6bd6", "#e5a93c", "#e0577a", "#3aa7b8"];
const dates = (p) => p.start ? (p.end && p.end !== p.start ? `${fmtShort(p.start)} → ${fmtShort(p.end)}` : fmtDay(p.start, { day: "numeric", month: "long", year: "numeric" })) : "Pas de date";
let tab = "apercu", stopChat = null;

VIEWS.projets = {
  leave() { stopChat && stopChat(); },
  async render(el, args) {
    if (args[0]) return detail(el, Number(args[0]), args[1]);
    const { projects } = await api("/projects");
    const upcoming = projects.filter((p) => !p.end || p.end >= today()), past = projects.filter((p) => p.end && p.end < today());
    const card = (p) => `<button class="pcard" data-p="${p.id}" style="--c:${esc(p.color)}"><div class="cv">${p.cover ? `<img src="${fileUrl(p.cover)}" alt="" loading="lazy">` : esc(p.emoji || KINDS[p.kind]?.[0] || "📌")}</div>
      <div class="pb"><h3 style="margin:0">${esc(p.emoji && p.cover ? p.emoji + " " : "")}${esc(p.title)}</h3><span class="mu sm">${esc(KINDS[p.kind]?.[1] || "")} · ${esc(dates(p))}${p.place ? " · " + esc(p.place) : ""}</span>
      <div class="row" style="justify-content:space-between"><div class="avs">${p.members.map((u) => av(u, 26)).join("")}</div>${p.open ? `<span class="chip">${p.open} à faire</span>` : ""}</div></div></button>`;
    el.innerHTML = `<div class="head"><div><h1>Projets</h1><p>Voyages, week-ends, événements, projets perso : tout préparer à plusieurs au même endroit.</p></div><button class="btn" id="np">${icon("plus")}Nouveau projet</button></div>
      <div class="pgrid">${upcoming.map(card).join("") || `<div class="empty" style="grid-column:1/-1">Pas encore de projet. Crée ton premier voyage ou projet et invite tes amis.</div>`}</div>
      ${past.length ? `<h2 style="margin:28px 0 12px">Terminés</h2><div class="pgrid">${past.map(card).join("")}</div>` : ""}`;
    $$("[data-p]", el).forEach((b) => (b.onclick = () => { tab = "apercu"; location.hash = "projets/" + b.dataset.p; }));
    $("#np", el).onclick = () => editProject(null, (id) => { location.hash = "projets/" + id; });
  },
};
async function editProject(p, done) {
  const fr = p ? [] : (await loadFriends(true)).friends;
  const cur = p?.color || COLORS[0];
  const m = modal(`${mh(p ? "Modifier le projet" : "Nouveau projet")}<form class="stack" id="pf">
    <div class="grid2" style="grid-template-columns:90px 1fr"><label class="fl">Emoji<input class="f" name="emoji" maxlength="4" value="${esc(p?.emoji || "")}" placeholder="✈️" style="text-align:center;font-size:20px"></label>
      <label class="fl">Nom<input class="f" name="title" required maxlength="100" value="${esc(p?.title || "")}" placeholder="Voyage à Taïpei, Anniversaire de Léa…" autofocus></label></div>
    <div class="grid2"><label class="fl">Type<select class="f" name="kind">${Object.entries(KINDS).map(([k, [e, l]]) => `<option value="${k}" ${p?.kind === k ? "selected" : ""}>${e} ${l}</option>`).join("")}</select></label>
      <label class="fl">Lieu<input class="f" name="place" maxlength="160" value="${esc(p?.place || "")}"></label></div>
    <div class="grid2"><label class="fl">Du<input class="f" type="date" name="start" value="${esc(p?.start || "")}"></label><label class="fl">Au<input class="f" type="date" name="end" value="${esc(p?.end || "")}"></label></div>
    <label class="fl">Description<textarea class="f" name="description" maxlength="2000">${esc(p?.description || "")}</textarea></label>
    <div class="fl">Couleur<div class="row">${COLORS.map((c) => `<label style="cursor:pointer"><input type="radio" name="color" value="${c}" ${cur === c ? "checked" : ""} hidden><span class="dot" style="width:26px;height:26px;background:${c};outline:${cur === c ? "2px solid var(--ink)" : "0"};outline-offset:2px"></span></label>`).join("")}</div></div>
    ${p ? "" : `<div class="fl">Inviter${fr.length ? `<div class="stack" style="gap:6px">${fr.map((u) => `<label class="row" style="gap:8px;font-weight:400;color:var(--ink)"><input type="checkbox" name="m" value="${u.id}">${av(u, 24)}${esc(u.name)}</label>`).join("")}</div>` : `<p class="mu sm" style="margin:0">Tu pourras inviter tes amis plus tard (menu Amis pour les ajouter).</p>`}</div>`}
    <div class="mf"><button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${p ? "Enregistrer" : "Créer"}</button></div></form>`);
  $$("input[name=color]", m).forEach((r) => (r.onchange = () => $$("input[name=color]+span", m).forEach((s) => (s.style.outline = s.previousElementSibling.checked ? "2px solid var(--ink)" : "0"))));
  const f = $("#pf", m);
  f.kind.onchange = () => { if (!f.emoji.value) f.emoji.placeholder = KINDS[f.kind.value][0]; };
  f.onsubmit = safe(async (e) => {
    e.preventDefault();
    const body = { title: f.title.value, emoji: f.emoji.value || KINDS[f.kind.value][0], kind: f.kind.value, place: f.place.value, start: f.start.value || null,
      end: f.end.value || f.start.value || null, description: f.description.value, color: f.color.value, members: $$("input[name=m]:checked", m).map((x) => Number(x.value)) };
    if (body.end && body.start && body.end < body.start) body.end = body.start;
    if (p) { await api(`/projects/${p.id}`, { method: "PATCH", body }); m.close(); done(p.id); }
    else { const r = await api("/projects", { method: "POST", body }); m.close(); done(r.id); }
  });
}
async function detail(el, id, sub) {
  if (sub) tab = sub;
  const d = await api(`/projects/${id}`);
  const p = d.project, owner = p.ownerId === S.me.id;
  const byId = Object.fromEntries(d.members.map((u) => [u.id, u]));
  const until = p.start ? daysUntil(p.start) : null;
  const tabs = [["apercu", "Aperçu"], ["taches", `À faire${d.tasks.filter((t) => !t.done).length ? " (" + d.tasks.filter((t) => !t.done).length + ")" : ""}`], ["programme", p.kind === "voyage" ? "Itinéraire" : "Programme"], ["budget", "Budget"], ["photos", `Photos${d.files.length ? " (" + d.files.length + ")" : ""}`], ["discussion", "Discussion"]];
  el.innerHTML = `<a class="lnk sm" href="#projets">← Tous les projets</a>
    <div class="head" style="margin-top:10px"><div><h1>${esc(p.emoji || "")} ${esc(p.title)}</h1><p>${esc(KINDS[p.kind]?.[1] || "")} · ${esc(dates(p))}${p.place ? " · " + esc(p.place) : ""}${until !== null && until > 0 ? ` · <b style="color:var(--acc)">dans ${until} jour${until > 1 ? "s" : ""}</b>` : until === 0 ? ' · <b style="color:var(--acc)">c’est aujourd’hui !</b>' : ""}</p></div>
      <div class="avs">${d.members.map((u) => av(u, 32)).join("")}</div><button class="btn gh sm" id="inv">${icon("plus")}Inviter</button><button class="ib" id="ed" aria-label="Modifier">${icon("edit")}</button></div>
    <div class="ptabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${esc(l)}</button>`).join("")}</div><div id="pv"></div>`;
  const reload = () => detail(el, id);
  $$("[data-tab]", el).forEach((b) => (b.onclick = () => { tab = b.dataset.tab; detail(el, id); }));
  $("#ed", el).onclick = () => editProject(p, reload);
  $("#inv", el).onclick = () => C.shareDialog({ title: "Inviter au projet", members: d.members.filter((u) => u.id !== S.me.id), add: (uid) => api(`/projects/${id}/members`, { method: "POST", body: { userId: uid } }), remove: (uid) => api(`/projects/${id}/members/${uid}`, { method: "DELETE" }), done: reload });
  const v = $("#pv", el);
  stopChat && stopChat(); stopChat = null;
  if (tab === "apercu") {
    const open = d.tasks.filter((t) => !t.done);
    const nextStep = d.steps.find((s) => s.day && s.day >= today());
    v.innerHTML = `<div class="todaygrid"><div class="col">
      ${p.description ? `<div class="card"><p style="margin:0;white-space:pre-wrap">${esc(p.description)}</p></div>` : ""}
      <div class="card"><h3>Notes partagées <span class="xs mu" id="ns" style="font-family:Inter;font-weight:400"></span></h3><textarea class="f" id="notes" style="min-height:220px" placeholder="Idées, adresses, liens, infos pratiques… Tout le monde peut écrire ici.">${esc(p.notes || "")}</textarea></div>
    </div><div class="col">
      <div class="card"><h3>Résumé</h3>
        <div class="mini"><span>✅</span><span style="flex:1">${open.length} chose${open.length > 1 ? "s" : ""} à faire</span><button class="lnk sm" data-go="taches">Voir</button></div>
        <div class="mini"><span>🗺️</span><span style="flex:1">${d.steps.length} étape${d.steps.length > 1 ? "s" : ""}${nextStep ? ` · prochaine : ${esc(nextStep.title)}` : ""}</span><button class="lnk sm" data-go="programme">Voir</button></div>
        <div class="mini"><span>💶</span><span style="flex:1">${money(d.total)} de dépenses</span><button class="lnk sm" data-go="budget">Voir</button></div>
        <div class="mini"><span>📷</span><span style="flex:1">${d.files.length} photo${d.files.length > 1 ? "s" : ""}</span><button class="lnk sm" data-go="photos">Voir</button></div></div>
      <div class="card"><h3>Participants</h3>${d.members.map((u) => `<div class="mini">${av(u)}<span style="flex:1">${esc(u.name)}${u.id === p.ownerId ? ' <span class="chip">créateur</span>' : ""}</span>${owner && u.id !== S.me.id ? `<button class="lnk mu sm" data-rmm="${u.id}">Retirer</button>` : ""}</div>`).join("")}</div>
      <div class="card stack"><button class="btn gh" id="toCal">${icon("agenda")}Ajouter à mon agenda</button><button class="btn danger" id="del">${icon("trash")}${owner ? "Supprimer le projet" : "Quitter le projet"}</button></div>
    </div></div>`;
    $$("[data-go]", v).forEach((b) => (b.onclick = () => { tab = b.dataset.go; detail(el, id); }));
    let t = 0; const ta = $("#notes", v);
    ta.oninput = () => { $("#ns", v).textContent = "…"; clearTimeout(t); t = setTimeout(safe(async () => { await api(`/projects/${id}`, { method: "PATCH", body: { notes: ta.value } }); $("#ns", v).textContent = "Enregistré"; }), 800); };
    $("#toCal", v).onclick = safe(async () => { await api(`/projects/${id}/agenda`, { method: "POST", body: {} }); toast("Ajouté à ton agenda"); });
    const del = $("#del", v); del.onclick = safe(async () => { if (!confirmBtn(del, owner ? "Supprimer pour tout le monde ?" : "Quitter ?")) return; await api(`/projects/${id}`, { method: "DELETE" }); location.hash = "projets"; });
    v.onclick = safe(async (e) => { const r = e.target.closest("[data-rmm]"); if (!r) return; if (!confirmBtn(r, "Sûr ?")) return; await api(`/projects/${id}/members/${r.dataset.rmm}`, { method: "DELETE" }); reload(); });
  } else if (tab === "taches") {
    const open = d.tasks.filter((t) => !t.done), done = d.tasks.filter((t) => t.done);
    v.innerHTML = `<div class="card" style="max-width:820px"><p class="mu sm" style="margin:0 0 8px">La liste commune : réservations, choses à acheter, démarches… Confie chaque tâche à quelqu’un en l’ouvrant.</p>
      <div class="tasks" id="ol">${open.map((t) => C.taskHtml(t, { inList: true })).join("") || `<div class="empty">Rien à faire pour l’instant.</div>`}</div><div id="qa"></div>
      ${done.length ? `<details style="margin-top:14px"><summary class="mu sm">Fait (${done.length})</summary><div class="tasks" id="dn">${done.map((t) => C.taskHtml(t, { inList: true })).join("")}</div></details>` : ""}</div>`;
    C.bindTasks($("#ol", v), open, reload, { listId: d.listId }); if (done.length) C.bindTasks($("#dn", v), done, reload);
    C.quickAdd($("#qa", v), { listId: d.listId }, reload);
  } else if (tab === "programme") {
    const groups = {}; for (const s of d.steps) (groups[s.day || ""] = groups[s.day || ""] || []).push(s);
    const keys = Object.keys(groups).sort((a, b) => (!a ? 1 : !b ? -1 : a < b ? -1 : 1));
    v.innerHTML = `<div class="row" style="margin-bottom:14px"><p class="mu" style="margin:0 auto 0 0">${p.kind === "voyage" ? "Vols, trains, logements, visites : le déroulé du voyage jour par jour." : "Les étapes et le déroulé, jour par jour."}</p><button class="btn" id="ns">${icon("plus")}Ajouter une étape</button></div>
      <div class="steps">${keys.map((k) => `<div class="stepday"><h4>${k ? esc(fmtDay(k)) : "Sans date"}</h4>${groups[k].map((s) => `<div class="step" data-s="${s.id}" style="cursor:pointer"><span class="tm">${esc(s.time || "")}</span><span style="flex:1"><b>${esc(s.title)}</b>${s.place ? `<br><span class="sm mu">📍 ${esc(s.place)}</span>` : ""}${s.notes ? `<br><span class="sm">${esc(s.notes)}</span>` : ""}</span></div>`).join("")}</div>`).join("") || `<div class="empty">Aucune étape pour l’instant.</div>`}</div>`;
    $("#ns", v).onclick = () => editStep(null, id, p, reload);
    v.onclick = (e) => { const s = e.target.closest("[data-s]"); if (s) editStep(d.steps.find((x) => x.id == s.dataset.s), id, p, reload); };
  } else if (tab === "budget") {
    const per = d.members.length ? d.total / d.members.length : 0;
    v.innerHTML = `<div class="totals"><div class="card"><span class="mu sm">Total</span><b>${money(d.total)}</b></div><div class="card"><span class="mu sm">Par personne (en moyenne)</span><b>${money(Math.round(per))}</b></div></div>
      <div class="todaygrid"><div class="col"><div class="card"><h3>Dépenses <button class="btn sm" id="ne" style="margin-left:auto">${icon("plus")}Ajouter</button></h3>
        ${d.expenses.map((x) => `<div class="exp"><span style="flex:1"><b>${esc(x.label)}</b><br><span class="sm mu">payé par ${esc(byId[x.payer]?.first || "?")}${x.day ? " · " + esc(fmtShort(x.day)) : ""} · partagé entre ${x.shared.length}</span></span><span class="money">${money(x.cents)}</span><button class="ib" data-dx="${x.id}" aria-label="Supprimer">${icon("trash")}</button></div>`).join("") || `<p class="mu sm" style="margin:0">Aucune dépense. Ajoute les billets, le logement, les courses… Carnet calcule qui doit combien.</p>`}</div></div>
      <div class="col"><div class="card"><h3>Qui doit combien ?</h3>${d.debts.length ? d.debts.map((x) => `<div class="debt">${av(byId[x.from], 26)}<span style="flex:1"><b>${esc(byId[x.from]?.first)}</b> doit <b>${money(x.cents)}</b> à <b>${esc(byId[x.to]?.first)}</b></span>${av(byId[x.to], 26)}</div>`).join("") : `<p class="mu sm" style="margin:0">Tout le monde est quitte 👌</p>`}
        <div style="margin-top:12px">${d.members.map((u) => `<div class="mini">${av(u, 26)}<span style="flex:1">${esc(u.first)}</span><span class="money" style="color:${d.balances[u.id] >= 0 ? "var(--ok)" : "var(--bad)"}">${d.balances[u.id] >= 0 ? "+" : ""}${money(d.balances[u.id] || 0)}</span></div>`).join("")}</div></div></div></div>`;
    $("#ne", v).onclick = () => {
      const m = modal(`${mh("Nouvelle dépense")}<form class="stack" id="xf">
        <div class="grid2"><label class="fl">Pour quoi ?<input class="f" name="label" required maxlength="120" placeholder="Billets, logement, courses…" autofocus></label><label class="fl">Montant (€)<input class="f" name="amount" required inputmode="decimal" placeholder="0,00"></label></div>
        <div class="grid2"><label class="fl">Payé par<select class="f" name="payer">${d.members.map((u) => `<option value="${u.id}" ${u.id === S.me.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label><label class="fl">Date<input class="f" type="date" name="day" value="${today()}"></label></div>
        <div class="fl">Partagé entre<div class="row">${d.members.map((u) => `<label class="row" style="gap:6px;font-weight:400;color:var(--ink)"><input type="checkbox" name="sh" value="${u.id}" checked>${esc(u.first)}</label>`).join("")}</div></div>
        <div class="mf"><button type="button" class="btn gh" data-close>Annuler</button><button class="btn">Ajouter</button></div></form>`);
      $("#xf", m).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target; await api(`/projects/${id}/expenses`, { method: "POST", body: { label: f.label.value, amount: f.amount.value, payerId: Number(f.payer.value), day: f.day.value, sharedWith: $$("input[name=sh]:checked", m).map((x) => Number(x.value)) } }); m.close(); reload(); });
    };
    v.onclick = safe(async (e) => { const b = e.target.closest("[data-dx]"); if (!b) return; if (!confirmBtn(b, "?")) return; await api(`/expenses/${b.dataset.dx}`, { method: "DELETE" }); reload(); });
  } else if (tab === "photos") {
    v.innerHTML = `<div class="row" style="margin-bottom:14px"><p class="mu" style="margin:0 auto 0 0">Les photos du projet, visibles par tous les participants.</p><button class="btn" id="up">${icon("camera")}Ajouter des photos</button></div>
      <div class="gallery">${d.files.filter((f) => f.mime.startsWith("image/")).map((f) => `<figure data-f="${f.id}"><img src="${fileUrl(f.id)}" alt="${esc(f.caption || "")}" loading="lazy">${f.caption ? `<figcaption>${esc(f.caption)}</figcaption>` : ""}</figure>`).join("") || `<div class="empty" style="grid-column:1/-1">Pas encore de photo.</div>`}</div>`;
    $("#up", v).onclick = safe(async () => {
      const files = await pickFiles({ multiple: true }); if (!files.length) return;
      toast(`Envoi de ${files.length} photo${files.length > 1 ? "s" : ""}…`);
      for (const f of files) await api("/files", { method: "POST", body: { scope: "project", refId: id, ...(await fileToPayload(f)) } });
      toast("Photos ajoutées"); reload();
    });
    v.onclick = (e) => { const f = e.target.closest("[data-f]"); if (!f) return; const file = d.files.find((x) => x.id == f.dataset.f); photoSheet(file, reload); };
  } else if (tab === "discussion") {
    v.innerHTML = `<div class="card" style="padding:0;overflow:hidden"><div class="chat" id="pc" style="height:min(70vh,640px)"></div></div>`;
    stopChat = C.chatPanel($("#pc", v), d.convId, { members: d.members });
  }
}
function photoSheet(f, reload) {
  const mine = f.by === S.me.id;
  const m = modal(`${mh("Photo")}<img src="${fileUrl(f.id)}" alt="" style="width:100%;border-radius:12px;max-height:60vh;object-fit:contain;background:#000">
    <form class="addrow" id="cf" style="margin-top:12px"><input class="f" name="caption" placeholder="Légende" value="${esc(f.caption || "")}" maxlength="300"><button class="btn">OK</button></form>
    <div class="mf">${mine ? `<button class="btn danger left" id="dl">${icon("trash")}Supprimer</button>` : ""}<a class="btn gh" href="${fileUrl(f.id)}" download>Télécharger</a><button class="btn gh" data-close>Fermer</button></div>`, { wide: true });
  $("#cf", m).onsubmit = safe(async (e) => { e.preventDefault(); await api(`/files/${f.id}`, { method: "PATCH", body: { caption: e.target.caption.value } }); m.close(); reload(); });
  const dl = $("#dl", m); if (dl) dl.onclick = safe(async () => { if (!confirmBtn(dl)) return; await api(`/files/${f.id}`, { method: "DELETE" }); m.close(); reload(); });
}
function editStep(s, pid, p, reload) {
  const m = modal(`${mh(s ? "Modifier l’étape" : "Nouvelle étape")}<form class="stack" id="sf">
    <label class="fl">Étape<input class="f" name="title" required maxlength="200" value="${esc(s?.title || "")}" placeholder="Vol Paris → Taïpei, Visite du musée…" autofocus></label>
    <div class="grid2"><label class="fl">Jour<input class="f" type="date" name="day" value="${esc(s?.day || p.start || "")}"></label><label class="fl">Heure<input class="f" type="time" name="time" value="${esc(s?.time || "")}"></label></div>
    <label class="fl">Lieu<input class="f" name="place" maxlength="200" value="${esc(s?.place || "")}"></label>
    <label class="fl">Notes<textarea class="f" name="notes" maxlength="2000" placeholder="Numéro de réservation, adresse, horaires…">${esc(s?.notes || "")}</textarea></label>
    <div class="mf">${s ? `<button type="button" class="btn danger left" id="dl">${icon("trash")}Supprimer</button>` : ""}<button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${s ? "Enregistrer" : "Ajouter"}</button></div></form>`);
  $("#sf", m).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target; const body = { title: f.title.value, day: f.day.value || null, time: f.time.value || null, place: f.place.value, notes: f.notes.value };
    if (s) await api(`/steps/${s.id}`, { method: "PATCH", body }); else await api(`/projects/${pid}/steps`, { method: "POST", body }); m.close(); reload(); });
  const dl = $("#dl", m); if (dl) dl.onclick = safe(async () => { if (!confirmBtn(dl)) return; await api(`/steps/${s.id}`, { method: "DELETE" }); m.close(); reload(); });
}
})();
