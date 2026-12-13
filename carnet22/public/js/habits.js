// Habitudes : un clic par jour, des séries et un aperçu des dernières semaines.
(() => {
const { $, $$, esc, api, safe, toast, icon, today, add, parse, monday, modal, mh, confirmBtn, VIEWS } = C;
const COLORS = ["#e8734a", "#4a90e2", "#3fb68b", "#9b6bd6", "#e5a93c", "#e0577a", "#3aa7b8"];
const WD = ["L", "M", "M", "J", "V", "S", "D"];
const wd = (d) => ((parse(d).getDay() + 6) % 7) + 1;
VIEWS.habitudes = {
  async render(el) {
    const t = today(), from = add(monday(t), -7 * 11);
    const { habits } = await api(`/habits?from=${from}&to=${t}`);
    const last7 = Array.from({ length: 7 }, (_, i) => add(t, i - 6));
    el.innerHTML = `<div class="head"><div><h1>Habitudes</h1><p>Coche chaque jour ce que tu as fait. Un rappel du soir peut te prévenir s’il manque quelque chose (Réglages).</p></div><button class="btn" id="nh">${icon("plus")}Nouvelle habitude</button></div>
      <div class="card">${habits.map((h) => { const set = new Set(h.checks);
        const weeks = Array.from({ length: 12 * 7 }, (_, i) => add(from, i));
        const rate = (() => { const due = weeks.filter((d) => d <= t && h.days.includes(wd(d))); return due.length ? Math.round((due.filter((d) => set.has(d)).length / due.length) * 100) : 0; })();
        return `<div class="hab" style="--c:${esc(h.color)}"><div><div class="hn" data-ed="${h.id}"><span class="em">${esc(h.emoji || "✓")}</span><span><b>${esc(h.name)}</b><br><span class="sm mu">${h.streak ? `🔥 ${h.streak} jour${h.streak > 1 ? "s" : ""} de suite · ` : ""}${rate} % sur 12 semaines${h.days.length < 7 ? " · " + h.days.map((x) => WD[x - 1]).join(" ") : ""}</span></span></div>
          <div class="heat" aria-hidden="true">${weeks.map((d) => `<i class="${set.has(d) ? "on" : ""}" title="${d}"></i>`).join("")}</div></div>
          <div class="hdays">${last7.map((d) => { const active = h.days.includes(wd(d)); return `<button class="hd ${set.has(d) ? "on" : ""} ${active ? "" : "off"}" data-h="${h.id}" data-d="${d}" ${active ? "" : "disabled"} aria-pressed="${set.has(d)}" aria-label="${esc(h.name)} ${d}">${WD[wd(d) - 1]}<b>${parse(d).getDate()}</b></button>`; }).join("")}</div></div>`; }).join("")
        || `<div class="empty">Pas encore d’habitude. Exemples : sport, lecture 20 min, se coucher avant minuit, boire 1,5 L d’eau, pas d’écran au lit…</div>`}</div>`;
    const reload = () => VIEWS.habitudes.render(el);
    $("#nh", el).onclick = () => editHabit(null, reload);
    el.onclick = safe(async (e) => {
      const b = e.target.closest("[data-h]"), ed = e.target.closest("[data-ed]");
      if (b) { const on = !b.classList.contains("on"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); await api(`/habits/${b.dataset.h}/check`, { method: "POST", body: { day: b.dataset.d, done: on } }); if (on) toast("Bien joué ✓"); setTimeout(reload, 300); }
      if (ed) editHabit(habits.find((h) => h.id == ed.dataset.ed), reload);
    });
  },
};
function editHabit(h, reload) {
  const days = h?.days || [1, 2, 3, 4, 5, 6, 7], cur = h?.color || COLORS[2];
  const m = modal(`${mh(h ? "Modifier l’habitude" : "Nouvelle habitude")}<form class="stack" id="hf">
    <div class="grid2" style="grid-template-columns:90px 1fr"><label class="fl">Emoji<input class="f" name="emoji" maxlength="4" value="${esc(h?.emoji || "")}" placeholder="🏃" style="text-align:center;font-size:20px"></label>
      <label class="fl">Habitude<input class="f" name="name" required maxlength="60" value="${esc(h?.name || "")}" placeholder="Sport, lecture, méditation…" autofocus></label></div>
    <div class="fl">Quels jours ?<div class="row">${WD.map((x, i) => `<label class="row" style="gap:4px;font-weight:400;color:var(--ink)"><input type="checkbox" name="d" value="${i + 1}" ${days.includes(i + 1) ? "checked" : ""}>${["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"][i]}</label>`).join("")}</div></div>
    <div class="fl">Couleur<div class="row">${COLORS.map((c) => `<label style="cursor:pointer"><input type="radio" name="color" value="${c}" ${cur === c ? "checked" : ""} hidden><span class="dot" style="width:26px;height:26px;background:${c};outline:${cur === c ? "2px solid var(--ink)" : "0"};outline-offset:2px"></span></label>`).join("")}</div></div>
    <div class="mf">${h ? `<button type="button" class="btn danger left" id="dl">${icon("trash")}Supprimer</button>` : ""}<button type="button" class="btn gh" data-close>Annuler</button><button class="btn">${h ? "Enregistrer" : "Créer"}</button></div></form>`);
  $$("input[name=color]", m).forEach((r) => (r.onchange = () => $$("input[name=color]+span", m).forEach((s) => (s.style.outline = s.previousElementSibling.checked ? "2px solid var(--ink)" : "0"))));
  $("#hf", m).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target; const body = { name: f.name.value, emoji: f.emoji.value, color: f.color.value, days: $$("input[name=d]:checked", m).map((x) => Number(x.value)) };
    if (h) await api(`/habits/${h.id}`, { method: "PATCH", body }); else await api("/habits", { method: "POST", body }); m.close(); reload(); });
  const dl = $("#dl", m); if (dl) dl.onclick = safe(async () => { if (!confirmBtn(dl, "Supprimer et effacer l’historique ?")) return; await api(`/habits/${h.id}`, { method: "DELETE" }); m.close(); reload(); });
}
})();
