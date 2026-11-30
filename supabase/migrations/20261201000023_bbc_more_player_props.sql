-- Bad Beat Club: more player over/unders. NFL receptions, and NBA points, rebounds, assists and
-- threes made. Same shape as the yardage props: selection "<player id>|over|under", point = line.
--   keys:    receptions, points, rebounds, assists, threes
--   markets: player_receptions, player_points, player_rebounds, player_assists, player_threes

alter table public.bbc_bet_legs drop constraint bbc_bet_legs_market_check;
alter table public.bbc_bet_legs add constraint bbc_bet_legs_market_check
  check (market in ('h2h','spreads','totals','prop','player_td','player_first_td',
                    'player_pass_tds','player_pass_yds','player_rush_yds','player_rec_yds',
                    'player_receptions','player_points','player_rebounds','player_assists','player_threes'));

create or replace function public.bbc_prop_key(p_market text) returns text
language sql immutable as $$
  select case p_market when 'player_td' then 'anytime' when 'player_first_td' then 'first'
                       when 'player_pass_tds' then 'pass_tds' when 'player_pass_yds' then 'pass_yds'
                       when 'player_rush_yds' then 'rush_yds' when 'player_rec_yds' then 'rec_yds'
                       when 'player_receptions' then 'receptions' when 'player_points' then 'points'
                       when 'player_rebounds' then 'rebounds' when 'player_assists' then 'assists'
                       when 'player_threes' then 'threes' end $$;

create or replace function public.bbc_prop_name(p_key text) returns text
language sql immutable as $$
  select case p_key when 'anytime' then 'Anytime TD' when 'first' then 'First TD' when 'pass_tds' then 'passing TDs'
                    when 'pass_yds' then 'passing yds' when 'rush_yds' then 'rushing yds' when 'rec_yds' then 'receiving yds'
                    when 'receptions' then 'receptions' when 'points' then 'points' when 'rebounds' then 'rebounds'
                    when 'assists' then 'assists' when 'threes' then 'threes made' end $$;

create or replace function public.bbc_prop_title(p_key text) returns text
language sql immutable as $$
  select case p_key when 'anytime' then 'Anytime TD' when 'first' then 'First TD' when 'pass_tds' then 'Passing TDs'
                    when 'pass_yds' then 'Passing yards' when 'rush_yds' then 'Rushing yards' when 'rec_yds' then 'Receiving yards'
                    when 'receptions' then 'Receptions' when 'points' then 'Points' when 'rebounds' then 'Rebounds'
                    when 'assists' then 'Assists' when 'threes' then 'Threes made' end $$;

create or replace function public.bbc_prop_enabled(p_room bbc_rooms, p_game text, p_key text) returns boolean
language sql stable as $$
  select coalesce(p_room.prop_markets->'games'->p_game, p_room.prop_markets->'default',
                  '["anytime","first","pass_tds","pass_yds","rush_yds","rec_yds","receptions","points","rebounds","assists","threes"]'::jsonb) ? p_key $$;

-- New rooms offer everything; open rooms pick up the new kinds on their room default.
alter table public.bbc_rooms alter column prop_markets
  set default '{"default":["anytime","first","pass_tds","pass_yds","rush_yds","rec_yds","receptions","points","rebounds","assists","threes"],"games":{}}'::jsonb;
update public.bbc_rooms
   set prop_markets = jsonb_set(prop_markets, '{default}',
         (select to_jsonb(array_agg(distinct k)) from (
            select jsonb_array_elements_text(coalesce(prop_markets->'default', '[]')) k
            union select unnest(array['receptions','points','rebounds','assists','threes'])) x))
 where status = 'open';

do $$
declare f text; g text;
begin
  -- the host's prop picker accepts the new keys
  f := pg_get_functiondef('public.bbc_set_prop_markets(uuid, uuid, text, text[])'::regprocedure);
  g := replace(f, $o$k not in ('anytime','first','pass_tds','pass_yds','rush_yds','rec_yds')$o$,
                  $n$k not in ('anytime','first','pass_tds','pass_yds','rush_yds','rec_yds','receptions','points','rebounds','assists','threes')$n$);
  g := replace(g, $o$array_position(array['anytime','first','pass_tds','pass_yds','rush_yds','rec_yds'], k)$o$,
                  $n$array_position(array['anytime','first','pass_tds','pass_yds','rush_yds','rec_yds','receptions','points','rebounds','assists','threes'], k)$n$);
  if g = f then raise exception 'bbc_set_prop_markets did not match; patch not applied'; end if;
  execute g;

  -- placing a bet on the new markets
  f := pg_get_functiondef('public.bbc_place_bet(uuid, uuid, numeric, jsonb)'::regprocedure);
  g := replace(f, $o$if v_mkt in ('player_td', 'player_first_td', 'player_pass_tds', 'player_pass_yds', 'player_rush_yds', 'player_rec_yds') then$o$,
                  $n$if v_mkt in ('player_td', 'player_first_td', 'player_pass_tds', 'player_pass_yds', 'player_rush_yds', 'player_rec_yds', 'player_receptions', 'player_points', 'player_rebounds', 'player_assists', 'player_threes') then$n$);
  g := replace(g, $o$if v_mkt in ('player_pass_tds', 'player_pass_yds', 'player_rush_yds', 'player_rec_yds') then$o$,
                  $n$if v_mkt in ('player_pass_tds', 'player_pass_yds', 'player_rush_yds', 'player_rec_yds', 'player_receptions', 'player_points', 'player_rebounds', 'player_assists', 'player_threes') then$n$);
  if g = f or position('player_threes' in g) = 0 then raise exception 'bbc_place_bet did not match; patch not applied'; end if;
  execute g;

  -- the host's "void every bet on this player"
  f := pg_get_functiondef('public.bbc_host_void_player(uuid, uuid, text, text, text)'::regprocedure);
  g := replace(f, $o$market in ('player_td','player_first_td','player_pass_tds','player_pass_yds','player_rush_yds','player_rec_yds')$o$,
                  $n$market in ('player_td','player_first_td','player_pass_tds','player_pass_yds','player_rush_yds','player_rec_yds','player_receptions','player_points','player_rebounds','player_assists','player_threes')$n$);
  if g = f then raise exception 'bbc_host_void_player did not match; patch not applied'; end if;
  execute g;
end $$;
