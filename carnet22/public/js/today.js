// Aujourd'hui : la journée en un coup d'œil.
(() => {
const { $, $$, esc, api, safe, toast, icon, today, add, monday, fmtDay, fmtShort, fmtTime, rel, daysUntil, money, av, modal, mh, S, fileUrl, VIEWS } = C;
VIEWS[""] = {
  async render(el) {
    const d = today(), h = new Date().getHours();
    const data = await api(`/today?day=${d}`);
    const hello = h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
    const open = data.tasks.filter((t) => !t.done);
    const soon = [...data.docs.map((x) => ({ k: "doc", d: x.expires, t: `${x.title} expire ${daysUntil(x.expires) < 0 ? "(déjà expiré)" : rel(x.expires)}`, link: "#coffre" })),
      ...data.subs.map((x) => ({ k: "sub", d: x.next || x.cancelBy, t: x.cancelBy && daysUntil(x.cancelBy) <= 14 ? `Résilier ${x.name} avant ${fmtShort(x.cancelBy)}` : `${x.name} : ${money(x.cents)} ${rel(x.next)}`, link: "#coffre/abonnements" })),
      ...data.projects.map((p) => ({ k: "proj", d: p.start, t: `${p.emoji || "📌"} ${p.title} · ${rel(p.start)}`, link: "#projets/" + p.id }))].sort((a, b) => (a.d < b.d ? -1 : 1));
    el.innerHTML = `<div class="head hello"><div><h1>${hello} ${esc(S.me.first)}</h1><p>${esc(fmtDay(d))}</p></div></div>
      <div class="todaygrid"><div class="col">
        ${h >= 17 ? `<div class="card prep"><h3>🌙 Prépare demain</h3><p class="mu" style="margin:0 0 10px">Note dès ce soir ce que tu dois faire demain, ta journée sera plus simple.</p><a class="btn" href="#taches/jour/${add(d, 1)}">Remplir la liste de demain</a></div>` : ""}
        <div class="card"><h3>Agenda <a class="lnk" href="#agenda/${d}/jour">Ouvrir</a></h3><div id="evs">${data.events.length ? data.events.map((e) => C.evLine(e)).join("") : `<p class="mu sm" style="margin:0">Rien de prévu aujourd’hui.</p>`}</div>
          <button class="lnk sm" id="ne" style="margin-top:6px">+ Ajouter un événement</button></div>
        <div class="card"><h3>À faire aujourd’hui ${data.tasks.length ? `<span class="chip">${open.length}/${data.tasks.length}</span>` : ""}<a class="lnk" href="#taches/jour/${d}">Tout voir</a></h3>
          <div class="tasks" id="tl">${data.tasks.map((t) => C.taskHtml(t)).join("") || `<p class="mu sm" style="margin:0">Ta liste du jour est vide.</p>`}</div><div id="qa"></div></div>
        ${data.late.length ? `<div class="card"><h3>En retard</h3><div class="tasks" id="ll">${data.late.map((t) => C.taskHtml(t, { postpone: true, showWhen: true })).join("")}</div></div>` : ""}
      </div><div class="col">
        ${data.habits.length ? `<div class="card"><h3>Habitudes <a class="lnk" href="#habitudes">Suivi</a></h3><div class="habchips" id="hb">${data.habits.map((x) => `<button class="habchip ${x.done ? "on" : ""}" style="--c:${esc(x.color)}" data-h="${x.id}" aria-pressed="${x.done}">${esc(x.emoji || "✓")} ${esc(x.name)}</button>`).join("")}</div></div>`
          : `<div class="card"><h3>Habitudes</h3><p class="mu sm" style="margin:0 0 8px">Suis quelques habitudes (sport, lecture, sommeil…) en un clic par jour.</p><a class="btn gh sm" href="#habitudes">Créer une habitude</a></div>`}
        <div class="card"><h3>Échéances de la semaine <a class="lnk" href="#taches/semaine/${monday(d)}">Semaine</a></h3>
          <div class="tasks" id="dl">${data.deadlines.map((t) => C.taskHtml(t)).join("") || `<p class="mu sm" style="margin:0">Aucune échéance dans les 7 prochains jours.</p>`}</div></div>
        <div class="card"><h3>Souvenir du jour <a class="lnk" href="#souvenirs/${d}">Ouvrir</a></h3><div id="mem"></div></div>
        ${soon.length ? `<div class="card"><h3>Bientôt</h3>${soon.map((x) => `<a class="mini" href="${x.link}" style="color:inherit;text-decoration:none"><span>${x.k === "doc" ? "🪪" : x.k === "sub" ? "💳" : ""}</span><span>${esc(x.t)}</span></a>`).join("")}</div>` : ""}
      </div></div>`;
    const reload = () => VIEWS[""].render(el);
    C.bindTasks($("#tl", el), data.tasks, reload); C.bindTasks($("#dl", el), data.deadlines, reload);
    if (data.late.length) C.bindTasks($("#ll", el), data.late, reload);
    C.quickAdd($("#qa", el), { day: d }, reload);
    $("#evs", el).onclick = (e) => { const x = e.target.closest("[data-ev]"); if (x) C.openEvent(data.events, x.dataset.ev, reload); };
    $("#ne", el).onclick = () => C.editEvent(null, { day: d, time: `${String(Math.min(22, h + 1)).padStart(2, "0")}:00` }, reload);
    const hb = $("#hb", el);
    if (hb) hb.onclick = safe(async (e) => { const b = e.target.closest("[data-h]"); if (!b) return; const on = !b.classList.contains("on"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); await api(`/habits/${b.dataset.h}/check`, { method: "POST", body: { day: d, done: on } }); if (on) toast("Bien joué ✓"); });
    const mem = data.memory;
    const otd = await api(`/memories/onthisday?day=${d}`).catch(() => ({ memories: [] }));
    $("#mem", el).innerHTML = `${mem && (mem.text || mem.photos.length) ? `<p style="margin:0 0 8px;white-space:pre-wrap">${mem.mood ? mem.mood + " " : ""}${esc(mem.text || "")}</p>${mem.photos.length ? `<div class="gallery" style="grid-template-columns:repeat(4,1fr)">${mem.photos.slice(0, 4).map((p) => `<figure data-img="${p.id}"><img src="${fileUrl(p.id)}" alt="" loading="lazy"></figure>`).join("")}</div>` : ""}`
      : `<p class="mu sm" style="margin:0 0 8px">Note un moment de ta journée, ajoute une photo : tu seras content de le retrouver.</p><a class="btn gh sm" href="#souvenirs/${d}">Écrire un souvenir</a>`}
      ${otd.memories.length ? `<div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--ln)"><b class="sm">Il y a ${Number(d.slice(0, 4)) - Number(otd.memories[0].day.slice(0, 4))} an${Number(d.slice(0, 4)) - Number(otd.memories[0].day.slice(0, 4)) > 1 ? "s" : ""}…</b>
        <a href="#souvenirs/${otd.memories[0].day}" style="display:flex;gap:10px;align-items:center;color:inherit;text-decoration:none;margin-top:6px">${otd.memories[0].photos[0] ? `<img src="${fileUrl(otd.memories[0].photos[0])}" alt="" style="width:56px;height:56px;border-radius:10px;object-fit:cover">` : ""}<span class="sm">${esc((otd.memories[0].mood || "") + " " + (otd.memories[0].text || "").slice(0, 120))}</span></a></div>` : ""}`;
    $("#mem", el).onclick = (e) => { const f = e.target.closest("[data-img]"); if (f) C.lightbox(fileUrl(f.dataset.img)); };
  },
};
})();
