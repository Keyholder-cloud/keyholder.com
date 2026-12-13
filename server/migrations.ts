// Database migrations, applied in order at start-up (server/db.ts → migrate). Never edit one that has
// shipped: add a new one instead. Statements are separated by a semicolon at the end of a line.

export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: '001_init',
    sql: `
create table users (
  id uuid primary key,
  email text not null,
  name text not null default '',
  password_hash text,
  google_sub text unique,
  role text not null default 'owner' check (role in ('owner', 'admin', 'support')),
  email_verified_at timestamptz,
  created_at timestamptz not null default now(),
  last_login_at timestamptz,
  last_seen_at timestamptz,
  disabled_at timestamptz
);
create unique index users_email_key on users (lower(email));

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  ip text,
  user_agent text
);
create index sessions_user on sessions (user_id);

create table auth_tokens (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('verify', 'reset', 'invite')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index auth_tokens_user on auth_tokens (user_id);

create table accounts (
  id uuid primary key,
  owner_id uuid not null unique references users(id) on delete cascade,
  plan text not null default 'starter' check (plan in ('starter', 'landlord')),
  trial_ends date,
  credit_cents integer not null default 0,
  notes jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table account_state (
  account_id uuid primary key references accounts(id) on delete cascade,
  revision integer not null,
  schema_version integer not null,
  data jsonb not null,
  summary jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by text not null default 'app'
);

create table account_state_history (
  account_id uuid not null references accounts(id) on delete cascade,
  revision integer not null,
  data jsonb not null,
  saved_at timestamptz not null default now(),
  saved_by text not null,
  primary key (account_id, revision)
);

create table message_deliveries (
  account_id uuid not null references accounts(id) on delete cascade,
  message_id text not null,
  created_at timestamptz not null default now(),
  primary key (account_id, message_id)
);

create table outbox (
  id uuid primary key,
  account_id uuid references accounts(id) on delete set null,
  kind text not null,
  to_email text not null,
  to_name text,
  reply_to text,
  subject text not null,
  text_body text not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'logged', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  provider text,
  provider_id text,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  send_after timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_due on outbox (status, send_after);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor text not null,
  account_id uuid,
  scope text not null default 'app',
  action text not null,
  detail text not null default '',
  ip text
);
create index audit_at on audit_log (at desc);
create index audit_account on audit_log (account_id, at desc);

create table support_tickets (
  id text primary key,
  account_id uuid references accounts(id) on delete set null,
  user_id uuid references users(id) on delete set null,
  email text not null,
  name text not null default '',
  subject text not null,
  category text not null default 'question',
  priority text not null default 'normal',
  status text not null default 'open',
  assignee text not null default '',
  messages jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table announcements (
  id text primary key,
  text text not null,
  where_shown text not null check (where_shown in ('website', 'app', 'both')),
  tone text not null check (tone in ('info', 'warning')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by text not null default ''
);

create table data_requests (
  id uuid primary key,
  account_id uuid,
  email text not null,
  kind text not null check (kind in ('copy', 'delete')),
  status text not null default 'to do',
  received date not null default current_date,
  done_at timestamptz
);

create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table system_errors (
  id uuid primary key,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  area text not null,
  message text not null,
  count integer not null default 1,
  resolved_at timestamptz
);
create unique index system_errors_open on system_errors (area, message) where resolved_at is null;

create table job_runs (
  job text primary key,
  last_run_at timestamptz not null,
  detail text not null default ''
);
`,
  },
  {
    id: '002_super_user',
    sql: `
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('owner', 'super', 'admin', 'support'));
alter table accounts add column if not exists unit_price_cents integer;

create table promotions (
  id uuid primary key,
  code text not null,
  kind text not null check (kind in ('percent', 'amount')),
  value integer not null check (value > 0),
  months integer not null default 1 check (months between 1 and 36),
  ends_on date,
  max_uses integer check (max_uses is null or max_uses > 0),
  uses integer not null default 0,
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create unique index promotions_code_key on promotions (upper(code));

create table secrets (
  name text primary key,
  ciphertext text not null,
  last4 text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);
`,
  },
  {
    id: '003_bank_items',
    sql: `
create table bank_items (
  id uuid primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  item_id text not null unique,
  access_token text not null,
  institution text not null default 'Bank',
  accounts jsonb not null default '[]',
  cursor text,
  status text not null default 'connected',
  error text,
  last_sync timestamptz,
  created_at timestamptz not null default now()
);
create index bank_items_account on bank_items (account_id);

create table valuation_cache (
  key text primary key,
  result jsonb not null,
  fetched_at timestamptz not null default now()
);
`,
  },
  {
    // An email can carry an official form: which form and what goes in it (the PDF is made when the email is sent).
    id: '004_outbox_attachment',
    sql: `alter table outbox add column attachment jsonb;`,
  },
  {
    // Property values from Repliers were removed (owner, 2026-11-14): its saved key and cached answers go too.
    id: '005_no_property_estimates',
    sql: `delete from secrets where name like 'avm.%';
drop table if exists valuation_cache;`,
  },
  {
    // The support dashboard's Health page: problems from the removed property values service are closed.
    id: '006_close_property_value_errors',
    sql: `update system_errors set resolved_at = now() where area = 'Property values' and resolved_at is null;`,
  },
  {
    // Two-step sign-in with an authenticator app: the secret (encrypted), backup codes (hashed), trusted devices,
    // and the short-lived "password was right, now the code" step.
    id: '007_two_step_sign_in',
    sql: `alter table users add column totp_secret text;
alter table users add column totp_pending text;
alter table users add column totp_enabled_at timestamptz;
alter table users add column totp_last_step bigint;
alter table users add column backup_codes jsonb;
create table trusted_devices (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index trusted_devices_user on trusted_devices (user_id);
create table two_step_tickets (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  next text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz
);
create index two_step_tickets_user on two_step_tickets (user_id);`,
  },
  {
    // Two-step sign-in with fingerprint or face (passkeys, WebAuthn): one row per device; the pending challenge.
    id: '008_passkeys',
    sql: `create table passkeys (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  public_key text not null,
  counter bigint not null default 0,
  transports jsonb,
  name text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index passkeys_user on passkeys (user_id);
alter table users add column webauthn_challenge text;
alter table users add column webauthn_challenge_at timestamptz;
alter table two_step_tickets add column challenge text;`,
  },
  {
    // Remembered devices (two-step): a name and when each was last used, so a landlord can see and forget them.
    id: '009_remembered_devices',
    sql: `alter table trusted_devices add column id uuid;
update trusted_devices set id = gen_random_uuid() where id is null;
alter table trusted_devices add column name text not null default '';
alter table trusted_devices add column last_used_at timestamptz;`,
  },
  {
    // Go-live tidy-up (2026-11-22). No trials: Starter is free for good, so the trial date goes. Turning banks
    // off was removed, so its setting goes. Indexes for what the server looks up often: a customer's tickets
    // and emails, open tickets by date, and the daily clean-up of expired sign-in rows.
    id: '010_go_live_tidy',
    sql: `alter table accounts drop column if exists trial_ends;
delete from settings where key in ('banks', 'repair.start-fresh-v1');
create index if not exists support_tickets_account on support_tickets (account_id);
create index if not exists support_tickets_open on support_tickets (status, updated_at desc);
create index if not exists outbox_account on outbox (account_id);
create index if not exists sessions_expires on sessions (expires_at);
create index if not exists auth_tokens_expires on auth_tokens (expires_at);
create index if not exists two_step_tickets_expires on two_step_tickets (expires_at);
create index if not exists trusted_devices_expires on trusted_devices (expires_at);
create index if not exists data_requests_status on data_requests (status, received);`,
  },
  {
    // "Confirm it's you": when the session last re-checked who is there (password, Google, fingerprint or face,
    // or an app code). Adding a fingerprint/face device, removing one and clearing all data need it in the
    // last 10 minutes (signing in counts too).
    id: '011_session_verified',
    sql: `alter table sessions add column if not exists verified_at timestamptz;`,
  },
  {
    // Two-step by email: a 6-digit code sent to the account's email, for a device with no Face ID or app yet.
    // Hashed, used once, 10 minutes, at most 3 sent per sign-in.
    id: '012_two_step_email_code',
    sql: `alter table two_step_tickets add column if not exists email_code_hash text;
alter table two_step_tickets add column if not exists email_code_at timestamptz;
alter table two_step_tickets add column if not exists email_sends integer not null default 0;`,
  },
  {
    // Emails to tenants copy the landlord (cc).
    id: '013_outbox_cc',
    sql: `alter table outbox add column if not exists cc text;`,
  },
  {
    // An applicant's two pieces of ID and credit report: kept apart from the account's data (never in its history),
    // shown only to the landlord, deleted with the application.
    id: '014_application_files',
    sql: `create table if not exists application_files (
  id uuid primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  applicant_id text not null,
  kind text not null,
  label text not null,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists application_files_applicant on application_files (account_id, applicant_id);`,
  },
  {
    // Inspection photos and signatures (kept apart from the account's data), and the secure links tenants open to
    // see an inspection report or sign a lease. A link is stored only as a hash of its token.
    id: '015_docs',
    sql: `create table if not exists doc_files (
  id uuid primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  kind text not null,
  label text not null,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists doc_files_account on doc_files (account_id);
create table if not exists share_links (
  token_hash text primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  kind text not null,
  notice_id text not null,
  person text not null,
  email text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_opened_at timestamptz
);
create index if not exists share_links_notice on share_links (account_id, notice_id);`,
  },
  {
    // Everyone on a shared lease in the To line of one email (receipts, reminders, notices), not one email each.
    id: '020_outbox_also_to',
    sql: `alter table outbox add column if not exists also_to jsonb;`,
  },
  {
    // Three plans: Free (starter: 1 property, 2 units), Plus (up to 10 units), Pro (stored as 'landlord': any number of
    // units and bank connection). Prices are flat a month per account. Free accounts made before this change keep the old
    // free limit (2 properties): the date of the change is kept, and no account row is changed.
    id: '021_plans_free_plus_pro',
    sql: `alter table accounts drop constraint if exists accounts_plan_check;
alter table accounts add constraint accounts_plan_check check (plan in ('starter', 'plus', 'landlord'));
insert into settings (key, value) values ('plans.free-limit-change', jsonb_build_object('since', now())) on conflict (key) do nothing;`,
  },
  {
    // The tenant portal: who the landlord invited (one row per person on a lease), the sign-in links emailed to them
    // (stored only as a hash, used once) and their signed-in browsers. No existing table or row is changed.
    id: '022_tenant_portal',
    sql: `create table if not exists portal_invites (
  account_id uuid not null references accounts(id) on delete cascade,
  tenant_id text not null,
  email text not null,
  name text not null,
  invited_at timestamptz not null default now(),
  first_signed_in_at timestamptz,
  last_signed_in_at timestamptz,
  primary key (account_id, tenant_id, email)
);
create index if not exists portal_invites_email on portal_invites (email);
create table if not exists portal_links (
  token_hash text primary key,
  email text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists portal_sessions (
  token_hash text primary key,
  email text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists portal_sessions_email on portal_sessions (email);`,
  },
  {
    // "Email me this analysis" on the website calculators: who asked, for which calculator, and whether they ticked
    // the box for tips by email (with the exact words they agreed to). No existing table or row is changed.
    id: '023_tool_leads',
    sql: `create table if not exists tool_leads (
  id uuid primary key,
  email text not null,
  tool text not null,
  news boolean not null default false,
  news_wording text,
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);
create index if not exists tool_leads_email on tool_leads (email);
create index if not exists tool_leads_created on tool_leads (created_at);`,
  },
];
