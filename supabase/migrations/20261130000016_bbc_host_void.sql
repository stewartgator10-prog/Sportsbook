-- Bad Beat Club: the host can void bets. One leg (the rest of the ticket rides on), a whole
-- open ticket (stake refunded), or every open bet on one player (didn't play, wrong line…).

create or replace function public.bbc_host_void_leg(p_player uuid, p_secret uuid, p_leg uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_leg bbc_bet_legs; v_owner text;
begin
  v_host := bbc_require_host(p_player, p_secret);
  update bbc_bet_legs set status = 'void', graded_by = 'host', graded_at = now(),
         void_reason = coalesce(nullif(btrim(p_reason), ''), 'voided by the host')
   where id = p_leg and room_id = v_host.room_id and status = 'pending'
  returning * into v_leg;
  if not found then raise exception 'That pick is already settled.'; end if;
  select p.nickname into v_owner from bbc_bets b join bbc_players p on p.id = b.player_id where b.id = v_leg.bet_id;
  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_leg.room_id, 'host_void', v_host.id, v_leg.bet_id,
          '🧹 Host voided ' || v_leg.label || ' on ' || v_owner || '''s ticket' || coalesce(': ' || nullif(btrim(p_reason), ''), '') || '.',
          jsonb_build_object('leg_id', v_leg.id, 'reason', p_reason));
  perform bbc_settle_bet(v_leg.bet_id);
end $$;

create or replace function public.bbc_host_void_ticket(p_player uuid, p_secret uuid, p_bet uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_bet bbc_bets; v_owner text;
begin
  v_host := bbc_require_host(p_player, p_secret);
  select * into v_bet from bbc_bets where id = p_bet and room_id = v_host.room_id for update;
  if not found or v_bet.status <> 'pending' then raise exception 'That ticket is already settled.'; end if;
  update bbc_bet_legs set status = 'void', graded_by = 'host', graded_at = now(),
         void_reason = coalesce(nullif(btrim(p_reason), ''), 'voided by the host')
   where bet_id = p_bet and status = 'pending';
  update bbc_bets set status = 'void', payout = stake, settled_at = now() where id = p_bet;
  update bbc_players set bankroll = bankroll + v_bet.stake where id = v_bet.player_id returning nickname into v_owner;
  insert into bbc_events (room_id, kind, player_id, bet_id, message, payload)
  values (v_bet.room_id, 'bet_settled', v_bet.player_id, p_bet,
          '🧹 Host voided ' || v_owner || '''s ticket' || coalesce(': ' || nullif(btrim(p_reason), ''), '') || '. ' ||
          bbc_fmt_bucks(v_bet.stake) || ' refunded.',
          jsonb_build_object('status', 'void', 'payout', v_bet.stake, 'stake', v_bet.stake, 'reason', p_reason, 'by_host', true));
end $$;

-- Every open pick on one player in this room (selection is the player id, or "<id>|over/under").
create or replace function public.bbc_host_void_player(p_player uuid, p_secret uuid, p_game text, p_player_id text, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; r record; v_n int := 0; v_bets uuid[] := '{}'; v_name text; b uuid;
begin
  v_host := bbc_require_host(p_player, p_secret);
  for r in select * from bbc_bet_legs
            where room_id = v_host.room_id and game_id = p_game and status = 'pending'
              and market in ('player_td','player_first_td','player_pass_tds','player_pass_yds','player_rush_yds','player_rec_yds')
              and split_part(selection, '|', 1) = p_player_id
            for update loop
    update bbc_bet_legs set status = 'void', graded_by = 'host', graded_at = now(),
           void_reason = coalesce(nullif(btrim(p_reason), ''), 'voided by the host') where id = r.id;
    v_name := coalesce(v_name, regexp_replace(r.label, ' (Over|Under|anytime TD|first TD).*$', ''));
    if not r.bet_id = any(v_bets) then v_bets := v_bets || r.bet_id; end if;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'No open bets on that player.'; end if;
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, 'host_void', v_host.id,
          '🧹 Host voided every open bet on ' || v_name || coalesce(' (' || nullif(btrim(p_reason), '') || ')', '') || ': ' ||
          v_n || ' pick' || case when v_n = 1 then '' else 's' end || '.',
          jsonb_build_object('game_id', p_game, 'player', p_player_id, 'count', v_n, 'reason', p_reason));
  foreach b in array v_bets loop perform bbc_settle_bet(b); end loop;
  return v_n;
end $$;

revoke all on function public.bbc_host_void_leg(uuid, uuid, uuid, text), public.bbc_host_void_ticket(uuid, uuid, uuid, text),
  public.bbc_host_void_player(uuid, uuid, text, text, text) from public;
grant execute on function public.bbc_host_void_leg(uuid, uuid, uuid, text), public.bbc_host_void_ticket(uuid, uuid, uuid, text),
  public.bbc_host_void_player(uuid, uuid, text, text, text) to anon, authenticated;
