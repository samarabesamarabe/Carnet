// Toutes les routes de Carnet (/api/...), regroupées ici.
import { sql, ensureSchema } from "./db";
import { currentUser, startSession, endSession, hashPassword, checkPassword, normEmail, validEmail } from "./auth";
import { notify, once, prefsOf, DEFAULT_PREFS, emailReady } from "./push";
import { put, del } from "@vercel/blob";
import { randomBytes } from "crypto";
import { syncCalendar, normalizeIcsUrl } from "./ics";
import { dayOf, hourOf, weekdayOf, addDays, mondayOf, isDay, timeOf, TZ } from "./time";

const ok = (data = { ok: true }, status = 200) => Response.json(data, { status });
const bad = (error, status = 400) => Response.json({ error }, { status });
class HttpError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const nope = (msg = "Introuvable.", status = 404) => { throw new HttpError(msg, status); };
const str = (v, max = 300) => (v == null ? null : String(v).trim().slice(0, max) || null);
const int = (v) => (Number.isInteger(Number(v)) ? Number(v) : null);
const COLOR = /^#[0-9a-f]{6}$/i;
const color = (c, d = "#e8734a") => (COLOR.test(String(c || "")) ? c : d);
const iso = (v) => { const d = new Date(v); return isNaN(d) ? null : d; };
const dayOrNull = (v) => (isDay(v) ? v : null);
const pub = (u) => u && ({ id: u.id, first: u.first_name, last: u.last_name, name: `${u.first_name} ${u.last_name}`, color: u.color });

/* ---------------- accès ---------------- */
async function friendIds(uid) {
  const r = await sql`select case when a = ${uid} then b else a end as id from cn_friends where (a = ${uid} or b = ${uid}) and status = 'accepted'`;
  return r.map((x) => x.id);
}
async function mustBeFriend(uid, other) {
  if (!(await friendIds(uid)).includes(Number(other))) nope("Cette personne n’est pas dans tes amis.", 403);
}
async function calRole(uid, calId) {
  const [c] = await sql`select c.*, (select role from cn_calendar_members m where m.calendar_id = c.id and m.user_id = ${uid}) as mrole from cn_calendars c where c.id = ${int(calId) || 0}`;
  if (!c) return null;
  const role = c.owner_id === uid ? "owner" : c.mrole;
  return role ? { cal: c, role } : null;
}
async function projOf(uid, pid) {
  const [p] = await sql`select p.* from cn_projects p where p.id = ${int(pid) || 0}
    and (p.owner_id = ${uid} or exists (select 1 from cn_project_members m where m.project_id = p.id and m.user_id = ${uid}))`;
  return p || null;
}
async function listOf(uid, lid) {
  const [l] = await sql`select l.* from cn_lists l where l.id = ${int(lid) || 0} and (l.owner_id = ${uid}
    or exists (select 1 from cn_list_members m where m.list_id = l.id and m.user_id = ${uid})
    or (l.project_id is not null and exists (select 1 from cn_projects p where p.id = l.project_id and (p.owner_id = ${uid}
       or exists (select 1 from cn_project_members pm where pm.project_id = p.id and pm.user_id = ${uid})))))`;
  return l || null;
}
async function listMembers(l) {
  if (l.project_id) return projectMembers(l.project_id);
  const r = await sql`select user_id from cn_list_members where list_id = ${l.id}`;
  return [l.owner_id, ...r.map((x) => x.user_id)];
}
async function projectMembers(pid) {
  const [p] = await sql`select owner_id from cn_projects where id = ${pid}`;
  const r = await sql`select user_id from cn_project_members where project_id = ${pid}`;
  return [...new Set([p?.owner_id, ...r.map((x) => x.user_id)].filter(Boolean))];
}
async function taskOf(uid, tid) {
  const [t] = await sql`select * from cn_tasks where id = ${int(tid) || 0}`;
  if (!t) return null;
  if (t.list_id) return (await listOf(uid, t.list_id)) ? t : null;
  return t.owner_id === uid ? t : null;
}
const nameOf = async (uid) => { const [u] = await sql`select first_name from cn_users where id = ${uid}`; return u?.first_name || "Quelqu’un"; };

/* ---------------- événements (avec répétitions) ---------------- */
function expand(ev, from, to) {
  const s0 = new Date(ev.start_at), e0 = new Date(ev.end_at), dur = e0 - s0;
  const out = [];
  if (!ev.freq) {
    if (e0 > from && s0 < to) out.push({ s: s0, e: e0 });
    return out;
  }
  const until = ev.until ? new Date(dstr(ev.until) + "T23:59:59Z") : null;
  let i = 0, s = new Date(s0);
  // Avance rapidement pour les répétitions quotidiennes ou hebdomadaires anciennes.
  if (ev.freq === "daily" || ev.freq === "weekly") {
    const step = (ev.freq === "daily" ? 1 : 7) * 864e5;
    const skip = Math.max(0, Math.floor((from - s0 - dur) / step) - 1);
    i = skip;
  }
  while (i < 2000) {
    if (ev.freq === "daily") s = new Date(s0.getTime() + i * 864e5);
    else if (ev.freq === "weekly") s = new Date(s0.getTime() + i * 7 * 864e5);
    else if (ev.freq === "monthly") { s = new Date(s0); s.setUTCMonth(s0.getUTCMonth() + i); }
    else if (ev.freq === "yearly") { s = new Date(s0); s.setUTCFullYear(s0.getUTCFullYear() + i); }
    else break;
    i++;
    if (until && s > until) break;
    if (s >= to) break;
    const e = new Date(s.getTime() + dur);
    if (e > from) out.push({ s, e });
  }
  return out;
}
async function visibleCalendars(uid) {
  // Les agendas d'un ami prennent sa couleur de profil, pour les distinguer des miens.
  return sql`select c.*, case when c.owner_id = ${uid} then 'owner' else m.role end as role,
      case when c.owner_id = ${uid} then c.color else (select color from cn_users ou where ou.id = c.owner_id) end as view_color
    from cn_calendars c left join cn_calendar_members m on m.calendar_id = c.id and m.user_id = ${uid}
    where c.owner_id = ${uid} or m.user_id is not null order by c.id`;
}
async function syncStale(cals) {
  const stale = cals.filter((c) => c.kind === "ics" && (!c.last_sync || Date.now() - new Date(c.last_sync) > 15 * 60e3));
  if (!stale.length) return;
  await Promise.race([Promise.all(stale.map((c) => syncCalendar(c))), new Promise((r) => setTimeout(r, 8000))]);
}
async function eventsBetween(uid, from, to, { onlyCals, mine } = {}) {
  let cals = await visibleCalendars(uid);
  // mine : seulement mes agendas et ceux que je partage en modification (pas ceux que des amis me montrent).
  if (mine) cals = cals.filter((c) => c.role === "owner" || c.role === "edit");
  await syncStale(cals);
  if (onlyCals) cals = cals.filter((c) => onlyCals.includes(c.id));
  const ids = cals.map((c) => c.id);
  if (!ids.length) return [];
  const f1 = new Date(from.getTime() - 864e5), t1 = new Date(to.getTime() + 864e5); // marge pour les journées entières
  const rows = await sql`select * from cn_events where calendar_id = any(${ids})
    and ((freq is null and start_at < ${t1} and end_at > ${f1}) or (freq is not null and start_at < ${t1} and (until is null or until >= ${f1.toISOString().slice(0, 10)})))`;
  const byId = new Map(cals.map((c) => [c.id, c]));
  const out = [];
  for (const ev of rows) {
    const c = byId.get(ev.calendar_id);
    for (const o of expand(ev, f1, t1)) {
      // Une journée entière couvre la journée à l'heure de Paris.
      const rs = ev.all_day ? dayBounds(o.s.toISOString().slice(0, 10))[0] : o.s, re = ev.all_day ? dayBounds(o.e.toISOString().slice(0, 10))[0] : o.e;
      if (!(re > from && rs < to)) continue;
      // « Disponibilités seulement » : l'ami voit les créneaux pris, sans titre ni détails.
      const busy = c.role === "busy";
      out.push({ id: ev.id, cal: ev.calendar_id, color: c.view_color || c.color, calName: c.name, role: c.role, owner: c.owner_id, editable: c.kind !== "ics" && (c.role === "owner" || c.role === "edit"),
        title: busy ? "Occupé" : ev.title, start: o.s.toISOString(), end: o.e.toISOString(), allDay: ev.all_day, location: busy ? null : ev.location, notes: busy ? null : ev.notes,
        freq: ev.freq, until: dstr(ev.until), remind: ev.remind_min, seriesStart: ev.start_at, ics: c.kind === "ics", busy });
      if (out.length > 4000) break;
    }
  }
  out.sort((a, b) => (a.start < b.start ? -1 : 1));
  return out;
}
// Le début et la fin d'une journée à Paris, en heure universelle.
function dayBounds(day) {
  const guess = new Date(day + "T00:00:00Z");
  const off = (d) => { const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d); const o = Object.fromEntries(p.map((x) => [x.type, x.value])); return Date.UTC(o.year, o.month - 1, o.day, o.hour % 24, o.minute) - d.getTime(); };
  const start = new Date(guess.getTime() - off(guess));
  const next = new Date(new Date(addDays(day, 1) + "T00:00:00Z").getTime() - off(new Date(addDays(day, 1) + "T00:00:00Z")));
  return [start, next];
}

/* ---------------- tâches ---------------- */
async function taskRows(uid, where) {
  const rows = await sql`select t.*, l.name as list_name, l.color as list_color, l.project_id,
      a.first_name as a_first, a.last_name as a_last, a.color as a_color
    from cn_tasks t left join cn_lists l on l.id = t.list_id left join cn_users a on a.id = t.assignee_id
    where ${where} order by t.done, t.pos, t.id`;
  return rows.map(taskOut);
}
const taskOut = (t) => ({ id: t.id, title: t.title, notes: t.notes, day: dstr(t.day), week: dstr(t.week),
  due: dstr(t.due), done: t.done, priority: t.priority, list: t.list_id ? { id: t.list_id, name: t.list_name, color: t.list_color, project: t.project_id } : null,
  assignee: t.assignee_id ? { id: t.assignee_id, name: `${t.a_first} ${t.a_last}`, first: t.a_first, color: t.a_color } : null, pos: t.pos });
// Les colonnes « date » reviennent en minuit UTC : on lit la date telle quelle.
function dstr(v) { if (!v) return null; if (v instanceof Date) return v.toISOString().slice(0, 10); return String(v).slice(0, 10); }
async function accessibleListIds(uid) {
  const r = await sql`select l.id from cn_lists l where l.owner_id = ${uid}
    or exists (select 1 from cn_list_members m where m.list_id = l.id and m.user_id = ${uid})
    or (l.project_id is not null and exists (select 1 from cn_projects p where p.id = l.project_id and (p.owner_id = ${uid}
       or exists (select 1 from cn_project_members pm where pm.project_id = p.id and pm.user_id = ${uid}))))`;
  return r.map((x) => x.id);
}

/* ---------------- fichiers ---------------- */
const BLOB = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const MAX_FILE = 3 * 1024 * 1024, QUOTA = () => (BLOB() ? 500 : 150) * 1024 * 1024;
const MIME_OK = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/;
async function saveFile(uid, { scope, refId, name, mime, data, caption }) {
  mime = String(mime || "").toLowerCase();
  if (!MIME_OK.test(mime)) nope("Format non pris en charge (photo ou PDF).", 400);
  const bytes = Buffer.from(String(data || ""), "base64");
  if (!bytes.length) nope("Fichier vide.", 400);
  if (bytes.length > MAX_FILE) nope("Fichier trop lourd (3 Mo maximum).", 400);
  const [{ used }] = await sql`select coalesce(sum(size), 0)::bigint as used from cn_files where owner_id = ${uid}`;
  if (Number(used) + bytes.length > QUOTA()) nope(`Tu as atteint ${BLOB() ? 500 : 150} Mo de fichiers : supprime-en quelques-uns.`, 400);
  let blobUrl = null;
  if (BLOB()) {
    // Photos rangées dans Vercel Blob (adresse aléatoire, jamais montrée : tout passe par /api/files avec vérification des droits).
    const ext = mime === "application/pdf" ? "pdf" : mime.split("/")[1].replace("jpeg", "jpg");
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 12000);
      const b = await Promise.race([
        put(`carnet/${uid}/${randomBytes(16).toString("hex")}.${ext}`, bytes, { access: "public", contentType: mime, addRandomSuffix: true, abortSignal: ctl.signal }),
        new Promise((_, ko) => setTimeout(() => ko(new Error("délai dépassé")), 13000)),
      ]).finally(() => clearTimeout(tm));
      blobUrl = b.url;
    } catch (e) {
      console.error("Vercel Blob indisponible, fichier gardé dans la base :", e.message);
    }
  }
  const [f] = await sql`insert into cn_files (owner_id, scope, ref_id, name, mime, size, bytes, blob_url, caption) values (${uid}, ${scope}, ${refId}, ${str(name, 120)}, ${mime}, ${bytes.length}, ${blobUrl ? null : bytes}, ${blobUrl}, ${str(caption, 300)}) returning id`;
  return f.id;
}
async function canSeeFile(uid, f) {
  if (f.owner_id === uid) return true;
  if (f.scope === "project") return !!(await projOf(uid, f.ref_id));
  if (f.scope === "message") {
    const [m] = await sql`select 1 from cn_messages msg join cn_conv_members cm on cm.conv_id = msg.conv_id where msg.id = ${f.ref_id} and cm.user_id = ${uid}`;
    return !!m;
  }
  return false;
}

/* ---------------- conversations ---------------- */
async function convOf(uid, cid) {
  const [c] = await sql`select c.* from cn_conversations c join cn_conv_members m on m.conv_id = c.id where c.id = ${int(cid) || 0} and m.user_id = ${uid}`;
  return c || null;
}
async function ensureProjectConv(pid) {
  let [c] = await sql`select id from cn_conversations where project_id = ${pid}`;
  if (!c) [c] = await sql`insert into cn_conversations (kind, project_id) values ('project', ${pid}) returning id`;
  for (const u of await projectMembers(pid)) await sql`insert into cn_conv_members (conv_id, user_id) values (${c.id}, ${u}) on conflict do nothing`;
  return c.id;
}

/* ---------------- routes ---------------- */
const R = [];
const route = (method, pattern, fn, opts = {}) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
  R.push({ method, re, keys, fn, ...opts });
};

// --- comptes ---
route("POST", "/auth/signup", async ({ body }) => {
  const first = str(body.first, 40), last = str(body.last, 40), email = normEmail(body.email), pw = String(body.password || "");
  if (!first || !last) return bad("Indique ton prénom et ton nom.");
  if (!validEmail(email)) return bad("Adresse e-mail invalide.");
  if (pw.length < 8) return bad("Mot de passe : 8 caractères minimum.");
  const [dup] = await sql`select 1 from cn_users where email = ${email}`;
  if (dup) return bad("Un compte existe déjà avec cet e-mail. Connecte-toi.", 409);
  const colors = ["#e8734a", "#4a90e2", "#3fb68b", "#9b6bd6", "#e5a93c", "#e0577a", "#3aa7b8"];
  const [u] = await sql`insert into cn_users (first_name, last_name, email, pass_hash, color) values (${first}, ${last}, ${email}, ${await hashPassword(pw)}, ${colors[Math.floor(Math.random() * colors.length)]}) returning id`;
  await sql`insert into cn_calendars (owner_id, name, color) values (${u.id}, 'Mon agenda', '#e8734a')`;
  await startSession(u.id);
  return ok({ ok: true });
}, { public: true });
route("POST", "/auth/login", async ({ body }) => {
  const [u] = await sql`select id, pass_hash from cn_users where email = ${normEmail(body.email)}`;
  if (!u || !(await checkPassword(String(body.password || ""), u.pass_hash))) return bad("E-mail ou mot de passe incorrect.", 401);
  await startSession(u.id);
  return ok();
}, { public: true });
route("POST", "/auth/logout", async () => { await endSession(); return ok(); }, { public: true });

route("GET", "/me", async ({ user }) => {
  if (!user) return ok({ user: null });
  const [{ unread }] = await sql`select coalesce(sum((select count(*) from cn_messages m where m.conv_id = cm.conv_id and m.id > cm.last_read and m.sender_id <> ${user.id})), 0)::int as unread from cn_conv_members cm where cm.user_id = ${user.id}`;
  const [{ reqs }] = await sql`select count(*)::int as reqs from cn_friends where (a = ${user.id} or b = ${user.id}) and status = 'pending' and requested_by <> ${user.id}`;
  const [{ act }] = await sql`select count(*)::int as act from cn_activity where user_id = ${user.id} and not seen`;
  return ok({ user: { ...pub(user), email: user.email, prefs: prefsOf(user) }, vapid: process.env.VAPID_PUBLIC_KEY || null, emailReady: emailReady(), blob: BLOB(), unread, requests: reqs, activity: act });
}, { public: true });
route("PATCH", "/me", async ({ user, body }) => {
  const first = str(body.first, 40) || user.first_name, last = str(body.last, 40) || user.last_name;
  const prefs = { ...prefsOf(user) };
  if (body.prefs && typeof body.prefs === "object") {
    for (const k of Object.keys(DEFAULT_PREFS)) if (k in body.prefs) prefs[k] = typeof DEFAULT_PREFS[k] === "number" ? Math.max(0, Math.min(k === "remindMin" ? 1440 : 23, Number(body.prefs[k]) || 0)) : !!body.prefs[k];
    if (Array.isArray(body.prefs.hiddenCals)) prefs.hiddenCals = body.prefs.hiddenCals.map(Number).filter(Number.isInteger).slice(0, 100);
    if (Array.isArray(body.prefs.weekView)) prefs.weekView = body.prefs.weekView;
  }
  if (body.newPassword) {
    const [u] = await sql`select pass_hash from cn_users where id = ${user.id}`;
    if (!(await checkPassword(String(body.oldPassword || ""), u.pass_hash))) return bad("Mot de passe actuel incorrect.");
    if (String(body.newPassword).length < 8) return bad("Nouveau mot de passe : 8 caractères minimum.");
    await sql`update cn_users set pass_hash = ${await hashPassword(String(body.newPassword))} where id = ${user.id}`;
  }
  await sql`update cn_users set first_name = ${first}, last_name = ${last}, color = ${color(body.color, user.color)}, prefs = ${sql.json(prefs)} where id = ${user.id}`;
  return ok();
});
route("DELETE", "/me", async ({ user, body }) => {
  const [u] = await sql`select pass_hash from cn_users where id = ${user.id}`;
  if (!(await checkPassword(String(body.password || ""), u.pass_hash))) return bad("Mot de passe incorrect.");
  await sql`delete from cn_users where id = ${user.id}`;
  await endSession();
  return ok();
});

// --- amis ---
route("GET", "/friends", async ({ user }) => {
  const rows = await sql`select f.status, f.requested_by, u.* from cn_friends f join cn_users u on u.id = case when f.a = ${user.id} then f.b else f.a end
    where f.a = ${user.id} or f.b = ${user.id} order by u.first_name`;
  return ok({
    friends: rows.filter((r) => r.status === "accepted").map(pub),
    incoming: rows.filter((r) => r.status === "pending" && r.requested_by !== user.id).map(pub),
    outgoing: rows.filter((r) => r.status === "pending" && r.requested_by === user.id).map(pub),
  });
});
route("POST", "/friends", async ({ user, body }) => {
  const [o] = await sql`select id, first_name from cn_users where email = ${normEmail(body.email)}`;
  if (!o) return bad("Aucun compte Carnet avec cet e-mail. Ton ami doit d’abord créer son compte.", 404);
  if (o.id === user.id) return bad("C’est ton propre e-mail !");
  const [a, b] = [Math.min(user.id, o.id), Math.max(user.id, o.id)];
  const [f] = await sql`select * from cn_friends where a = ${a} and b = ${b}`;
  if (f?.status === "accepted") return bad("Vous êtes déjà amis.");
  if (f && f.requested_by !== user.id) {
    await sql`update cn_friends set status = 'accepted' where a = ${a} and b = ${b}`;
    await notify(o.id, "partages", { title: `${user.first_name} a accepté ta demande d’ami`, url: "/#amis" });
    return ok({ accepted: true });
  }
  await sql`insert into cn_friends (a, b, requested_by) values (${a}, ${b}, ${user.id}) on conflict do nothing`;
  await notify(o.id, "partages", { title: `${user.first_name} ${user.last_name} veut t’ajouter en ami`, body: "Ouvre Carnet pour accepter.", url: "/#amis" });
  return ok({ sent: true });
});
route("POST", "/friends/:id/accept", async ({ user, params }) => {
  const o = int(params.id); const [a, b] = [Math.min(user.id, o), Math.max(user.id, o)];
  const r = await sql`update cn_friends set status = 'accepted' where a = ${a} and b = ${b} and requested_by <> ${user.id} returning 1`;
  if (!r.length) return bad("Demande introuvable.", 404);
  await notify(o, "partages", { title: `${user.first_name} a accepté ta demande d’ami`, url: "/#amis" });
  return ok();
});
route("DELETE", "/friends/:id", async ({ user, params }) => {
  const o = int(params.id) || 0; const [a, b] = [Math.min(user.id, o), Math.max(user.id, o)];
  await sql`delete from cn_friends where a = ${a} and b = ${b}`;
  return ok();
});
route("GET", "/activity", async ({ user }) => {
  const rows = await sql`select id, text, link, seen, created_at from cn_activity where user_id = ${user.id} order by id desc limit 40`;
  await sql`update cn_activity set seen = true where user_id = ${user.id} and not seen`;
  return ok({ items: rows });
});

// --- agendas ---
route("GET", "/calendars", async ({ user }) => {
  const cals = await visibleCalendars(user.id);
  await syncStale(cals);
  const fresh = await visibleCalendars(user.id);
  const mem = await sql`select m.calendar_id, m.role, u.* from cn_calendar_members m join cn_users u on u.id = m.user_id where m.calendar_id = any(${fresh.map((c) => c.id)})`;
  const owners = await sql`select * from cn_users where id = any(${[...new Set(fresh.map((c) => c.owner_id))]})`;
  return ok({ calendars: fresh.map((c) => ({ id: c.id, name: c.name, color: c.view_color || c.color, kind: c.kind, role: c.role, icsUrl: c.role === "owner" ? c.ics_url : null,
    lastSync: c.last_sync, syncError: c.sync_error, owner: pub(owners.find((o) => o.id === c.owner_id)),
    members: mem.filter((m) => m.calendar_id === c.id).map((m) => ({ ...pub(m), role: m.role })) })) });
});
route("POST", "/calendars", async ({ user, body }) => {
  const name = str(body.name, 60);
  if (!name) return bad("Donne un nom à l’agenda.");
  let ics = null;
  if (body.icsUrl) { ics = normalizeIcsUrl(body.icsUrl); if (!ics) return bad("Lien de calendrier invalide (il commence par webcal:// ou https://)."); }
  const [{ n }] = await sql`select count(*)::int as n from cn_calendars where owner_id = ${user.id}`;
  if (n >= 30) return bad("30 agendas maximum.");
  const [c] = await sql`insert into cn_calendars (owner_id, name, color, kind, ics_url) values (${user.id}, ${name}, ${color(body.color)}, ${ics ? "ics" : "local"}, ${ics}) returning *`;
  if (ics) { await syncCalendar(c, { force: true }); const [x] = await sql`select sync_error from cn_calendars where id = ${c.id}`; if (x.sync_error) return ok({ id: c.id, warning: "Agenda ajouté, mais le lien ne répond pas : " + x.sync_error }); }
  return ok({ id: c.id });
});
route("PATCH", "/calendars/:id", async ({ user, params, body }) => {
  const a = await calRole(user.id, params.id); if (!a || a.role !== "owner") nope("Agenda introuvable.");
  let ics = a.cal.ics_url;
  if (a.cal.kind === "ics" && body.icsUrl) { ics = normalizeIcsUrl(body.icsUrl); if (!ics) return bad("Lien de calendrier invalide."); }
  await sql`update cn_calendars set name = ${str(body.name, 60) || a.cal.name}, color = ${color(body.color, a.cal.color)}, ics_url = ${ics} where id = ${a.cal.id}`;
  if (ics !== a.cal.ics_url) await syncCalendar({ ...a.cal, ics_url: ics }, { force: true });
  return ok();
});
route("POST", "/calendars/:id/sync", async ({ user, params }) => {
  const a = await calRole(user.id, params.id); if (!a) nope("Agenda introuvable.");
  await syncCalendar(a.cal, { force: true });
  const [x] = await sql`select sync_error, last_sync from cn_calendars where id = ${a.cal.id}`;
  return x.sync_error ? bad("Synchronisation impossible : " + x.sync_error, 502) : ok({ lastSync: x.last_sync });
});
route("DELETE", "/calendars/:id", async ({ user, params }) => {
  const a = await calRole(user.id, params.id); if (!a) nope("Agenda introuvable.");
  if (a.role === "owner") {
    const [{ n }] = await sql`select count(*)::int as n from cn_calendars where owner_id = ${user.id} and kind = 'local'`;
    if (a.cal.kind === "local" && n <= 1) return bad("Garde au moins un agenda à toi.");
    await sql`delete from cn_calendars where id = ${a.cal.id}`;
  } else await sql`delete from cn_calendar_members where calendar_id = ${a.cal.id} and user_id = ${user.id}`;
  return ok();
});
route("POST", "/calendars/:id/share", async ({ user, params, body }) => {
  const a = await calRole(user.id, params.id); if (!a || a.role !== "owner") nope("Agenda introuvable.");
  const uid = int(body.userId); await mustBeFriend(user.id, uid);
  const role = shareRole(body.role, a.cal);
  await sql`insert into cn_calendar_members (calendar_id, user_id, role) values (${a.cal.id}, ${uid}, ${role}) on conflict (calendar_id, user_id) do update set role = excluded.role`;
  await notify(uid, "partages", { title: `${user.first_name} a partagé un agenda avec toi`, body: a.cal.name, url: "/#agenda" });
  return ok();
});
// Partager d'un coup tous mes agendas (perso et iCloud) avec un ami.
route("POST", "/calendars/share-all", async ({ user, body }) => {
  const uid = int(body.userId); await mustBeFriend(user.id, uid);
  const cals = await sql`select * from cn_calendars where owner_id = ${user.id}`;
  for (const c of cals) {
    const role = shareRole(body.role === "edit" ? "view" : body.role, c);
    await sql`insert into cn_calendar_members (calendar_id, user_id, role) values (${c.id}, ${uid}, ${role}) on conflict (calendar_id, user_id) do update set role = excluded.role`;
  }
  await notify(uid, "partages", { title: `${user.first_name} a partagé son agenda avec toi`, body: body.role === "busy" ? "Tu vois ses disponibilités." : `${cals.length} agenda${cals.length > 1 ? "s" : ""}`, url: "/#agenda" });
  return ok({ count: cals.length });
});
route("POST", "/calendars/unshare-all", async ({ user, body }) => {
  await sql`delete from cn_calendar_members where user_id = ${int(body.userId) || 0} and calendar_id in (select id from cn_calendars where owner_id = ${user.id})`;
  return ok();
});
route("DELETE", "/calendars/:id/share/:uid", async ({ user, params }) => {
  const a = await calRole(user.id, params.id); if (!a || a.role !== "owner") nope("Agenda introuvable.");
  await sql`delete from cn_calendar_members where calendar_id = ${a.cal.id} and user_id = ${int(params.uid) || 0}`;
  return ok();
});

// --- abonnement iCal : les agendas Carnet dans l'app Calendrier de l'iPhone ---
route("GET", "/me/ics", async ({ user, req }) => {
  let [u] = await sql`select ics_token from cn_users where id = ${user.id}`;
  if (!u.ics_token) [u] = await sql`update cn_users set ics_token = ${randomBytes(18).toString("base64url")} where id = ${user.id} returning ics_token`;
  const host = (process.env.APP_URL || new URL(req.url).origin).replace(/^https?:\/\//, "").replace(/\/$/, "");
  return ok({ url: `webcal://${host}/api/ics/${u.ics_token}.ics`, https: `https://${host}/api/ics/${u.ics_token}.ics` });
});
route("POST", "/me/ics/reset", async ({ user }) => {
  await sql`update cn_users set ics_token = ${randomBytes(18).toString("base64url")} where id = ${user.id}`;
  return ok();
});
const icsEsc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (d) => new Date(d).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsDate = (d) => dstr(d).replace(/-/g, "");
const fold = (line) => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); };
route("GET", "/ics/:token", async ({ params }) => {
  const token = String(params.token).replace(/\.ics$/, "");
  const [u] = token.length >= 20 ? await sql`select id from cn_users where ics_token = ${token}` : [];
  if (!u) return new Response("Introuvable", { status: 404 });
  // Seulement les agendas Carnet (pas les calendriers iCloud, déjà sur l'iPhone).
  const cals = (await visibleCalendars(u.id)).filter((c) => c.kind === "local");
  const ids = cals.map((c) => c.id);
  const evs = ids.length ? await sql`select * from cn_events where calendar_id = any(${ids}) and (end_at > now() - interval '90 days' or freq is not null) limit 3000` : [];
  const byCal = Object.fromEntries(cals.map((c) => [c.id, c]));
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Carnet//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Carnet", "X-WR-TIMEZONE:Europe/Paris", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  for (const e of evs) {
    L.push("BEGIN:VEVENT", `UID:carnet-${e.id}@carnet`, `DTSTAMP:${icsTime(e.updated_at)}`, `LAST-MODIFIED:${icsTime(e.updated_at)}`);
    if (e.all_day) L.push(`DTSTART;VALUE=DATE:${icsDate(e.start_at)}`, `DTEND;VALUE=DATE:${icsDate(e.end_at)}`);
    else L.push(`DTSTART:${icsTime(e.start_at)}`, `DTEND:${icsTime(e.end_at)}`);
    if (e.freq) L.push(`RRULE:FREQ=${e.freq.toUpperCase()}${e.until ? ";UNTIL=" + dstr(e.until).replace(/-/g, "") + "T225959Z" : ""}`);
    const cal = byCal[e.calendar_id], busy = cal?.role === "busy";
    L.push(fold(`SUMMARY:${icsEsc(busy ? "Occupé" : e.title)}`));
    if (e.location && !busy) L.push(fold(`LOCATION:${icsEsc(e.location)}`));
    if (busy) e.notes = null;
    L.push(fold(`DESCRIPTION:${icsEsc([e.notes, cal ? "Agenda Carnet : " + cal.name : ""].filter(Boolean).join("\n"))}`));
    if (cal) L.push(fold(`CATEGORIES:${icsEsc(cal.name)}`));
    if (e.remind_min !== null && e.remind_min !== undefined && !e.all_day && (cal?.role === "owner" || cal?.role === "edit")) L.push("BEGIN:VALARM", "ACTION:DISPLAY", fold(`DESCRIPTION:${icsEsc(e.title)}`), `TRIGGER:-PT${e.remind_min}M`, "END:VALARM");
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return new Response(L.join("\r\n") + "\r\n", { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-cache" } });
}, { public: true });

// --- événements ---
route("GET", "/events", async ({ user, query }) => {
  const from = iso(query.from), to = iso(query.to);
  if (!from || !to || to - from > 400 * 864e5 || to <= from) return bad("Période invalide.");
  return ok({ events: await eventsBetween(user.id, from, to) });
});
function eventFields(body, prev = {}) {
  const title = str(body.title, 200) ?? prev.title;
  const allDay = body.allDay ?? prev.all_day ?? false;
  const s = iso(body.start ?? prev.start_at), e = iso(body.end ?? prev.end_at);
  if (!title) nope("Donne un titre à l’événement.", 400);
  if (!s || !e || e < s) nope("Dates invalides.", 400);
  const freq = body.freq !== undefined ? (["daily", "weekly", "monthly", "yearly"].includes(body.freq) ? body.freq : null) : prev.freq ?? null;
  const until = body.until !== undefined ? dayOrNull(body.until) : prev.until ? dstr(prev.until) : null;
  const remind = body.remind !== undefined ? (body.remind === null || body.remind === "" ? null : Math.max(0, Math.min(10080, Number(body.remind) || 0))) : prev.remind_min ?? 30;
  return { title, all_day: !!allDay, start_at: s, end_at: e, location: body.location !== undefined ? str(body.location, 200) : prev.location ?? null,
    notes: body.notes !== undefined ? str(body.notes, 4000) : prev.notes ?? null, freq, until, remind_min: remind };
}
function shareRole(role, cal) {
  if (role === "busy") return "busy";
  if (role === "edit" && cal.kind !== "ics") return "edit";
  return "view";
}
async function tellCalendar(user, calId, text, title) {
  const mem = await sql`select user_id from cn_calendar_members where calendar_id = ${calId}`;
  const [c] = await sql`select owner_id, name from cn_calendars where id = ${calId}`;
  for (const u of [c.owner_id, ...mem.map((m) => m.user_id)]) if (u !== user.id) await notify(u, "partages", { title: `${user.first_name} ${text}`, body: `${title} · ${c.name}`, url: "/#agenda" });
}
route("POST", "/events", async ({ user, body }) => {
  const a = await calRole(user.id, body.calendarId);
  if (!a || !["owner", "edit"].includes(a.role) || a.cal.kind === "ics") return bad("Tu ne peux pas modifier cet agenda.", 403);
  const f = eventFields(body);
  const [ev] = await sql`insert into cn_events ${sql({ ...f, calendar_id: a.cal.id, created_by: user.id })} returning id`;
  await tellCalendar(user, a.cal.id, "a ajouté un événement", f.title);
  return ok({ id: ev.id });
});
async function editableEvent(uid, id) {
  const [ev] = await sql`select * from cn_events where id = ${int(id) || 0}`;
  if (!ev) nope("Événement introuvable.");
  const a = await calRole(uid, ev.calendar_id);
  if (!a || !["owner", "edit"].includes(a.role) || a.cal.kind === "ics") nope("Tu ne peux pas modifier cet événement.", 403);
  return { ev, a };
}
route("PATCH", "/events/:id", async ({ user, params, body }) => {
  const { ev } = await editableEvent(user.id, params.id);
  let calId = ev.calendar_id;
  if (body.calendarId && Number(body.calendarId) !== ev.calendar_id) {
    const b = await calRole(user.id, body.calendarId);
    if (!b || !["owner", "edit"].includes(b.role) || b.cal.kind === "ics") return bad("Tu ne peux pas déplacer l’événement dans cet agenda.", 403);
    calId = b.cal.id;
  }
  const f = eventFields(body, ev);
  await sql`update cn_events set ${sql({ ...f, calendar_id: calId, updated_at: new Date() })} where id = ${ev.id}`;
  await tellCalendar(user, calId, "a modifié un événement", f.title);
  return ok();
});
route("DELETE", "/events/:id", async ({ user, params }) => {
  const { ev } = await editableEvent(user.id, params.id);
  await sql`delete from cn_events where id = ${ev.id}`;
  return ok();
});

// --- listes et tâches ---
route("GET", "/lists", async ({ user }) => {
  const ids = await accessibleListIds(user.id);
  const lists = ids.length ? await sql`select l.*, p.title as project_title,
      (select count(*) from cn_tasks t where t.list_id = l.id and not t.done)::int as open,
      (select count(*) from cn_tasks t where t.list_id = l.id)::int as total
    from cn_lists l left join cn_projects p on p.id = l.project_id where l.id = any(${ids}) order by l.project_id nulls first, l.id` : [];
  const mem = ids.length ? await sql`select m.list_id, u.* from cn_list_members m join cn_users u on u.id = m.user_id where m.list_id = any(${ids})` : [];
  const owners = lists.length ? await sql`select * from cn_users where id = any(${[...new Set(lists.map((l) => l.owner_id))]})` : [];
  return ok({ lists: lists.map((l) => ({ id: l.id, name: l.name, color: l.color, project: l.project_id ? { id: l.project_id, title: l.project_title } : null, open: l.open, total: l.total,
    mine: l.owner_id === user.id, owner: pub(owners.find((o) => o.id === l.owner_id)), members: mem.filter((m) => m.list_id === l.id).map(pub) })) });
});
route("POST", "/lists", async ({ user, body }) => {
  const name = str(body.name, 60); if (!name) return bad("Donne un nom à la liste.");
  const [l] = await sql`insert into cn_lists (owner_id, name, color) values (${user.id}, ${name}, ${color(body.color)}) returning id`;
  for (const uid of (Array.isArray(body.members) ? body.members : []).map(int).filter(Boolean).slice(0, 30)) {
    if ((await friendIds(user.id)).includes(uid)) { await sql`insert into cn_list_members values (${l.id}, ${uid}) on conflict do nothing`; await notify(uid, "partages", { title: `${user.first_name} a partagé une liste avec toi`, body: name, url: "/#taches/liste/" + l.id }); }
  }
  return ok({ id: l.id });
});
route("PATCH", "/lists/:id", async ({ user, params, body }) => {
  const l = await listOf(user.id, params.id); if (!l || l.project_id) nope("Liste introuvable.");
  await sql`update cn_lists set name = ${str(body.name, 60) || l.name}, color = ${color(body.color, l.color)} where id = ${l.id}`;
  return ok();
});
route("DELETE", "/lists/:id", async ({ user, params }) => {
  const l = await listOf(user.id, params.id); if (!l || l.project_id) nope("Liste introuvable.");
  if (l.owner_id === user.id) await sql`delete from cn_lists where id = ${l.id}`;
  else await sql`delete from cn_list_members where list_id = ${l.id} and user_id = ${user.id}`;
  return ok();
});
route("POST", "/lists/:id/share", async ({ user, params, body }) => {
  const l = await listOf(user.id, params.id); if (!l || l.project_id || l.owner_id !== user.id) nope("Liste introuvable.");
  const uid = int(body.userId); await mustBeFriend(user.id, uid);
  await sql`insert into cn_list_members values (${l.id}, ${uid}) on conflict do nothing`;
  await notify(uid, "partages", { title: `${user.first_name} a partagé une liste avec toi`, body: l.name, url: "/#taches/liste/" + l.id });
  return ok();
});
route("DELETE", "/lists/:id/share/:uid", async ({ user, params }) => {
  const l = await listOf(user.id, params.id); if (!l || l.owner_id !== user.id) nope("Liste introuvable.");
  await sql`delete from cn_list_members where list_id = ${l.id} and user_id = ${int(params.uid) || 0}`;
  return ok();
});
route("GET", "/tasks", async ({ user, query }) => {
  const uid = user.id;
  if (query.list) {
    const l = await listOf(uid, query.list); if (!l) nope("Liste introuvable.");
    return ok({ tasks: await taskRows(uid, sql`t.list_id = ${l.id}`) });
  }
  const lists = await accessibleListIds(uid);
  if (query.scope === "day" && isDay(query.day)) {
    const d = query.day;
    return ok({ tasks: await taskRows(uid, sql`((t.list_id is null and t.owner_id = ${uid} and (t.day = ${d} or (t.due = ${d} and t.day is null)))
      or (t.list_id = any(${lists}) and (t.day = ${d} or t.due = ${d}) and (t.assignee_id is null or t.assignee_id = ${uid})))`) });
  }
  if (query.scope === "week" && isDay(query.week)) {
    const w = mondayOf(query.week), end = addDays(w, 6);
    return ok({ tasks: await taskRows(uid, sql`((t.list_id is null and t.owner_id = ${uid} and (t.week = ${w} or (t.due between ${w} and ${end} and t.day is null)))
      or (t.list_id = any(${lists}) and t.due between ${w} and ${end} and (t.assignee_id is null or t.assignee_id = ${uid})))`) });
  }
  if (query.scope === "general") return ok({ tasks: await taskRows(uid, sql`t.list_id is null and t.owner_id = ${uid} and t.day is null and t.week is null and t.due is null`) });
  if (query.scope === "deadlines") {
    const d = dayOf(), end = addDays(d, Math.min(60, Number(query.days) || 14));
    return ok({ tasks: await taskRows(uid, sql`not t.done and t.due is not null and t.due <= ${end}
      and ((t.list_id is null and t.owner_id = ${uid}) or (t.list_id = any(${lists}) and (t.assignee_id is null or t.assignee_id = ${uid})))`) });
  }
  if (query.scope === "late") {
    const d = dayOf();
    return ok({ tasks: await taskRows(uid, sql`not t.done and t.list_id is null and t.owner_id = ${uid} and ((t.day < ${d}) or (t.week < ${mondayOf(d)} and t.day is null))`) });
  }
  return bad("Précise quelles tâches afficher.");
});
route("POST", "/tasks", async ({ user, body }) => {
  const title = str(body.title, 300); if (!title) return bad("Écris la tâche.");
  let listId = null;
  if (body.listId) { const l = await listOf(user.id, body.listId); if (!l) return bad("Liste introuvable.", 404); listId = l.id; }
  let assignee = int(body.assigneeId);
  if (assignee && assignee !== user.id) { if (!listId) assignee = null; else if (!(await listMembers(await listOf(user.id, listId))).includes(assignee)) assignee = null; }
  const day = dayOrNull(body.day), week = body.week && isDay(body.week) ? mondayOf(body.week) : null;
  const [{ m }] = await sql`select coalesce(max(pos), 0) as m from cn_tasks where owner_id = ${user.id}`;
  const [t] = await sql`insert into cn_tasks (owner_id, list_id, title, notes, day, week, due, priority, assignee_id, pos)
    values (${user.id}, ${listId}, ${title}, ${str(body.notes, 2000)}, ${day}, ${day ? null : week}, ${dayOrNull(body.due)}, ${Math.max(0, Math.min(2, int(body.priority) || 0))}, ${assignee || null}, ${Number(m) + 1}) returning id`;
  if (listId) {
    const l = await listOf(user.id, listId);
    for (const u of await listMembers(l)) if (u !== user.id) {
      if (assignee === u) await notify(u, "taches", { title: `${user.first_name} t’a confié une tâche`, body: title, url: l.project_id ? "/#projets/" + l.project_id : "/#taches/liste/" + l.id });
      else await notify(u, "partages", { title: `${user.first_name} a ajouté une tâche`, body: `${title} · ${l.name}`, url: l.project_id ? "/#projets/" + l.project_id : "/#taches/liste/" + l.id, activity: true });
    }
  }
  return ok({ id: t.id });
});
route("PATCH", "/tasks/:id", async ({ user, params, body }) => {
  const t = await taskOf(user.id, params.id); if (!t) nope("Tâche introuvable.");
  const f = {};
  if (body.title !== undefined) { f.title = str(body.title, 300); if (!f.title) return bad("Écris la tâche."); }
  if (body.notes !== undefined) f.notes = str(body.notes, 2000);
  if (body.day !== undefined) { f.day = dayOrNull(body.day); if (f.day) f.week = null; }
  if (body.week !== undefined) { f.week = body.week && isDay(body.week) ? mondayOf(body.week) : null; if (f.week) f.day = null; }
  if (body.due !== undefined) f.due = dayOrNull(body.due);
  if (body.priority !== undefined) f.priority = Math.max(0, Math.min(2, int(body.priority) || 0));
  if (body.pos !== undefined && Number.isFinite(Number(body.pos))) f.pos = Number(body.pos);
  if (body.done !== undefined) { f.done = !!body.done; f.done_at = f.done ? new Date() : null; f.done_by = f.done ? user.id : null; }
  if (body.assigneeId !== undefined && t.list_id) {
    const l = await listOf(user.id, t.list_id); const a = int(body.assigneeId);
    f.assignee_id = a && (await listMembers(l)).includes(a) ? a : null;
    if (f.assignee_id && f.assignee_id !== user.id && f.assignee_id !== t.assignee_id) await notify(f.assignee_id, "taches", { title: `${user.first_name} t’a confié une tâche`, body: t.title, url: l.project_id ? "/#projets/" + l.project_id : "/#taches/liste/" + l.id });
  }
  if (body.listId !== undefined && t.owner_id === user.id) {
    if (!body.listId) f.list_id = null; else { const l = await listOf(user.id, body.listId); if (!l) return bad("Liste introuvable.", 404); f.list_id = l.id; }
  }
  if (!Object.keys(f).length) return ok();
  await sql`update cn_tasks set ${sql(f)} where id = ${t.id}`;
  return ok();
});
route("DELETE", "/tasks/:id", async ({ user, params }) => {
  const t = await taskOf(user.id, params.id); if (!t) nope("Tâche introuvable.");
  await sql`delete from cn_tasks where id = ${t.id}`;
  return ok();
});

// --- projets ---
const projOut = (p) => ({ id: p.id, title: p.title, kind: p.kind, emoji: p.emoji, color: p.color, start: dstr(p.start_date), end: dstr(p.end_date), place: p.place,
  description: p.description, notes: p.notes, ownerId: p.owner_id, updatedAt: p.updated_at });
route("GET", "/projects", async ({ user }) => {
  const ps = await sql`select p.*, (select id from cn_files f where f.scope = 'project' and f.ref_id = p.id and f.mime like 'image/%' order by f.id limit 1) as cover,
      (select count(*) from cn_tasks t join cn_lists l on l.id = t.list_id where l.project_id = p.id and not t.done)::int as open
    from cn_projects p where p.owner_id = ${user.id} or exists (select 1 from cn_project_members m where m.project_id = p.id and m.user_id = ${user.id})
    order by coalesce(p.start_date, '2999-01-01'), p.id desc`;
  const mem = ps.length ? await sql`select x.project_id, u.* from (select id as project_id, owner_id as user_id from cn_projects where id = any(${ps.map((p) => p.id)})
      union select project_id, user_id from cn_project_members where project_id = any(${ps.map((p) => p.id)})) x join cn_users u on u.id = x.user_id` : [];
  return ok({ projects: ps.map((p) => ({ ...projOut(p), cover: p.cover, open: p.open, members: mem.filter((m) => m.project_id === p.id).map(pub) })) });
});
function projFields(body, prev = {}) {
  const title = body.title !== undefined ? str(body.title, 100) : prev.title;
  if (!title) nope("Donne un nom au projet.", 400);
  const kinds = ["voyage", "projet", "evenement", "autre"];
  return { title, kind: body.kind !== undefined ? (kinds.includes(body.kind) ? body.kind : "projet") : prev.kind || "projet",
    emoji: body.emoji !== undefined ? str(body.emoji, 8) : prev.emoji ?? null, color: body.color !== undefined ? color(body.color) : prev.color || "#e8734a",
    start_date: body.start !== undefined ? dayOrNull(body.start) : prev.start_date ?? null, end_date: body.end !== undefined ? dayOrNull(body.end) : prev.end_date ?? null,
    place: body.place !== undefined ? str(body.place, 160) : prev.place ?? null, description: body.description !== undefined ? str(body.description, 2000) : prev.description ?? null,
    notes: body.notes !== undefined ? str(body.notes, 20000) : prev.notes ?? null };
}
route("POST", "/projects", async ({ user, body }) => {
  const f = projFields(body);
  const [p] = await sql`insert into cn_projects ${sql({ ...f, owner_id: user.id })} returning id`;
  await sql`insert into cn_lists (owner_id, name, project_id, color) values (${user.id}, ${f.title}, ${p.id}, ${f.color})`;
  const friends = await friendIds(user.id);
  for (const uid of (Array.isArray(body.members) ? body.members : []).map(int).filter((x) => friends.includes(x)).slice(0, 30)) {
    await sql`insert into cn_project_members values (${p.id}, ${uid}) on conflict do nothing`;
    await notify(uid, "partages", { title: `${user.first_name} t’a ajouté au projet « ${f.title} »`, url: "/#projets/" + p.id });
  }
  await ensureProjectConv(p.id);
  return ok({ id: p.id });
});
route("GET", "/projects/:id", async ({ user, params }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  const members = await sql`select * from cn_users where id = any(${await projectMembers(p.id)})`;
  const [list] = await sql`select id from cn_lists where project_id = ${p.id}`;
  const tasks = list ? await taskRows(user.id, sql`t.list_id = ${list.id}`) : [];
  const steps = await sql`select * from cn_steps where project_id = ${p.id} order by day nulls last, time nulls first, id`;
  const exps = await sql`select * from cn_expenses where project_id = ${p.id} order by day desc nulls last, id desc`;
  const files = await sql`select id, name, mime, caption, owner_id, created_at from cn_files where scope = 'project' and ref_id = ${p.id} order by id desc`;
  const convId = await ensureProjectConv(p.id);
  // Qui doit combien : chacun paie sa part de chaque dépense.
  const bal = Object.fromEntries(members.map((m) => [m.id, 0]));
  for (const e of exps) {
    const share = e.shared_with.filter((x) => x in bal);
    if (!share.length) continue;
    bal[e.payer_id] = (bal[e.payer_id] || 0) + e.amount_cents;
    const part = Math.floor(e.amount_cents / share.length);
    share.forEach((u, i) => { bal[u] -= part + (i < e.amount_cents - part * share.length ? 1 : 0); });
  }
  const debts = []; // remboursements simples : le plus endetté rembourse le plus créditeur
  const pos = Object.entries(bal).filter(([, v]) => v > 0).map(([k, v]) => [Number(k), v]).sort((a, b) => b[1] - a[1]);
  const neg = Object.entries(bal).filter(([, v]) => v < 0).map(([k, v]) => [Number(k), -v]).sort((a, b) => b[1] - a[1]);
  while (pos.length && neg.length) {
    const amt = Math.min(pos[0][1], neg[0][1]);
    debts.push({ from: neg[0][0], to: pos[0][0], cents: amt });
    pos[0][1] -= amt; neg[0][1] -= amt;
    if (!pos[0][1]) pos.shift();
    if (!neg[0][1]) neg.shift();
  }
  return ok({ project: projOut(p), members: members.map(pub), listId: list?.id, tasks, convId,
    steps: steps.map((s) => ({ id: s.id, day: dstr(s.day), time: s.time, title: s.title, place: s.place, notes: s.notes })),
    expenses: exps.map((e) => ({ id: e.id, label: e.label, cents: e.amount_cents, payer: e.payer_id, day: dstr(e.day), shared: e.shared_with })),
    total: exps.reduce((s, e) => s + e.amount_cents, 0), balances: bal, debts,
    files: files.map((f) => ({ id: f.id, name: f.name, mime: f.mime, caption: f.caption, by: f.owner_id, at: f.created_at })) });
});
route("PATCH", "/projects/:id", async ({ user, params, body }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  const f = projFields(body, p);
  await sql`update cn_projects set ${sql({ ...f, updated_at: new Date() })} where id = ${p.id}`;
  if (f.title !== p.title || f.color !== p.color) await sql`update cn_lists set name = ${f.title}, color = ${f.color} where project_id = ${p.id}`;
  return ok();
});
route("DELETE", "/projects/:id", async ({ user, params }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  if (p.owner_id === user.id) await sql`delete from cn_projects where id = ${p.id}`;
  else { await sql`delete from cn_project_members where project_id = ${p.id} and user_id = ${user.id}`; await sql`delete from cn_conv_members where user_id = ${user.id} and conv_id in (select id from cn_conversations where project_id = ${p.id})`; }
  return ok();
});
route("POST", "/projects/:id/members", async ({ user, params, body }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  const uid = int(body.userId); await mustBeFriend(user.id, uid);
  await sql`insert into cn_project_members values (${p.id}, ${uid}) on conflict do nothing`;
  await ensureProjectConv(p.id);
  await notify(uid, "partages", { title: `${user.first_name} t’a ajouté au projet « ${p.title} »`, url: "/#projets/" + p.id });
  return ok();
});
route("DELETE", "/projects/:id/members/:uid", async ({ user, params }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  const uid = int(params.uid);
  if (p.owner_id !== user.id && uid !== user.id) return bad("Seul le créateur du projet peut retirer quelqu’un.", 403);
  await sql`delete from cn_project_members where project_id = ${p.id} and user_id = ${uid}`;
  await sql`delete from cn_conv_members where user_id = ${uid} and conv_id in (select id from cn_conversations where project_id = ${p.id})`;
  return ok();
});
route("POST", "/projects/:id/steps", async ({ user, params, body }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  const title = str(body.title, 200); if (!title) return bad("Donne un titre à l’étape.");
  const [s] = await sql`insert into cn_steps (project_id, day, time, title, place, notes) values (${p.id}, ${dayOrNull(body.day)}, ${str(body.time, 20)}, ${title}, ${str(body.place, 200)}, ${str(body.notes, 2000)}) returning id`;
  return ok({ id: s.id });
});
route("PATCH", "/steps/:id", async ({ user, params, body }) => {
  const [s] = await sql`select * from cn_steps where id = ${int(params.id) || 0}`; if (!s || !(await projOf(user.id, s.project_id))) nope("Étape introuvable.");
  await sql`update cn_steps set day = ${body.day !== undefined ? dayOrNull(body.day) : s.day}, time = ${body.time !== undefined ? str(body.time, 20) : s.time},
    title = ${str(body.title, 200) || s.title}, place = ${body.place !== undefined ? str(body.place, 200) : s.place}, notes = ${body.notes !== undefined ? str(body.notes, 2000) : s.notes} where id = ${s.id}`;
  return ok();
});
route("DELETE", "/steps/:id", async ({ user, params }) => {
  const [s] = await sql`select * from cn_steps where id = ${int(params.id) || 0}`; if (!s || !(await projOf(user.id, s.project_id))) nope("Étape introuvable.");
  await sql`delete from cn_steps where id = ${s.id}`;
  return ok();
});
route("POST", "/projects/:id/expenses", async ({ user, params, body }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  const members = await projectMembers(p.id);
  const label = str(body.label, 120); const cents = Math.round(Number(String(body.amount).replace(",", ".")) * 100);
  if (!label) return bad("Indique à quoi correspond la dépense.");
  if (!Number.isFinite(cents) || cents <= 0 || cents > 10_000_000) return bad("Montant invalide.");
  const payer = members.includes(int(body.payerId)) ? int(body.payerId) : user.id;
  const shared = (Array.isArray(body.sharedWith) ? body.sharedWith.map(int) : members).filter((x) => members.includes(x));
  if (!shared.length) return bad("Choisis au moins une personne pour partager la dépense.");
  await sql`insert into cn_expenses (project_id, payer_id, label, amount_cents, day, shared_with) values (${p.id}, ${payer}, ${label}, ${cents}, ${dayOrNull(body.day)}, ${shared})`;
  return ok();
});
route("DELETE", "/expenses/:id", async ({ user, params }) => {
  const [e] = await sql`select * from cn_expenses where id = ${int(params.id) || 0}`; if (!e || !(await projOf(user.id, e.project_id))) nope("Dépense introuvable.");
  await sql`delete from cn_expenses where id = ${e.id}`;
  return ok();
});
route("POST", "/projects/:id/agenda", async ({ user, params, body }) => {
  const p = await projOf(user.id, params.id); if (!p) nope("Projet introuvable.");
  if (!p.start_date) return bad("Indique d’abord les dates du projet.");
  const a = await calRole(user.id, body.calendarId) || (await calRole(user.id, (await sql`select id from cn_calendars where owner_id = ${user.id} and kind = 'local' order by id limit 1`)[0]?.id));
  if (!a || !["owner", "edit"].includes(a.role) || a.cal.kind === "ics") return bad("Agenda introuvable.");
  const s = dstr(p.start_date), e = addDays(dstr(p.end_date || p.start_date), 1);
  await sql`insert into cn_events (calendar_id, title, start_at, end_at, all_day, location, notes, remind_min, created_by)
    values (${a.cal.id}, ${(p.emoji ? p.emoji + " " : "") + p.title}, ${s + "T00:00:00Z"}, ${e + "T00:00:00Z"}, true, ${p.place}, ${"Projet Carnet"}, ${null}, ${user.id})`;
  return ok();
});

// --- fichiers et photos ---
route("POST", "/files", async ({ user, body }) => {
  const scope = body.scope;
  let ref = null;
  if (scope === "project") { const p = await projOf(user.id, body.refId); if (!p) return bad("Projet introuvable.", 404); ref = p.id; }
  else if (scope === "memory") {
    if (!isDay(body.day)) return bad("Jour invalide.");
    const [m] = await sql`insert into cn_memories (user_id, day) values (${user.id}, ${body.day}) on conflict (user_id, day) do update set updated_at = now() returning id`;
    ref = m.id;
  } else if (scope === "doc") { const [d] = await sql`select id from cn_docs where id = ${int(body.refId) || 0} and user_id = ${user.id}`; if (!d) return bad("Document introuvable.", 404); ref = d.id; }
  else return bad("Type de fichier inconnu.");
  const id = await saveFile(user.id, { ...body, scope, refId: ref });
  if (scope === "project") {
    const p = await projOf(user.id, ref);
    for (const u of await projectMembers(p.id)) if (u !== user.id) await notify(u, "partages", { title: `${user.first_name} a ajouté une photo`, body: p.title, url: "/#projets/" + p.id });
  }
  return ok({ id });
});
route("GET", "/files/:id", async ({ user, params }) => {
  const [f] = await sql`select * from cn_files where id = ${int(params.id) || 0}`;
  if (!f || !(await canSeeFile(user.id, f))) return new Response("Introuvable", { status: 404 });
  let data = f.bytes;
  if (f.blob_url) { const r = await fetch(f.blob_url); if (!r.ok) return new Response("Introuvable", { status: 404 }); data = await r.arrayBuffer(); }
  return new Response(data, { headers: { "Content-Type": f.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${f.mime === "application/pdf" ? "inline" : "inline"}; filename="${encodeURIComponent(f.name || "fichier")}"` } });
});
route("PATCH", "/files/:id", async ({ user, params, body }) => {
  const [f] = await sql`select * from cn_files where id = ${int(params.id) || 0}`;
  if (!f || !(await canSeeFile(user.id, f))) nope("Fichier introuvable.");
  await sql`update cn_files set caption = ${str(body.caption, 300)} where id = ${f.id}`;
  return ok();
});
route("DELETE", "/files/:id", async ({ user, params }) => {
  const [f] = await sql`select * from cn_files where id = ${int(params.id) || 0}`;
  if (!f) nope("Fichier introuvable.");
  let can = f.owner_id === user.id;
  if (!can && f.scope === "project") { const p = await projOf(user.id, f.ref_id); can = p && p.owner_id === user.id; }
  if (!can) return bad("Seule la personne qui a ajouté ce fichier peut le supprimer.", 403);
  if (f.blob_url) await del(f.blob_url).catch(() => {});
  await sql`delete from cn_files where id = ${f.id}`;
  return ok();
});

// --- messages ---
route("GET", "/conversations", async ({ user }) => {
  const rows = await sql`select c.id, c.kind, c.project_id, cm.last_read, p.title as project_title, p.emoji as project_emoji,
      (select json_build_object('id', m.id, 'body', m.body, 'file', m.file_id, 'sender', m.sender_id, 'at', m.created_at) from cn_messages m where m.conv_id = c.id order by m.id desc limit 1) as last,
      (select count(*) from cn_messages m where m.conv_id = c.id and m.id > cm.last_read and m.sender_id <> ${user.id})::int as unread
    from cn_conversations c join cn_conv_members cm on cm.conv_id = c.id and cm.user_id = ${user.id} left join cn_projects p on p.id = c.project_id`;
  const mem = rows.length ? await sql`select cm.conv_id, u.* from cn_conv_members cm join cn_users u on u.id = cm.user_id where cm.conv_id = any(${rows.map((r) => r.id)})` : [];
  const out = rows.map((r) => ({ id: r.id, kind: r.kind, project: r.project_id ? { id: r.project_id, title: r.project_title, emoji: r.project_emoji } : null, last: r.last, unread: r.unread,
    members: mem.filter((m) => m.conv_id === r.id).map(pub) }))
    .filter((c) => c.kind === "project" || c.last || true)
    .sort((a, b) => (new Date(b.last?.at || 0)) - (new Date(a.last?.at || 0)));
  return ok({ conversations: out });
});
route("POST", "/conversations", async ({ user, body }) => {
  const o = int(body.userId); await mustBeFriend(user.id, o);
  const key = [Math.min(user.id, o), Math.max(user.id, o)].join(":");
  let [c] = await sql`select id from cn_conversations where direct_key = ${key}`;
  if (!c) {
    [c] = await sql`insert into cn_conversations (kind, direct_key) values ('direct', ${key}) on conflict (direct_key) do update set kind = 'direct' returning id`;
    await sql`insert into cn_conv_members (conv_id, user_id) values (${c.id}, ${user.id}), (${c.id}, ${o}) on conflict do nothing`;
  }
  return ok({ id: c.id });
});
route("GET", "/conversations/:id/messages", async ({ user, params, query }) => {
  const c = await convOf(user.id, params.id); if (!c) nope("Conversation introuvable.");
  const after = int(query.after) || 0, before = int(query.before) || 0;
  const rows = before
    ? await sql`select * from cn_messages where conv_id = ${c.id} and id < ${before} order by id desc limit 60`
    : after ? await sql`select * from cn_messages where conv_id = ${c.id} and id > ${after} order by id asc limit 200`
    : await sql`select * from cn_messages where conv_id = ${c.id} order by id desc limit 60`;
  const msgs = (before || !after ? rows.reverse() : rows).map((m) => ({ id: m.id, body: m.body, file: m.file_id, sender: m.sender_id, at: m.created_at }));
  const last = msgs.length ? msgs[msgs.length - 1].id : 0;
  if (last && !before) await sql`update cn_conv_members set last_read = greatest(last_read, ${last}) where conv_id = ${c.id} and user_id = ${user.id}`;
  const reads = await sql`select user_id, last_read from cn_conv_members where conv_id = ${c.id}`;
  return ok({ messages: msgs, reads: Object.fromEntries(reads.map((r) => [r.user_id, r.last_read])) });
});
route("POST", "/conversations/:id/messages", async ({ user, params, body }) => {
  const c = await convOf(user.id, params.id); if (!c) nope("Conversation introuvable.");
  const text = str(body.body, 4000);
  if (!text && !body.file) return bad("Message vide.");
  const [m] = await sql`insert into cn_messages (conv_id, sender_id, body) values (${c.id}, ${user.id}, ${text}) returning id, created_at`;
  if (body.file) {
    try { const fid = await saveFile(user.id, { ...body.file, scope: "message", refId: m.id }); await sql`update cn_messages set file_id = ${fid} where id = ${m.id}`; }
    catch (e) { await sql`delete from cn_messages where id = ${m.id}`; throw e; }
  }
  await sql`update cn_conv_members set last_read = ${m.id} where conv_id = ${c.id} and user_id = ${user.id}`;
  const others = await sql`select user_id from cn_conv_members where conv_id = ${c.id} and user_id <> ${user.id}`;
  const [p] = c.project_id ? await sql`select title from cn_projects where id = ${c.project_id}` : [null];
  for (const o of others) await notify(o.user_id, "messages", { title: p ? `${user.first_name} · ${p.title}` : `${user.first_name} ${user.last_name}`, body: text || "📷 Photo", url: "/#messages/" + c.id, tag: "conv-" + c.id, activity: false });
  return ok({ id: m.id });
});

// --- souvenirs ---
route("GET", "/memories", async ({ user, query }) => {
  if (!isDay(query.from) || !isDay(query.to)) return bad("Période invalide.");
  const rows = await sql`select m.*, coalesce((select json_agg(json_build_object('id', f.id, 'caption', f.caption) order by f.id) from cn_files f where f.scope = 'memory' and f.ref_id = m.id), '[]') as photos
    from cn_memories m where m.user_id = ${user.id} and m.day between ${query.from} and ${query.to} order by m.day`;
  return ok({ memories: rows.map((m) => ({ day: dstr(m.day), text: m.text, mood: m.mood, photos: m.photos })).filter((m) => m.text || m.mood || m.photos.length) });
});
route("GET", "/memories/onthisday", async ({ user, query }) => {
  const d = isDay(query.day) ? query.day : dayOf();
  const rows = await sql`select m.*, coalesce((select json_agg(f.id order by f.id) from cn_files f where f.scope = 'memory' and f.ref_id = m.id), '[]') as photos
    from cn_memories m where m.user_id = ${user.id} and to_char(m.day, 'MM-DD') = ${d.slice(5)} and m.day < ${d} order by m.day desc limit 5`;
  return ok({ memories: rows.map((m) => ({ day: dstr(m.day), text: m.text, mood: m.mood, photos: m.photos })).filter((m) => m.text || m.photos.length) });
});
route("PUT", "/memories/:day", async ({ user, params, body }) => {
  if (!isDay(params.day)) return bad("Jour invalide.");
  await sql`insert into cn_memories (user_id, day, text, mood) values (${user.id}, ${params.day}, ${str(body.text, 8000)}, ${str(body.mood, 8)})
    on conflict (user_id, day) do update set text = excluded.text, mood = excluded.mood, updated_at = now()`;
  return ok();
});

// --- habitudes ---
route("GET", "/habits", async ({ user, query }) => {
  const to = isDay(query.to) ? query.to : dayOf(), from = isDay(query.from) ? query.from : addDays(to, -90);
  const hs = await sql`select * from cn_habits where user_id = ${user.id} and not archived order by id`;
  const checks = hs.length ? await sql`select habit_id, day from cn_habit_checks where habit_id = any(${hs.map((h) => h.id)}) and day between ${addDays(from, -370)} and ${to}` : [];
  return ok({ habits: hs.map((h) => {
    const days = checks.filter((c) => c.habit_id === h.id).map((c) => dstr(c.day)).sort();
    const set = new Set(days);
    let streak = 0, d = dayOf();
    if (!set.has(d)) d = addDays(d, -1);
    for (let i = 0; i < 400; i++) { if (!h.days.includes(weekdayOf(d))) { d = addDays(d, -1); continue; } if (set.has(d)) { streak++; d = addDays(d, -1); } else break; }
    return { id: h.id, name: h.name, emoji: h.emoji, color: h.color, days: h.days, checks: days.filter((x) => x >= from), streak };
  }) });
});
route("POST", "/habits", async ({ user, body }) => {
  const name = str(body.name, 60); if (!name) return bad("Donne un nom à l’habitude.");
  const days = (Array.isArray(body.days) ? body.days.map(int).filter((x) => x >= 1 && x <= 7) : [1, 2, 3, 4, 5, 6, 7]);
  const [h] = await sql`insert into cn_habits (user_id, name, emoji, color, days) values (${user.id}, ${name}, ${str(body.emoji, 8)}, ${color(body.color)}, ${days.length ? days : [1, 2, 3, 4, 5, 6, 7]}) returning id`;
  return ok({ id: h.id });
});
route("PATCH", "/habits/:id", async ({ user, params, body }) => {
  const [h] = await sql`select * from cn_habits where id = ${int(params.id) || 0} and user_id = ${user.id}`; if (!h) nope("Habitude introuvable.");
  const days = Array.isArray(body.days) ? body.days.map(int).filter((x) => x >= 1 && x <= 7) : h.days;
  await sql`update cn_habits set name = ${str(body.name, 60) || h.name}, emoji = ${body.emoji !== undefined ? str(body.emoji, 8) : h.emoji}, color = ${color(body.color, h.color)}, days = ${days.length ? days : h.days} where id = ${h.id}`;
  return ok();
});
route("DELETE", "/habits/:id", async ({ user, params }) => {
  await sql`delete from cn_habits where id = ${int(params.id) || 0} and user_id = ${user.id}`;
  return ok();
});
route("POST", "/habits/:id/check", async ({ user, params, body }) => {
  const [h] = await sql`select id from cn_habits where id = ${int(params.id) || 0} and user_id = ${user.id}`; if (!h) nope("Habitude introuvable.");
  const d = isDay(body.day) ? body.day : dayOf();
  if (d > dayOf()) return bad("On ne peut pas cocher un jour à venir.");
  if (body.done === false) await sql`delete from cn_habit_checks where habit_id = ${h.id} and day = ${d}`;
  else await sql`insert into cn_habit_checks values (${h.id}, ${d}) on conflict do nothing`;
  return ok();
});

// --- papiers (coffre) ---
route("GET", "/docs", async ({ user }) => {
  const rows = await sql`select d.*, coalesce((select json_agg(json_build_object('id', f.id, 'name', f.name, 'mime', f.mime) order by f.id) from cn_files f where f.scope = 'doc' and f.ref_id = d.id), '[]') as files
    from cn_docs d where d.user_id = ${user.id} order by d.expires_on nulls last, d.title`;
  return ok({ docs: rows.map((d) => ({ id: d.id, title: d.title, category: d.category, expires: dstr(d.expires_on), remindDays: d.remind_days, notes: d.notes, files: d.files })) });
});
const docFields = (b, p = {}) => { const title = b.title !== undefined ? str(b.title, 100) : p.title; if (!title) nope("Donne un nom au document.", 400);
  return { title, category: b.category !== undefined ? str(b.category, 40) : p.category ?? null, expires_on: b.expires !== undefined ? dayOrNull(b.expires) : p.expires_on ?? null,
    remind_days: b.remindDays !== undefined ? Math.max(0, Math.min(365, int(b.remindDays) ?? 30)) : p.remind_days ?? 30, notes: b.notes !== undefined ? str(b.notes, 2000) : p.notes ?? null }; };
route("POST", "/docs", async ({ user, body }) => { const [d] = await sql`insert into cn_docs ${sql({ ...docFields(body), user_id: user.id })} returning id`; return ok({ id: d.id }); });
route("PATCH", "/docs/:id", async ({ user, params, body }) => {
  const [d] = await sql`select * from cn_docs where id = ${int(params.id) || 0} and user_id = ${user.id}`; if (!d) nope("Document introuvable.");
  await sql`update cn_docs set ${sql(docFields(body, d))} where id = ${d.id}`; return ok();
});
route("DELETE", "/docs/:id", async ({ user, params }) => {
  const [d] = await sql`select id from cn_docs where id = ${int(params.id) || 0} and user_id = ${user.id}`; if (!d) nope("Document introuvable.");
  const gone = await sql`delete from cn_files where scope = 'doc' and ref_id = ${d.id} and owner_id = ${user.id} returning blob_url`;
  for (const g of gone) if (g.blob_url) await del(g.blob_url).catch(() => {});
  await sql`delete from cn_docs where id = ${d.id}`; return ok();
});

// --- abonnements ---
function nextAfter(day, period, today) {
  let d = day;
  for (let i = 0; i < 600 && d < today; i++) {
    if (period === "week") d = addDays(d, 7);
    else { const x = new Date(d + "T12:00:00Z"); if (period === "year") x.setUTCFullYear(x.getUTCFullYear() + 1); else x.setUTCMonth(x.getUTCMonth() + 1); d = x.toISOString().slice(0, 10); }
  }
  return d;
}
route("GET", "/subs", async ({ user }) => {
  const today = dayOf();
  const rows = await sql`select * from cn_subs where user_id = ${user.id} order by active desc, next_date nulls last, name`;
  for (const s of rows) {
    const nd = dstr(s.next_date);
    if (s.active && nd && nd < today) { const n = nextAfter(nd, s.period, today); await sql`update cn_subs set next_date = ${n} where id = ${s.id}`; s.next_date = n; }
  }
  const monthly = rows.filter((s) => s.active).reduce((t, s) => t + (s.period === "year" ? s.amount_cents / 12 : s.period === "week" ? s.amount_cents * 52 / 12 : s.amount_cents), 0);
  return ok({ subs: rows.map((s) => ({ id: s.id, name: s.name, cents: s.amount_cents, period: s.period, next: dstr(s.next_date), cancelBy: dstr(s.cancel_by), category: s.category, notes: s.notes, active: s.active })),
    monthlyCents: Math.round(monthly), yearlyCents: Math.round(monthly * 12) });
});
const subFields = (b, p = {}) => { const name = b.name !== undefined ? str(b.name, 80) : p.name; if (!name) nope("Donne un nom à l’abonnement.", 400);
  const cents = b.amount !== undefined ? Math.round(Number(String(b.amount).replace(",", ".")) * 100) : p.amount_cents ?? 0;
  if (!Number.isFinite(cents) || cents < 0 || cents > 10_000_000) nope("Montant invalide.", 400);
  return { name, amount_cents: cents, period: b.period !== undefined ? (["week", "month", "year"].includes(b.period) ? b.period : "month") : p.period || "month",
    next_date: b.next !== undefined ? dayOrNull(b.next) : p.next_date ?? null, cancel_by: b.cancelBy !== undefined ? dayOrNull(b.cancelBy) : p.cancel_by ?? null,
    category: b.category !== undefined ? str(b.category, 40) : p.category ?? null, notes: b.notes !== undefined ? str(b.notes, 1000) : p.notes ?? null,
    active: b.active !== undefined ? !!b.active : p.active ?? true }; };
route("POST", "/subs", async ({ user, body }) => { const [s] = await sql`insert into cn_subs ${sql({ ...subFields(body), user_id: user.id })} returning id`; return ok({ id: s.id }); });
route("PATCH", "/subs/:id", async ({ user, params, body }) => {
  const [s] = await sql`select * from cn_subs where id = ${int(params.id) || 0} and user_id = ${user.id}`; if (!s) nope("Abonnement introuvable.");
  await sql`update cn_subs set ${sql(subFields(body, s))} where id = ${s.id}`; return ok();
});
route("DELETE", "/subs/:id", async ({ user, params }) => { await sql`delete from cn_subs where id = ${int(params.id) || 0} and user_id = ${user.id}`; return ok(); });

// --- notifications ---
route("POST", "/push/subscribe", async ({ user, body }) => {
  const s = body.subscription;
  if (!s?.endpoint || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth) return bad("Abonnement invalide.");
  await sql`insert into cn_push (user_id, endpoint, keys, ua) values (${user.id}, ${s.endpoint}, ${sql.json({ p256dh: s.keys.p256dh, auth: s.keys.auth })}, ${str(body.ua, 200)})
    on conflict (endpoint) do update set user_id = excluded.user_id, keys = excluded.keys`;
  return ok();
});
route("POST", "/push/unsubscribe", async ({ user, body }) => { await sql`delete from cn_push where user_id = ${user.id} and endpoint = ${String(body.endpoint || "")}`; return ok(); });
route("POST", "/push/test", async ({ user }) => {
  const [{ n }] = await sql`select count(*)::int as n from cn_push where user_id = ${user.id}`;
  if (!n) return bad("Les notifications ne sont pas activées sur cet appareil.");
  if (!process.env.VAPID_PUBLIC_KEY) return bad("Les notifications ne sont pas configurées sur le serveur (clés VAPID manquantes).", 500);
  await notify(user.id, "test", { title: "Carnet", body: "Les notifications fonctionnent 🎉", url: "/", activity: false });
  return ok({ devices: n });
});

// --- page d'accueil : tout ce qui concerne une journée ---
route("GET", "/today", async ({ user, query }) => {
  const d = isDay(query.day) ? query.day : dayOf();
  const [s, e] = dayBounds(d);
  const lists = await accessibleListIds(user.id);
  const [events, tasks, late, deadlines] = await Promise.all([
    eventsBetween(user.id, s, e, { mine: true }),
    taskRows(user.id, sql`((t.list_id is null and t.owner_id = ${user.id} and (t.day = ${d} or (t.due = ${d} and t.day is null))) or (t.list_id = any(${lists}) and (t.day = ${d} or t.due = ${d}) and (t.assignee_id is null or t.assignee_id = ${user.id})))`),
    taskRows(user.id, sql`not t.done and t.list_id is null and t.owner_id = ${user.id} and t.day < ${d} and t.day >= ${addDays(d, -30)}`),
    taskRows(user.id, sql`not t.done and t.due is not null and t.due > ${d} and t.due <= ${addDays(d, 7)} and ((t.list_id is null and t.owner_id = ${user.id}) or (t.list_id = any(${lists}) and (t.assignee_id is null or t.assignee_id = ${user.id})))`),
  ]);
  const hs = await sql`select h.*, exists (select 1 from cn_habit_checks c where c.habit_id = h.id and c.day = ${d}) as done from cn_habits h where h.user_id = ${user.id} and not h.archived order by h.id`;
  const [mem] = await sql`select m.*, coalesce((select json_agg(json_build_object('id', f.id, 'caption', f.caption) order by f.id) from cn_files f where f.scope = 'memory' and f.ref_id = m.id), '[]') as photos from cn_memories m where m.user_id = ${user.id} and m.day = ${d}`;
  const docs = await sql`select id, title, expires_on from cn_docs where user_id = ${user.id} and expires_on is not null and expires_on <= ${addDays(d, 60)} order by expires_on`;
  const subs = await sql`select id, name, amount_cents, next_date, cancel_by from cn_subs where user_id = ${user.id} and active and ((next_date between ${d} and ${addDays(d, 7)}) or (cancel_by between ${d} and ${addDays(d, 14)})) order by next_date`;
  const projs = await sql`select id, title, emoji, start_date from cn_projects p where (p.owner_id = ${user.id} or exists (select 1 from cn_project_members m where m.project_id = p.id and m.user_id = ${user.id})) and start_date >= ${d} order by start_date limit 3`;
  return ok({ day: d, events, tasks, late, deadlines,
    habits: hs.filter((h) => h.days.includes(weekdayOf(d))).map((h) => ({ id: h.id, name: h.name, emoji: h.emoji, color: h.color, done: h.done })),
    memory: mem ? { text: mem.text, mood: mem.mood, photos: mem.photos } : null,
    docs: docs.map((x) => ({ id: x.id, title: x.title, expires: dstr(x.expires_on) })),
    subs: subs.map((x) => ({ id: x.id, name: x.name, cents: x.amount_cents, next: dstr(x.next_date), cancelBy: dstr(x.cancel_by) })),
    projects: projs.map((p) => ({ id: p.id, title: p.title, emoji: p.emoji, start: dstr(p.start_date) })) });
});

// --- tâche programmée (toutes les heures) : rappels et synchronisation ---
route("GET", "/cron/tick", async ({ req, query }) => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  if (secret && auth !== `Bearer ${secret}` && query.key !== secret) return bad("Non autorisé.", 401);
  const now = new Date(), d = dayOf(now), H = hourOf(now), tomorrow = addDays(d, 1);
  const every = Math.max(1, Math.min(60, int(query.every) || 60));
  // Quand un appel fréquent a eu lieu récemment, les appels horaires laissent les rappels d'événements à celui-ci.
  if (every < 60) await sql`insert into cn_meta (key, value, at) values ('fast_tick', ${String(every)}, now()) on conflict (key) do update set value = excluded.value, at = now()`;
  const [fast] = every < 60 ? [null] : await sql`select value from cn_meta where key = 'fast_tick' and at > now() - interval '20 minutes'`;
  const window = every < 60 ? every + 1 : 65; // minutes d'avance acceptées pour un rappel
  const stats = { users: 0, sent: 0, every };
  // Agendas abonnés : synchronisation.
  const icals = await sql`select * from cn_calendars where kind = 'ics' and (last_sync is null or last_sync < now() - interval '50 minutes')`;
  await Promise.race([Promise.all(icals.map((c) => syncCalendar(c, { force: true }))), new Promise((r) => setTimeout(r, 20000))]);
  const users = await sql`select u.* from cn_users u where exists (select 1 from cn_push p where p.user_id = u.id)`;
  for (const u of users) {
    stats.users++;
    const P = prefsOf(u);
    const send = async (key, cat, msg) => { if (P[cat] === false) return; if (await once(u.id, key)) { await notify(u.id, cat, { ...msg, activity: false }); stats.sent++; } };
    const lists = await accessibleListIds(u.id);
    // Rappels d'événements dans l'heure qui vient.
    if (P.agenda && !fast) {
      const evs = await eventsBetween(u.id, now, new Date(now.getTime() + (window + 1440 + 5) * 60e3));
      for (const ev of evs) {
        if (ev.allDay || ev.remind === null || ev.remind === undefined) continue;
        if (ev.role !== "owner" && ev.role !== "edit") continue;
        const st = new Date(ev.start);
        const remindAt = st.getTime() - (ev.remind || 0) * 60e3;
        if (remindAt > now.getTime() + window * 60e3 || st < now) continue;
        await send(`ev:${ev.id}:${ev.start}`, "agenda", { title: `${timeOf(st)} · ${ev.title}`, body: [ev.location, ev.calName].filter(Boolean).join(" · "), url: "/#agenda/" + d, tag: "ev-" + ev.id });
      }
    }
    // Rappel du soir : préparer la liste de demain.
    if (H === P.soirHour) {
      const [b0, b1] = dayBounds(tomorrow);
      const evs = (await eventsBetween(u.id, b0, b1, { mine: true })).length;
      const [{ n }] = await sql`select count(*)::int as n from cn_tasks t where not t.done and ((t.list_id is null and t.owner_id = ${u.id} and (t.day = ${tomorrow} or t.due = ${tomorrow})) or (t.list_id = any(${lists}) and t.due = ${tomorrow}))`;
      await send(`soir:${d}`, "soir", { title: "Prépare ta journée de demain", body: `${evs ? evs + " événement" + (evs > 1 ? "s" : "") : "Aucun événement"} · ${n ? n + " tâche" + (n > 1 ? "s" : "") + " prévue" + (n > 1 ? "s" : "") : "ta liste est vide"}. Ajoute ce que tu dois faire.`, url: "/#taches/jour/" + tomorrow });
      // Dimanche soir : la semaine à venir.
      if (weekdayOf(d) === 7) {
        const wk = addDays(d, 1);
        const [{ n: due }] = await sql`select count(*)::int as n from cn_tasks t where not t.done and t.due between ${wk} and ${addDays(wk, 6)} and ((t.list_id is null and t.owner_id = ${u.id}) or t.list_id = any(${lists}))`;
        const [w0] = dayBounds(wk), [, w1] = dayBounds(addDays(wk, 6));
        const evw = (await eventsBetween(u.id, w0, w1, { mine: true })).length;
        await send(`semaine:${wk}`, "semaine", { title: "Ta semaine à venir", body: `${evw} événement${evw > 1 ? "s" : ""} et ${due} échéance${due > 1 ? "s" : ""}. Prépare ta liste de la semaine.`, url: "/#taches/semaine/" + wk });
      }
      // Habitudes pas encore cochées aujourd'hui.
      const hs = await sql`select h.name, h.days from cn_habits h where h.user_id = ${u.id} and not h.archived and not exists (select 1 from cn_habit_checks c where c.habit_id = h.id and c.day = ${d})`;
      const todo = hs.filter((h) => h.days.includes(weekdayOf(d)));
      if (todo.length) await send(`habit:${d}`, "habitudes", { title: "Tes habitudes du jour", body: `Pas encore coché : ${todo.slice(0, 3).map((h) => h.name).join(", ")}${todo.length > 3 ? "…" : ""}`, url: "/#habitudes" });
    }
    // Résumé du matin et échéances du jour.
    if (H === P.matinHour) {
      const [b0, b1] = dayBounds(d);
      const evs = await eventsBetween(u.id, b0, b1, { mine: true });
      const [{ n }] = await sql`select count(*)::int as n from cn_tasks t where not t.done and ((t.list_id is null and t.owner_id = ${u.id} and (t.day = ${d} or t.due = ${d})) or (t.list_id = any(${lists}) and t.due = ${d}))`;
      await send(`matin:${d}`, "matin", { title: "Ta journée", body: `${evs.length} événement${evs.length > 1 ? "s" : ""}${evs[0] ? ` (dès ${evs[0].allDay ? "aujourd’hui" : timeOf(new Date(evs[0].start))})` : ""} · ${n} tâche${n > 1 ? "s" : ""}`, url: "/" });
      const dues = await sql`select title from cn_tasks t where not t.done and t.due = ${d} and ((t.list_id is null and t.owner_id = ${u.id}) or (t.list_id = any(${lists}) and (t.assignee_id is null or t.assignee_id = ${u.id})))`;
      if (dues.length) await send(`due:${d}`, "taches", { title: dues.length > 1 ? `${dues.length} échéances aujourd’hui` : "Échéance aujourd’hui", body: dues.slice(0, 3).map((x) => x.title).join(" · "), url: "/#taches/jour/" + d });
      // Papiers qui expirent bientôt.
      const docs = await sql`select id, title, expires_on, remind_days from cn_docs where user_id = ${u.id} and expires_on is not null and expires_on >= ${d}`;
      for (const x of docs) {
        const exp = dstr(x.expires_on);
        for (const before of [...new Set([x.remind_days, 7, 0])]) if (addDays(exp, -before) === d)
          await send(`doc:${x.id}:${exp}:${before}`, "coffre", { title: before ? `${x.title} expire dans ${before} jour${before > 1 ? "s" : ""}` : `${x.title} expire aujourd’hui`, body: "Pense à le renouveler.", url: "/#coffre" });
      }
      // Abonnements : renouvellement dans 3 jours, date limite de résiliation dans 7 jours.
      const subs = await sql`select * from cn_subs where user_id = ${u.id} and active`;
      for (const s of subs) {
        const nd = dstr(s.next_date), cb = dstr(s.cancel_by);
        if (nd && addDays(nd, -3) === d) await send(`sub:${s.id}:${nd}`, "abonnements", { title: `${s.name} se renouvelle dans 3 jours`, body: `${(s.amount_cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" })}`, url: "/#coffre/abonnements" });
        if (cb && addDays(cb, -7) === d) await send(`subc:${s.id}:${cb}`, "abonnements", { title: `Résiliation de ${s.name}`, body: "Plus que 7 jours pour résilier.", url: "/#coffre/abonnements" });
      }
    }
    // Souvenirs : il y a un an, deux ans…
    if (H === 12) {
      const [m] = await sql`select day from cn_memories m where m.user_id = ${u.id} and to_char(m.day, 'MM-DD') = ${d.slice(5)} and m.day < ${d}
        and (coalesce(m.text, '') <> '' or exists (select 1 from cn_files f where f.scope = 'memory' and f.ref_id = m.id)) order by m.day desc limit 1`;
      if (m) { const y = Number(d.slice(0, 4)) - Number(dstr(m.day).slice(0, 4)); await send(`souv:${d}`, "souvenirs", { title: `Il y a ${y} an${y > 1 ? "s" : ""}…`, body: "Un souvenir de ce jour t’attend.", url: "/#souvenirs/" + dstr(m.day) }); }
    }
  }
  await sql`delete from cn_sent where at < now() - interval '60 days'`;
  return ok({ ok: true, hour: H, ...stats });
}, { public: true });

/* ---------------- point d'entrée ---------------- */
export async function handle(req, method, path) {
  try {
    await ensureSchema();
    const p = "/" + path.join("/");
    const r = R.find((x) => x.method === method && x.re.test(p));
    if (!r) return bad("Route inconnue.", 404);
    const m = p.match(r.re);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const query = Object.fromEntries(new URL(req.url).searchParams);
    let body = {};
    if (method !== "GET" && method !== "HEAD") {
      const len = Number(req.headers.get("content-length") || 0);
      if (len > 5_000_000) return bad("Envoi trop lourd.", 413);
      body = (await req.json().catch(() => ({}))) || {};
      if (typeof body !== "object" || Array.isArray(body)) body = {};
    }
    const user = await currentUser();
    if (!r.public && !user) return bad("Connecte-toi d’abord.", 401);
    return await r.fn({ req, user, params, query, body });
  } catch (e) {
    if (e instanceof HttpError) return bad(e.message, e.status);
    console.error(e);
    return bad("Erreur du serveur. Réessaie dans un instant.", 500);
  }
}
