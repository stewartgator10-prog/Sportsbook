-- Golden items: a Golden box holds a golden version of a regular item that does more.
--   Boost +100% profit | Jinx skims 50% | Freeze 6 min | Blue Shell 20% and pierces Shields
--   Shield blocks 2 hits | Mulligan refunds the whole stake | Swap lets you pick the ticket

alter table public.bbc_items   add column golden boolean not null default false;
alter table public.bbc_players add column shield_charges int not null default 0;
update public.bbc_players set shield_charges = 1 where shielded;
alter table public.bbc_bets
  add column boost_golden    boolean not null default false,
  add column mulligan_golden boolean not null default false,
  add column jinx_golden     boolean not null default false;

create or replace function public.bbc_item_title(p text, p_golden boolean) returns text
language sql immutable set search_path = public as $$
  select case when p_golden then '🌟 Golden ' || regexp_replace(bbc_item_name(p), '^\S+\s', '') || ' ' || split_part(bbc_item_name(p), ' ', 1)
              else bbc_item_name(p) end
$$;

-- ───────────── item boxes ─────────────
create or replace function public.bbc_grant_item(p_player uuid, p_source text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_p bbc_players; v_n int; v_rank int; q numeric; v_held int; total numeric; r numeric; v_item text;
  items text[] := array['boost','jinx','freeze','shield','mulligan','swap','shell'];
  w numeric[]; v_old bbc_items; v_note text := ''; v_golden boolean := p_source = 'golden';
begin
  select * into v_p from bbc_players where id = p_player;
  select count(*) into v_held from bbc_items where player_id = p_player and status = 'held';
  if v_held >= 3 then
    if not v_golden then return null; end if;
    select * into v_old from bbc_items where player_id = p_player and status = 'held'
     order by golden, created_at limit 1 for update;  -- never bump a golden item if a regular one can go
    update bbc_items set status = 'used', used_at = now() where id = v_old.id;
    v_note := ' (it replaced ' || bbc_item_title(v_old.item, v_old.golden) || ')';
  end if;

  select count(*) into v_n from bbc_players where room_id = v_p.room_id;
  select count(*) into v_rank from bbc_players where room_id = v_p.room_id and bankroll > v_p.bankroll;
  q := case when v_n > 1 then v_rank::numeric / (v_n - 1) else 0 end;

  if v_n < 2 then
    w := array[35, 0, 0, 35, 30, 0, 0];
  elsif v_golden then
    -- any item can come golden; the leader doesn't get a Golden Blue Shell
    w := array[18, 16, 14, 14, 12, 12, case when v_rank > 0 then 14 else 0 end];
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

  insert into bbc_items (room_id, player_id, item, source, golden) values (v_p.room_id, p_player, v_item, p_source, v_golden);
  update bbc_players set last_drop_at = now() where id = p_player;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_p.room_id, 'item_drop', p_player,
          v_p.nickname || ' pulled ' || bbc_item_title(v_item, v_golden) ||
          case when v_golden then ' from a Golden box!' || v_note else ' from an item box.' end,
          jsonb_build_object('item', v_item, 'source', p_source, 'golden', v_golden));
  return v_item;
end $$;

-- ───────────── using items ─────────────
drop function public.bbc_use_item(uuid, uuid, uuid, uuid, uuid);
create or replace function public.bbc_use_item(
  p_player uuid, p_secret uuid, p_item uuid, p_target_player uuid default null, p_target_bet uuid default null,
  p_other_bet uuid default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me bbc_players; v_it bbc_items; v_bet bbc_bets; v_other bbc_bets; v_target bbc_players;
  v_blocked boolean := false; v_amount numeric := 0; v_msg text; v_name text; g boolean;
begin
  v_me := bbc_auth(p_player, p_secret);
  if (select status from bbc_rooms where id = v_me.room_id) <> 'open' then raise exception 'This room is closed.'; end if;
  select * into v_it from bbc_items where id = p_item and player_id = p_player for update;
  if not found or v_it.status <> 'held' then raise exception 'You do not have that item anymore.'; end if;
  g := v_it.golden;
  v_name := bbc_item_title(v_it.item, g);

  if v_it.item in ('boost', 'mulligan', 'swap') then
    select * into v_bet from bbc_bets where id = p_target_bet and player_id = p_player for update;
    if not found or v_bet.status <> 'pending' then raise exception 'Pick one of your open tickets.'; end if;
  end if;

  case v_it.item
    when 'boost' then
      if v_bet.boost_golden or (v_bet.boosted and not g) then raise exception 'That ticket is already boosted.'; end if;
      update bbc_bets set boosted = true, boost_golden = g where id = v_bet.id;
      v_msg := '🍄 ' || v_me.nickname || case when g then ' golden-boosted a ticket. Double profit if it hits!' else ' boosted a ticket. +50% profit if it hits.' end;

    when 'mulligan' then
      if v_bet.mulligan_golden or (v_bet.mulligan and not g) then raise exception 'That ticket already has a Mulligan.'; end if;
      update bbc_bets set mulligan = true, mulligan_golden = g where id = v_bet.id;
      v_msg := '☂️ ' || v_me.nickname || case when g then ' took a Golden Mulligan. Full refund if it loses.' else ' took a Mulligan on a ticket. Half back if it loses.' end;

    when 'shield' then
      if v_me.shield_charges >= (case when g then 2 else 1 end) then raise exception 'Your shield is already up.'; end if;
      update bbc_players set shielded = true, shield_charges = greatest(shield_charges, case when g then 2 else 1 end) where id = p_player;
      v_msg := '🛡️ ' || v_me.nickname || case when g then ' raised a Golden Shield. It blocks the next 2 hits.' else ' put a shield up.' end;

    when 'jinx' then
      select * into v_bet from bbc_bets where id = p_target_bet and room_id = v_me.room_id for update;
      if not found or v_bet.status <> 'pending' or v_bet.player_id = p_player then
        raise exception 'Pick a friend''s open ticket to jinx.';
      end if;
      if v_bet.jinxed_by is not null then raise exception 'That ticket is already jinxed.'; end if;
      select * into v_target from bbc_players where id = v_bet.player_id for update;
      if v_target.shielded then v_blocked := true;
      else
        update bbc_bets set jinxed_by = p_player, jinx_golden = g where id = v_bet.id;
        v_msg := '🍌 ' || v_me.nickname || case when g then ' dropped a Golden Jinx on ' else ' jinxed ' end || v_target.nickname ||
                 '''s ticket. If it hits, ' || case when g then '50%' else '25%' end || ' of the profit is skimmed.';
      end if;

    when 'freeze' then
      select * into v_target from bbc_players where id = p_target_player and room_id = v_me.room_id for update;
      if not found or v_target.id = p_player then raise exception 'Pick a friend to freeze.'; end if;
      if v_target.shielded then v_blocked := true;
      else
        update bbc_players set frozen_until = greatest(coalesce(frozen_until, now()), now()) + make_interval(mins => case when g then 6 else 3 end)
         where id = v_target.id;
        v_msg := '🧊 ' || v_me.nickname || ' froze ' || v_target.nickname || ' for ' || case when g then '6 minutes. Golden ice!' else '3 minutes.' end;
      end if;

    when 'shell' then
      select * into v_target from bbc_players
       where room_id = v_me.room_id and id <> p_player
       order by bankroll desc, created_at asc limit 1 for update;
      if not found then raise exception 'Nobody to hit yet.'; end if;
      if v_target.shielded and not g then v_blocked := true;
      else
        v_amount := round(v_target.bankroll * case when g then 0.20 else 0.10 end, 2);
        update bbc_players set bankroll = bankroll - v_amount where id = v_target.id;
        v_msg := '🔵 ' || v_me.nickname || case when g then ' fired a Golden Blue Shell at ' else ' shelled ' end || v_target.nickname ||
                 '! −' || bbc_fmt_bucks(v_amount) || ' Bucks.' || case when g and v_target.shielded then ' Straight through the shield.' else '' end;
      end if;

    when 'swap' then
      if g and p_other_bet is not null then
        select * into v_other from bbc_bets
         where id = p_other_bet and room_id = v_me.room_id and status = 'pending' and player_id <> p_player for update;
        if not found then raise exception 'Pick a friend''s open ticket to take.'; end if;
      else
        select * into v_other from bbc_bets
         where room_id = v_me.room_id and status = 'pending' and player_id <> p_player
         order by random() limit 1 for update;
      end if;
      if v_other.id is null then raise exception 'Nobody else has an open ticket to swap with.'; end if;
      select * into v_target from bbc_players where id = v_other.player_id for update;
      if v_target.shielded then v_blocked := true;
      else
        update bbc_bets set player_id = v_target.id where id = v_bet.id;
        update bbc_bets set player_id = p_player where id = v_other.id;
        v_msg := '🔀 ' || v_me.nickname || case when g then ' hand-picked ' || v_target.nickname || '''s ticket with a Golden Swap!' else ' swapped tickets with ' || v_target.nickname || '!' end;
      end if;
  end case;

  if v_blocked then
    update bbc_players set shield_charges = greatest(shield_charges - 1, 0), shielded = shield_charges - 1 > 0
     where id = v_target.id;
    v_msg := '🛡️ ' || v_target.nickname || '''s shield ate ' || v_me.nickname || '''s ' || v_name || '.' ||
             case when v_target.shield_charges - 1 > 0 then ' One charge left.' else '' end;
  end if;
  -- a Golden Blue Shell that pierced a shield also breaks it
  if v_it.item = 'shell' and g and v_target.shielded then
    update bbc_players set shield_charges = 0, shielded = false where id = v_target.id;
  end if;

  update bbc_items
     set status = 'used', used_at = now(), target_player_id = v_target.id,
         target_bet_id = coalesce(v_bet.id, p_target_bet), blocked = v_blocked
   where id = p_item;

  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_me.room_id, 'item_used', p_player, v_bet.id, v_msg,
          jsonb_build_object('item', v_it.item, 'golden', g, 'actor_id', p_player, 'target_id', v_target.id,
                             'blocked', v_blocked, 'amount', v_amount, 'other_bet_id', v_other.id));

  return jsonb_build_object('item', v_it.item, 'golden', g, 'blocked', v_blocked, 'message', v_msg, 'amount', v_amount);
end $$;

-- ───────────── settlement with golden effects ─────────────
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
    for r in select american_odds from bbc_bet_legs where bet_id = p_bet and status = 'won' loop
      v_dec := v_dec * bbc_am_to_dec(r.american_odds);
    end loop;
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

revoke all on function
  public.bbc_item_title(text, boolean), public.bbc_grant_item(uuid, text),
  public.bbc_use_item(uuid, uuid, uuid, uuid, uuid, uuid), public.bbc_settle_bet(uuid)
from public, anon, authenticated;
grant execute on function public.bbc_use_item(uuid, uuid, uuid, uuid, uuid, uuid) to anon, authenticated;
grant execute on function public.bbc_settle_bet(uuid) to service_role;
