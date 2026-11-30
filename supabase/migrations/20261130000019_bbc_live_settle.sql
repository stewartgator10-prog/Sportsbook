-- Bad Beat Club: resolve bets mid-game from ESPN's play-by-play.
--  1. A ticket settles as lost the moment any leg loses (it used to wait for every leg).
--     A bad beat is still "every other leg came in"; a ticket that dies early isn't one.
--  2. bbc_grade_legs_live grades specific legs mid-game (server only). Live legs wait for
--     their line-moved check; one feed event per room and pick.
-- rooms.td_watch_at (migration 18) now throttles the host phone's live-settle checks.

do $$
declare f text; g text;
begin
  f := pg_get_functiondef('public.bbc_settle_bet(uuid)'::regprocedure);
  g := replace(f, '  if v_pending > 0 then return; end if;', '  if v_pending > 0 and v_lost = 0 then return; end if;');
  g := replace(g, 'v_status := ''lost''; v_bad := (v_n >= 3 and v_lost = 1);', 'v_status := ''lost''; v_bad := (v_n >= 3 and v_lost = 1 and v_pending = 0);');
  if g = f or position('v_pending > 0 and v_lost = 0' in g) = 0 or position('v_lost = 1 and v_pending = 0' in g) = 0 then
    raise exception 'bbc_settle_bet did not match the expected text; patch not applied';
  end if;
  execute g;
end $$;

create or replace function public.bbc_grade_legs_live(p_legs uuid[], p_status text, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_seen text[] := '{}'; v_key text;
begin
  if p_status not in ('won', 'lost') then raise exception 'bad status %', p_status; end if;
  for r in select l.* from bbc_bet_legs l join bbc_rooms rm on rm.id = l.room_id
            where l.id = any(p_legs) and l.status = 'pending' and rm.status = 'open'
              and (not coalesce(l.live, false) or l.live_checked_at is not null)
            order by l.room_id, l.label
            for update of l loop
    update bbc_bet_legs
       set status = p_status, graded_by = 'auto', graded_at = now(),
           ai_suggestion = jsonb_build_object('outcome', p_status, 'confidence', 'high', 'source', 'espn_live', 'reason', p_reason, 'at', now())
     where id = r.id;
    perform bbc_settle_bet(r.bet_id);
    v_key := r.room_id::text || r.label;
    if not v_key = any(v_seen) then
      v_seen := v_seen || v_key;
      insert into bbc_events (room_id, kind, message, payload)
      values (r.room_id, 'ai_graded', '📡 ' || r.label || ': ' || case p_status when 'won' then 'hit' else 'missed' end || '. ' || p_reason,
              jsonb_build_object('game_id', r.game_id, 'market', r.market, 'selection', r.selection, 'status', p_status, 'live', true));
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.bbc_grade_legs_live(uuid[], text, text) from public, anon, authenticated;
grant execute on function public.bbc_grade_legs_live(uuid[], text, text) to service_role;
