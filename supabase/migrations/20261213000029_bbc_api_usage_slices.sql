-- Usage guards, round 2 (Gambler review):
--  * each kind of work gets its own slice of the day (settle, live, props, lines), so whatever runs
--    first can't spend the others' share;
--  * SGO's entity count is trued up in one statement (no lost updates between phones);
--  * the provider's own "used" number is kept, so a reset is told apart from our estimates;
--  * paid settle attempts back off per game and give up after a few tries;
--  * a game's lines remember their source, so a paid sync never reopens a game ESPN has locked.
alter table public.bbc_api_usage add column if not exists day_by jsonb not null default '{}'::jsonb;
alter table public.bbc_api_usage add column if not exists provider_used integer;

alter table public.bbc_games add column if not exists settle_attempts integer not null default 0;
alter table public.bbc_games add column if not exists settle_next_at timestamptz;
alter table public.bbc_games add column if not exists odds_source text;

drop function if exists public.bbc_api_take(text, integer, integer, date);

-- Take `p_cost` from this priority's slice of today. False when paused or over `p_cap`.
create or replace function public.bbc_api_take(p_provider text, p_priority text, p_cost integer, p_cap integer, p_today date)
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
         day_by = jsonb_set(case when day is distinct from p_today then '{}'::jsonb else day_by end, array[p_priority],
                            to_jsonb(coalesce((case when day is distinct from p_today then null else day_by ->> p_priority end)::int, 0) + p_cost)),
         day = p_today,
         updated_at = now()
   where provider = p_provider
     and (paused_until is null or paused_until <= now())
     and coalesce((case when day is distinct from p_today then null else day_by ->> p_priority end)::int, 0) + p_cost <= p_cap
  returning true into v_ok;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public.bbc_api_take(text, text, integer, integer, date) from public, anon, authenticated;

-- SGO bills per event returned: true up an estimate with the real count, atomically.
create or replace function public.bbc_api_adjust(p_provider text, p_priority text, p_delta integer, p_actual integer, p_today date)
returns void
language sql
security definer
set search_path = public
as $$
  update bbc_api_usage
     set day_spent = greatest(0, day_spent + p_delta),
         day_by = jsonb_set(day_by, array[p_priority], to_jsonb(greatest(0, coalesce((day_by ->> p_priority)::int, 0) + p_delta))),
         remaining = case when remaining is null then null else greatest(0, remaining - p_actual) end,
         updated_at = now()
   where provider = p_provider and day = p_today;
$$;
revoke all on function public.bbc_api_adjust(text, text, integer, integer, date) from public, anon, authenticated;
