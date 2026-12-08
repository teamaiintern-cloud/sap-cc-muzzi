-- Assistant lead requests are written only by the backend service role.
-- There are intentionally no anon/authenticated policies for these tables.
create table if not exists public.assistant_leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  conversation_id text,
  name text not null,
  email text not null,
  company text,
  phone text,
  message text,
  consent boolean not null default false check (consent = true),
  consent_version text not null,
  page_path text,
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now()
);

create index if not exists assistant_leads_created_at_idx
  on public.assistant_leads (created_at desc);
create index if not exists assistant_leads_email_idx
  on public.assistant_leads (lower(email));

alter table public.assistant_leads enable row level security;
revoke all on public.assistant_leads from anon, authenticated;
grant all on public.assistant_leads to service_role;

create table if not exists public.assistant_feedback (
  id uuid primary key default gen_random_uuid(),
  conversation_id text,
  message_id text,
  rating text check (rating in ('up', 'down')),
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists assistant_feedback_created_at_idx
  on public.assistant_feedback (created_at desc);

alter table public.assistant_feedback enable row level security;
revoke all on public.assistant_feedback from anon, authenticated;
grant all on public.assistant_feedback to service_role;
