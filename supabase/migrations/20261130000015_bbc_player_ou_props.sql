-- Bad Beat Club: player over/under props (passing TDs, passing / rushing / receiving yards)
-- next to Anytime TD and First TD, and the host decides which player props each game offers.
--   rooms.prop_markets = { "default": [keys…], "games": { "<game id>": [keys…] } }
--   keys: anytime, first, pass_tds, pass_yds, rush_yds, rec_yds
-- O/U legs: market player_pass_tds | player_pass_yds | player_rush_yds | player_rec_yds,
--           selection "<player id>|over" or "|under", point = the line.

alter table public.bbc_bet_legs drop constraint bbc_bet_legs_market_check;
alter table public.bbc_bet_legs add constraint bbc_bet_legs_market_check
  check (market in ('h2h','spreads','totals','prop','player_td','player_first_td',
                    'player_pass_tds','player_pass_yds','player_rush_yds','player_rec_yds'));

alter table public.bbc_rooms
  add column prop_markets jsonb not null
    default '{"default":["anytime","first","pass_tds","pass_yds","rush_yds","rec_yds"],"games":{}}'::jsonb;

create or replace function public.bbc_prop_key(p_market text) returns text
language sql immutable as $$
  select case p_market when 'player_td' then 'anytime' when 'player_first_td' then 'first'
                       when 'player_pass_tds' then 'pass_tds' when 'player_pass_yds' then 'pass_yds'
                       when 'player_rush_yds' then 'rush_yds' when 'player_rec_yds' then 'rec_yds' end $$;

create or replace function public.bbc_prop_name(p_key text) returns text
language sql immutable as $$
  select case p_key when 'anytime' then 'Anytime TD' when 'first' then 'First TD' when 'pass_tds' then 'passing TDs'
                    when 'pass_yds' then 'passing yds' when 'rush_yds' then 'rushing yds' when 'rec_yds' then 'receiving yds' end $$;

create or replace function public.bbc_prop_title(p_key text) returns text
language sql immutable as $$
  select case p_key when 'anytime' then 'Anytime TD' when 'first' then 'First TD' when 'pass_tds' then 'Passing TDs'
                    when 'pass_yds' then 'Passing yards' when 'rush_yds' then 'Rushing yards' when 'rec_yds' then 'Receiving yards' end $$;

create or replace function public.bbc_prop_enabled(p_room bbc_rooms, p_game text, p_key text) returns boolean
language sql stable as $$
  select coalesce(p_room.prop_markets->'games'->p_game, p_room.prop_markets->'default',
                  '["anytime","first","pass_tds","pass_yds","rush_yds","rec_yds"]'::jsonb) ? p_key $$;

-- The host picks the player props on offer: for the whole room (p_game null) or one game.
-- For a game, p_markets null clears its override so it follows the room default again.
create or replace function public.bbc_set_prop_markets(p_player uuid, p_secret uuid, p_game text, p_markets text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_room bbc_rooms; v_cfg jsonb; v_keys jsonb; v_game bbc_games; v_names text;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_room from bbc_rooms where id = v_host.room_id for update;
  if v_room.status <> 'open' then raise exception 'This room is closed.'; end if;
  if p_markets is not null and exists (select 1 from unnest(p_markets) k where k not in ('anytime','first','pass_tds','pass_yds','rush_yds','rec_yds')) then
    raise exception 'Unknown player prop.';
  end if;
  v_keys := to_jsonb(coalesce((select array_agg(distinct k) from unnest(p_markets) k), '{}'::text[]));
  v_cfg := coalesce(v_room.prop_markets, '{}'::jsonb);
  if not v_cfg ? 'games' then v_cfg := v_cfg || '{"games":{}}'; end if;
  if p_game is null then
    if p_markets is null then raise exception 'Pick the player props for the room.'; end if;
    v_cfg := jsonb_set(v_cfg, '{default}', v_keys);
  else
    select * into v_game from bbc_games where id = p_game;
    if not found then raise exception 'That game isn''t on the board.'; end if;
    v_cfg := case when p_markets is null then jsonb_set(v_cfg, '{games}', (v_cfg->'games') - p_game)
                  else jsonb_set(v_cfg, array['games', p_game], v_keys) end;
  end if;
  update bbc_rooms set prop_markets = v_cfg where id = v_room.id;

  select string_agg(bbc_prop_title(k), ', ' order by array_position(array['anytime','first','pass_tds','pass_yds','rush_yds','rec_yds'], k))
    into v_names from jsonb_array_elements_text(coalesce(case when p_game is null then v_keys else coalesce(v_cfg->'games'->p_game, v_cfg->'default') end, '[]')) k;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_room.id, 'props_config', v_host.id,
          '🏈 Player props' || case when p_game is null then '' else ' for ' || v_game.away_team || ' @ ' || v_game.home_team end || ': ' ||
          coalesce(v_names, 'none') || '.',
          jsonb_build_object('game_id', p_game, 'markets', v_keys));
  return v_cfg;
end $$;

-- ── bet placement: one patch to bbc_place_bet's player prop branch ──
do $$
declare f text; g text;
begin
  f := pg_get_functiondef('public.bbc_place_bet(uuid, uuid, numeric, jsonb)'::regprocedure);
  g := replace(f,
'  v_live boolean; v_odds_at timestamptz;',
'  v_live boolean; v_odds_at timestamptz; v_pkey text; v_side text; v_pid text;');
  g := replace(g,
$old$      if v_mkt in ('player_td', 'player_first_td') then
        if v_live and not (v_w.props_live and (v_game.props->>'live_at')::timestamptz >= v_w.opened_at - interval '30 seconds') then
          raise exception 'Touchdown scorer odds aren''t live for % right now.', v_event;
        end if;
        select o into v_outcome$old$,
$new$      if v_mkt in ('player_td', 'player_first_td', 'player_pass_tds', 'player_pass_yds', 'player_rush_yds', 'player_rec_yds') then
        v_pkey := bbc_prop_key(v_mkt);
        if not bbc_prop_enabled(v_room, v_game.id, v_pkey) then
          raise exception 'The host turned off % props for %.', bbc_prop_title(v_pkey), v_event;
        end if;
        if v_live and not (v_w.props_live and (v_game.props->>'live_at')::timestamptz >= v_w.opened_at - interval '30 seconds') then
          raise exception 'Player prop odds aren''t live for % right now.', v_event;
        end if;
      end if;
      if v_mkt in ('player_pass_tds', 'player_pass_yds', 'player_rush_yds', 'player_rec_yds') then
        v_pid := split_part(v_sel, '|', 1);
        v_side := split_part(v_sel, '|', 2);
        if v_side not in ('over', 'under') then raise exception 'Pick Over or Under.'; end if;
        select o into v_outcome from jsonb_array_elements(coalesce(v_game.props->'ou'->v_pkey, '[]'::jsonb)) o where o->>'id' = v_pid;
        if v_outcome is null or v_outcome->>v_side is null then raise exception 'That player prop is off the board right now.'; end if;
        v_price := (v_outcome->>v_side)::int;
        v_point := (v_outcome->>'line')::numeric;
        if (v_leg ? 'point' and v_point is distinct from (v_leg->>'point')::numeric)
           or (v_leg ? 'price' and (v_leg->>'price')::int <> v_price) then
          raise exception 'The line on % moved. Review your slip and place it again.', v_outcome->>'name';
        end if;
        v_label := (v_outcome->>'name') || ' ' || initcap(v_side) || ' ' || trim_scale(v_point)::text || ' ' || bbc_prop_name(v_pkey);
        v_key := 'g:' || v_game.id || ':' || v_mkt || ':' || v_pid;
        if v_live then v_odds_at := coalesce((v_game.props->>'odds_at')::timestamptz, (v_game.props->>'live_at')::timestamptz); end if;
      elsif v_mkt in ('player_td', 'player_first_td') then
        select o into v_outcome$new$);
  if g = f or position('v_pkey text' in g) = 0 or position('player_pass_tds' in g) = 0 then
    raise exception 'bbc_place_bet did not match the expected text; patch not applied';
  end if;
  execute g;
end $$;

revoke all on function public.bbc_set_prop_markets(uuid, uuid, text, text[]) from public;
grant execute on function public.bbc_set_prop_markets(uuid, uuid, text, text[]) to anon, authenticated;
grant execute on function public.bbc_prop_key(text), public.bbc_prop_name(text), public.bbc_prop_title(text) to anon, authenticated, service_role;
