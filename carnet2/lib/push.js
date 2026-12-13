// Notifications sur le téléphone ou l'ordinateur (push web), selon les choix de chaque personne.
import webpush from "web-push";
import { sql } from "./db";

export const DEFAULT_PREFS = {
  agenda: true, soir: true, semaine: true, matin: false, taches: true, messages: true, partages: true,
  habitudes: true, coffre: true, abonnements: true, souvenirs: true, soirHour: 21, matinHour: 8, remindMin: 30, email: false,
};
// Catégories qui peuvent aussi partir par e-mail (si la personne l'a choisi).
const EMAIL_CATS = new Set(["soir", "semaine", "matin", "agenda", "taches", "coffre", "abonnements"]);
export const emailReady = () => !!(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);
async function sendEmail(to, name, { title, body, url }) {
  const base = process.env.APP_URL || "";
  const link = base ? base.replace(/\/$/, "") + (url || "/") : null;
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;padding:24px;color:#22201c"><p style="font-size:13px;color:#8a8378;margin:0 0 8px">Carnet</p>
    <h2 style="margin:0 0 8px;font-size:20px">${esc(title)}</h2>${body ? `<p style="margin:0 0 16px;font-size:15px">${esc(body)}</p>` : ""}
    ${link ? `<a href="${esc(link)}" style="display:inline-block;background:#e8734a;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">Ouvrir Carnet</a>` : ""}
    <p style="font-size:12px;color:#8a8378;margin-top:24px">Tu reçois cet e-mail parce que tu as activé les rappels par e-mail dans Carnet (Réglages → Notifications).</p></div>`;
  const r = await fetch(process.env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email", { method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ sender: { email: process.env.EMAIL_FROM, name: "Carnet" }, to: [{ email: to, name }], subject: title, htmlContent: html, textContent: [title, body, link].filter(Boolean).join("\n\n") }) });
  if (!r.ok) throw new Error("e-mail " + r.status);
}
export const prefsOf = (u) => ({ ...DEFAULT_PREFS, ...(u?.prefs || {}) });

let configured = false;
function setup() {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:contact@carnet.app", pub, priv);
  configured = true;
  return true;
}

// Envoie une notification si la personne l'a activée pour cette catégorie. Garde aussi une trace dans l'activité.
export async function notify(userId, category, { title, body, url = "/", tag, activity = true }) {
  try {
    const [u] = await sql`select prefs, email, first_name from cn_users where id = ${userId}`;
    if (!u) return;
    if (activity && category === "partages") await sql`insert into cn_activity (user_id, text, link) values (${userId}, ${title + (body ? " · " + body : "")}, ${url})`;
    const P = prefsOf(u);
    if (P[category] === false) return;
    if (P.email && EMAIL_CATS.has(category) && emailReady()) await sendEmail(u.email, u.first_name, { title, body, url }).catch(() => {});
    if (!setup()) return;
    const subs = await sql`select id, endpoint, keys from cn_push where user_id = ${userId}`;
    const payload = JSON.stringify({ title, body, url, tag: tag || category });
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, payload, { TTL: 60 * 60 * 6 });
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await sql`delete from cn_push where id = ${s.id}`;
      }
    }));
  } catch {}
}

// N'envoie qu'une fois une notification identifiée par une clé (rappel du soir d'un jour donné, etc.).
export async function once(userId, key) {
  const r = await sql`insert into cn_sent (user_id, key) values (${userId}, ${key}) on conflict do nothing returning 1`;
  return r.length > 0;
}
