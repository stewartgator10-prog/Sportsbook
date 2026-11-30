-- Bad Beat Club: live settles stand out in the feed. The live grade event carries the pick,
-- the play that decided it and who held it; ticket results it causes are tagged live too.
create or replace function public.bbc_grade_legs_live(p_legs uuid[], p_status text, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0; v_seen text[] := '{}'; v_key text; v_names text[]; v_ids uuid[];
begin
  if p_status not in ('won', 'lost') then raise exception 'bad status %', p_status; end if;
  for r in select l.* from bbc_bet_legs l join bbc_rooms rm on rm.id = l.room_id
            where l.id = any(p_legs) and l.status = 'pending' and rm.status = 'open'
              and (not coalesce(l.live, false) or l.live_checked_at is not null)
            order by l.room_id, l.label
            for update of l loop
    v_key := r.room_id::text || r.label;
    if not v_key = any(v_seen) then
      v_seen := v_seen || v_key;
      -- everyone in this room holding this pick (before any of them settle)
      select array_agg(distinct p.nickname), array_agg(distinct p.id) into v_names, v_ids
        from bbc_bet_legs l2 join bbc_bets b on b.id = l2.bet_id join bbc_players p on p.id = b.player_id
       where l2.id = any(p_legs) and l2.room_id = r.room_id and l2.label = r.label and l2.status = 'pending'
         and (not coalesce(l2.live, false) or l2.live_checked_at is not null);
      insert into bbc_events (room_id, kind, message, payload)
      values (r.room_id, 'ai_graded', '📡 ' || r.label || ': ' || case p_status when 'won' then 'hit' else 'missed' end || '. ' || p_reason,
              jsonb_build_object('game_id', r.game_id, 'market', r.market, 'selection', r.selection, 'status', p_status, 'live', true,
                                 'label', r.label, 'reason', p_reason, 'holders', to_jsonb(coalesce(v_names, '{}')), 'holder_ids', to_jsonb(coalesce(v_ids, '{}'))));
    end if;
    update bbc_bet_legs
       set status = p_status, graded_by = 'auto', graded_at = now(),
           ai_suggestion = jsonb_build_object('outcome', p_status, 'confidence', 'high', 'source', 'espn_live', 'reason', p_reason, 'at', now())
     where id = r.id;
    perform bbc_settle_bet(r.bet_id);
    -- a ticket this settled mid-game: tag its result so the feed can show it as live
    update bbc_events set payload = payload || jsonb_build_object('live', true, 'reason', p_reason)
     where bet_id = r.bet_id and kind = 'bet_settled' and created_at >= now();
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.bbc_grade_legs_live(uuid[], text, text) from public, anon, authenticated;
grant execute on function public.bbc_grade_legs_live(uuid[], text, text) to service_role;
