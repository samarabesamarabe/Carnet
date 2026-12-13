// Calendriers abonnés (iCloud, Google, Outlook…) : on lit le lien .ics et on garde les événements à jour.
import ICAL from "ical.js";
import { sql } from "./db";

export function normalizeIcsUrl(u) {
  let s = String(u || "").trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, "https://");
  if (!/^https?:\/\/[^\s]+$/i.test(s)) return null; // certaines écoles donnent encore des liens http
  try {
    const x = new URL(s);
    const host = x.hostname;
    const privateHost = host === "localhost" || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.includes(":") || host.endsWith(".internal");
    if (privateHost && !process.env.ICS_TEST_REWRITE) return null;
    return x.toString();
  } catch {
    return null;
  }
}

function parisTime(y, mo, d, h, mi, s) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(guess)).map((p) => [p.type, +p.value]));
  const offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - guess;
  return new Date(guess - offset);
}

export async function syncCalendar(cal, { force = false } = {}) {
  if (cal.kind !== "ics" || !cal.ics_url) return;
  if (!force && cal.last_sync && Date.now() - new Date(cal.last_sync).getTime() < 15 * 60 * 1000) return;
  try {
    const url = process.env.ICS_TEST_REWRITE ? cal.ics_url.replace(/^https:/, "http:") : cal.ics_url;
    const r = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Carnet/1.0", Accept: "text/calendar" }, redirect: "follow" });
    if (!r.ok) throw new Error(`le lien répond ${r.status}`);
    const text = (await r.text()).replace(/^\uFEFF/, "");
    if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error("ce lien ne renvoie pas un calendrier (vérifie que c’est bien le lien d’abonnement iCal, et qu’il marche sans être connecté)");
    if (text.length > 6_000_000) throw new Error("calendrier trop volumineux");
    const comp = new ICAL.Component(ICAL.parse(text));
    for (const tz of comp.getAllSubcomponents("vtimezone")) {
      try { ICAL.TimezoneService.register(new ICAL.Timezone(tz)); } catch {}
    }
    const from = new Date(Date.now() - 120 * 864e5), to = new Date(Date.now() + 400 * 864e5);
    const rows = [];
    const vevents = comp.getAllSubcomponents("vevent");
    const exceptions = new Map();
    for (const v of vevents) {
      const ev = new ICAL.Event(v);
      if (ev.isRecurrenceException()) {
        const k = ev.uid;
        if (!exceptions.has(k)) exceptions.set(k, []);
        exceptions.get(k).push(ev);
      }
    }
    const push = (title, s, e, allDay, location, notes, uid) => {
      if (rows.length > 6000) return;
      if (e <= from || s >= to) return;
      rows.push({ calendar_id: cal.id, title: String(title || "(sans titre)").slice(0, 300), start_at: s, end_at: e, all_day: allDay,
        location: location ? String(location).slice(0, 300) : null, notes: notes ? String(notes).slice(0, 4000) : null, ext_uid: String(uid || "").slice(0, 300), remind_min: allDay ? null : 30 });
    };
    const toDate = (t) => {
      if (t.isDate) return new Date(Date.UTC(t.year, t.month - 1, t.day));
      // Heure sans fuseau connu (fréquent dans les emplois du temps d'école) : on la lit en heure de Paris.
      const tzid = t.zone && t.zone.tzid;
      if (!tzid || tzid === "floating") return parisTime(t.year, t.month, t.day, t.hour, t.minute, t.second);
      return t.toJSDate();
    };
    for (const v of vevents) {
      const ev = new ICAL.Event(v);
      if (ev.isRecurrenceException()) continue;
      if (v.getFirstPropertyValue("status") === "CANCELLED") continue;
      const allDay = ev.startDate.isDate;
      if (ev.isRecurring()) {
        for (const ex of exceptions.get(ev.uid) || []) ev.relateException(ex);
        const it = ev.iterator();
        let next, n = 0;
        while ((next = it.next()) && n < 800) {
          n++;
          const st = toDate(next);
          if (st > to) break;
          const det = ev.getOccurrenceDetails(next);
          const s = toDate(det.startDate), e = toDate(det.endDate);
          if (e < from) continue;
          push(det.item.summary, s, e, allDay, det.item.location, det.item.description, ev.uid + "#" + s.toISOString());
        }
      } else {
        const s = toDate(ev.startDate);
        const e = ev.endDate ? toDate(ev.endDate) : new Date(s.getTime() + (allDay ? 864e5 : 3600e3));
        push(ev.summary, s, e, allDay, ev.location, ev.description, ev.uid);
      }
    }
    await sql.begin(async (tx) => {
      await tx`delete from cn_events where calendar_id = ${cal.id}`;
      for (let i = 0; i < rows.length; i += 400) {
        const part = rows.slice(i, i + 400);
        await tx`insert into cn_events ${tx(part, "calendar_id", "title", "start_at", "end_at", "all_day", "location", "notes", "ext_uid", "remind_min")}`;
      }
      await tx`update cn_calendars set last_sync = now(), sync_error = null where id = ${cal.id}`;
    });
  } catch (e) {
    await sql`update cn_calendars set last_sync = now(), sync_error = ${String(e.message || e).slice(0, 200)} where id = ${cal.id}`;
  }
}
