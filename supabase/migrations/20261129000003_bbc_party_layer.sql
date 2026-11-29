-- Bad Beat Club — party layer: item boxes (Mario Kart rules), Quick Calls, streaks.

-- ───────────────────────────── schema ─────────────────────────────

alter table public.bbc_players
  add column frozen_until timestamptz,
  add column shielded     boolean not null default false,
  add column streak       int not null default 0,
  add column best_streak  int not null default 0,
  add column last_drop_at timestamptz;

alter table public.bbc_bets
  add column boosted   boolean not null default false,
  add column mulligan  boolean not null default false,
  add column jinxed_by uuid references public.bbc_players(id) on delete set null,
  add column skimmed   numeric(14,2);

create table public.bbc_items (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references public.bbc_rooms(id) on delete cascade,
  player_id        uuid not null references public.bbc_players(id) on delete cascade,
  item             text not null check (item in ('boost','jinx','freeze','shell','shield','mulligan','swap')),
  status           text not null default 'held' check (status in ('held','used')),
  source           text not null,
  target_player_id uuid references public.bbc_players(id) on delete set null,
  target_bet_id    uuid references public.bbc_bets(id) on delete set null,
  blocked          boolean not null default false,
  created_at       timestamptz not null default now(),
  used_at          timestamptz
);
create index bbc_items_room on public.bbc_items (room_id);
create index bbc_items_held on public.bbc_items (player_id) where status = 'held';

create table public.bbc_calls (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid not null references public.bbc_rooms(id) on delete cascade,
  question       text not null check (char_length(question) between 3 and 140),
  options        jsonb not null,  -- [{ "key": "a", "label": "Run" }, …]
  status         text not null default 'open' check (status in ('draft','open','resolved','void')),
  closes_at      timestamptz,
  correct_option text,
  source         text not null default 'host' check (source in ('ai','host')),
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz
);
create index bbc_calls_room on public.bbc_calls (room_id, created_at desc);

create table public.bbc_call_answers (
  call_id    uuid not null references public.bbc_calls(id) on delete cascade,
  room_id    uuid not null references public.bbc_rooms(id) on delete cascade,
  player_id  uuid not null references public.bbc_players(id) on delete cascade,
  option     text not null,
  correct    boolean,
  created_at timestamptz not null default now(),
  primary key (call_id, player_id)
);
create index bbc_call_answers_room on public.bbc_call_answers (room_id);

alter table public.bbc_items        enable row level security;
alter table public.bbc_calls        enable row level security;
alter table public.bbc_call_answers enable row level security;
create policy "bbc read items"   on public.bbc_items        for select to anon, authenticated using (true);
create policy "bbc read calls"   on public.bbc_calls        for select to anon, authenticated using (true);
create policy "bbc read answers" on public.bbc_call_answers for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.bbc_items, public.bbc_calls, public.bbc_call_answers from anon, authenticated;

alter publication supabase_realtime add table public.bbc_items, public.bbc_calls, public.bbc_call_answers;

-- ───────────────────────────── items ─────────────────────────────

create or replace function public.bbc_item_name(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'boost' then '🍄 Boost' when 'jinx' then '🍌 Jinx' when 'freeze' then '🧊 Freeze'
                when 'shell' then '🔵 Blue Shell' when 'shield' then '🛡️ Shield' when 'mulligan' then '☂️ Mulligan'
                when 'swap' then '🔀 Swap' else p end
$$;

-- Weighted item box. The further behind you are, the nastier your items (Mario Kart rules).
create or replace function public.bbc_grant_item(p_player uuid, p_source text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_p bbc_players; v_n int; v_rank int; q numeric; v_held int; total numeric; r numeric; v_item text;
  items text[] := array['boost','jinx','freeze','shield','mulligan','swap','shell'];
  w numeric[];
begin
  select * into v_p from bbc_players where id = p_player;
  select count(*) into v_held from bbc_items where player_id = p_player and status = 'held';
  if v_held >= 3 then return null; end if;

  select count(*) into v_n from bbc_players where room_id = v_p.room_id;
  select count(*) into v_rank from bbc_players where room_id = v_p.room_id and bankroll > v_p.bankroll;
  q := case when v_n > 1 then v_rank::numeric / (v_n - 1) else 0 end;  -- 0 = leader, 1 = last

  if v_n < 2 then
    w := array[35, 0, 0, 35, 30, 0, 0];
  else
    w := array[20, 20, 15, 25 - 15 * q, 10 + 5 * q, 5 + 10 * q,
               case when v_n >= 3 and q >= 0.5 then 30 * q else 0 end];
  end if;
  select sum(x) into total from unnest(w) x;
  r := random() * total;
  for i in 1..7 loop
    r := r - w[i];
    if r <= 0 and w[i] > 0 then v_item := items[i]; exit; end if;
  end loop;
  v_item := coalesce(v_item, 'boost');

  insert into bbc_items (room_id, player_id, item, source) values (v_p.room_id, p_player, v_item, p_source);
  update bbc_players set last_drop_at = now() where id = p_player;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_p.room_id, 'item_drop', p_player, v_p.nickname || ' pulled ' || bbc_item_name(v_item) || ' from an item box.',
          jsonb_build_object('item', v_item, 'source', p_source));
  return v_item;
end $$;

create or replace function public.bbc_use_item(
  p_player uuid, p_secret uuid, p_item uuid, p_target_player uuid default null, p_target_bet uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me bbc_players; v_it bbc_items; v_bet bbc_bets; v_other bbc_bets; v_target bbc_players;
  v_blocked boolean := false; v_amount numeric := 0; v_msg text; v_name text;
begin
  v_me := bbc_auth(p_player, p_secret);
  if (select status from bbc_rooms where id = v_me.room_id) <> 'open' then raise exception 'This room is closed.'; end if;
  select * into v_it from bbc_items where id = p_item and player_id = p_player for update;
  if not found or v_it.status <> 'held' then raise exception 'You do not have that item anymore.'; end if;
  v_name := bbc_item_name(v_it.item);

  if v_it.item in ('boost', 'mulligan', 'swap') then
    select * into v_bet from bbc_bets where id = p_target_bet and player_id = p_player for update;
    if not found or v_bet.status <> 'pending' then raise exception 'Pick one of your open tickets.'; end if;
  end if;

  case v_it.item
    when 'boost' then
      if v_bet.boosted then raise exception 'That ticket is already boosted.'; end if;
      update bbc_bets set boosted = true where id = v_bet.id;
      v_msg := '🍄 ' || v_me.nickname || ' boosted a ticket. +50% profit if it hits.';

    when 'mulligan' then
      if v_bet.mulligan then raise exception 'That ticket already has a Mulligan.'; end if;
      update bbc_bets set mulligan = true where id = v_bet.id;
      v_msg := '☂️ ' || v_me.nickname || ' took a Mulligan on a ticket. Half back if it loses.';

    when 'shield' then
      if v_me.shielded then raise exception 'Your shield is already up.'; end if;
      update bbc_players set shielded = true where id = p_player;
      v_msg := '🛡️ ' || v_me.nickname || ' put a shield up.';

    when 'jinx' then
      select * into v_bet from bbc_bets where id = p_target_bet and room_id = v_me.room_id for update;
      if not found or v_bet.status <> 'pending' or v_bet.player_id = p_player then
        raise exception 'Pick a friend''s open ticket to jinx.';
      end if;
      if v_bet.jinxed_by is not null then raise exception 'That ticket is already jinxed.'; end if;
      select * into v_target from bbc_players where id = v_bet.player_id for update;
      if v_target.shielded then v_blocked := true;
      else
        update bbc_bets set jinxed_by = p_player where id = v_bet.id;
        v_msg := '🍌 ' || v_me.nickname || ' jinxed ' || v_target.nickname || '''s ticket. If it hits, 25% of the profit is skimmed.';
      end if;

    when 'freeze' then
      select * into v_target from bbc_players where id = p_target_player and room_id = v_me.room_id for update;
      if not found or v_target.id = p_player then raise exception 'Pick a friend to freeze.'; end if;
      if v_target.shielded then v_blocked := true;
      else
        update bbc_players set frozen_until = greatest(coalesce(frozen_until, now()), now()) + interval '3 minutes'
         where id = v_target.id;
        v_msg := '🧊 ' || v_me.nickname || ' froze ' || v_target.nickname || ' for 3 minutes.';
      end if;

    when 'shell' then
      select * into v_target from bbc_players
       where room_id = v_me.room_id and id <> p_player
       order by bankroll desc, created_at asc limit 1 for update;
      if not found then raise exception 'Nobody to hit yet.'; end if;
      if v_target.shielded then v_blocked := true;
      else
        v_amount := round(v_target.bankroll * 0.10, 2);
        update bbc_players set bankroll = bankroll - v_amount where id = v_target.id;
        v_msg := '🔵 ' || v_me.nickname || ' shelled ' || v_target.nickname || '! −' || bbc_fmt_bucks(v_amount) || ' Bucks.';
      end if;

    when 'swap' then
      select * into v_other from bbc_bets
       where room_id = v_me.room_id and status = 'pending' and player_id <> p_player
       order by random() limit 1 for update;
      if not found then raise exception 'Nobody else has an open ticket to swap with.'; end if;
      select * into v_target from bbc_players where id = v_other.player_id for update;
      if v_target.shielded then v_blocked := true;
      else
        update bbc_bets set player_id = v_target.id where id = v_bet.id;
        update bbc_bets set player_id = p_player where id = v_other.id;
        v_msg := '🔀 ' || v_me.nickname || ' swapped tickets with ' || v_target.nickname || '!';
      end if;
  end case;

  if v_blocked then
    update bbc_players set shielded = false where id = v_target.id;
    v_msg := '🛡️ ' || v_target.nickname || '''s shield ate ' || v_me.nickname || '''s ' || v_name || '.';
  end if;

  update bbc_items
     set status = 'used', used_at = now(), target_player_id = v_target.id,
         target_bet_id = coalesce(v_bet.id, p_target_bet), blocked = v_blocked
   where id = p_item;

  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_me.room_id, 'item_used', p_player, v_bet.id, v_msg,
          jsonb_build_object('item', v_it.item, 'actor_id', p_player, 'target_id', v_target.id,
                             'blocked', v_blocked, 'amount', v_amount, 'other_bet_id', v_other.id));

  return jsonb_build_object('item', v_it.item, 'blocked', v_blocked, 'message', v_msg, 'amount', v_amount);
end $$;

-- ───────────────────────────── betting (updated) ─────────────────────────────
-- Adds: freeze check, item-box drops, clearer prop wording in the feed.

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

  -- Item box: 40% on tickets of 25+ Bucks, at most one every 3 minutes.
  if p_stake >= 25 and (v_player.last_drop_at is null or v_player.last_drop_at < now() - interval '3 minutes')
     and random() < 0.4 then
    v_item := bbc_grant_item(p_player, 'ticket');
  end if;

  return jsonb_build_object('bet_id', v_bet, 'bankroll', v_player.bankroll - p_stake,
                            'american_odds', v_am, 'potential_payout', v_payout, 'item', v_item);
end $$;

-- Settlement with Boost (+50% profit), Jinx (25% of profit skimmed), Mulligan (half stake back),
-- and a 50% consolation item box on losses.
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
    v_payout := case when v_bet.mulligan then round(v_bet.stake / 2, 2) else 0 end;
    if v_bet.mulligan then v_extra := ' ☂️ Mulligan saved ' || bbc_fmt_bucks(v_payout) || '.'; end if;
  elsif v_won = 0 then
    v_status := case when v_void = v_n then 'void' else 'push' end; v_payout := v_bet.stake;
  else
    for r in select american_odds from bbc_bet_legs where bet_id = p_bet and status = 'won' loop
      v_dec := v_dec * bbc_am_to_dec(r.american_odds);
    end loop;
    v_status := 'won';
    v_profit := v_bet.stake * v_dec - v_bet.stake;
    if v_bet.boosted then v_profit := v_profit * 1.5; v_extra := ' 🍄 Boosted.'; end if;
    v_payout := round(v_bet.stake + v_profit, 2);
    if v_bet.jinxed_by is not null and v_bet.jinxed_by <> v_bet.player_id then
      v_skim := round(v_profit * 0.25, 2);
      v_payout := v_payout - v_skim;
      update bbc_players set bankroll = bankroll + v_skim where id = v_bet.jinxed_by returning nickname into v_jinxer;
      v_extra := v_extra || ' 🍌 ' || v_jinxer || '''s Jinx skimmed ' || bbc_fmt_bucks(v_skim) || '.';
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

-- ───────────────────────────── Quick Calls ─────────────────────────────

-- p_calls: [{ "question": "Next play?", "options": ["Run", "Pass"] }]
create or replace function public.bbc_post_calls(
  p_player uuid, p_secret uuid, p_calls jsonb, p_seconds int default 60, p_draft boolean default false, p_source text default 'host'
) returns int
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_call jsonb; v_q text; v_opts jsonb; v_lbl text; v_i int; v_count int := 0;
        v_keys text[] := array['a','b','c','d'];
begin
  v_host := bbc_require_host(p_player, p_secret);
  if (select status from bbc_rooms where id = v_host.room_id) <> 'open' then raise exception 'This room is closed.'; end if;
  if p_source not in ('ai', 'host') then p_source := 'host'; end if;
  p_seconds := least(greatest(coalesce(p_seconds, 60), 15), 600);
  if (select count(*) from bbc_calls where room_id = v_host.room_id and status = 'draft') > 30 then
    raise exception 'Too many draft calls. Launch or toss a few first.';
  end if;

  for v_call in select * from jsonb_array_elements(p_calls) loop
    v_q := btrim(v_call->>'question');
    if v_q is null or char_length(v_q) not between 3 and 140 then raise exception 'Quick Call questions need 3 to 140 characters.'; end if;
    if jsonb_array_length(coalesce(v_call->'options', '[]'::jsonb)) not between 2 and 4 then
      raise exception 'Quick Calls need 2 to 4 answers.';
    end if;
    v_opts := '[]'::jsonb; v_i := 0;
    for v_lbl in select jsonb_array_elements_text(v_call->'options') loop
      v_i := v_i + 1;
      v_lbl := left(btrim(v_lbl), 40);
      if v_lbl = '' then raise exception 'Every answer needs a label.'; end if;
      v_opts := v_opts || jsonb_build_object('key', v_keys[v_i], 'label', v_lbl);
    end loop;
    insert into bbc_calls (room_id, question, options, status, closes_at, source)
    values (v_host.room_id, v_q, v_opts,
            case when p_draft then 'draft' else 'open' end,
            case when p_draft then null else now() + make_interval(secs => p_seconds) end,
            p_source);
    v_count := v_count + 1;
  end loop;

  if p_draft then
    insert into bbc_events (room_id, kind, player_id, message, payload)
    values (v_host.room_id, 'calls_drafted', p_player,
            'The Bookie has ' || v_count || ' Quick Call' || case when v_count = 1 then '' else 's' end || ' ready for the host.',
            jsonb_build_object('count', v_count));
  else
    insert into bbc_events (room_id, kind, player_id, message, payload)
    values (v_host.room_id, 'call_opened', p_player, '⚡ Quick Call: ' || (p_calls->0->>'question'),
            jsonb_build_object('seconds', p_seconds));
  end if;
  return v_count;
end $$;

create or replace function public.bbc_launch_call(p_player uuid, p_secret uuid, p_call uuid, p_seconds int default 60)
returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_call bbc_calls;
begin
  v_host := bbc_require_host(p_player, p_secret);
  p_seconds := least(greatest(coalesce(p_seconds, 60), 15), 600);
  update bbc_calls set status = 'open', closes_at = now() + make_interval(secs => p_seconds), created_at = now()
   where id = p_call and room_id = v_host.room_id and status = 'draft'
  returning * into v_call;
  if not found then raise exception 'That draft is gone.'; end if;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, 'call_opened', p_player, '⚡ Quick Call: ' || v_call.question, jsonb_build_object('seconds', p_seconds));
end $$;

create or replace function public.bbc_discard_call(p_player uuid, p_secret uuid, p_call uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  update bbc_calls set status = 'void', resolved_at = now()
   where id = p_call and room_id = v_host.room_id and status in ('draft', 'open');
end $$;

create or replace function public.bbc_answer_call(p_player uuid, p_secret uuid, p_call uuid, p_option text) returns void
language plpgsql security definer set search_path = public as $$
declare v_p bbc_players; v_call bbc_calls;
begin
  v_p := bbc_auth(p_player, p_secret);
  if v_p.frozen_until > now() then
    raise exception 'You''re frozen! 🧊 Thaws in % seconds.', ceil(extract(epoch from v_p.frozen_until - now()))::int;
  end if;
  select * into v_call from bbc_calls where id = p_call and room_id = v_p.room_id;
  if not found then raise exception 'That Quick Call is gone.'; end if;
  if v_call.status <> 'open' or v_call.closes_at <= now() then raise exception 'Too late! That call is locked.'; end if;
  if not exists (select 1 from jsonb_array_elements(v_call.options) o where o->>'key' = p_option) then
    raise exception 'That answer is not an option.';
  end if;
  insert into bbc_call_answers (call_id, room_id, player_id, option)
  values (p_call, v_p.room_id, p_player, p_option)
  on conflict (call_id, player_id) do update set option = excluded.option, created_at = now();
end $$;

-- Host taps the right answer (null = void). Right answers earn an item box; every 3 in a row = On Fire bonus box.
create or replace function public.bbc_resolve_call(p_player uuid, p_secret uuid, p_call uuid, p_option text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_call bbc_calls; v_label text; r record; v_right int := 0; v_total int := 0;
        v_fire text[] := '{}'; v_streak int;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_call from bbc_calls where id = p_call and room_id = v_host.room_id for update;
  if not found then raise exception 'That Quick Call is gone.'; end if;
  if v_call.status <> 'open' then raise exception 'That call is already settled.'; end if;

  if p_option is null then
    update bbc_calls set status = 'void', resolved_at = now() where id = p_call;
    insert into bbc_events (room_id, kind, player_id, message)
    values (v_host.room_id, 'call_resolved', p_player, 'Quick Call voided: ' || v_call.question);
    return jsonb_build_object('void', true);
  end if;

  select o->>'label' into v_label from jsonb_array_elements(v_call.options) o where o->>'key' = p_option;
  if v_label is null then raise exception 'That answer is not an option.'; end if;
  update bbc_calls set status = 'resolved', correct_option = p_option, resolved_at = now(),
                       closes_at = least(closes_at, now())
   where id = p_call;
  update bbc_call_answers set correct = (option = p_option) where call_id = p_call;

  for r in select a.player_id, a.correct, p.nickname from bbc_call_answers a join bbc_players p on p.id = a.player_id
            where a.call_id = p_call loop
    v_total := v_total + 1;
    if r.correct then
      v_right := v_right + 1;
      update bbc_players set streak = streak + 1, best_streak = greatest(best_streak, streak + 1)
       where id = r.player_id returning streak into v_streak;
      perform bbc_grant_item(r.player_id, 'quick_call');
      if v_streak % 3 = 0 then
        v_fire := v_fire || r.nickname;
        perform bbc_grant_item(r.player_id, 'on_fire');
      end if;
    else
      update bbc_players set streak = 0 where id = r.player_id;
    end if;
  end loop;
  -- Sitting out a call breaks your streak too.
  update bbc_players set streak = 0
   where room_id = v_host.room_id and streak > 0
     and id not in (select player_id from bbc_call_answers where call_id = p_call);

  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, 'call_resolved', p_player,
          '⚡ ' || v_call.question || ' → ' || v_label || '. ' || v_right || ' of ' || v_total || ' called it.' ||
          case when array_length(v_fire, 1) > 0 then ' 🔥 ' || array_to_string(v_fire, ', ') || ' on fire!' else '' end,
          jsonb_build_object('call_id', p_call, 'right', v_right, 'total', v_total, 'on_fire', to_jsonb(v_fire)));
  return jsonb_build_object('right', v_right, 'total', v_total);
end $$;

-- ───────────────────────────── grants ─────────────────────────────

revoke all on function
  public.bbc_item_name(text), public.bbc_grant_item(uuid, text),
  public.bbc_use_item(uuid, uuid, uuid, uuid, uuid),
  public.bbc_place_bet(uuid, uuid, numeric, jsonb), public.bbc_settle_bet(uuid),
  public.bbc_post_calls(uuid, uuid, jsonb, int, boolean, text), public.bbc_launch_call(uuid, uuid, uuid, int),
  public.bbc_discard_call(uuid, uuid, uuid), public.bbc_answer_call(uuid, uuid, uuid, text),
  public.bbc_resolve_call(uuid, uuid, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.bbc_use_item(uuid, uuid, uuid, uuid, uuid), public.bbc_place_bet(uuid, uuid, numeric, jsonb),
  public.bbc_post_calls(uuid, uuid, jsonb, int, boolean, text), public.bbc_launch_call(uuid, uuid, uuid, int),
  public.bbc_discard_call(uuid, uuid, uuid), public.bbc_answer_call(uuid, uuid, uuid, text),
  public.bbc_resolve_call(uuid, uuid, uuid, text)
to anon, authenticated;

grant execute on function public.bbc_settle_bet(uuid) to service_role;
