// Souvenirs : une note, une humeur et des photos pour chaque jour, passé ou à venir.
(() => {
const { $, $$, esc, api, safe, toast, icon, dstr, today, parse, add, fmtDay, modal, mh, confirmBtn, fileUrl, pickFiles, fileToPayload, VIEWS } = C;
const MOODS = ["😍", "😊", "🙂", "😐", "😔", "😢", "😤", "🥳", "😴", "🤒", "❤️", "🎉"];
let month = today().slice(0, 7);

VIEWS.souvenirs = {
  async render(el, args) {
    if (args[0] && /^\d{4}-\d{2}-\d{2}$/.test(args[0])) { month = args[0].slice(0, 7); }
    const first = month + "-01", d0 = parse(first);
    const last = dstr(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
    const [{ memories }, otd] = await Promise.all([api(`/memories?from=${first}&to=${last}`), api(`/memories/onthisday?day=${today()}`)]);
    const by = Object.fromEntries(memories.map((m) => [m.day, m]));
    const lead = (d0.getDay() + 6) % 7, n = parse(last).getDate();
    el.innerHTML = `<div class="head"><div><h1>Souvenirs</h1><p>Une phrase, une humeur, quelques photos : garde une trace des bons moments, et note ce que tu attends des jours à venir.</p></div>
      <button class="btn" id="wt">${icon("edit")}Écrire aujourd’hui</button></div>
      ${otd.memories.length ? `<h3 style="margin-bottom:10px">Ce jour-là, les années précédentes</h3><div class="otd" style="margin-bottom:22px">${otd.memories.map((m) => `<div class="card" data-day="${m.day}">${m.photos[0] ? `<img src="${fileUrl(m.photos[0])}" alt="" style="width:100%;height:130px;object-fit:cover;border-radius:10px;margin-bottom:8px">` : ""}<b>${esc(m.day.slice(0, 4))}</b> ${esc(m.mood || "")}<p class="sm" style="margin:4px 0 0">${esc((m.text || "").slice(0, 140))}</p></div>`).join("")}</div>` : ""}
      <div class="row" style="margin-bottom:12px"><button class="ib" id="pv" aria-label="Mois précédent">${icon("left")}</button><h2 style="text-transform:capitalize;min-width:180px;text-align:center">${esc(d0.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }))}</h2><button class="ib" id="nx" aria-label="Mois suivant">${icon("right")}</button>
        ${month !== today().slice(0, 7) ? `<button class="btn gh sm" id="tm">Ce mois-ci</button>` : ""}<span class="mu sm" style="margin-left:auto">${memories.length} souvenir${memories.length > 1 ? "s" : ""} ce mois-ci</span></div>
      <div class="mgrid">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<div class="wd">${x}</div>`).join("")}${Array.from({ length: lead }, () => `<span class="mcell out"></span>`).join("")}
        ${Array.from({ length: n }, (_, i) => { const d = add(first, i), m = by[d]; const img = m?.photos?.[0];
          return `<button class="mcell ${img ? "has-img" : ""} ${d === today() ? "today" : ""} ${d > today() ? "fut" : ""}" data-day="${d}" aria-label="${esc(fmtDay(d))}${m ? ", souvenir" : ""}">${img ? `<img src="${fileUrl(img.id)}" alt="" loading="lazy">` : ""}<span class="n">${i + 1}</span>${m?.mood ? `<span class="mo">${esc(m.mood)}</span>` : ""}${!img && m?.text ? `<span class="tx">${esc(m.text)}</span>` : ""}</button>`; }).join("")}</div>`;
    const go = (mm) => { month = mm; VIEWS.souvenirs.render(el, []); };
    $("#pv", el).onclick = () => go(dstr(new Date(d0.getFullYear(), d0.getMonth() - 1, 1)).slice(0, 7));
    $("#nx", el).onclick = () => go(dstr(new Date(d0.getFullYear(), d0.getMonth() + 1, 1)).slice(0, 7));
    const tm = $("#tm", el); if (tm) tm.onclick = () => go(today().slice(0, 7));
    $("#wt", el).onclick = () => openDay(today(), () => VIEWS.souvenirs.render(el, []));
    el.onclick = (e) => { const c = e.target.closest("[data-day]"); if (c) openDay(c.dataset.day, () => VIEWS.souvenirs.render(el, [])); };
    if (args[0] && /^\d{4}-\d{2}-\d{2}$/.test(args[0])) { history.replaceState(null, "", "#souvenirs"); openDay(args[0], () => VIEWS.souvenirs.render(el, [])); }
  },
};
async function openDay(day, reload) {
  const { memories } = await api(`/memories?from=${day}&to=${day}`);
  const m0 = memories[0] || { text: "", mood: "", photos: [] };
  const future = day > today();
  let mood = m0.mood || "";
  const m = modal(`${mh(fmtDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}
    <div class="stack"><div class="moods" role="group" aria-label="Humeur">${MOODS.map((x) => `<button type="button" data-mood="${x}" aria-pressed="${mood === x}">${x}</button>`).join("")}</div>
    <textarea class="f" id="mt" style="min-height:150px" maxlength="8000" placeholder="${future ? "Ce que tu attends de ce jour, ce que tu veux ne pas oublier…" : "Qu’est-ce qui a rendu ce jour spécial ?"}">${esc(m0.text || "")}</textarea>
    <div class="row"><b style="flex:1">Photos</b><button class="btn gh sm" id="ap">${icon("camera")}Ajouter</button></div>
    <div class="gallery" id="gl">${m0.photos.map((p) => `<figure data-p="${p.id}"><img src="${fileUrl(p.id)}" alt="${esc(p.caption || "")}" loading="lazy">${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ""}</figure>`).join("") || `<p class="mu sm" style="margin:0">Pas de photo.</p>`}</div>
    <div class="mf"><span class="xs mu left" id="st"></span><button class="btn gh" data-close>Fermer</button><button class="btn" id="sv">Enregistrer</button></div></div>`, { wide: true, onClose: reload });
  const save = async (quiet) => { await api(`/memories/${day}`, { method: "PUT", body: { text: $("#mt", m).value, mood } }); if (!quiet) { toast("Souvenir enregistré"); m.close(); } else $("#st", m).textContent = "Enregistré"; };
  $$("[data-mood]", m).forEach((b) => (b.onclick = () => { mood = mood === b.dataset.mood ? "" : b.dataset.mood; $$("[data-mood]", m).forEach((x) => x.setAttribute("aria-pressed", x.dataset.mood === mood)); }));
  $("#sv", m).onclick = safe(() => save(false));
  $("#ap", m).onclick = safe(async () => {
    const files = await pickFiles({ multiple: true }); if (!files.length) return;
    await save(true); $("#st", m).textContent = "Envoi des photos…";
    for (const f of files) await api("/files", { method: "POST", body: { scope: "memory", day, ...(await fileToPayload(f)) } });
    const { memories: mm } = await api(`/memories?from=${day}&to=${day}`);
    $("#gl", m).innerHTML = (mm[0]?.photos || []).map((p) => `<figure data-p="${p.id}"><img src="${fileUrl(p.id)}" alt="" loading="lazy">${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ""}</figure>`).join("");
    $("#st", m).textContent = "Photos ajoutées";
  });
  $("#gl", m).onclick = (e) => {
    const f = e.target.closest("[data-p]"); if (!f) return;
    const id = f.dataset.p;
    const s = modal(`${mh("Photo")}<img src="${fileUrl(id)}" alt="" style="width:100%;border-radius:12px;max-height:60vh;object-fit:contain;background:#000">
      <form class="addrow" id="cf" style="margin-top:12px"><input class="f" name="caption" placeholder="Légende" maxlength="300" value="${esc(f.querySelector("figcaption")?.textContent || "")}"><button class="btn">OK</button></form>
      <div class="mf"><button class="btn danger left" id="dl">${icon("trash")}Supprimer</button><button class="btn gh" data-close>Fermer</button></div>`, { wide: true });
    $("#cf", s).onsubmit = safe(async (ev) => { ev.preventDefault(); await api(`/files/${id}`, { method: "PATCH", body: { caption: ev.target.caption.value } }); s.close(); m.close(); openDay(day, reload); });
    const dl = $("#dl", s); dl.onclick = safe(async () => { if (!confirmBtn(dl)) return; await api(`/files/${id}`, { method: "DELETE" }); s.close(); f.remove(); });
  };
}
})();
