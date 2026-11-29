-- Bad Beat Club: computer opponents played by Claude Haiku.

alter table public.bbc_players
  add column is_bot      boolean not null default false,
  add column bot_persona text;

alter table public.bbc_rooms add column bots_ticked_at timestamptz;

-- Host-only: seat a bot. Bots use the same RPCs (and rules) as people; their
-- secrets stay server-side and only the bots function reads them.
create or replace function public.bbc_add_bot(p_player uuid, p_secret uuid, p_persona text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_host bbc_players; v_room bbc_rooms; v_bot uuid; v_nick text; v_avatar text; v_pref text;
  v_chars text[] := array['bear','raccoon','goose','pig','goat','shark','tiger','frog'];
  v_n int := 0;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_room from bbc_rooms where id = v_host.room_id;
  if v_room.status <> 'open' then raise exception 'This room is closed.'; end if;
  if (select count(*) from bbc_players where room_id = v_room.id and is_bot) >= 6 then
    raise exception 'A room can hold up to 6 bots.';
  end if;
  case p_persona
    when 'lock' then v_nick := 'Lock Larry'; v_pref := 'bear';
    when 'parlay' then v_nick := 'Parlay Pete'; v_pref := 'raccoon';
    when 'fade' then v_nick := 'Fade Fiona'; v_pref := 'goose';
    when 'vibes' then v_nick := 'Vibes Vince'; v_pref := 'pig';
    when 'sharp' then v_nick := 'Sharp Sam'; v_pref := 'goat';
    else raise exception 'Unknown bot.';
  end case;
  -- second copy of a persona gets a number
  while exists (select 1 from bbc_players where room_id = v_room.id and lower(nickname) = lower(v_nick || case when v_n = 0 then '' else ' ' || (v_n + 1) end)) loop
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then v_nick := v_nick || ' ' || (v_n + 1); end if;
  -- the persona's own character unless someone has it, else the first free one
  v_avatar := v_pref;
  if exists (select 1 from bbc_players where room_id = v_room.id and avatar = v_pref) then
    select c into v_avatar from unnest(v_chars) c
     where not exists (select 1 from bbc_players where room_id = v_room.id and avatar = c) limit 1;
    v_avatar := coalesce(v_avatar, v_pref);
  end if;

  insert into bbc_players (room_id, nickname, avatar, bankroll, is_bot, bot_persona)
  values (v_room.id, v_nick, v_avatar, v_room.starting_bank, true, p_persona)
  returning id into v_bot;
  insert into bbc_player_secrets (player_id) values (v_bot);
  insert into bbc_events (room_id, kind, player_id, message)
  values (v_room.id, 'joined', v_bot, '🤖 ' || v_nick || ' pulled up a stool.');
  return jsonb_build_object('player_id', v_bot, 'nickname', v_nick, 'avatar', v_avatar);
end $$;

-- Host-only: send a bot home (its tickets leave with it).
create or replace function public.bbc_remove_bot(p_player uuid, p_secret uuid, p_bot uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_bot bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_bot from bbc_players where id = p_bot and room_id = v_host.room_id and is_bot;
  if not found then raise exception 'That bot is not in this room.'; end if;
  insert into bbc_events (room_id, kind, message) values (v_host.room_id, 'left', '🤖 ' || v_bot.nickname || ' left the table.');
  delete from bbc_players where id = p_bot;
end $$;

revoke all on function public.bbc_add_bot(uuid, uuid, text), public.bbc_remove_bot(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.bbc_add_bot(uuid, uuid, text), public.bbc_remove_bot(uuid, uuid, uuid) to anon, authenticated;
