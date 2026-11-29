-- Bad Beat Club: the host decides how long the game runs.
--   timed:      ends_at = room open + N minutes
--   game ends:  end_game_id set; ends_at is filled in when that game goes final
--   open-ended: all null, the host ends it from the Host tab (the old behaviour)
-- When the clock runs out it's "last call": no new bets or live windows, open tickets keep
-- riding, and the room crowns the winner once they settle (voiding anything still open
-- 3 hours later). bbc_check_room_end is safe for anyone to call; it only acts when due.

alter table public.bbc_rooms
  add column ends_at        timestamptz,
  add column end_game_id    text references public.bbc_games(id) on delete set null,
  add column length_minutes int,
  add column last_call_at   timestamptz;

-- ── closing, shared by the host button and the clock ──
create or replace function public.bbc_close_room_internal(p_room uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_room bbc_rooms; r record; v_winner bbc_players; v_standings jsonb; v_voided int := 0;
begin
  select * into v_room from bbc_rooms where id = p_room for update;
  if v_room.status = 'closed' then raise exception 'This room is already closed.'; end if;

  for r in select id, player_id, stake from bbc_bets where room_id = v_room.id and status = 'pending' for update loop
    update bbc_bet_legs set status = 'void', graded_by = 'host', graded_at = now() where bet_id = r.id and status = 'pending';
    update bbc_bets set status = 'void', payout = r.stake, settled_at = now() where id = r.id;
    update bbc_players set bankroll = bankroll + r.stake where id = r.player_id;
    v_voided := v_voided + 1;
  end loop;

  select * into v_winner from bbc_players where room_id = v_room.id order by bankroll desc, created_at asc limit 1;
  select jsonb_agg(jsonb_build_object('player_id', id, 'nickname', nickname, 'avatar', avatar, 'bankroll', bankroll)
                   order by bankroll desc, created_at asc)
    into v_standings from bbc_players where room_id = v_room.id;

  update bbc_rooms set status = 'closed', closed_at = now(), winner_player_id = v_winner.id where id = v_room.id;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_room.id, 'room_closed', v_winner.id,
          case when p_reason = 'clock' then '🏁 Final whistle! ' else 'Book closed. ' end ||
          v_winner.nickname || ' takes the night with ' || bbc_fmt_bucks(v_winner.bankroll) || ' Bucks.' ||
          case when v_voided > 0 then ' (' || v_voided || ' open ticket' || case when v_voided = 1 then '' else 's' end || ' refunded.)' else '' end,
          jsonb_build_object('standings', v_standings, 'reason', p_reason));
  return jsonb_build_object('winner_player_id', v_winner.id, 'standings', v_standings);
end $$;

create or replace function public.bbc_close_room(p_player uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  return bbc_close_room_internal(v_host.room_id, 'host');
end $$;

-- ── the host sets the length ──
create or replace function public.bbc_set_game_length(p_player uuid, p_secret uuid, p_minutes int, p_end_game text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_room bbc_rooms; v_game bbc_games; v_ends timestamptz; v_msg text;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_room from bbc_rooms where id = v_host.room_id for update;
  if v_room.status <> 'open' then raise exception 'This room is closed.'; end if;

  if p_end_game is not null then
    select * into v_game from bbc_games where id = p_end_game;
    if not found then raise exception 'That game isn''t on the board.'; end if;
    if v_game.completed or v_game.live_state = 'post' then raise exception 'That game is already over.'; end if;
    update bbc_rooms set end_game_id = v_game.id, ends_at = null, length_minutes = null, last_call_at = null where id = v_room.id;
    v_msg := '🏈 Game on until ' || v_game.away_team || ' @ ' || v_game.home_team || ' goes final. Biggest bankroll then wins.';
  elsif p_minutes is null then
    update bbc_rooms set end_game_id = null, ends_at = null, length_minutes = null, last_call_at = null where id = v_room.id;
    v_msg := '♾️ No clock tonight. The game runs until the host ends it.';
  else
    if p_minutes < 15 or p_minutes > 720 then raise exception 'Pick between 15 minutes and 12 hours.'; end if;
    v_ends := v_room.created_at + make_interval(mins => p_minutes);
    if v_ends < now() + interval '5 minutes' then
      raise exception 'That would end the game right now. Pick a longer length, or use End the night.';
    end if;
    update bbc_rooms set end_game_id = null, ends_at = v_ends, length_minutes = p_minutes, last_call_at = null where id = v_room.id;
    v_msg := '⏱ Game length: ' || case when p_minutes % 60 = 0 then (p_minutes / 60) || ' hour' || case when p_minutes = 60 then '' else 's' end
                                       else (p_minutes / 60) || 'h ' || (p_minutes % 60) || 'm' end ||
             '. Biggest bankroll at the final whistle wins.';
  end if;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_room.id, 'game_length', v_host.id, v_msg, jsonb_build_object('minutes', p_minutes, 'end_game', p_end_game));
  return (select jsonb_build_object('ends_at', ends_at, 'end_game_id', end_game_id, 'length_minutes', length_minutes) from bbc_rooms where id = v_room.id);
end $$;

-- ── the clock: anyone (a phone whose timer hit zero, the cron) can nudge it ──
create or replace function public.bbc_check_room_end(p_room uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_room bbc_rooms; v_game bbc_games; v_pending int;
begin
  select * into v_room from bbc_rooms where id = p_room for update;
  if not found or v_room.status <> 'open' then return 'closed'; end if;

  if v_room.end_game_id is not null and v_room.ends_at is null then
    select * into v_game from bbc_games where id = v_room.end_game_id;
    if v_game.completed or v_game.live_state = 'post' then
      update bbc_rooms set ends_at = now() where id = v_room.id returning * into v_room;
    end if;
  end if;
  if v_room.ends_at is null or v_room.ends_at > now() then return 'running'; end if;

  select count(*) into v_pending from bbc_bets where room_id = v_room.id and status = 'pending';
  if v_pending = 0 or now() > v_room.ends_at + interval '3 hours' then
    perform bbc_close_room_internal(v_room.id, 'clock');
    return 'closed';
  end if;
  if v_room.last_call_at is null then
    update bbc_rooms set last_call_at = now() where id = v_room.id;
    insert into bbc_events (room_id, kind, message, payload)
    values (v_room.id, 'last_call',
            '⏰ Time''s up! Betting is closed. ' || v_pending || ' open ticket' || case when v_pending = 1 then ' is' else 's are' end ||
            ' still riding. The winner is crowned when they settle.',
            jsonb_build_object('pending', v_pending));
  end if;
  return 'last_call';
end $$;

-- ── no new bets or live windows once the clock runs out ──
create or replace function public.bbc_check_room_clock() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ends timestamptz;
begin
  select ends_at into v_ends from bbc_rooms where id = new.room_id;
  if v_ends is not null and v_ends <= now() then
    raise exception 'Time''s up! Betting is closed for this game. Your open tickets still ride.';
  end if;
  return new;
end $$;

create trigger bbc_bets_room_clock before insert on public.bbc_bets
  for each row execute function public.bbc_check_room_clock();
create trigger bbc_live_windows_room_clock before insert on public.bbc_live_windows
  for each row execute function public.bbc_check_room_clock();

revoke all on function public.bbc_close_room_internal(uuid, text), public.bbc_check_room_clock(),
  public.bbc_set_game_length(uuid, uuid, int, text), public.bbc_check_room_end(uuid) from public, anon, authenticated;
grant execute on function public.bbc_set_game_length(uuid, uuid, int, text), public.bbc_check_room_end(uuid),
  public.bbc_close_room(uuid, uuid) to anon, authenticated;
grant execute on function public.bbc_check_room_end(uuid), public.bbc_close_room_internal(uuid, text) to service_role;
