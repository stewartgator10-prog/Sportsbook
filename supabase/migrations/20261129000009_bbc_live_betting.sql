-- Bad Beat Club: live betting windows, same-game parlays (SGP / SGP+).
--
-- Live: once an NFL or college football game starts, any player can spend one of
-- their 5 live resets for that game. The server pulls fresh odds and opens a
-- 90-second window where everyone in the room can bet the game. Each live leg
-- remembers when its odds were priced; if ESPN shows a score or turnover between
-- that moment and the bet, the leg is voided ("line moved").
--
-- SGP: several legs from one game. Pairs where one pick implies the other (a team's
-- moneyline + spread, a player's first TD + anytime TD) pay as the riskier leg;
-- other same-game legs trim 10% off each extra leg's added profit. The same
-- function prices the ticket when it is placed and when it settles.

-- ───────────────────────────── schema ─────────────────────────────

alter table public.bbc_games
  add column odds_times jsonb not null default '{}'::jsonb;   -- { h2h|spreads|totals: bookmaker last_update }

alter table public.bbc_bet_legs
  add column live            boolean not null default false,
  add column live_window_id  uuid,
  add column odds_at         timestamptz,                    -- when the price this leg took was set
  add column live_note       text,                           -- e.g. "14-7, 3:12 - 2nd"
  add column live_checked_at timestamptz,                    -- ESPN checked, no line-moving play
  add column void_reason     text;

create table public.bbc_live_windows (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.bbc_rooms(id) on delete cascade,
  game_id     text not null references public.bbc_games(id) on delete cascade,
  opened_by   uuid not null references public.bbc_players(id) on delete cascade,
  status      text not null default 'loading' check (status in ('loading', 'open', 'failed')),
  opened_at   timestamptz not null default now(),
  closes_at   timestamptz,
  away_score  int,
  home_score  int,
  detail      text,
  props_live  boolean not null default false
);
create index bbc_live_windows_room_game on public.bbc_live_windows (room_id, game_id, opened_at desc);
create index bbc_bet_legs_live_unchecked on public.bbc_bet_legs (game_id) where live and live_checked_at is null and status = 'pending';

alter table public.bbc_live_windows enable row level security;
create policy "bbc read live windows" on public.bbc_live_windows for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.bbc_live_windows from anon, authenticated;
alter publication supabase_realtime add table public.bbc_live_windows;

create or replace function public.bbc_live_sport(p_sport text) returns boolean
language sql immutable as $$ select p_sport in ('americanfootball_nfl', 'americanfootball_ncaaf') $$;

-- ───────────────────────────── SGP pricing ─────────────────────────────
-- p_legs: [{ game_id, market_id, market, selection, price }]
create or replace function public.bbc_parlay_decimal(p_legs jsonb) returns numeric
language plpgsql immutable set search_path = public as $$
declare
  g record; v_total numeric := 1; v_decs numeric[]; v_dec numeric; v_prod numeric;
  l jsonb; m jsonb; v_used int[]; i int; j int; n int; k int;
begin
  for g in
    select case when x->>'market' = 'prop' then 'm:' || (x->>'market_id') else 'g:' || (x->>'game_id') end as grp,
           jsonb_agg(x) as legs
      from jsonb_array_elements(coalesce(p_legs, '[]'::jsonb)) x
     group by 1
  loop
    v_decs := '{}'; v_used := '{}';
    n := jsonb_array_length(g.legs);
    for i in 0 .. n - 1 loop
      continue when i = any(v_used);
      l := g.legs->i;
      v_dec := bbc_am_to_dec((l->>'price')::int);
      for j in i + 1 .. n - 1 loop
        continue when j = any(v_used);
        m := g.legs->j;
        if (l->>'selection') = (m->>'selection') and (l->>'market') <> (m->>'market') and (
             ((l->>'market') in ('h2h', 'spreads') and (m->>'market') in ('h2h', 'spreads')) or
             ((l->>'market') in ('player_td', 'player_first_td') and (m->>'market') in ('player_td', 'player_first_td'))) then
          v_dec := greatest(v_dec, bbc_am_to_dec((m->>'price')::int));   -- one implies the other
          v_used := v_used || j;
        end if;
      end loop;
      v_decs := v_decs || v_dec;
    end loop;
    v_prod := 1;
    foreach v_dec in array v_decs loop v_prod := v_prod * v_dec; end loop;
    k := coalesce(array_length(v_decs, 1), 0);
    if k > 1 and g.grp like 'g:%' then
      v_prod := greatest((select max(d) from unnest(v_decs) d), 1 + (v_prod - 1) * power(0.9, k - 1));
    end if;
    v_total := v_total * v_prod;
  end loop;
  return round(v_total, 6);
end $$;

-- ───────────────────────────── live windows ─────────────────────────────

create or replace function public.bbc_open_live_window(p_player uuid, p_secret uuid, p_game text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_player bbc_players; v_room bbc_rooms; v_game bbc_games; v_used int; v_id uuid;
begin
  v_player := bbc_auth(p_player, p_secret);
  select * into v_room from bbc_rooms where id = v_player.room_id;
  if v_room.status <> 'open' then raise exception 'This room is closed.'; end if;
  if v_player.frozen_until > now() then raise exception 'You''re frozen! 🧊 No live resets until you thaw.'; end if;
  select * into v_game from bbc_games where id = p_game;
  if not found then raise exception 'That game is no longer on the board.'; end if;
  if not bbc_live_sport(v_game.sport_key) then raise exception 'Live betting is NFL and college football only for now.'; end if;
  if v_game.commence_time > now() then raise exception 'That game hasn''t kicked off yet. Pregame lines are still open.'; end if;
  if v_game.completed or v_game.live_state = 'post' then raise exception 'That game is over.'; end if;

  perform 1 from bbc_live_windows
   where room_id = v_room.id and game_id = p_game and status = 'open' and closes_at > now() + interval '15 seconds';
  if found then raise exception 'Live betting is already open on this game. Get your bets in!'; end if;
  perform 1 from bbc_live_windows
   where room_id = v_room.id and game_id = p_game and status = 'loading' and opened_at > now() - interval '20 seconds';
  if found then raise exception 'Live odds are loading for this game. Hang on a second.'; end if;

  select count(*) into v_used from bbc_live_windows
   where opened_by = p_player and game_id = p_game and status <> 'failed';
  if v_used >= 5 then raise exception 'You''ve used all 5 live resets for this game.'; end if;

  insert into bbc_live_windows (room_id, game_id, opened_by) values (v_room.id, p_game, p_player) returning id into v_id;
  return jsonb_build_object('window_id', v_id, 'resets_left', 4 - v_used, 'sport_key', v_game.sport_key,
                            'odds_updated_at', v_game.odds_updated_at, 'sgo_event_id', v_game.sgo_event_id,
                            'espn_event_id', v_game.espn_event_id);
end $$;

create or replace function public.bbc_activate_live_window(p_window uuid, p_seconds int, p_away int, p_home int,
                                                            p_detail text, p_props_live boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_w bbc_live_windows; v_game bbc_games; v_nick text; v_left int;
begin
  update bbc_live_windows
     set status = 'open', closes_at = now() + make_interval(secs => p_seconds),
         away_score = p_away, home_score = p_home, detail = p_detail, props_live = coalesce(p_props_live, false)
   where id = p_window and status = 'loading'
  returning * into v_w;
  if not found then raise exception 'That live window is gone.'; end if;
  select * into v_game from bbc_games where id = v_w.game_id;
  select nickname into v_nick from bbc_players where id = v_w.opened_by;
  select 5 - count(*) into v_left from bbc_live_windows
   where opened_by = v_w.opened_by and game_id = v_w.game_id and status <> 'failed';
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_w.room_id, 'live_open', v_w.opened_by,
          '🔴 ' || v_nick || ' opened LIVE betting on ' || v_game.away_team || ' @ ' || v_game.home_team ||
          coalesce(' (' || p_away || '-' || p_home || ', ' || p_detail || ')', '') || '. ' || p_seconds || ' seconds, go!',
          jsonb_build_object('window_id', v_w.id, 'game_id', v_w.game_id, 'closes_at', v_w.closes_at, 'resets_left', v_left));
  return jsonb_build_object('window_id', v_w.id, 'closes_at', v_w.closes_at, 'resets_left', v_left);
end $$;

create or replace function public.bbc_fail_live_window(p_window uuid) returns void
language sql security definer set search_path = public as $$
  update bbc_live_windows set status = 'failed' where id = p_window and status = 'loading';
$$;

-- A live leg whose price was set before a score or turnover: void it, settle the ticket if done.
create or replace function public.bbc_void_live_leg(p_leg uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_leg bbc_bet_legs; v_nick text; v_bet bbc_bets;
begin
  update bbc_bet_legs set status = 'void', graded_by = 'auto', graded_at = now(), live_checked_at = now(), void_reason = p_reason
   where id = p_leg and status = 'pending'
  returning * into v_leg;
  if not found then return; end if;
  select * into v_bet from bbc_bets where id = v_leg.bet_id;
  select nickname into v_nick from bbc_players where id = v_bet.player_id;
  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_leg.room_id, 'live_void', v_bet.player_id, v_leg.bet_id,
          '📉 Line moved: ' || p_reason || ' before ' || v_nick || '''s live bet on ' || v_leg.label ||
          ' went in. That leg is void.',
          jsonb_build_object('leg_id', v_leg.id, 'reason', p_reason));
  perform bbc_settle_bet(v_leg.bet_id);
end $$;

create or replace function public.bbc_mark_live_checked(p_legs uuid[]) returns void
language sql security definer set search_path = public as $$
  update bbc_bet_legs set live_checked_at = now() where id = any(p_legs) and live_checked_at is null;
$$;

-- ───────────────────────────── placing bets ─────────────────────────────

create or replace function public.bbc_place_bet(p_player uuid, p_secret uuid, p_stake numeric, p_legs jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_player bbc_players; v_room bbc_rooms; v_game bbc_games; v_market bbc_markets; v_w bbc_live_windows;
  v_leg jsonb; v_outcome jsonb; v_opt jsonb;
  v_price int; v_point numeric; v_label text; v_event text; v_mkt text; v_sel text; v_key text;
  v_dec numeric; v_n int; v_bet uuid; v_seen text[] := '{}'; v_games text[] := '{}';
  v_legs jsonb := '[]'::jsonb; v_am int; v_payout numeric; v_msg text; v_item text;
  v_live boolean; v_odds_at timestamptz; v_note text; v_any_live boolean := false; v_sgp boolean := false; v_kind text;
begin
  perform bbc_auth(p_player, p_secret);
  select * into v_player from bbc_players where id = p_player for update;
  select * into v_room from bbc_rooms where id = v_player.room_id;
  if v_room.status <> 'open' then raise exception 'This room is closed. No more bets.'; end if;
  if v_player.frozen_until > now() then
    raise exception 'You''re frozen! 🧊 Thaws in % seconds.', ceil(extract(epoch from v_player.frozen_until - now()))::int;
  end if;

  p_stake := round(p_stake, 2);
  if p_stake is null or p_stake < 1 then raise exception 'The minimum bet is 1 Buck.'; end if;
  if p_stake > v_player.bankroll then
    raise exception 'You only have % Bucks left.', bbc_fmt_bucks(v_player.bankroll);
  end if;

  if p_legs is null or jsonb_typeof(p_legs) <> 'array' then raise exception 'Your slip is empty.'; end if;
  v_n := jsonb_array_length(p_legs);
  if v_n < 1 then raise exception 'Your slip is empty.'; end if;
  if v_n > 12 then raise exception 'Parlays max out at 12 legs.'; end if;

  for v_leg in select * from jsonb_array_elements(p_legs) loop
    v_live := false; v_odds_at := null; v_note := null; v_w := null;
    if v_leg->>'type' = 'prop' then
      select * into v_market from bbc_markets
       where id = (v_leg->>'market_id')::uuid and room_id = v_room.id;
      if not found then raise exception 'That prop is no longer on the board.'; end if;
      if v_market.status <> 'open' or (v_market.locks_at is not null and v_market.locks_at <= now()) then
        raise exception 'Betting has closed on "%".', v_market.title;
      end if;
      select o into v_opt from jsonb_array_elements(v_market.options) o where o->>'key' = v_leg->>'option';
      if v_opt is null then raise exception 'That option is not on the board.'; end if;
      v_price := (v_opt->>'price')::int;
      if v_leg ? 'price' and (v_leg->>'price')::int <> v_price then
        raise exception 'The odds on "%" moved to %. Review your slip and place it again.',
          v_opt->>'label', case when v_price > 0 then '+' else '' end || v_price;
      end if;
      v_key := 'm:' || v_market.id;
      v_mkt := 'prop'; v_sel := v_opt->>'key'; v_point := null;
      v_label := v_opt->>'label'; v_event := v_market.title;
    else
      select * into v_game from bbc_games where id = v_leg->>'game_id';
      if not found then raise exception 'That game is no longer on the board.'; end if;
      v_event := v_game.away_team || ' @ ' || v_game.home_team;
      if v_game.completed or v_game.live_state = 'post' then raise exception '% is over. Betting is closed.', v_event; end if;
      v_mkt := v_leg->>'market';
      v_sel := v_leg->>'selection';

      if v_game.commence_time <= now() then
        if not bbc_live_sport(v_game.sport_key) then
          raise exception '% has already started. Betting is closed.', v_event;
        end if;
        select * into v_w from bbc_live_windows
         where room_id = v_room.id and game_id = v_game.id and status = 'open' and closes_at > now()
         order by closes_at desc limit 1;
        if v_w.id is null then
          raise exception '% is live. Hit Go live to open a 90-second betting window.', v_event;
        end if;
        v_live := true;
        v_note := case when v_w.away_score is not null then v_w.away_score || '-' || v_w.home_score || ', ' || coalesce(v_w.detail, 'live') end;
      end if;

      if v_mkt in ('player_td', 'player_first_td') then
        if v_live and not (v_w.props_live and (v_game.props->>'live_at')::timestamptz >= v_w.opened_at - interval '30 seconds') then
          raise exception 'Touchdown scorer odds aren''t live for % right now.', v_event;
        end if;
        select o into v_outcome
          from jsonb_array_elements(coalesce(v_game.props->(case when v_mkt = 'player_td' then 'anytime' else 'first' end), '[]'::jsonb)) o
         where o->>'id' = v_sel;
        if v_outcome is null then raise exception 'That player prop is off the board right now.'; end if;
        v_price := (v_outcome->>'price')::int;
        v_point := null;
        if v_leg ? 'price' and (v_leg->>'price')::int <> v_price then
          raise exception 'The odds on % moved to %. Review your slip and place it again.',
            v_outcome->>'name', case when v_price > 0 then '+' else '' end || v_price;
        end if;
        v_label := (v_outcome->>'name') || case when v_mkt = 'player_td' then ' anytime TD' else ' first TD' end;
        v_key := 'g:' || v_game.id || case when v_mkt = 'player_td' then ':td:' || v_sel else ':first' end;
        if v_live then v_odds_at := coalesce((v_game.props->>'odds_at')::timestamptz, (v_game.props->>'live_at')::timestamptz); end if;
      elsif v_mkt in ('h2h', 'spreads', 'totals') then
        if v_live and (v_game.odds_updated_at is null or v_game.odds_updated_at < v_w.opened_at - interval '30 seconds') then
          raise exception 'Live odds for % are still loading. Try again in a second.', v_event;
        end if;
        select o into v_outcome from jsonb_array_elements(coalesce(v_game.odds->v_mkt, '[]'::jsonb)) o
         where o->>'name' = v_sel;
        if v_outcome is null then raise exception 'That line is off the board right now.'; end if;
        v_price := (v_outcome->>'price')::int;
        v_point := (v_outcome->>'point')::numeric;
        if (v_leg ? 'point' and v_point is distinct from (v_leg->>'point')::numeric)
           or (v_leg ? 'price' and (v_leg->>'price')::int <> v_price) then
          raise exception 'The line on % moved. Review your slip and place it again.', v_sel;
        end if;
        v_label := case v_mkt
                     when 'h2h' then case when v_sel = 'Draw' then 'Draw' else v_sel || ' ML' end
                     when 'spreads' then v_sel || ' ' || bbc_fmt_point(v_point)
                     else v_sel || ' ' || trim_scale(v_point)::text end;
        v_key := 'g:' || v_game.id || ':' || v_mkt;
        if v_live then v_odds_at := coalesce((v_game.odds_times->>v_mkt)::timestamptz, v_game.odds_updated_at); end if;
      else
        raise exception 'Unknown bet type.';
      end if;
      if v_game.id = any(v_games) then v_sgp := true; end if;
      v_games := v_games || v_game.id;
    end if;

    if v_key = any(v_seen) then
      raise exception 'Two of those picks can''t both win (or it''s the same pick twice): %. Remove one.', v_label;
    end if;
    v_seen := v_seen || v_key;
    v_any_live := v_any_live or v_live;
    v_legs := v_legs || jsonb_build_object(
      'game_id', case when v_mkt = 'prop' then v_market.game_id else v_game.id end,
      'market_id', case when v_mkt = 'prop' then v_market.id else null end,
      'market', v_mkt, 'selection', v_sel, 'point', v_point, 'price', v_price,
      'label', v_label, 'event_label', v_event,
      'live', v_live, 'live_window_id', v_w.id, 'odds_at', v_odds_at, 'live_note', v_note);
  end loop;

  v_dec := bbc_parlay_decimal(v_legs);
  v_am := bbc_dec_to_am(v_dec);
  v_payout := round(p_stake * v_dec, 2);

  insert into bbc_bets (room_id, player_id, stake, decimal_odds, american_odds, potential_payout)
  values (v_room.id, p_player, p_stake, v_dec, v_am, v_payout)
  returning id into v_bet;

  insert into bbc_bet_legs (bet_id, room_id, game_id, market_id, market, selection, point, american_odds, label, event_label,
                            live, live_window_id, odds_at, live_note)
  select v_bet, v_room.id, x->>'game_id', (x->>'market_id')::uuid, x->>'market', x->>'selection',
         (x->>'point')::numeric, (x->>'price')::int, x->>'label', x->>'event_label',
         coalesce((x->>'live')::boolean, false), (x->>'live_window_id')::uuid, (x->>'odds_at')::timestamptz, x->>'live_note'
    from jsonb_array_elements(v_legs) x;

  update bbc_players set bankroll = bankroll - p_stake where id = p_player;

  v_kind := case when not v_sgp then 'parlay'
                 when (select count(distinct g) from unnest(v_games) g) = 1 and v_n = array_length(v_games, 1) then 'SGP'
                 else 'SGP+' end;
  if v_n = 1 then
    v_msg := v_player.nickname || ' put ' || bbc_fmt_bucks(p_stake) || ' on ' ||
             case when v_legs->0->>'market' = 'prop'
                  then '"' || (v_legs->0->>'event_label') || '" → ' || (v_legs->0->>'label')
                  else v_legs->0->>'label' end ||
             case when v_any_live then ' 🔴 LIVE.' else '.' end;
  else
    v_msg := v_player.nickname || ' fired a ' || v_n || '-leg ' || case when v_any_live then 'live ' else '' end ||
             v_kind || ' at ' || case when v_am > 0 then '+' else '' end || v_am || ' for ' || bbc_fmt_bucks(p_stake) || '.';
  end if;
  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_room.id, 'bet_placed', p_player, v_bet, v_msg,
          jsonb_build_object('stake', p_stake, 'american_odds', v_am, 'potential_payout', v_payout, 'legs', v_n,
                             'live', v_any_live, 'kind', case when v_n = 1 then 'single' else v_kind end));

  if p_stake >= 25 and (v_player.last_drop_at is null or v_player.last_drop_at < now() - interval '3 minutes')
     and random() < 0.4 then
    v_item := bbc_grant_item(p_player, 'ticket');
  end if;

  return jsonb_build_object('bet_id', v_bet, 'bankroll', v_player.bankroll - p_stake,
                            'american_odds', v_am, 'potential_payout', v_payout, 'item', v_item);
end $$;

-- ───────────────────────────── settling (SGP-aware) ─────────────────────────────
-- Same as before, except a winning ticket is priced from its won legs with bbc_parlay_decimal,
-- so a pushed or voided leg drops out without re-pricing the rest as independent picks.
create or replace function public.bbc_settle_bet(p_bet uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_bet bbc_bets; v_nick text; v_jinxer text; v_pending int; v_lost int; v_won int; v_void int; v_n int;
  v_dec numeric := 1; r record; v_status text; v_payout numeric; v_profit numeric; v_skim numeric := 0;
  v_bad boolean := false; v_msg text; v_what text; v_extra text := '';
begin
  select * into v_bet from bbc_bets where id = p_bet for update;
  if not found or v_bet.status <> 'pending' then return; end if;

  select count(*) filter (where status = 'pending'), count(*) filter (where status = 'lost'),
         count(*) filter (where status = 'won'), count(*) filter (where status = 'void'), count(*)
    into v_pending, v_lost, v_won, v_void, v_n
    from bbc_bet_legs where bet_id = p_bet;
  if v_pending > 0 then return; end if;

  if v_lost > 0 then
    v_status := 'lost'; v_bad := (v_n >= 3 and v_lost = 1);
    v_payout := case when v_bet.mulligan_golden then v_bet.stake
                     when v_bet.mulligan then round(v_bet.stake / 2, 2) else 0 end;
    if v_bet.mulligan then
      v_extra := case when v_bet.mulligan_golden then ' 🌟 Golden Mulligan refunded all ' else ' ☂️ Mulligan saved ' end || bbc_fmt_bucks(v_payout) || '.';
    end if;
  elsif v_won = 0 then
    v_status := case when v_void = v_n then 'void' else 'push' end; v_payout := v_bet.stake;
  else
    select bbc_parlay_decimal(jsonb_agg(jsonb_build_object('game_id', game_id, 'market_id', market_id, 'market', market,
                                                             'selection', selection, 'price', american_odds)))
      into v_dec
      from bbc_bet_legs where bet_id = p_bet and status = 'won';
    v_status := 'won';
    v_profit := v_bet.stake * v_dec - v_bet.stake;
    if v_bet.boost_golden then v_profit := v_profit * 2; v_extra := ' 🌟 Golden Boost doubled it.';
    elsif v_bet.boosted then v_profit := v_profit * 1.5; v_extra := ' 🍄 Boosted.'; end if;
    v_payout := round(v_bet.stake + v_profit, 2);
    if v_bet.jinxed_by is not null and v_bet.jinxed_by <> v_bet.player_id then
      v_skim := round(v_profit * case when v_bet.jinx_golden then 0.5 else 0.25 end, 2);
      v_payout := v_payout - v_skim;
      update bbc_players set bankroll = bankroll + v_skim where id = v_bet.jinxed_by returning nickname into v_jinxer;
      v_extra := v_extra || ' 🍌 ' || v_jinxer || '''s ' || case when v_bet.jinx_golden then 'Golden Jinx' else 'Jinx' end ||
                 ' skimmed ' || bbc_fmt_bucks(v_skim) || '.';
    end if;
  end if;

  update bbc_bets set status = v_status, payout = v_payout, bad_beat = v_bad, settled_at = now(),
                      skimmed = nullif(v_skim, 0)
   where id = p_bet;
  if v_payout > 0 then
    update bbc_players set bankroll = bankroll + v_payout where id = v_bet.player_id returning nickname into v_nick;
  else
    select nickname into v_nick from bbc_players where id = v_bet.player_id;
  end if;

  if v_n = 1 then
    select label into v_what from bbc_bet_legs where bet_id = p_bet;
  else
    v_what := 'a ' || v_n || '-leg parlay';
  end if;
  v_msg := case
    when v_bad then v_nick || '''s ' || v_n || '-leg parlay died by one leg. Bad beat.'
    when v_status = 'won' then v_nick || ' cashed ' || bbc_fmt_bucks(v_payout) || ' on ' || v_what || '.'
    when v_status = 'lost' then v_nick || ' lost ' || bbc_fmt_bucks(v_bet.stake) || ' on ' || v_what || '.'
    when v_status = 'push' then v_nick || ' pushed on ' || v_what || '. Stake returned.'
    else v_nick || '''s bet on ' || v_what || ' was voided. Stake returned.' end || v_extra;

  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_bet.room_id, 'bet_settled', v_bet.player_id, p_bet, v_msg,
          jsonb_build_object('status', v_status, 'payout', v_payout, 'stake', v_bet.stake, 'bad_beat', v_bad,
                             'skimmed', v_skim, 'jinxed_by', v_bet.jinxed_by));

  if v_status = 'lost' and (v_bad or random() < 0.5) then
    perform bbc_grant_item(v_bet.player_id, 'consolation');
  end if;
end $$;

-- ───────────────────────────── access ─────────────────────────────
revoke all on function
  public.bbc_parlay_decimal(jsonb), public.bbc_open_live_window(uuid, uuid, text),
  public.bbc_activate_live_window(uuid, int, int, int, text, boolean), public.bbc_fail_live_window(uuid),
  public.bbc_void_live_leg(uuid, text), public.bbc_mark_live_checked(uuid[]), public.bbc_settle_bet(uuid)
from public, anon, authenticated;
grant execute on function public.bbc_parlay_decimal(jsonb), public.bbc_live_sport(text) to anon, authenticated, service_role;
grant execute on function public.bbc_open_live_window(uuid, uuid, text),
                          public.bbc_activate_live_window(uuid, int, int, int, text, boolean),
                          public.bbc_fail_live_window(uuid), public.bbc_void_live_leg(uuid, text),
                          public.bbc_mark_live_checked(uuid[]), public.bbc_settle_bet(uuid)
to service_role;
grant execute on function public.bbc_place_bet(uuid, uuid, numeric, jsonb) to anon, authenticated;
