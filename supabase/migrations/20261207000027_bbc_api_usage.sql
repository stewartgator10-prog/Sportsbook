-- Usage guards for the paid odds feeds (The Odds API credits, Sports Game Odds entities).
-- One row per provider: what the provider last said is left, what we've spent today, and a
-- pause when it's out. Functions read and write it with the service role only.
create table if not exists public.bbc_api_usage (
  provider text primary key check (provider in ('odds_api', 'sgo')),
  plan_total integer,              -- credits/entities per period, learned from the provider
  remaining integer,               -- what the provider last reported left
  remaining_at timestamptz,
  day date,                        -- the ET day day_spent counts
  day_start_remaining integer,     -- remaining when that day started
  day_spent integer not null default 0,
  paused_until timestamptz,        -- out of credits: no paid calls until then (re-checked for free)
  pause_reason text,
  checked_at timestamptz,          -- last free status check
  alerts jsonb not null default '{}'::jsonb, -- { "75": "<period>", "90": "<period>" }: emails sent
  updated_at timestamptz not null default now()
);
alter table public.bbc_api_usage enable row level security;
insert into public.bbc_api_usage (provider) values ('odds_api'), ('sgo') on conflict do nothing;

-- ESPN lines (free) refresh on their own clock, separate from The Odds API's
alter table public.bbc_sport_sync add column if not exists espn_synced_at timestamptz;

-- Take `p_cost` from today's allowance, atomically. False when paused or over `p_cap`
-- (the most this caller's priority may spend today). A new day starts the count over.
create or replace function public.bbc_api_take(p_provider text, p_cost integer, p_cap integer, p_today date)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ok boolean;
begin
  update bbc_api_usage
     set day_start_remaining = case when day is distinct from p_today then remaining else day_start_remaining end,
         day_spent = (case when day is distinct from p_today then 0 else day_spent end) + p_cost,
         day = p_today,
         updated_at = now()
   where provider = p_provider
     and (paused_until is null or paused_until <= now())
     and (case when day is distinct from p_today then 0 else day_spent end) + p_cost <= p_cap
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public.bbc_api_take(text, integer, integer, date) from public, anon, authenticated;
