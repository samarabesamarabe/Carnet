// Papiers importants et abonnements, avec rappels avant les échéances.
(() => {
const { $, $$, esc, api, safe, toast, icon, today, fmtDay, fmtShort, rel, daysUntil, money, modal, mh, confirmBtn, fileUrl, pickFiles, fileToPayload, VIEWS } = C;
const CATS = ["Identité", "Logement", "Santé", "Banque", "Véhicule", "Études", "Travail", "Assurance", "Autre"];
const CAT_IC = { Identité: "🪪", Logement: "🏠", Santé: "🩺", Banque: "🏦", Véhicule: "🚗", Études: "🎓", Travail: "💼", Assurance: "🛡️", Autre: "📄" };
let tab = "papiers";
VIEWS.coffre = {
  async render(el, args) {
    if (args[0] === "abonnements") tab = "abonnements"; else if (args[0] === "papiers") tab = "papiers";
    el.innerHTML = `<div class="head"><h1>Papiers & abonnements</h1><div class="seg"><button data-t="papiers" aria-pressed="${tab === "papiers"}">Papiers</button><button data-t="abonnements" aria-pressed="${tab === "abonnements"}">Abonnements</button></div></div><div id="vv"></div>`;
    $$("[data-t]", el).forEach((b) => (b.onclick = () => { location.hash = "coffre/" + b.dataset.t; }));
    return tab === "papiers" ? docs($("#vv", el)) : subs($("#vv", el));
  },
};
function expChip(d) {
  if (!d) return `<span class="chip">sans date</span>`;
  const n = daysUntil(d);
  return n < 0 ? `<span class="chip bad">expiré depuis le ${esc(fmtShort(d))}</span>` : n <= 60 ? `<span class="chip warn">expire ${esc(rel(d))}</span>` : `<span class="chip ok">valide jusqu’au ${esc(fmtShort(d))}</span>`;
}
async function docs(v) {
  const { docs: list } = await api("/docs");
  v.innerHTML = `<div class="row" style="margin-bottom:14px"><p class="mu" style="margin:0 auto 0 0">Carte d’identité, passeport, titre de séjour, carte vitale, bail, assurance… Carnet te prévient avant qu’ils expirent.</p><button class="btn" id="nd">${icon("plus")}Ajouter un papier</button></div>
    <div class="card">${list.map((d) => `<div class="vrow" data-d="${d.id}"><span class="ic">${CAT_IC[d.category] || "📄"}</span><span class="vb"><b>${esc(d.title)}</b><span class="sm mu">${esc(d.category || "")}${d.files.length ? ` · ${d.files.length} fichier${d.files.length > 1 ? "s" : ""}` : ""}</span></span>${expChip(d.expires)}</div>`).join("") || `<div class="empty">Aucun papier enregistré.</div>`}</div>
    <p class="xs mu" style="margin-top:10px">Conseil : n’enregistre pas de numéros sensibles (numéro de carte bancaire, mots de passe) dans les notes.</p>`;
  const reload = () => docs(v);
  $("#nd", v).onclick = () => editDoc(null, reload);
  v.onclick = (e) => { const r = e.target.closest("[data-d]"); if (r) editDoc(list.find((x) => x.id == r.dataset.d), reload); };
}
function editDoc(d, reload) {
  const m = modal(`${mh(d ? d.title : "Nouveau papier")}<form class="stack" id="df">
    <div class="grid2"><label class="fl">Nom<input class="f" name="title" required maxlength="100" value="${esc(d?.title || "")}" placeholder="Passeport, carte d’identité…" autofocus></label>
      <label class="fl">Catégorie<select class="f" name="category">${CATS.map((c) => `<option ${d?.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></label></div>
    <div class="grid2"><label class="fl">Date d’expiration<input class="f" type="date" name="expires" value="${esc(d?.expires || "")}"></label>
      <label class="fl">Me prévenir<select class="f" name="remindDays">${[[7, "7 jours avant"], [30, "1 mois avant"], [60, "2 mois avant"], [90, "3 mois avant"], [180, "6 mois avant"]].map(([n, l]) => `<option value="${n}" ${(d?.remindDays ?? 30) == n ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <label class="fl">Notes<textarea class="f" name="notes" maxlength="2000" placeholder="Où il est rangé, démarches de renouvellement…">${esc(d?.notes || "")}</textarea></label>
    ${d ? `<div><div class="row" style="margin-bottom:6px"><b style="flex:1">Fichiers (photo ou PDF)</b><button type="button" class="btn gh sm" id="af">${icon("plus")}Ajouter</button></div>
      <div id="fl">${d.files.map((f) => `<div class="mini"><a href="${fileUrl(f.id)}" target="_blank" rel="noopener" style="flex:1">${f.mime === "application/pdf" ? "📄" : "🖼️"} ${esc(f.name || "fichier")}</a><button type="button" class="lnk mu sm" data-rf="${f.id}">Supprimer</button></div>`).join("") || `<p class="mu sm" style="margin:0">Aucun fichier.</p>`}</div></div>` : `<p class="xs mu" style="margin:0">Tu pourras joindre une photo ou un PDF après l’enregistrement.</p>`}
    <div class="mf">${d ? `<button type="button" class="btn danger left" id="dl">${icon("trash")}Supprimer</button>` : ""}<button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${d ? "Enregistrer" : "Ajouter"}</button></div></form>`);
  $("#df", m).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target; const body = { title: f.title.value, category: f.category.value, expires: f.expires.value || null, remindDays: Number(f.remindDays.value), notes: f.notes.value };
    if (d) await api(`/docs/${d.id}`, { method: "PATCH", body }); else { const r = await api("/docs", { method: "POST", body }); m.close(); reload(); const all = (await api("/docs")).docs; return editDoc(all.find((x) => x.id === r.id), reload); }
    m.close(); reload(); });
  if (d) {
    $("#af", m).onclick = safe(async () => { const [file] = await pickFiles({ accept: "image/*,application/pdf" }); if (!file) return; toast("Envoi…"); await api("/files", { method: "POST", body: { scope: "doc", refId: d.id, ...(await fileToPayload(file)) } }); m.close(); const all = (await api("/docs")).docs; reload(); editDoc(all.find((x) => x.id === d.id), reload); });
    $("#fl", m).onclick = safe(async (e) => { const b = e.target.closest("[data-rf]"); if (!b) return; if (!confirmBtn(b, "Sûr ?")) return; await api(`/files/${b.dataset.rf}`, { method: "DELETE" }); b.closest(".mini").remove(); });
    const dl = $("#dl", m); dl.onclick = safe(async () => { if (!confirmBtn(dl)) return; await api(`/docs/${d.id}`, { method: "DELETE" }); m.close(); reload(); });
  }
}
async function subs(v) {
  const s = await api("/subs");
  const per = { week: "semaine", month: "mois", year: "an" };
  v.innerHTML = `<div class="totals"><div class="card"><span class="mu sm">Par mois</span><b>${money(s.monthlyCents)}</b></div><div class="card"><span class="mu sm">Par an</span><b>${money(s.yearlyCents)}</b></div><div class="card"><span class="mu sm">Actifs</span><b>${s.subs.filter((x) => x.active).length}</b></div></div>
    <div class="row" style="margin-bottom:14px"><p class="mu" style="margin:0 auto 0 0">Carnet te prévient 3 jours avant chaque prélèvement et 7 jours avant une date limite de résiliation.</p><button class="btn" id="ns">${icon("plus")}Ajouter un abonnement</button></div>
    <div class="card">${s.subs.map((x) => `<div class="vrow" data-s="${x.id}" style="${x.active ? "" : "opacity:.55"}"><span class="ic">💳</span><span class="vb"><b>${esc(x.name)}</b><span class="sm mu">${x.active ? (x.next ? `prochain prélèvement ${esc(rel(x.next))}` : "date de prélèvement non renseignée") : "arrêté"}${x.cancelBy ? ` · résilier avant le ${esc(fmtShort(x.cancelBy))}` : ""}${x.category ? " · " + esc(x.category) : ""}</span></span><span class="money">${money(x.cents)}<span class="xs mu"> / ${per[x.period]}</span></span></div>`).join("") || `<div class="empty">Aucun abonnement. Ajoute téléphone, streaming, salle de sport, assurance…</div>`}</div>`;
  const reload = () => subs(v);
  $("#ns", v).onclick = () => editSub(null, reload);
  v.onclick = (e) => { const r = e.target.closest("[data-s]"); if (r) editSub(s.subs.find((x) => x.id == r.dataset.s), reload); };
}
function editSub(x, reload) {
  const m = modal(`${mh(x ? x.name : "Nouvel abonnement")}<form class="stack" id="sf">
    <div class="grid2"><label class="fl">Nom<input class="f" name="name" required maxlength="80" value="${esc(x?.name || "")}" placeholder="Forfait mobile, Spotify, salle de sport…" autofocus></label>
      <label class="fl">Catégorie<input class="f" name="category" maxlength="40" value="${esc(x?.category || "")}" placeholder="Divertissement, Téléphone…"></label></div>
    <div class="grid2"><label class="fl">Montant (€)<input class="f" name="amount" required inputmode="decimal" value="${x ? String(x.cents / 100).replace(".", ",") : ""}"></label>
      <label class="fl">Tous les…<select class="f" name="period"><option value="month" ${x?.period === "month" ? "selected" : ""}>mois</option><option value="year" ${x?.period === "year" ? "selected" : ""}>ans</option><option value="week" ${x?.period === "week" ? "selected" : ""}>semaines</option></select></label></div>
    <div class="grid2"><label class="fl">Prochain prélèvement<input class="f" type="date" name="next" value="${esc(x?.next || "")}"></label><label class="fl">Résilier avant le (facultatif)<input class="f" type="date" name="cancelBy" value="${esc(x?.cancelBy || "")}"></label></div>
    <label class="fl">Notes<textarea class="f" name="notes" maxlength="1000" placeholder="Comment résilier, engagement…">${esc(x?.notes || "")}</textarea></label>
    ${x ? `<label class="row" style="gap:8px"><input type="checkbox" name="active" ${x.active ? "checked" : ""}> Abonnement en cours</label>` : ""}
    <div class="mf">${x ? `<button type="button" class="btn danger left" id="dl">${icon("trash")}Supprimer</button>` : ""}<button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${x ? "Enregistrer" : "Ajouter"}</button></div></form>`);
  $("#sf", m).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target;
    const body = { name: f.name.value, category: f.category.value, amount: f.amount.value, period: f.period.value, next: f.next.value || null, cancelBy: f.cancelBy.value || null, notes: f.notes.value, active: f.active ? f.active.checked : true };
    if (x) await api(`/subs/${x.id}`, { method: "PATCH", body }); else await api("/subs", { method: "POST", body }); m.close(); reload(); });
  const dl = $("#dl", m); if (dl) dl.onclick = safe(async () => { if (!confirmBtn(dl)) return; await api(`/subs/${x.id}`, { method: "DELETE" }); m.close(); reload(); });
}
})();
