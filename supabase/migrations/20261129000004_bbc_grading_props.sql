-- Bad Beat Club: faster grading (ESPN, Sports Game Odds, Odds API, host final),
-- NFL player TD props, and Haiku-assisted prop grading.

-- ───────────────────────────── schema ─────────────────────────────

alter table public.bbc_games
  add column espn_event_id   text,
  add column sgo_event_id    text,
  add column live_state      text,            -- pre | in | post (from ESPN)
  add column live_detail     text,            -- e.g. "Q3 4:12", "Final"
  add column final_source    text,            -- espn | sgo | odds_api | host
  add column props           jsonb not null default '{}'::jsonb,  -- { anytime:[{id,name,team,price}], first:[...], source, updated_at }
  add column props_claimed_at timestamptz,
  add column sgo_checked_at  timestamptz,
  add column ai_checked_at   timestamptz,
  add column ai_attempts     int not null default 0;

alter table public.bbc_sport_sync
  add column espn_synced_at       timestamptz,
  add column odds_live_checked_at timestamptz,
  add column odds_final_checked_at timestamptz;

alter table public.bbc_bet_legs drop constraint bbc_bet_legs_market_check;
alter table public.bbc_bet_legs add constraint bbc_bet_legs_market_check
  check (market in ('h2h','spreads','totals','prop','player_td','player_first_td'));
alter table public.bbc_bet_legs drop constraint bbc_bet_legs_graded_by_check;
alter table public.bbc_bet_legs add constraint bbc_bet_legs_graded_by_check
  check (graded_by in ('auto','host','ai'));
alter table public.bbc_bet_legs add column ai_suggestion jsonb;   -- { outcome, confidence, reason, at }
alter table public.bbc_markets add column ai_suggestion jsonb;

-- ───────────────────────────── placing player props ─────────────────────────────

create or replace function public.bbc_place_bet(p_player uuid, p_secret uuid, p_stake numeric, p_legs jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_player bbc_players; v_room bbc_rooms; v_game bbc_games; v_market bbc_markets;
  v_leg jsonb; v_outcome jsonb; v_opt jsonb;
  v_price int; v_point numeric; v_label text; v_event text; v_mkt text; v_sel text; v_key text;
  v_dec numeric := 1; v_n int; v_bet uuid; v_seen text[] := '{}';
  v_legs jsonb := '[]'::jsonb; v_am int; v_payout numeric; v_msg text; v_item text;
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
  if v_n > 10 then raise exception 'Parlays max out at 10 legs.'; end if;

  for v_leg in select * from jsonb_array_elements(p_legs) loop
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
      if v_game.completed or v_game.commence_time <= now() then
        raise exception '% @ % has already started. Betting is closed.', v_game.away_team, v_game.home_team;
      end if;
      v_mkt := v_leg->>'market';
      v_sel := v_leg->>'selection';
      v_event := v_game.away_team || ' @ ' || v_game.home_team;
      if v_mkt in ('player_td', 'player_first_td') then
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
      elsif v_mkt in ('h2h', 'spreads', 'totals') then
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
      else
        raise exception 'Unknown bet type.';
      end if;
      v_key := 'g:' || v_game.id;
    end if;

    if v_key = any(v_seen) then
      raise exception 'A parlay can only have one pick per game. Place them as singles instead.';
    end if;
    v_seen := v_seen || v_key;
    v_dec := v_dec * bbc_am_to_dec(v_price);
    v_legs := v_legs || jsonb_build_object(
      'game_id', case when v_mkt = 'prop' then v_market.game_id else v_game.id end,
      'market_id', case when v_mkt = 'prop' then v_market.id else null end,
      'market', v_mkt, 'selection', v_sel, 'point', v_point, 'price', v_price,
      'label', v_label, 'event_label', v_event);
  end loop;

  v_am := bbc_dec_to_am(v_dec);
  v_payout := round(p_stake * v_dec, 2);

  insert into bbc_bets (room_id, player_id, stake, decimal_odds, american_odds, potential_payout)
  values (v_room.id, p_player, p_stake, v_dec, v_am, v_payout)
  returning id into v_bet;

  insert into bbc_bet_legs (bet_id, room_id, game_id, market_id, market, selection, point, american_odds, label, event_label)
  select v_bet, v_room.id, x->>'game_id', (x->>'market_id')::uuid, x->>'market', x->>'selection',
         (x->>'point')::numeric, (x->>'price')::int, x->>'label', x->>'event_label'
    from jsonb_array_elements(v_legs) x;

  update bbc_players set bankroll = bankroll - p_stake where id = p_player;

  if v_n = 1 then
    v_msg := v_player.nickname || ' put ' || bbc_fmt_bucks(p_stake) || ' on ' ||
             case when v_legs->0->>'market' = 'prop'
                  then '"' || (v_legs->0->>'event_label') || '" → ' || (v_legs->0->>'label')
                  else v_legs->0->>'label' end || '.';
  else
    v_msg := v_player.nickname || ' fired a ' || v_n || '-leg parlay at ' ||
             case when v_am > 0 then '+' else '' end || v_am || ' for ' || bbc_fmt_bucks(p_stake) || '.';
  end if;
  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_room.id, 'bet_placed', p_player, v_bet, v_msg,
          jsonb_build_object('stake', p_stake, 'american_odds', v_am, 'potential_payout', v_payout, 'legs', v_n));

  if p_stake >= 25 and (v_player.last_drop_at is null or v_player.last_drop_at < now() - interval '3 minutes')
     and random() < 0.4 then
    v_item := bbc_grant_item(p_player, 'ticket');
  end if;

  return jsonb_build_object('bet_id', v_bet, 'bankroll', v_player.bankroll - p_stake,
                            'american_odds', v_am, 'potential_payout', v_payout, 'item', v_item);
end $$;

-- ───────────────────────────── host final score (C) ─────────────────────────────
-- Grades this room's main-line picks on a game from a score the host enters.
-- It never touches the shared game row, so other rooms are unaffected.
create or replace function public.bbc_host_final_score(p_player uuid, p_secret uuid, p_game text, p_away int, p_home int)
returns int
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_game bbc_games; r record; v_res text; v_count int := 0; v_bet uuid;
begin
  v_host := bbc_require_host(p_player, p_secret);
  if p_away is null or p_home is null or p_away < 0 or p_home < 0 or p_away > 500 or p_home > 500 then
    raise exception 'Enter both final scores.';
  end if;
  select * into v_game from bbc_games where id = p_game;
  if not found then raise exception 'That game is not on the board.'; end if;
  if v_game.commence_time > now() then raise exception 'That game has not started yet.'; end if;
  v_game.home_score := p_home;
  v_game.away_score := p_away;

  for r in select id, bet_id, market, selection, point from bbc_bet_legs
            where room_id = v_host.room_id and game_id = p_game and status = 'pending'
              and market in ('h2h', 'spreads', 'totals') for update loop
    v_res := bbc_leg_result(r.market, r.selection, r.point, v_game);
    if v_res is not null then
      update bbc_bet_legs set status = v_res, graded_by = 'host', graded_at = now() where id = r.id;
      v_count := v_count + 1;
    end if;
  end loop;

  for v_bet in select distinct bet_id from bbc_bet_legs where room_id = v_host.room_id and game_id = p_game loop
    perform bbc_settle_bet(v_bet);
  end loop;

  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, 'host_final', p_player,
          '🏁 Final, per the host: ' || v_game.away_team || ' ' || p_away || ', ' || v_game.home_team || ' ' || p_home || '.',
          jsonb_build_object('game_id', p_game, 'away', p_away, 'home', p_home, 'graded', v_count));
  return v_count;
end $$;

-- ───────────────────────────── AI grading (service role) ─────────────────────────────

-- Player TD props are graded once per (game, market, player) and applied to every room.
create or replace function public.bbc_ai_grade_player(p_game text, p_market text, p_selection text, p_status text,
                                                      p_suggestion jsonb, p_auto boolean)
returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_count int := 0; v_bet uuid; v_rooms uuid[] := '{}'; v_room uuid; v_label text;
begin
  if p_status not in ('won', 'lost', 'void') then raise exception 'bad status %', p_status; end if;
  for r in select id, bet_id, room_id, label from bbc_bet_legs
            where game_id = p_game and market = p_market and selection = p_selection and status = 'pending' for update loop
    if p_auto then
      update bbc_bet_legs set status = p_status, graded_by = 'ai', graded_at = now(), ai_suggestion = p_suggestion where id = r.id;
      perform bbc_settle_bet(r.bet_id);
      if not r.room_id = any(v_rooms) then v_rooms := v_rooms || r.room_id; end if;
      v_label := r.label;
    else
      update bbc_bet_legs set ai_suggestion = p_suggestion where id = r.id;
    end if;
    v_count := v_count + 1;
  end loop;
  foreach v_room in array v_rooms loop
    insert into bbc_events (room_id, kind, message, payload)
    values (v_room, 'ai_graded', '🤖 ' || v_label || ': ' || case p_status when 'won' then 'hit' when 'lost' then 'missed' else 'voided' end ||
            coalesce('. ' || (p_suggestion->>'reason'), ''),
            jsonb_build_object('game_id', p_game, 'market', p_market, 'selection', p_selection, 'status', p_status));
  end loop;
  return v_count;
end $$;

-- Room props (the Bookie's or the host's) tied to a game. p_option null = void.
create or replace function public.bbc_ai_grade_market(p_market uuid, p_option text, p_suggestion jsonb, p_auto boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare v_market bbc_markets; v_label text; v_bet uuid;
begin
  select * into v_market from bbc_markets where id = p_market for update;
  if not found or v_market.status in ('settled', 'void') then return; end if;
  if not p_auto then
    update bbc_markets set ai_suggestion = p_suggestion where id = p_market;
    return;
  end if;
  if p_option is not null then
    select o->>'label' into v_label from jsonb_array_elements(v_market.options) o where o->>'key' = p_option;
    if v_label is null then raise exception 'bad option %', p_option; end if;
  end if;
  update bbc_markets
     set status = case when p_option is null then 'void' else 'settled' end,
         winning_option = p_option, settled_at = now(), ai_suggestion = p_suggestion
   where id = p_market;
  update bbc_bet_legs
     set status = case when p_option is null then 'void' when selection = p_option then 'won' else 'lost' end,
         graded_by = 'ai', graded_at = now()
   where market_id = p_market and status = 'pending';
  for v_bet in select distinct bet_id from bbc_bet_legs where market_id = p_market loop
    perform bbc_settle_bet(v_bet);
  end loop;
  insert into bbc_events (room_id, kind, message, payload)
  values (v_market.room_id, 'prop_settled',
          '🤖 Prop graded: "' || v_market.title || '" → ' || coalesce(v_label, 'void') || coalesce('. ' || (p_suggestion->>'reason'), ''),
          jsonb_build_object('market_id', p_market, 'option', p_option, 'by', 'ai'));
end $$;

-- ───────────────────────────── grants ─────────────────────────────

revoke all on function
  public.bbc_place_bet(uuid, uuid, numeric, jsonb),
  public.bbc_host_final_score(uuid, uuid, text, int, int),
  public.bbc_ai_grade_player(text, text, text, text, jsonb, boolean),
  public.bbc_ai_grade_market(uuid, text, jsonb, boolean)
from public, anon, authenticated;

grant execute on function public.bbc_place_bet(uuid, uuid, numeric, jsonb),
                          public.bbc_host_final_score(uuid, uuid, text, int, int)
to anon, authenticated;

grant execute on function public.bbc_ai_grade_player(text, text, text, text, jsonb, boolean),
                          public.bbc_ai_grade_market(uuid, text, jsonb, boolean)
to service_role;
