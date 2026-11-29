-- Bad Beat Club: "today's games only" rooms. A room can be pinned to one game day
-- (the creator's local midnight to midnight). Solo rooms always are; hosts can opt in.
-- The board and bots filter to it, and a trigger keeps any bet outside it from landing.

alter table public.bbc_rooms
  add column games_from  timestamptz,
  add column games_until timestamptz;

create or replace function public.bbc_set_game_day(p_player uuid, p_secret uuid, p_from timestamptz, p_until timestamptz)
returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  if p_from is null or p_until is null then
    update bbc_rooms set games_from = null, games_until = null where id = v_host.room_id;
    return;
  end if;
  if p_until - p_from not between interval '22 hours' and interval '26 hours' then
    raise exception 'A game day runs midnight to midnight.';
  end if;
  if now() not between p_from - interval '1 hour' and p_until then
    raise exception 'That game day isn''t today.';
  end if;
  update bbc_rooms set games_from = p_from, games_until = p_until where id = v_host.room_id;
end $$;

create or replace function public.bbc_check_game_day() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_from timestamptz; v_until timestamptz; v_start timestamptz;
begin
  if new.game_id is null or new.market = 'prop' then return new; end if;
  select games_from, games_until into v_from, v_until from bbc_rooms where id = new.room_id;
  if v_from is null then return new; end if;
  select commence_time into v_start from bbc_games where id = new.game_id;
  if v_start < v_from or v_start >= v_until then
    raise exception '% isn''t on today''s slate. This room only plays today''s games.', new.event_label;
  end if;
  return new;
end $$;

create trigger bbc_bet_legs_game_day before insert on public.bbc_bet_legs
  for each row execute function public.bbc_check_game_day();

revoke all on function public.bbc_set_game_day(uuid, uuid, timestamptz, timestamptz), public.bbc_check_game_day() from public;
grant execute on function public.bbc_set_game_day(uuid, uuid, timestamptz, timestamptz) to anon, authenticated;

-- Every room in the current (single game night) mode is today's games only. The browser
-- sets the creator's local day right after creating the room; until then (or if that call
-- never lands) default to today in US Eastern. A future season-long mode can clear it.
create or replace function public.bbc_default_game_day() returns trigger
language plpgsql set search_path = public as $$
declare v_from timestamptz := date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York';
begin
  if new.games_from is null then
    new.games_from := v_from;
    new.games_until := (date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York';
  end if;
  return new;
end $$;

create trigger bbc_rooms_default_game_day before insert on public.bbc_rooms
  for each row execute function public.bbc_default_game_day();
