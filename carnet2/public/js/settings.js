// Réglages : profil, notifications, application, compte.
(() => {
const { $, $$, esc, api, safe, toast, icon, av, modal, mh, confirmBtn, S, VIEWS, pushState, enablePush, disablePush } = C;
const CATS = [
  ["soir", "Rappel du soir", "Chaque soir, pour remplir ta liste du lendemain (et le dimanche soir, ta semaine à venir)."],
  ["semaine", "Récap de la semaine", "Le dimanche soir : événements et échéances de la semaine qui arrive."],
  ["agenda", "Événements", "Un rappel avant tes rendez-vous (réglable sur chaque événement)."],
  ["taches", "Tâches", "Échéances du jour et tâches qu’un ami te confie."],
  ["matin", "Résumé du matin", "Ta journée en une notification : événements et tâches."],
  ["messages", "Messages", "Quand un ami t’écrit."],
  ["partages", "Partages", "Agendas, listes, projets, demandes d’ami et changements de tes amis."],
  ["habitudes", "Habitudes", "Le soir, s’il te reste des habitudes à cocher."],
  ["coffre", "Papiers", "Avant qu’un papier expire."],
  ["abonnements", "Abonnements", "Avant un prélèvement ou une date limite de résiliation."],
  ["souvenirs", "Souvenirs", "« Il y a un an… » quand un souvenir date de ce jour-là."],
];
const COLORS = ["#e8734a", "#4a90e2", "#3fb68b", "#9b6bd6", "#e5a93c", "#e0577a", "#3aa7b8", "#6b7280"];
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
let installEvt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; });

VIEWS.reglages = {
  async render(el) {
    await C.refreshCounts();
    const p = S.me.prefs, st = await pushState();
    const hours = (sel) => Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${sel == h ? "selected" : ""}>${String(h).padStart(2, "0")}:00</option>`).join("");
    el.innerHTML = `<div class="head"><h1>Réglages</h1></div><div class="todaygrid"><div class="col">
      <div class="card"><h3>${icon("bell")} Notifications</h3>
        <div class="row" style="padding:6px 0 12px;border-bottom:1px solid var(--ln)"><span style="flex:1">${st === "on" ? "✅ Activées sur cet appareil" : st === "denied" ? "⛔ Bloquées par le navigateur" : st === "unsupported" ? (ios && !standalone ? "📱 Installe d’abord Carnet sur l’écran d’accueil (voir « Application »)" : "Non disponibles sur ce navigateur") : "Désactivées sur cet appareil"}</span>
          ${st === "on" ? `<button class="btn gh sm" id="pt">Tester</button><button class="lnk mu sm" id="poff">Désactiver</button>` : st === "off" ? `<button class="btn sm" id="pon">Activer</button>` : ""}</div>
        ${st === "denied" ? `<p class="sm mu">Autorise les notifications pour ce site dans les réglages du navigateur, puis recharge la page.</p>` : ""}
        <p class="xs mu" style="margin:10px 0 0">Active-les sur chaque appareil (téléphone, ordinateur). Choisis ensuite ce qui t’intéresse :</p>
        <div id="cats">${CATS.map(([k, l, d]) => `<div class="toggle"><span class="tb"><b>${l}</b><span class="sm mu">${d}</span></span><label class="sw"><input type="checkbox" data-p="${k}" ${p[k] ? "checked" : ""} aria-label="${esc(l)}"><span></span></label></div>`).join("")}</div>
        <div class="toggle" style="border-top:1px solid var(--ln)"><span class="tb"><b>Aussi par e-mail</b><span class="sm mu">${S.emailReady ? `Reçois aussi le rappel du soir, les récaps, les rappels d’événements, d’échéances, de papiers et d’abonnements à ${esc(S.me.email)}.` : "Les e-mails ne sont pas encore configurés sur le serveur."}</span></span><label class="sw"><input type="checkbox" data-p="email" ${p.email ? "checked" : ""} ${S.emailReady ? "" : "disabled"} aria-label="Recevoir aussi par e-mail"><span></span></label></div>
        <div class="grid2" style="margin-top:12px"><label class="fl">Heure du rappel du soir<select class="f" data-n="soirHour">${hours(p.soirHour)}</select></label><label class="fl">Heure du résumé du matin<select class="f" data-n="matinHour">${hours(p.matinHour)}</select></label></div>
        <label class="fl" style="margin-top:12px">Rappel par défaut des nouveaux événements<select class="f" data-n="remindMin">${[[0, "À l’heure"], [10, "10 min avant"], [30, "30 min avant"], [60, "1 h avant"], [1440, "La veille"]].map(([v, l]) => `<option value="${v}" ${p.remindMin == v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <p class="xs mu" style="margin:10px 0 0">Les rappels sont envoyés dans l’heure choisie (à quelques minutes près).</p></div>
    </div><div class="col">
      <div class="card"><h3>Profil</h3><form class="stack" id="pf"><div class="row">${av(S.me, 48)}<div class="grid2" style="flex:1"><label class="fl">Prénom<input class="f" name="first" value="${esc(S.me.first)}" maxlength="40"></label><label class="fl">Nom<input class="f" name="last" value="${esc(S.me.last)}" maxlength="40"></label></div></div>
        <div class="fl">Ta couleur<div class="row">${COLORS.map((c) => `<label style="cursor:pointer"><input type="radio" name="color" value="${c}" ${S.me.color === c ? "checked" : ""} hidden><span class="dot" style="width:26px;height:26px;background:${c};outline:${S.me.color === c ? "2px solid var(--ink)" : "0"};outline-offset:2px"></span></label>`).join("")}</div></div>
        <p class="sm mu" style="margin:0">${esc(S.me.email)}</p><button class="btn" style="justify-self:start">Enregistrer</button></form></div>
      <div class="card"><h3>${icon("agenda")} Carnet dans l’app Calendrier</h3>
        <p style="margin:0 0 10px">Abonne ton iPhone (ou ton Mac) à tes agendas Carnet : les événements créés ici apparaîtront aussi dans l’app Calendrier d’Apple, à côté de tes calendriers iCloud.</p>
        <div id="icsBox"><button class="btn gh" id="ics">Afficher mon lien d’abonnement</button></div>
        <details style="margin-top:10px"><summary class="sm"><b>Comment l’ajouter sur iPhone ?</b></summary><ol class="sm" style="margin:8px 0 0;padding-left:20px;line-height:1.7">
          <li>Le plus simple : ouvre ce lien sur l’iPhone et touche <b>S’abonner</b>.</li>
          <li>Sinon : <b>Réglages</b> → <b>Calendrier</b> → <b>Comptes</b> → <b>Ajouter un compte</b> → <b>Autre</b> → <b>Ajouter un calendrier avec abonnement</b>, puis colle le lien.</li>
          <li>Sur Mac : app Calendrier → <b>Fichier</b> → <b>Nouvel abonnement à un calendrier…</b></li></ol>
          <p class="xs mu" style="margin:8px 0 0">L’iPhone se met à jour tout seul (en général toutes les heures ; réglable dans Réglages → Calendrier → Comptes → Nouvelles données). Les événements se modifient dans Carnet.</p></details></div>
      <div class="card"><h3>Application</h3>${standalone ? `<p class="mu" style="margin:0">✅ Carnet est installé sur cet appareil.</p>` :
        ios ? `<p style="margin:0 0 8px">Sur iPhone ou iPad, dans <b>Safari</b> : bouton <b>Partager</b> (le carré avec une flèche) → <b>Sur l’écran d’accueil</b> → <b>Ajouter</b>.</p><p class="sm mu" style="margin:0">Indispensable sur iPhone pour recevoir les notifications. Ouvre ensuite Carnet depuis son icône et active les notifications ici.</p>`
        : `<p style="margin:0 0 10px">Installe Carnet comme une application, avec son icône, sur ton ordinateur ou ton téléphone.</p><button class="btn" id="inst">Installer Carnet</button><p class="sm mu" style="margin:8px 0 0">Sur Mac avec Safari : menu Fichier → Ajouter au Dock. Sur Android : menu ⋮ → Installer l’application.</p>`}</div>
      <div class="card"><h3>Compte</h3><div class="stack"><button class="btn gh" id="pw">Changer de mot de passe</button><button class="btn gh" id="lo">Se déconnecter</button><button class="btn danger" id="del">Supprimer mon compte</button></div></div>
    </div></div>`;
    const reload = () => VIEWS.reglages.render(el);
    $("#ics", el).onclick = safe(async () => {
      const r = await api("/me/ics");
      $("#icsBox", el).innerHTML = `<div class="addrow" style="margin:0"><input class="f" readonly value="${esc(r.url)}" aria-label="Lien d’abonnement"><button class="btn" id="icp">Copier</button></div>
        <div class="row" style="margin-top:8px"><a class="btn gh sm" href="${esc(r.url)}">S’abonner sur cet appareil</a><button class="lnk mu sm" id="icr">Changer le lien</button></div>
        <p class="xs mu" style="margin:8px 0 0">Ce lien est secret : ne le partage pas. Si tu l’as partagé par erreur, change-le (l’ancien cessera de marcher).</p>`;
      $("#icp", el).onclick = async () => { try { await navigator.clipboard.writeText(r.url); toast("Lien copié"); } catch { $("#icsBox input", el).select(); } };
      const rs = $("#icr", el); rs.onclick = safe(async () => { if (!confirmBtn(rs, "Sûr ? L’ancien lien ne marchera plus")) return; await api("/me/ics/reset", { method: "POST" }); toast("Nouveau lien créé"); $("#ics", el)?.click(); reload(); });
    });
    const savePrefs = safe(async (prefs) => { await api("/me", { method: "PATCH", body: { prefs } }); Object.assign(S.me.prefs, prefs); toast("Enregistré"); });
    $("#cats", el).onchange = (e) => { const i = e.target.closest("[data-p]"); if (i) savePrefs({ [i.dataset.p]: i.checked }); };
    $$("[data-n]", el).forEach((s) => (s.onchange = () => savePrefs({ [s.dataset.n]: Number(s.value) })));
    const on = $("#pon", el); if (on) on.onclick = safe(async () => { on.disabled = true; try { await enablePush(); toast("Notifications activées 🔔"); reload(); } finally { on.disabled = false; } });
    const off = $("#poff", el); if (off) off.onclick = safe(async () => { await disablePush(); toast("Désactivées sur cet appareil"); reload(); });
    const pt = $("#pt", el); if (pt) pt.onclick = safe(async () => { const r = await api("/push/test", { method: "POST" }); toast(`Notification envoyée (${r.devices} appareil${r.devices > 1 ? "s" : ""})`); });
    const inst = $("#inst", el); if (inst) inst.onclick = async () => { if (installEvt) { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; } else toast("Utilise le menu de ton navigateur : « Installer » ou « Ajouter à l’écran d’accueil »."); };
    $$("input[name=color]", el).forEach((r) => (r.onchange = () => $$("input[name=color]+span", el).forEach((s) => (s.style.outline = s.previousElementSibling.checked ? "2px solid var(--ink)" : "0"))));
    $("#pf", el).onsubmit = safe(async (e) => { e.preventDefault(); const f = e.target; await api("/me", { method: "PATCH", body: { first: f.first.value, last: f.last.value, color: f.color.value } }); toast("Profil enregistré"); location.reload(); });
    $("#lo", el).onclick = safe(async () => { await disablePush().catch(() => {}); await api("/auth/logout", { method: "POST" }); location.hash = ""; location.reload(); });
    $("#pw", el).onclick = () => {
      const m = modal(`${mh("Changer de mot de passe")}<form class="stack" id="wf"><label class="fl">Mot de passe actuel<input class="f" type="password" name="o" required autocomplete="current-password"></label><label class="fl">Nouveau mot de passe (8 caractères minimum)<input class="f" type="password" name="n" required minlength="8" autocomplete="new-password"></label><div class="mf"><button type="button" class="btn gh" data-close>Annuler</button><button class="btn">Changer</button></div></form>`);
      $("#wf", m).onsubmit = safe(async (e) => { e.preventDefault(); await api("/me", { method: "PATCH", body: { oldPassword: e.target.o.value, newPassword: e.target.n.value } }); m.close(); toast("Mot de passe changé"); });
    };
    $("#del", el).onclick = () => {
      const m = modal(`${mh("Supprimer mon compte")}<p>Tout sera effacé définitivement : agendas, tâches, projets que tu as créés, messages, souvenirs et photos.</p><form class="stack" id="xf"><label class="fl">Confirme avec ton mot de passe<input class="f" type="password" name="p" required autocomplete="current-password"></label><div class="mf"><button type="button" class="btn gh" data-close>Annuler</button><button class="btn danger">Supprimer définitivement</button></div></form>`);
      $("#xf", m).onsubmit = safe(async (e) => { e.preventDefault(); await api("/me", { method: "DELETE", body: { password: e.target.p.value } }); location.hash = ""; location.reload(); });
    };
  },
};
})();
