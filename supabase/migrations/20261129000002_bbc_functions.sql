-- Bad Beat Club — game logic. Every write path lives here so the rules
-- (bankroll, odds, locks, grading) are enforced server-side and atomically.

-- ───────────────────────────── helpers ─────────────────────────────

create or replace function public.bbc_am_to_dec(p int) returns numeric
language sql immutable set search_path = public as $$
  select case when p > 0 then 1 + p::numeric / 100 else 1 + 100::numeric / abs(p) end
$$;

create or replace function public.bbc_dec_to_am(d numeric) returns int
language sql immutable set search_path = public as $$
  select case when d >= 2 then round((d - 1) * 100)::int else round(-100 / (d - 1))::int end
$$;

create or replace function public.bbc_fmt_point(p numeric) returns text
language sql immutable set search_path = public as $$
  select case when p > 0 then '+' || trim_scale(p)::text
              when p = 0 then 'PK'
              else trim_scale(p)::text end
$$;

create or replace function public.bbc_fmt_bucks(n numeric) returns text
language sql immutable set search_path = public as $$
  select case when n = trunc(n) then to_char(n, 'FM999,999,999,990')
              else to_char(n, 'FM999,999,999,990.00') end
$$;

create or replace function public.bbc_auth(p_player uuid, p_secret uuid) returns public.bbc_players
language plpgsql stable security definer set search_path = public as $$
declare v public.bbc_players;
begin
  select p.* into v
    from bbc_players p join bbc_player_secrets s on s.player_id = p.id
   where p.id = p_player and s.secret = p_secret;
  if not found then
    raise exception 'We could not verify your seat in this room. Rejoin with your nickname.';
  end if;
  return v;
end $$;

create or replace function public.bbc_require_host(p_player uuid, p_secret uuid) returns public.bbc_players
language plpgsql stable security definer set search_path = public as $$
declare v public.bbc_players;
begin
  v := bbc_auth(p_player, p_secret);
  if not v.is_host then raise exception 'Only the host can do that.'; end if;
  return v;
end $$;

create or replace function public.bbc_new_code() returns text
language plpgsql volatile set search_path = public as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text;
begin
  loop
    c := '';
    for i in 1..5 loop
      c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1);
    end loop;
    exit when not exists (select 1 from bbc_rooms where code = c);
  end loop;
  return c;
end $$;

-- ───────────────────────────── rooms ─────────────────────────────

create or replace function public.bbc_create_room(
  p_room_name text, p_nickname text, p_avatar text, p_sports text[], p_starting_bank numeric default 1000
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_room bbc_rooms; v_player uuid; v_secret uuid;
begin
  p_nickname := btrim(coalesce(p_nickname, ''));
  if char_length(p_nickname) not between 1 and 20 then
    raise exception 'Pick a nickname between 1 and 20 characters.';
  end if;
  p_room_name := left(coalesce(nullif(btrim(p_room_name), ''), 'Game Night'), 60);
  p_starting_bank := coalesce(p_starting_bank, 1000);
  if p_starting_bank not in (500, 1000, 5000, 10000) then p_starting_bank := 1000; end if;

  insert into bbc_rooms (code, name, sports, starting_bank)
  values (bbc_new_code(), p_room_name, coalesce(p_sports, '{}'), p_starting_bank)
  returning * into v_room;

  insert into bbc_players (room_id, nickname, avatar, bankroll, is_host)
  values (v_room.id, p_nickname, left(coalesce(nullif(p_avatar, ''), '🎲'), 8), v_room.starting_bank, true)
  returning id into v_player;
  insert into bbc_player_secrets (player_id) values (v_player) returning secret into v_secret;
  update bbc_rooms set host_player_id = v_player where id = v_room.id;

  insert into bbc_events (room_id, kind, player_id, message)
  values (v_room.id, 'room_opened', v_player,
          p_nickname || ' opened the book. Everyone starts with ' || bbc_fmt_bucks(v_room.starting_bank) || ' Bucks.');

  return jsonb_build_object('room_id', v_room.id, 'code', v_room.code, 'player_id', v_player, 'secret', v_secret);
end $$;

create or replace function public.bbc_join_room(p_code text, p_nickname text, p_avatar text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_room bbc_rooms; v_player uuid; v_secret uuid;
begin
  select * into v_room from bbc_rooms where code = upper(btrim(p_code));
  if not found then raise exception 'No room with code %. Check the code and try again.', upper(btrim(p_code)); end if;
  if v_room.status <> 'open' then raise exception 'That room has closed. Ask the host to open a new one.'; end if;
  if (select count(*) from bbc_players where room_id = v_room.id) >= 40 then
    raise exception 'This room is full (40 players).';
  end if;
  p_nickname := btrim(coalesce(p_nickname, ''));
  if char_length(p_nickname) not between 1 and 20 then
    raise exception 'Pick a nickname between 1 and 20 characters.';
  end if;
  if exists (select 1 from bbc_players where room_id = v_room.id and lower(nickname) = lower(p_nickname)) then
    raise exception 'Someone in this room is already called %. Pick another nickname.', p_nickname;
  end if;

  insert into bbc_players (room_id, nickname, avatar, bankroll)
  values (v_room.id, p_nickname, left(coalesce(nullif(p_avatar, ''), '🎲'), 8), v_room.starting_bank)
  returning id into v_player;
  insert into bbc_player_secrets (player_id) values (v_player) returning secret into v_secret;

  insert into bbc_events (room_id, kind, player_id, message)
  values (v_room.id, 'joined', v_player, p_nickname || ' pulled up a stool.');

  return jsonb_build_object('room_id', v_room.id, 'code', v_room.code, 'player_id', v_player, 'secret', v_secret);
end $$;

-- ───────────────────────────── betting ─────────────────────────────

-- p_legs: [{ "type":"game", "game_id":"…", "market":"spreads", "selection":"Team", "point":-3.5, "price":-110 },
--          { "type":"prop", "market_id":"…", "option":"a", "price":150 }]
-- Prices/points sent by the client are only used to detect line movement;
-- the bet is always written at the price stored on the server.
create or replace function public.bbc_place_bet(p_player uuid, p_secret uuid, p_stake numeric, p_legs jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_player bbc_players; v_room bbc_rooms; v_game bbc_games; v_market bbc_markets;
  v_leg jsonb; v_outcome jsonb; v_opt jsonb;
  v_price int; v_point numeric; v_label text; v_event text; v_mkt text; v_sel text; v_key text;
  v_dec numeric := 1; v_n int; v_bet uuid; v_seen text[] := '{}';
  v_legs jsonb := '[]'::jsonb; v_am int; v_payout numeric; v_msg text;
begin
  perform bbc_auth(p_player, p_secret);
  select * into v_player from bbc_players where id = p_player for update;
  select * into v_room from bbc_rooms where id = v_player.room_id;
  if v_room.status <> 'open' then raise exception 'This room is closed. No more bets.'; end if;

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
      if v_mkt is null or v_mkt not in ('h2h', 'spreads', 'totals') then raise exception 'Unknown bet type.'; end if;
      v_sel := v_leg->>'selection';
      select o into v_outcome from jsonb_array_elements(coalesce(v_game.odds->v_mkt, '[]'::jsonb)) o
       where o->>'name' = v_sel;
      if v_outcome is null then raise exception 'That line is off the board right now.'; end if;
      v_price := (v_outcome->>'price')::int;
      v_point := (v_outcome->>'point')::numeric;
      if (v_leg ? 'point' and v_point is distinct from (v_leg->>'point')::numeric)
         or (v_leg ? 'price' and (v_leg->>'price')::int <> v_price) then
        raise exception 'The line on % moved. Review your slip and place it again.', v_sel;
      end if;
      v_key := 'g:' || v_game.id;
      v_event := v_game.away_team || ' @ ' || v_game.home_team;
      v_label := case v_mkt
                   when 'h2h' then case when v_sel = 'Draw' then 'Draw' else v_sel || ' ML' end
                   when 'spreads' then v_sel || ' ' || bbc_fmt_point(v_point)
                   else v_sel || ' ' || trim_scale(v_point)::text end;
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
    v_msg := v_player.nickname || ' put ' || bbc_fmt_bucks(p_stake) || ' on ' || (v_legs->0->>'label') || '.';
  else
    v_msg := v_player.nickname || ' fired a ' || v_n || '-leg parlay at ' ||
             case when v_am > 0 then '+' else '' end || v_am || ' for ' || bbc_fmt_bucks(p_stake) || '.';
  end if;
  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_room.id, 'bet_placed', p_player, v_bet, v_msg,
          jsonb_build_object('stake', p_stake, 'american_odds', v_am, 'potential_payout', v_payout, 'legs', v_n));

  return jsonb_build_object('bet_id', v_bet, 'bankroll', v_player.bankroll - p_stake,
                            'american_odds', v_am, 'potential_payout', v_payout);
end $$;

-- Settles a bet once every leg is graded. Idempotent.
create or replace function public.bbc_settle_bet(p_bet uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_bet bbc_bets; v_nick text; v_pending int; v_lost int; v_won int; v_void int; v_n int;
  v_dec numeric := 1; r record; v_status text; v_payout numeric; v_bad boolean := false;
  v_msg text; v_what text;
begin
  select * into v_bet from bbc_bets where id = p_bet for update;
  if not found or v_bet.status <> 'pending' then return; end if;

  select count(*) filter (where status = 'pending'), count(*) filter (where status = 'lost'),
         count(*) filter (where status = 'won'), count(*) filter (where status = 'void'), count(*)
    into v_pending, v_lost, v_won, v_void, v_n
    from bbc_bet_legs where bet_id = p_bet;
  if v_pending > 0 then return; end if;

  if v_lost > 0 then
    v_status := 'lost'; v_payout := 0; v_bad := (v_n >= 3 and v_lost = 1);
  elsif v_won = 0 then
    v_status := case when v_void = v_n then 'void' else 'push' end; v_payout := v_bet.stake;
  else
    for r in select american_odds from bbc_bet_legs where bet_id = p_bet and status = 'won' loop
      v_dec := v_dec * bbc_am_to_dec(r.american_odds);
    end loop;
    v_status := 'won'; v_payout := round(v_bet.stake * v_dec, 2);
  end if;

  update bbc_bets set status = v_status, payout = v_payout, bad_beat = v_bad, settled_at = now() where id = p_bet;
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
    else v_nick || '''s bet on ' || v_what || ' was voided. Stake returned.' end;

  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_bet.room_id, 'bet_settled', v_bet.player_id, p_bet, v_msg,
          jsonb_build_object('status', v_status, 'payout', v_payout, 'stake', v_bet.stake, 'bad_beat', v_bad));
end $$;

-- Result of a main-line leg given a final score. Returns null when it cannot be graded.
create or replace function public.bbc_leg_result(p_market text, p_selection text, p_point numeric, g public.bbc_games)
returns text
language plpgsql stable set search_path = public as $$
declare v_for int; v_against int; v_diff numeric; v_total numeric; v_three_way boolean;
begin
  if g.home_score is null or g.away_score is null then return null; end if;
  if p_market = 'totals' then
    v_total := g.home_score + g.away_score;
    if p_selection = 'Over' then
      return case when v_total > p_point then 'won' when v_total < p_point then 'lost' else 'push' end;
    elsif p_selection = 'Under' then
      return case when v_total < p_point then 'won' when v_total > p_point then 'lost' else 'push' end;
    end if;
    return null;
  end if;

  if p_market = 'h2h' and p_selection = 'Draw' then
    return case when g.home_score = g.away_score then 'won' else 'lost' end;
  end if;
  if p_selection = g.home_team then v_for := g.home_score; v_against := g.away_score;
  elsif p_selection = g.away_team then v_for := g.away_score; v_against := g.home_score;
  else return null; end if;

  if p_market = 'h2h' then
    v_three_way := exists (select 1 from jsonb_array_elements(coalesce(g.odds->'h2h', '[]'::jsonb)) o where o->>'name' = 'Draw');
    return case when v_for > v_against then 'won'
                when v_for < v_against then 'lost'
                when v_three_way then 'lost' else 'push' end;
  elsif p_market = 'spreads' then
    v_diff := v_for + coalesce(p_point, 0) - v_against;
    return case when v_diff > 0 then 'won' when v_diff < 0 then 'lost' else 'push' end;
  end if;
  return null;
end $$;

-- Called by the scheduled settlement job (service role only).
create or replace function public.bbc_grade_completed_games() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_res text; v_count int := 0; v_bet uuid;
begin
  for r in
    select l.id, l.market, l.selection, l.point, g as game
      from bbc_bet_legs l join bbc_games g on g.id = l.game_id
     where l.status = 'pending' and l.market <> 'prop' and g.completed and g.home_score is not null
       for update of l
  loop
    v_res := bbc_leg_result(r.market, r.selection, r.point, r.game);
    if v_res is not null then
      update bbc_bet_legs set status = v_res, graded_by = 'auto', graded_at = now() where id = r.id;
      v_count := v_count + 1;
    end if;
  end loop;

  for v_bet in
    select b.id from bbc_bets b
     where b.status = 'pending'
       and not exists (select 1 from bbc_bet_legs l where l.bet_id = b.id and l.status = 'pending')
  loop
    perform bbc_settle_bet(v_bet);
  end loop;
  return v_count;
end $$;

-- ───────────────────────────── props (host) ─────────────────────────────

create or replace function public.bbc_verify_host(p_player uuid, p_secret uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from bbc_players p join bbc_player_secrets s on s.player_id = p.id
                  where p.id = p_player and s.secret = p_secret and p.is_host)
$$;

-- p_props: [{ "title": "…", "options": [{ "label": "Yes", "price": 150 }, …] }]
create or replace function public.bbc_add_props(p_player uuid, p_secret uuid, p_game_id text, p_props jsonb, p_source text default 'host')
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_host bbc_players; v_game bbc_games; v_prop jsonb; v_opt jsonb; v_opts jsonb; v_i int;
  v_count int := 0; v_existing int; v_title text; v_price int; v_label text;
  v_keys text[] := array['a','b','c','d'];
begin
  v_host := bbc_require_host(p_player, p_secret);
  if (select status from bbc_rooms where id = v_host.room_id) <> 'open' then raise exception 'This room is closed.'; end if;
  if p_source not in ('ai', 'host') then p_source := 'host'; end if;
  if p_game_id is not null then
    select * into v_game from bbc_games where id = p_game_id;
    if not found then raise exception 'That game is no longer on the board.'; end if;
  end if;
  select count(*) into v_existing from bbc_markets where room_id = v_host.room_id;
  if v_existing + jsonb_array_length(p_props) > 60 then raise exception 'This room has hit the 60-prop limit.'; end if;

  for v_prop in select * from jsonb_array_elements(p_props) loop
    v_title := btrim(v_prop->>'title');
    if v_title is null or char_length(v_title) not between 3 and 140 then
      raise exception 'Prop questions need 3 to 140 characters.';
    end if;
    if jsonb_array_length(coalesce(v_prop->'options', '[]'::jsonb)) not between 2 and 4 then
      raise exception 'Each prop needs 2 to 4 options.';
    end if;
    v_opts := '[]'::jsonb; v_i := 0;
    for v_opt in select * from jsonb_array_elements(v_prop->'options') loop
      v_i := v_i + 1;
      v_label := left(btrim(v_opt->>'label'), 60);
      v_price := round((v_opt->>'price')::numeric)::int;
      if v_label is null or v_label = '' then raise exception 'Every option needs a label.'; end if;
      if v_price is null or abs(v_price) < 100 or v_price > 5000 or v_price < -2000 then
        raise exception 'Odds must be American style, like -150 or +200.';
      end if;
      v_opts := v_opts || jsonb_build_object('key', v_keys[v_i], 'label', v_label, 'price', v_price);
    end loop;
    insert into bbc_markets (room_id, game_id, title, source, options, locks_at, created_by)
    values (v_host.room_id, p_game_id, v_title, p_source, v_opts,
            case when v_game.id is not null then v_game.commence_time else null end, p_player);
    v_count := v_count + 1;
  end loop;

  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, 'props_added', p_player,
          case when p_source = 'ai'
               then 'The Bookie posted ' || v_count || ' new prop' || case when v_count = 1 then '' else 's' end ||
                    coalesce(' for ' || v_game.away_team || ' @ ' || v_game.home_team, '') || '.'
               when v_count = 1 then v_host.nickname || ' posted a prop: "' || (p_props->0->>'title') || '"'
               else v_host.nickname || ' posted ' || v_count || ' props.' end,
          jsonb_build_object('source', p_source, 'count', v_count, 'game_id', p_game_id));
  return v_count;
end $$;

create or replace function public.bbc_lock_prop(p_player uuid, p_secret uuid, p_market uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  update bbc_markets set status = 'locked' where id = p_market and room_id = v_host.room_id and status = 'open';
end $$;

-- p_option null = void the prop and refund its legs.
create or replace function public.bbc_settle_prop(p_player uuid, p_secret uuid, p_market uuid, p_option text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_market bbc_markets; v_label text; v_bet uuid;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_market from bbc_markets where id = p_market and room_id = v_host.room_id for update;
  if not found then raise exception 'That prop is not in this room.'; end if;
  if v_market.status in ('settled', 'void') then raise exception 'That prop is already settled.'; end if;
  if p_option is not null then
    select o->>'label' into v_label from jsonb_array_elements(v_market.options) o where o->>'key' = p_option;
    if v_label is null then raise exception 'That option is not part of this prop.'; end if;
  end if;

  update bbc_markets
     set status = case when p_option is null then 'void' else 'settled' end,
         winning_option = p_option, settled_at = now()
   where id = p_market;

  update bbc_bet_legs
     set status = case when p_option is null then 'void' when selection = p_option then 'won' else 'lost' end,
         graded_by = 'host', graded_at = now()
   where market_id = p_market and status = 'pending';

  for v_bet in select distinct bet_id from bbc_bet_legs where market_id = p_market loop
    perform bbc_settle_bet(v_bet);
  end loop;

  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, 'prop_settled', p_player,
          case when p_option is null then 'Prop voided: "' || v_market.title || '". Stakes returned.'
               else 'Prop settled: "' || v_market.title || '" → ' || v_label end,
          jsonb_build_object('market_id', p_market, 'option', p_option));
end $$;

-- Host override for a single leg on a pending bet (e.g. a game the scores feed missed).
create or replace function public.bbc_host_grade_leg(p_player uuid, p_secret uuid, p_leg uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_leg bbc_bet_legs;
begin
  v_host := bbc_require_host(p_player, p_secret);
  if p_status not in ('won', 'lost', 'push', 'void') then raise exception 'Grade must be won, lost, push or void.'; end if;
  select * into v_leg from bbc_bet_legs where id = p_leg and room_id = v_host.room_id for update;
  if not found then raise exception 'That pick is not in this room.'; end if;
  if v_leg.status <> 'pending' then raise exception 'That pick is already graded.'; end if;
  update bbc_bet_legs set status = p_status, graded_by = 'host', graded_at = now() where id = p_leg;
  perform bbc_settle_bet(v_leg.bet_id);
end $$;

-- ───────────────────────────── social ─────────────────────────────

create or replace function public.bbc_react(p_player uuid, p_secret uuid, p_bet uuid, p_emoji text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_p bbc_players;
begin
  v_p := bbc_auth(p_player, p_secret);
  if p_emoji not in ('🔥', '😂', '🧊', '💀', '🙏', '🐐') then raise exception 'That reaction is not available.'; end if;
  if not exists (select 1 from bbc_bets where id = p_bet and room_id = v_p.room_id) then
    raise exception 'That ticket is not in this room.';
  end if;
  delete from bbc_reactions where bet_id = p_bet and player_id = p_player and emoji = p_emoji;
  if found then return false; end if;
  insert into bbc_reactions (room_id, bet_id, player_id, emoji) values (v_p.room_id, p_bet, p_player, p_emoji);
  return true;
end $$;

-- Ends the night: refunds anything still pending and crowns the biggest bankroll.
create or replace function public.bbc_close_room(p_player uuid, p_secret uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_room bbc_rooms; r record; v_winner bbc_players; v_standings jsonb;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_room from bbc_rooms where id = v_host.room_id for update;
  if v_room.status = 'closed' then raise exception 'This room is already closed.'; end if;

  for r in select id, player_id, stake from bbc_bets where room_id = v_room.id and status = 'pending' for update loop
    update bbc_bet_legs set status = 'void', graded_by = 'host', graded_at = now() where bet_id = r.id and status = 'pending';
    update bbc_bets set status = 'void', payout = r.stake, settled_at = now() where id = r.id;
    update bbc_players set bankroll = bankroll + r.stake where id = r.player_id;
  end loop;

  select * into v_winner from bbc_players where room_id = v_room.id order by bankroll desc, created_at asc limit 1;
  select jsonb_agg(jsonb_build_object('player_id', id, 'nickname', nickname, 'avatar', avatar, 'bankroll', bankroll)
                   order by bankroll desc, created_at asc)
    into v_standings from bbc_players where room_id = v_room.id;

  update bbc_rooms set status = 'closed', closed_at = now(), winner_player_id = v_winner.id where id = v_room.id;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_room.id, 'room_closed', v_winner.id,
          'Book closed. ' || v_winner.nickname || ' takes the night with ' || bbc_fmt_bucks(v_winner.bankroll) || ' Bucks.',
          jsonb_build_object('standings', v_standings));
  return jsonb_build_object('winner_player_id', v_winner.id, 'standings', v_standings);
end $$;

-- ───────────────────────────── grants ─────────────────────────────

revoke all on function
  public.bbc_am_to_dec(int), public.bbc_dec_to_am(numeric), public.bbc_fmt_point(numeric), public.bbc_fmt_bucks(numeric),
  public.bbc_auth(uuid, uuid), public.bbc_require_host(uuid, uuid), public.bbc_new_code(),
  public.bbc_create_room(text, text, text, text[], numeric), public.bbc_join_room(text, text, text),
  public.bbc_place_bet(uuid, uuid, numeric, jsonb), public.bbc_settle_bet(uuid),
  public.bbc_leg_result(text, text, numeric, public.bbc_games), public.bbc_grade_completed_games(),
  public.bbc_verify_host(uuid, uuid), public.bbc_add_props(uuid, uuid, text, jsonb, text),
  public.bbc_lock_prop(uuid, uuid, uuid), public.bbc_settle_prop(uuid, uuid, uuid, text),
  public.bbc_host_grade_leg(uuid, uuid, uuid, text), public.bbc_react(uuid, uuid, uuid, text),
  public.bbc_close_room(uuid, uuid)
from public, anon, authenticated;

-- Client-callable (each one checks the player's secret itself).
grant execute on function
  public.bbc_create_room(text, text, text, text[], numeric), public.bbc_join_room(text, text, text),
  public.bbc_place_bet(uuid, uuid, numeric, jsonb), public.bbc_verify_host(uuid, uuid),
  public.bbc_add_props(uuid, uuid, text, jsonb, text), public.bbc_lock_prop(uuid, uuid, uuid),
  public.bbc_settle_prop(uuid, uuid, uuid, text), public.bbc_host_grade_leg(uuid, uuid, uuid, text),
  public.bbc_react(uuid, uuid, uuid, text), public.bbc_close_room(uuid, uuid)
to anon, authenticated;

-- Settlement job only.
grant execute on function public.bbc_grade_completed_games(), public.bbc_settle_bet(uuid) to service_role;
