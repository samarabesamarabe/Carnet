// Tâches : du jour, de la semaine, en général, et listes partagées.
(() => {
const { $, $$, esc, api, safe, toast, icon, today, add, monday, fmtDay, fmtShort, rel, daysUntil, av, modal, mh, confirmBtn, S, loadFriends, VIEWS } = C;

function taskHtml(t, opts = {}) {
  const meta = [];
  if (t.due) { const n = daysUntil(t.due); meta.push(`<span class="chip ${t.done ? "" : n < 0 ? "bad" : n <= 1 ? "warn" : ""}">⏳ ${esc(rel(t.due))}</span>`); }
  if (opts.showWhen && t.day) meta.push(`<span class="chip">${esc(rel(t.day))}</span>`);
  if (t.list && !opts.inList) meta.push(`<span class="chip"><span class="dot" style="background:${esc(t.list.color)}"></span>${esc(t.list.name)}</span>`);
  if (t.assignee && !opts.hideAssignee) meta.push(`<span class="chip">${esc(t.assignee.first)}</span>`);
  if (t.notes) meta.push(`<span class="chip">📝</span>`);
  return `<div class="task ${t.done ? "done" : ""} p${t.priority}" data-t="${t.id}">
    <button class="ck" data-ck="${t.id}" aria-label="${t.done ? "Marquer à faire" : "Marquer comme fait"} : ${esc(t.title)}" aria-pressed="${t.done}">${icon("check")}</button>
    <div class="tt" data-ed="${t.id}"><b>${esc(t.title)}</b>${meta.length ? `<div class="meta">${meta.join("")}</div>` : ""}</div>
    ${opts.postpone && !t.done ? `<button class="lnk sm" data-pp="${t.id}">Demain</button>` : ""}
  </div>`;
}
// Affiche une liste de tâches et gère cocher / modifier / reporter. reload() est rappelé après chaque changement.
function bindTasks(el, tasks, reload, ctx = {}) {
  el.onclick = safe(async (e) => {
    const ck = e.target.closest("[data-ck]"), ed = e.target.closest("[data-ed]"), pp = e.target.closest("[data-pp]");
    if (ck) {
      const t = tasks.find((x) => x.id == ck.dataset.ck); t.done = !t.done;
      ck.closest(".task").classList.toggle("done", t.done); ck.setAttribute("aria-pressed", t.done);
      await api(`/tasks/${t.id}`, { method: "PATCH", body: { done: t.done } });
      if (t.done) toast("Bravo ✓");
      setTimeout(reload, 400);
    } else if (pp) {
      await api(`/tasks/${pp.dataset.pp}`, { method: "PATCH", body: { day: add(today(), 1) } }); toast("Reporté à demain"); reload();
    } else if (ed) editTask(tasks.find((x) => x.id == ed.dataset.ed), reload, ctx);
  });
}
async function membersFor(listId) {
  if (!listId) return [];
  const { lists } = await api("/lists");
  const l = lists.find((x) => x.id == listId);
  return l ? [l.owner, ...l.members].filter(Boolean) : [];
}
async function editTask(t, reload, ctx = {}) {
  const isNew = !t?.id;
  t = t || { title: ctx.title || "", day: ctx.day || null, week: ctx.week || null, due: null, priority: 0, list: ctx.listId ? { id: ctx.listId } : null };
  const { lists } = await api("/lists");
  const when = t.day ? "day" : t.week ? "week" : "none";
  const mem = await membersFor(t.list?.id);
  const m = modal(`${mh(isNew ? "Nouvelle tâche" : "Tâche")}
    <form class="stack" id="tf">
      <label class="fl">Tâche<input class="f" name="title" value="${esc(t.title)}" required maxlength="300" autofocus></label>
      <label class="fl">Notes<textarea class="f" name="notes" maxlength="2000" placeholder="Détails, liens…">${esc(t.notes || "")}</textarea></label>
      <div class="grid2">
        <label class="fl">Quand ?<select class="f" name="when"><option value="day" ${when === "day" ? "selected" : ""}>Un jour précis</option><option value="week" ${when === "week" ? "selected" : ""}>Dans la semaine</option><option value="none" ${when === "none" ? "selected" : ""}>${t.list ? "Pas de date" : "En général (sans date)"}</option></select></label>
        <label class="fl" id="whenDay">Jour<input class="f" type="date" name="day" value="${esc(t.day || t.week || today())}"></label>
      </div>
      <div class="grid2">
        <label class="fl">Échéance (facultatif)<input class="f" type="date" name="due" value="${esc(t.due || "")}"></label>
        <label class="fl">Priorité<select class="f" name="priority"><option value="0">Normale</option><option value="1" ${t.priority == 1 ? "selected" : ""}>Importante</option><option value="2" ${t.priority == 2 ? "selected" : ""}>Urgente</option></select></label>
      </div>
      <div class="grid2">
        <label class="fl">Liste<select class="f" name="listId" ${!isNew && t.list && lists.find((l) => l.id === t.list.id && l.project) ? "disabled" : ""}><option value="">Mes tâches personnelles</option>${lists.map((l) => `<option value="${l.id}" ${t.list?.id === l.id ? "selected" : ""}>${esc(l.project ? "Projet · " + l.name : l.name)}</option>`).join("")}</select></label>
        <label class="fl" id="asg" ${mem.length ? "" : "hidden"}>Confiée à<select class="f" name="assigneeId"><option value="">Personne en particulier</option>${mem.map((u) => `<option value="${u.id}" ${t.assignee?.id === u.id ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select></label>
      </div>
      <div class="mf">${isNew ? "" : `<button type="button" class="btn danger left" id="tdel">${icon("trash")}Supprimer</button>`}<button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${isNew ? "Ajouter" : "Enregistrer"}</button></div>
    </form>`);
  const f = $("#tf", m);
  const sync = () => { $("#whenDay", m).hidden = f.when.value === "none"; };
  f.when.onchange = sync; sync();
  f.listId.onchange = async () => { const mm = await membersFor(f.listId.value); $("#asg", m).hidden = !mm.length; f.assigneeId.innerHTML = `<option value="">Personne en particulier</option>` + mm.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join(""); };
  f.onsubmit = safe(async (e) => {
    e.preventDefault();
    const w = f.when.value, d = f.day.value || today();
    const body = { title: f.title.value, notes: f.notes.value, due: f.due.value || null, priority: Number(f.priority.value),
      day: w === "day" ? d : null, week: w === "week" ? monday(d) : null, assigneeId: f.assigneeId.value ? Number(f.assigneeId.value) : null };
    if (!f.listId.disabled) body.listId = f.listId.value ? Number(f.listId.value) : null;
    if (isNew) await api("/tasks", { method: "POST", body }); else await api(`/tasks/${t.id}`, { method: "PATCH", body });
    m.close(); reload && reload();
  });
  const del = $("#tdel", m);
  if (del) del.onclick = safe(async () => { if (!confirmBtn(del)) return; await api(`/tasks/${t.id}`, { method: "DELETE" }); m.close(); toast("Tâche supprimée"); reload && reload(); });
}
function quickAdd(el, ctx, reload, placeholder = "Ajouter une tâche…") {
  el.innerHTML = `<form class="addrow"><input class="f" placeholder="${esc(placeholder)}" maxlength="300" aria-label="${esc(placeholder)}"><button class="ib" aria-label="Ajouter">${icon("plus")}</button><button type="button" class="ib" data-more aria-label="Ajouter avec des détails" title="Avec des détails">${icon("edit")}</button></form>`;
  const f = $("form", el), i = $("input", el);
  f.onsubmit = safe(async (e) => { e.preventDefault(); const v = i.value.trim(); if (!v) return; i.value = ""; await api("/tasks", { method: "POST", body: { title: v, ...ctx } }); reload(); i.focus(); });
  $("[data-more]", el).onclick = () => editTask(null, reload, { ...ctx, title: i.value });
}
C.taskHtml = taskHtml; C.bindTasks = bindTasks; C.editTask = editTask; C.quickAdd = quickAdd;

/* ---- la page Tâches ---- */
let tab = "jour", ref = today();
VIEWS.taches = {
  async render(el, args) {
    if (args[0]) { tab = args[0]; ref = args[1] || (tab === "semaine" ? monday(today()) : today()); }
    if (tab === "semaine") ref = monday(ref || today());
    el.innerHTML = `<div class="head"><h1>Tâches</h1>
      <div class="seg" role="tablist">${[["jour", "Jour"], ["semaine", "Semaine"], ["general", "En général"], ["listes", "Listes partagées"]].map(([k, l]) => `<button data-tab="${k}" aria-pressed="${tab === k || (tab === "liste" && k === "listes")}">${l}</button>`).join("")}</div></div>
      <div id="tv"></div>`;
    $$("[data-tab]", el).forEach((b) => (b.onclick = () => { location.hash = "taches/" + b.dataset.tab; }));
    const v = $("#tv", el);
    if (tab === "jour") return dayTab(v);
    if (tab === "semaine") return weekTab(v);
    if (tab === "general") return generalTab(v);
    if (tab === "liste") return listTab(v, args[1]);
    return listsTab(v);
  },
};
function navBar(label, prev, next, isNow, nowLabel) {
  return `<div class="row" style="margin-bottom:14px"><button class="ib" data-nv="${prev}" aria-label="Précédent">${icon("left")}</button>
    <h2 style="text-transform:capitalize">${esc(label)}</h2><button class="ib" data-nv="${next}" aria-label="Suivant">${icon("right")}</button>
    ${isNow ? "" : `<button class="btn gh sm" data-nv="${nowLabel}">Revenir à aujourd’hui</button>`}</div>`;
}
async function dayTab(v) {
  const d = ref;
  const [{ tasks }, late] = await Promise.all([api(`/tasks?scope=day&day=${d}`), d === today() ? api("/tasks?scope=late") : Promise.resolve({ tasks: [] })]);
  const open = tasks.filter((t) => !t.done).length;
  v.innerHTML = `${navBar(d === today() ? "Aujourd’hui · " + fmtDay(d, { day: "numeric", month: "long" }) : d === add(today(), 1) ? "Demain · " + fmtDay(d, { day: "numeric", month: "long" }) : fmtDay(d), add(d, -1), add(d, 1), d === today(), today())}
    <div class="todaygrid"><div class="col">
      <div class="card"><h3>À faire ${tasks.length ? `<span class="chip">${open} restante${open > 1 ? "s" : ""}</span>` : ""}</h3>
        <div class="tasks" id="tl">${tasks.map((t) => taskHtml(t)).join("") || `<div class="empty">Rien de prévu. Ajoute ce que tu veux faire ${d === today() ? "aujourd’hui" : "ce jour-là"}.</div>`}</div>
        <div id="qa"></div></div>
      ${late.tasks.length ? `<div class="card"><h3>En retard</h3><div class="tasks" id="ll">${late.tasks.map((t) => taskHtml(t, { postpone: true, showWhen: true })).join("")}</div></div>` : ""}
    </div><div class="col"><div class="card" id="wkside"><h3>Objectifs de la semaine <button class="lnk" data-go="semaine">Voir</button></h3><div class="tasks" id="wl"></div></div></div></div>`;
  const reload = () => dayTab(v);
  bindTasks($("#tl", v), tasks, reload);
  if (late.tasks.length) bindTasks($("#ll", v), late.tasks, reload);
  quickAdd($("#qa", v), { day: d }, reload);
  $$("[data-nv]", v).forEach((b) => (b.onclick = () => { location.hash = `taches/jour/${b.dataset.nv}`; }));
  $("[data-go]", v).onclick = () => { location.hash = "taches/semaine/" + monday(d); };
  const wk = await api(`/tasks?scope=week&week=${monday(d)}`);
  const w = wk.tasks.filter((t) => t.week);
  $("#wl", v).innerHTML = w.map((t) => taskHtml(t)).join("") || `<p class="mu sm" style="margin:0">Aucun objectif pour cette semaine.</p>`;
  bindTasks($("#wl", v), w, reload);
}
async function weekTab(v) {
  const w = ref, end = add(w, 6);
  const [{ tasks }, ...days] = await Promise.all([api(`/tasks?scope=week&week=${w}`), ...Array.from({ length: 7 }, (_, i) => api(`/tasks?scope=day&day=${add(w, i)}`))]);
  const goals = tasks.filter((t) => t.week), dues = tasks.filter((t) => !t.week);
  v.innerHTML = `${navBar(`Semaine du ${fmtShort(w)} au ${fmtShort(end)}`, add(w, -7), add(w, 7), w === monday(today()), monday(today()))}
    <div class="todaygrid"><div class="col">
      <div class="card"><h3>Objectifs de la semaine</h3><p class="mu sm" style="margin:-4px 0 8px">Ce que tu veux faire cette semaine, sans jour précis.</p>
        <div class="tasks" id="gl">${goals.map((t) => taskHtml(t)).join("") || `<div class="empty">Ajoute tes objectifs de la semaine.</div>`}</div><div id="qa"></div></div>
      <div class="card"><h3>Échéances</h3><div class="tasks" id="dl">${dues.map((t) => taskHtml(t)).join("") || `<p class="mu sm" style="margin:0">Aucune échéance cette semaine.</p>`}</div></div>
    </div><div class="col">${days.map((d, i) => { const day = add(w, i); const ts = d.tasks.filter((t) => t.day === day); return `<div class="card" style="padding:14px 16px">
        <h3 style="font-size:15px;text-transform:capitalize;margin-bottom:6px">${esc(fmtDay(day, { weekday: "long", day: "numeric" }))}${day === today() ? ' <span class="chip ok">aujourd’hui</span>' : ""}<button class="lnk" data-dd="${day}">Ouvrir</button></h3>
        <div class="tasks" data-dl="${i}">${ts.map((t) => taskHtml(t)).join("") || `<p class="mu sm" style="margin:0">—</p>`}</div></div>`; }).join("")}</div></div>`;
  const reload = () => weekTab(v);
  bindTasks($("#gl", v), goals, reload); bindTasks($("#dl", v), dues, reload);
  days.forEach((d, i) => bindTasks($(`[data-dl="${i}"]`, v), d.tasks, reload));
  quickAdd($("#qa", v), { week: w }, reload, "Ajouter un objectif de la semaine…");
  $$("[data-nv]", v).forEach((b) => (b.onclick = () => { location.hash = `taches/semaine/${b.dataset.nv}`; }));
  $$("[data-dd]", v).forEach((b) => (b.onclick = () => { location.hash = `taches/jour/${b.dataset.dd}`; }));
}
async function generalTab(v) {
  const { tasks } = await api("/tasks?scope=general");
  const open = tasks.filter((t) => !t.done), done = tasks.filter((t) => t.done);
  v.innerHTML = `<div class="card" style="max-width:760px"><h3>À faire un jour</h3><p class="mu sm" style="margin:-4px 0 8px">Les choses à ne pas oublier, sans date. Ouvre une tâche pour la planifier un jour ou dans la semaine.</p>
    <div class="tasks" id="ol">${open.map((t) => taskHtml(t)).join("") || `<div class="empty">Ta liste est vide.</div>`}</div><div id="qa"></div>
    ${done.length ? `<details style="margin-top:14px"><summary class="mu sm">Terminées (${done.length})</summary><div class="tasks" id="dn">${done.slice(0, 50).map((t) => taskHtml(t)).join("")}</div></details>` : ""}</div>`;
  const reload = () => generalTab(v);
  bindTasks($("#ol", v), open, reload); if (done.length) bindTasks($("#dn", v), done, reload);
  quickAdd($("#qa", v), {}, reload, "Ajouter une chose à faire un jour…");
}
async function listsTab(v) {
  const { lists } = await api("/lists");
  const own = lists.filter((l) => !l.project), proj = lists.filter((l) => l.project);
  v.innerHTML = `<div class="row" style="margin-bottom:14px"><p class="mu" style="margin:0 auto 0 0">Des listes à plusieurs : courses de la colocation, préparatifs, idées…</p><button class="btn" id="nl">${icon("plus")}Nouvelle liste</button></div>
    <div class="pgrid">${own.map((l) => card(l)).join("") || `<div class="empty" style="grid-column:1/-1">Pas encore de liste partagée.</div>`}</div>
    ${proj.length ? `<h2 style="margin:26px 0 12px">Listes des projets</h2><div class="pgrid">${proj.map((l) => card(l)).join("")}</div>` : ""}`;
  function card(l) {
    const people = [l.owner, ...l.members].filter(Boolean);
    return `<button class="pcard" data-l="${l.project ? "p" + l.project.id : l.id}" style="--c:${esc(l.color)}"><div class="pb">
      <h3 style="display:flex;align-items:center;gap:8px"><span class="dot" style="background:${esc(l.color)}"></span>${esc(l.name)}</h3>
      <span class="mu sm">${l.open} à faire · ${l.total - l.open} fait${l.total - l.open > 1 ? "s" : ""}</span>
      <div class="avs">${people.map((u) => av(u, 26)).join("")}</div></div></button>`;
  }
  $$("[data-l]", v).forEach((b) => (b.onclick = () => { const x = b.dataset.l; location.hash = x.startsWith("p") ? "projets/" + x.slice(1) : "taches/liste/" + x; }));
  $("#nl", v).onclick = () => listEditor(null, () => listsTab(v));
}
async function listEditor(l, done) {
  const fr = (await loadFriends(true)).friends;
  const colors = ["#e8734a", "#4a90e2", "#3fb68b", "#9b6bd6", "#e5a93c", "#e0577a", "#3aa7b8"];
  const m = modal(`${mh(l ? "Modifier la liste" : "Nouvelle liste")}<form class="stack" id="lf">
    <label class="fl">Nom<input class="f" name="name" required maxlength="60" value="${esc(l?.name || "")}" placeholder="Courses, préparatifs…" autofocus></label>
    <div class="fl">Couleur<div class="row">${colors.map((c, i) => `<label style="cursor:pointer"><input type="radio" name="color" value="${c}" ${((l?.color || colors[0]) === c) ? "checked" : ""} hidden><span class="dot" style="width:26px;height:26px;background:${c};outline:${((l?.color || colors[0]) === c) ? "2px solid var(--ink)" : "0"};outline-offset:2px"></span></label>`).join("")}</div></div>
    ${l ? "" : `<div class="fl">Partager avec${fr.length ? `<div class="stack" style="gap:6px">${fr.map((u) => `<label class="row" style="gap:8px;font-weight:400;color:var(--ink)"><input type="checkbox" name="m" value="${u.id}">${av(u, 24)}${esc(u.name)}</label>`).join("")}</div>` : `<p class="mu sm" style="margin:0">Ajoute d’abord des amis (menu Amis).</p>`}</div>`}
    <div class="mf"><button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${l ? "Enregistrer" : "Créer"}</button></div></form>`);
  $$('input[name=color]', m).forEach((r) => (r.onchange = () => $$('input[name=color]+span', m).forEach((s) => (s.style.outline = s.previousElementSibling.checked ? "2px solid var(--ink)" : "0"))));
  $("#lf", m).onsubmit = safe(async (e) => {
    e.preventDefault(); const f = e.target;
    const body = { name: f.name.value, color: f.color.value, members: $$('input[name=m]:checked', m).map((x) => Number(x.value)) };
    if (l) await api(`/lists/${l.id}`, { method: "PATCH", body }); else await api("/lists", { method: "POST", body });
    m.close(); done();
  });
}
async function listTab(v, id) {
  const [{ lists }, { tasks }] = await Promise.all([api("/lists"), api(`/tasks?list=${id}`)]);
  const l = lists.find((x) => x.id == id);
  if (!l) { v.innerHTML = `<div class="empty">Liste introuvable.</div>`; return; }
  const people = [l.owner, ...l.members].filter(Boolean);
  const open = tasks.filter((t) => !t.done), done = tasks.filter((t) => t.done);
  v.innerHTML = `<div class="card" style="max-width:820px">
    <div class="row" style="margin-bottom:12px"><span class="dot" style="background:${esc(l.color)};width:14px;height:14px"></span><h2 style="margin-right:auto">${esc(l.name)}</h2>
      <div class="avs">${people.map((u) => av(u, 28)).join("")}</div>
      ${l.mine ? `<button class="btn gh sm" id="sh">${icon("share")}Partager</button><button class="ib" id="ed" aria-label="Modifier">${icon("edit")}</button>` : ""}
      <button class="ib" id="dl" aria-label="${l.mine ? "Supprimer la liste" : "Quitter la liste"}" title="${l.mine ? "Supprimer la liste" : "Quitter la liste"}">${icon("trash")}</button></div>
    <div class="tasks" id="ol">${open.map((t) => taskHtml(t, { inList: true, showWhen: true })).join("") || `<div class="empty">Liste vide.</div>`}</div><div id="qa"></div>
    ${done.length ? `<details style="margin-top:14px"><summary class="mu sm">Terminées (${done.length})</summary><div class="tasks" id="dn">${done.map((t) => taskHtml(t, { inList: true })).join("")}</div></details>` : ""}</div>`;
  const reload = () => listTab(v, id);
  bindTasks($("#ol", v), open, reload, { listId: l.id }); if (done.length) bindTasks($("#dn", v), done, reload);
  quickAdd($("#qa", v), { listId: l.id }, reload);
  if (l.mine) {
    $("#ed", v).onclick = () => listEditor(l, reload);
    $("#sh", v).onclick = () => C.shareDialog({ title: "Partager la liste", members: l.members, add: (uid) => api(`/lists/${l.id}/share`, { method: "POST", body: { userId: uid } }), remove: (uid) => api(`/lists/${l.id}/share/${uid}`, { method: "DELETE" }), done: reload });
  }
  const d = $("#dl", v); d.onclick = safe(async () => { if (!confirmBtn(d, l.mine ? "Supprimer ?" : "Quitter ?")) return; await api(`/lists/${l.id}`, { method: "DELETE" }); location.hash = "taches/listes"; });
}
// Fenêtre de partage avec des amis (agendas, listes, projets).
C.shareDialog = async ({ title, members, add, remove, done, roles }) => {
  const fr = (await loadFriends(true)).friends;
  const inIds = new Set(members.map((u) => u.id));
  const m = modal(`${mh(title)}${fr.length ? "" : `<div class="empty">Ajoute d’abord des amis dans le menu <a href="#amis" data-close>Amis</a>.</div>`}
    <div class="stack">${fr.map((u) => `<div class="row" style="gap:10px">${av(u)}<span style="flex:1">${esc(u.name)}</span>
      ${inIds.has(u.id) ? `<span class="chip ok">${esc({ view: "voit les détails", busy: "voit les disponibilités", edit: "peut modifier" }[members.find((x) => x.id === u.id)?.role] || "partagé")}</span><button class="lnk mu sm" data-rm="${u.id}">Retirer</button>`
      : roles ? `<select class="f" style="width:auto;height:34px" data-role="${u.id}">${(Array.isArray(roles) ? roles : [["edit", "Peut modifier"], ["view", "Voir les détails"], ["busy", "Disponibilités seulement"]]).map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select><button class="btn sm" data-add="${u.id}">Partager</button>` : `<button class="btn sm" data-add="${u.id}">Ajouter</button>`}</div>`).join("")}</div>
    <div class="mf"><button class="btn gh" data-close>Fermer</button></div>`, { onClose: done });
  m.onclick = safe(async (e) => {
    const a = e.target.closest("[data-add]"), r = e.target.closest("[data-rm]");
    if (a) { const role = $(`[data-role="${a.dataset.add}"]`, m)?.value; await add(Number(a.dataset.add), role); toast("Partagé"); m.close(); }
    if (r) { await remove(Number(r.dataset.rm)); toast("Retiré"); m.close(); }
  });
};
})();
