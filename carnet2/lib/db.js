// Connexion à la base Postgres (Neon en ligne, ou locale pour les tests) et création des tables.
// Toutes les tables commencent par cn_ : Carnet peut partager une base avec d'autres sites sans rien mélanger.
import postgres from "postgres";

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const local = !url || /localhost|127\.0\.0\.1/.test(url);
const g = globalThis;
export const sql =
  g.__carnetSql ||
  postgres(url || "postgres://localhost/carnet", { ssl: local ? false : "require", max: 5, idle_timeout: 20, onnotice: () => {} });
g.__carnetSql = sql;

const SCHEMA = [
  `create table if not exists cn_users (
    id serial primary key, first_name text not null, last_name text not null, email text not null unique,
    pass_hash text not null, color text not null default '#e8734a', prefs jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now())`,
  `create table if not exists cn_friends (
    a int not null references cn_users(id) on delete cascade, b int not null references cn_users(id) on delete cascade,
    status text not null default 'pending', requested_by int not null, created_at timestamptz not null default now(),
    primary key (a, b), check (a < b))`,
  `create table if not exists cn_calendars (
    id serial primary key, owner_id int not null references cn_users(id) on delete cascade, name text not null,
    color text not null default '#e8734a', kind text not null default 'local', ics_url text, last_sync timestamptz,
    sync_error text, created_at timestamptz not null default now())`,
  `create table if not exists cn_calendar_members (
    calendar_id int not null references cn_calendars(id) on delete cascade, user_id int not null references cn_users(id) on delete cascade,
    role text not null default 'edit', hidden boolean not null default false, primary key (calendar_id, user_id))`,
  `create table if not exists cn_events (
    id serial primary key, calendar_id int not null references cn_calendars(id) on delete cascade, title text not null,
    start_at timestamptz not null, end_at timestamptz not null, all_day boolean not null default false, location text, notes text,
    freq text, until date, remind_min int default 30, ext_uid text, created_by int, updated_at timestamptz not null default now())`,
  `create index if not exists cn_events_cal_idx on cn_events(calendar_id, start_at)`,
  `create table if not exists cn_projects (
    id serial primary key, owner_id int not null references cn_users(id) on delete cascade, title text not null,
    kind text not null default 'projet', emoji text, color text not null default '#e8734a', start_date date, end_date date,
    place text, description text, notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now())`,
  `create table if not exists cn_project_members (
    project_id int not null references cn_projects(id) on delete cascade, user_id int not null references cn_users(id) on delete cascade,
    primary key (project_id, user_id))`,
  `create table if not exists cn_lists (
    id serial primary key, owner_id int not null references cn_users(id) on delete cascade, name text not null,
    color text not null default '#e8734a', project_id int references cn_projects(id) on delete cascade, created_at timestamptz not null default now())`,
  `create table if not exists cn_list_members (
    list_id int not null references cn_lists(id) on delete cascade, user_id int not null references cn_users(id) on delete cascade,
    primary key (list_id, user_id))`,
  `create table if not exists cn_tasks (
    id serial primary key, owner_id int not null references cn_users(id) on delete cascade, list_id int references cn_lists(id) on delete cascade,
    title text not null, notes text, day date, week date, due date, priority int not null default 0, done boolean not null default false,
    done_at timestamptz, done_by int, assignee_id int references cn_users(id) on delete set null, pos double precision not null default 0,
    created_at timestamptz not null default now())`,
  `create index if not exists cn_tasks_owner_idx on cn_tasks(owner_id)`,
  `create index if not exists cn_tasks_list_idx on cn_tasks(list_id)`,
  `create table if not exists cn_steps (
    id serial primary key, project_id int not null references cn_projects(id) on delete cascade, day date, time text,
    title text not null, place text, notes text, created_at timestamptz not null default now())`,
  `create table if not exists cn_expenses (
    id serial primary key, project_id int not null references cn_projects(id) on delete cascade, payer_id int not null references cn_users(id) on delete cascade,
    label text not null, amount_cents int not null, day date, shared_with int[] not null, created_at timestamptz not null default now())`,
  `create table if not exists cn_files (
    id serial primary key, owner_id int not null references cn_users(id) on delete cascade, scope text not null, ref_id int,
    name text, mime text not null, size int not null, bytes bytea not null, caption text, created_at timestamptz not null default now())`,
  `create index if not exists cn_files_ref_idx on cn_files(scope, ref_id)`,
  `create table if not exists cn_conversations (
    id serial primary key, kind text not null default 'direct', project_id int references cn_projects(id) on delete cascade,
    direct_key text unique, created_at timestamptz not null default now())`,
  `create table if not exists cn_conv_members (
    conv_id int not null references cn_conversations(id) on delete cascade, user_id int not null references cn_users(id) on delete cascade,
    last_read int not null default 0, primary key (conv_id, user_id))`,
  `create table if not exists cn_messages (
    id serial primary key, conv_id int not null references cn_conversations(id) on delete cascade, sender_id int not null references cn_users(id) on delete cascade,
    body text, file_id int, created_at timestamptz not null default now())`,
  `create index if not exists cn_messages_conv_idx on cn_messages(conv_id, id)`,
  `create table if not exists cn_memories (
    id serial primary key, user_id int not null references cn_users(id) on delete cascade, day date not null, text text,
    mood text, updated_at timestamptz not null default now(), unique (user_id, day))`,
  `create table if not exists cn_habits (
    id serial primary key, user_id int not null references cn_users(id) on delete cascade, name text not null, emoji text,
    color text not null default '#e8734a', days int[] not null default '{1,2,3,4,5,6,7}', archived boolean not null default false,
    created_at timestamptz not null default now())`,
  `create table if not exists cn_habit_checks (
    habit_id int not null references cn_habits(id) on delete cascade, day date not null, primary key (habit_id, day))`,
  `create table if not exists cn_docs (
    id serial primary key, user_id int not null references cn_users(id) on delete cascade, title text not null, category text,
    expires_on date, remind_days int not null default 30, notes text, created_at timestamptz not null default now())`,
  `create table if not exists cn_subs (
    id serial primary key, user_id int not null references cn_users(id) on delete cascade, name text not null, amount_cents int not null default 0,
    period text not null default 'month', next_date date, cancel_by date, category text, notes text, active boolean not null default true,
    created_at timestamptz not null default now())`,
  `create table if not exists cn_push (
    id serial primary key, user_id int not null references cn_users(id) on delete cascade, endpoint text not null unique,
    keys jsonb not null, ua text, created_at timestamptz not null default now())`,
  `create table if not exists cn_sent (
    user_id int not null references cn_users(id) on delete cascade, key text not null, at timestamptz not null default now(),
    primary key (user_id, key))`,
  `create table if not exists cn_activity (
    id serial primary key, user_id int not null references cn_users(id) on delete cascade, text text not null, link text,
    seen boolean not null default false, created_at timestamptz not null default now())`,
  `create index if not exists cn_activity_user_idx on cn_activity(user_id, id desc)`,
  `alter table cn_files add column if not exists blob_url text`,
  `alter table cn_files alter column bytes drop not null`,
  `alter table cn_users add column if not exists ics_token text unique`,
  `create table if not exists cn_meta (key text primary key, value text, at timestamptz not null default now())`,
];

let ready = g.__carnetReady;
export function ensureSchema() {
  if (!ready) {
    ready = (async () => {
      for (const q of SCHEMA) await sql.unsafe(q);
    })().catch((e) => {
      ready = null;
      g.__carnetReady = null;
      throw e;
    });
    g.__carnetReady = ready;
  }
  return ready;
}
