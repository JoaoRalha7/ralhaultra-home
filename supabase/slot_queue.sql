-- Slot request queue ("!slot name" in chat). Run in the DASHBOARD Supabase project (the one with slots / bonus_hunts). Safe to run more than once.

create table if not exists public.slot_requests (
  id            bigint generated always as identity primary key,
  slot_name     text not null,
  provider      text,
  image_url     text,
  rtp           numeric,
  max_win       numeric,
  requested_by  text not null,                       -- twitch login, lowercase
  status        text not null default 'queued' check (status in ('queued','playing','done','skipped')),
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);
create index if not exists slot_requests_status_idx on public.slot_requests (status, created_at);

-- one row, id = 'main'
create table if not exists public.slot_queue_config (
  id            text primary key default 'main',
  open          boolean not null default true,       -- accepting new requests
  max_per_user  integer not null default 2,          -- requests a person may have in the queue at once, counting the one playing (mods ignore it)
  access        text not null default 'everyone' check (access in ('everyone','sub','vip','mod')),
  max_queue     integer not null default 30
);
insert into public.slot_queue_config (id) values ('main') on conflict (id) do nothing;

-- same access model as the other dashboard tables (bonus_hunts, giveaway_state...): the anon key reads and writes.
alter table public.slot_requests     enable row level security;
alter table public.slot_queue_config enable row level security;
drop policy if exists slot_requests_all on public.slot_requests;
create policy slot_requests_all on public.slot_requests for all using (true) with check (true);
drop policy if exists slot_queue_config_all on public.slot_queue_config;
create policy slot_queue_config_all on public.slot_queue_config for all using (true) with check (true);

-- live updates for the overlay and the dashboard
do $$
declare t text;
begin
  foreach t in array array['slot_requests','slot_queue_config'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- When a bonus is written in the bonus hunt, the matching request is finished and the next one starts playing.
-- (fires on insert and when the slot of an entry is changed)
-- who requested the slot, shown under the card in the hunt overlay
alter table public.bonus_entries add column if not exists called_by text;

create or replace function public.slot_queue_on_bonus() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  r record;
begin
  select name into v_name from public.slots where id = new.slot_id;
  if v_name is null then return new; end if;

  select id, status, requested_by into r
  from public.slot_requests
  where status in ('playing', 'queued') and lower(slot_name) = lower(v_name)
  order by (status = 'playing') desc, created_at
  limit 1;
  if not found then return new; end if;

  update public.slot_requests set status = 'done', finished_at = now() where id = r.id;
  update public.bonus_entries set called_by = r.requested_by where id = new.id;
  if r.status = 'playing' then
    update public.slot_requests set status = 'playing', started_at = now()
    where id = (select id from public.slot_requests where status = 'queued' order by created_at limit 1);
  end if;
  return new;
end $$;

drop trigger if exists slot_queue_on_bonus on public.bonus_entries;
create trigger slot_queue_on_bonus
  after insert or update of slot_id on public.bonus_entries
  for each row execute function public.slot_queue_on_bonus();
