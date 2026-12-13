// Messages entre amis (et discussions de projet).
(() => {
const { $, $$, esc, api, safe, toast, icon, today, dstr, fmtDay, fmtTime, av, modal, mh, S, loadFriends, fileUrl, pickFiles, fileToPayload, VIEWS, refreshCounts } = C;
let poll = 0;
const convName = (c) => c.project ? `${c.project.emoji || "📁"} ${c.project.title}` : (c.members.find((u) => u.id !== S.me.id)?.name || "Conversation");
const convPic = (c) => c.project ? `<span class="pic">${esc(c.project.emoji || "📁")}</span>` : av(c.members.find((u) => u.id !== S.me.id), 40);

// Une conversation dans un conteneur (page Messages ou onglet Discussion d'un projet).
function chatPanel(el, convId, { members = [], header = "" } = {}) {
  clearInterval(poll);
  let last = 0, msgs = [], reads = {};
  const byId = Object.fromEntries(members.map((u) => [u.id, u]));
  el.innerHTML = `${header}<div class="msgs" id="ms"><p class="mu sm" style="margin:auto">Chargement…</p></div>
    <form class="compose" id="cf"><button type="button" class="ib" id="ph" aria-label="Envoyer une photo">${icon("camera")}</button>
    <textarea class="f" name="body" rows="1" placeholder="Écris un message…" maxlength="4000" aria-label="Message"></textarea><button class="btn" aria-label="Envoyer" style="width:44px;padding:0">${icon("send")}</button></form>`;
  const box = $("#ms", el), f = $("#cf", el), ta = f.body;
  const draw = () => {
    let h = "", lastDay = "", lastSender = 0;
    for (const m of msgs) {
      const d = dstr(new Date(m.at));
      if (d !== lastDay) { h += `<div class="mday">${d === today() ? "Aujourd’hui" : esc(fmtDay(d, { weekday: "long", day: "numeric", month: "long" }))}</div>`; lastDay = d; lastSender = 0; }
      const me = m.sender === S.me.id, who = byId[m.sender];
      h += `<div class="msg ${me ? "me" : ""}" title="${esc(fmtTime(m.at))}">${!me && members.length > 2 && lastSender !== m.sender ? `<span class="who">${esc(who?.first || "")}</span>` : ""}${m.file ? `<img src="${fileUrl(m.file)}" alt="Photo" data-img="${m.file}" loading="lazy">` : ""}${m.body ? esc(m.body) : ""}</div>`;
      lastSender = m.sender;
    }
    const mine = [...msgs].reverse().find((m) => m.sender === S.me.id);
    if (mine && msgs[msgs.length - 1] === mine) { const seen = Object.entries(reads).some(([u, r]) => Number(u) !== S.me.id && r >= mine.id); if (seen) h += `<span class="seen">Vu</span>`; }
    box.innerHTML = h || `<p class="mu sm" style="margin:auto;text-align:center">Pas encore de message. Dis bonjour 👋</p>`;
    box.scrollTop = box.scrollHeight;
  };
  const load = async (first) => {
    try {
      const d = await api(`/conversations/${convId}/messages${last ? `?after=${last}` : ""}`);
      reads = d.reads;
      if (d.messages.length) { msgs = last ? msgs.concat(d.messages) : d.messages; last = msgs[msgs.length - 1].id; draw(); refreshCounts(); }
      else if (first) draw(); else { const s = box.querySelector(".seen"); const mine = msgs[msgs.length - 1]; if (!s && mine?.sender === S.me.id && Object.entries(reads).some(([u, r]) => Number(u) !== S.me.id && r >= mine.id)) draw(); }
    } catch {}
  };
  load(true);
  poll = setInterval(() => { if (document.visibilityState === "visible" && el.isConnected) load(); else if (!el.isConnected) clearInterval(poll); }, 4000);
  const send = safe(async (payload) => { await api(`/conversations/${convId}/messages`, { method: "POST", body: payload }); await load(); });
  ta.addEventListener("input", () => { ta.style.height = "42px"; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; });
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && innerWidth > 700) { e.preventDefault(); f.requestSubmit(); } });
  f.onsubmit = async (e) => { e.preventDefault(); const v = ta.value.trim(); if (!v) return; ta.value = ""; ta.style.height = "42px"; await send({ body: v }); };
  $("#ph", el).onclick = safe(async () => { const [file] = await pickFiles(); if (!file) return; toast("Envoi de la photo…"); await send({ file: await fileToPayload(file), body: ta.value.trim() || null }); ta.value = ""; });
  box.onclick = (e) => { const i = e.target.closest("[data-img]"); if (i) C.lightbox(fileUrl(i.dataset.img)); };
  return () => clearInterval(poll);
}
C.chatPanel = chatPanel;

VIEWS.messages = {
  leave() { clearInterval(poll); },
  async render(el, args) {
    const open = args[0] ? Number(args[0]) : null;
    const { conversations } = await api("/conversations");
    el.innerHTML = `<div class="head"><h1>Messages</h1><button class="btn" id="nc">${icon("plus")}Nouvelle conversation</button></div>
      <div class="chatwrap ${open ? "inchat" : ""}"><div class="convs">${conversations.map((c) => `<button class="conv ${c.id === open ? "on" : ""}" data-c="${c.id}">${convPic(c)}
        <span class="cb"><b>${esc(convName(c))}</b><span>${c.last ? (c.last.sender === S.me.id ? "Toi : " : "") + esc(c.last.body || "📷 Photo") : c.project ? "Discussion du projet" : "Nouvelle conversation"}</span></span>
        ${c.unread ? `<span class="badge">${c.unread}</span>` : ""}</button>`).join("") || `<div class="empty" style="margin:14px">Aucune conversation. Écris à un ami !</div>`}</div>
        <div class="chat" id="chat">${open ? "" : `<div class="empty" style="margin:auto">Choisis une conversation.</div>`}</div></div>`;
    $$("[data-c]", el).forEach((b) => (b.onclick = () => { location.hash = "messages/" + b.dataset.c; }));
    $("#nc", el).onclick = async () => {
      const fr = (await loadFriends(true)).friends;
      const m = modal(`${mh("Écrire à…")}${fr.length ? `<div class="stack">${fr.map((u) => `<button class="conv" data-u="${u.id}" style="border-radius:12px">${av(u, 36)}<span class="cb"><b>${esc(u.name)}</b></span></button>`).join("")}</div>` : `<div class="empty">Ajoute d’abord des amis dans <a href="#amis" data-close>Amis</a>.</div>`}`);
      m.onclick = safe(async (e) => { const b = e.target.closest("[data-u]"); if (!b) return; const { id } = await api("/conversations", { method: "POST", body: { userId: Number(b.dataset.u) } }); m.close(); location.hash = "messages/" + id; });
    };
    if (open) {
      const c = conversations.find((x) => x.id === open);
      if (!c) { $("#chat", el).innerHTML = `<div class="empty" style="margin:auto">Conversation introuvable.</div>`; return; }
      chatPanel($("#chat", el), open, { members: c.members, header: `<div class="ch"><a class="ib" href="#messages" aria-label="Retour">${icon("left")}</a>${convPic(c)}<b style="flex:1">${esc(convName(c))}</b>${c.project ? `<a class="btn gh sm" href="#projets/${c.project.id}">Voir le projet</a>` : ""}</div>` });
    }
  },
};

/* ---- amis ---- */
VIEWS.amis = {
  async render(el) {
    const [fr, act] = await Promise.all([loadFriends(true), api("/activity")]);
    C.refreshCounts();
    el.innerHTML = `<div class="head"><h1>Amis</h1></div><div class="todaygrid"><div class="col">
      <div class="card"><h3>Ajouter un ami</h3><form class="addrow" id="af"><input class="f" type="email" name="email" placeholder="Adresse e-mail de ton ami" required aria-label="Adresse e-mail de ton ami"><button class="btn">Envoyer</button></form>
        <p class="xs mu" style="margin:8px 0 0">Ton ami doit avoir créé son compte Carnet. Une fois amis, vous pouvez vous écrire, partager des agendas, des listes et des projets.</p></div>
      ${fr.incoming.length ? `<div class="card"><h3>Demandes reçues</h3>${fr.incoming.map((u) => `<div class="mini">${av(u)}<span style="flex:1">${esc(u.name)}</span><button class="btn sm" data-acc="${u.id}">Accepter</button><button class="lnk mu sm" data-rm="${u.id}">Refuser</button></div>`).join("")}</div>` : ""}
      <div class="card"><h3>Mes amis</h3>${fr.friends.map((u) => `<div class="mini">${av(u)}<span style="flex:1">${esc(u.name)}</span><button class="btn gh sm" data-msg="${u.id}">${icon("messages")}Message</button><button class="lnk mu sm" data-rm="${u.id}">Retirer</button></div>`).join("") || `<p class="mu sm" style="margin:0">Pas encore d’amis.</p>`}
        ${fr.outgoing.length ? `<p class="sm mu" style="margin:12px 0 4px">En attente de réponse :</p>${fr.outgoing.map((u) => `<div class="mini">${av(u, 26)}<span style="flex:1" class="sm">${esc(u.name)}</span><button class="lnk mu sm" data-rm="${u.id}">Annuler</button></div>`).join("")}` : ""}</div>
      </div><div class="col"><div class="card"><h3>Activité</h3>${act.items.map((a) => `<a class="mini" href="${esc(a.link || "#")}" style="color:inherit;text-decoration:none"><span class="sm" style="flex:1">${a.seen ? "" : "🔸 "}${esc(a.text)}</span><span class="xs mu">${esc(new Date(a.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }))}</span></a>`).join("") || `<p class="mu sm" style="margin:0">Les partages de tes amis apparaîtront ici.</p>`}</div></div></div>`;
    const reload = () => VIEWS.amis.render(el);
    $("#af", el).onsubmit = safe(async (e) => { e.preventDefault(); const r = await api("/friends", { method: "POST", body: { email: e.target.email.value } }); toast(r.accepted ? "Vous êtes maintenant amis !" : "Demande envoyée"); reload(); });
    el.onclick = safe(async (e) => {
      const a = e.target.closest("[data-acc]"), r = e.target.closest("[data-rm]"), m = e.target.closest("[data-msg]");
      if (a) { await api(`/friends/${a.dataset.acc}/accept`, { method: "POST" }); toast("Ami ajouté"); reload(); }
      if (r) { if (!C.confirmBtn(r, "Sûr ?")) return; await api(`/friends/${r.dataset.rm}`, { method: "DELETE" }); reload(); }
      if (m) { const { id } = await api("/conversations", { method: "POST", body: { userId: Number(m.dataset.msg) } }); location.hash = "messages/" + id; }
    });
  },
};
})();
