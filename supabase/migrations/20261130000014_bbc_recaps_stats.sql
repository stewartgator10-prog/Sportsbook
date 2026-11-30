-- Bad Beat Club: a recap for every finished game, plus lifetime stats and game history
-- for accounts.
--   bbc_build_summary(room) → { room, standings, awards, totals }   (pure read)
--   bbc_room_summaries        saved recap, written when a room closes (host or clock)
--   bbc_my_profile()          the logged-in account's stats + history

create table public.bbc_room_summaries (
  room_id    uuid primary key references public.bbc_rooms(id) on delete cascade,
  summary    jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.bbc_room_summaries enable row level security;
create policy "bbc read summaries" on public.bbc_room_summaries for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.bbc_room_summaries from anon, authenticated;
alter publication supabase_realtime add table public.bbc_room_summaries;

-- ───────────────────────────── the recap ─────────────────────────────
create or replace function public.bbc_build_summary(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_room bbc_rooms; v_standings jsonb; v_awards jsonb := '[]'::jsonb; v_totals jsonb; r record;
  v_label text;
begin
  select * into v_room from bbc_rooms where id = p_room;
  if not found then return null; end if;

  -- per-player numbers
  create temp table if not exists _bbc_ps (
    player_id uuid, nickname text, avatar text, is_bot boolean, bankroll numeric, net numeric, rank int,
    tickets int, won int, lost int, wagered numeric, best_profit numeric,
    calls_right int, calls_total int, best_streak int, items_used int, thrown int, shells int, hits_taken int, skimmed numeric
  ) on commit drop;
  delete from _bbc_ps;
  insert into _bbc_ps
  select p.id, p.nickname, p.avatar, p.is_bot, p.bankroll, p.bankroll - v_room.starting_bank,
         row_number() over (order by p.bankroll desc, p.created_at)::int,
         coalesce(b.tickets, 0), coalesce(b.won, 0), coalesce(b.lost, 0), coalesce(b.wagered, 0), b.best_profit,
         coalesce(c.right_, 0), coalesce(c.total, 0), coalesce(p.best_streak, 0),
         coalesce(i.used, 0), coalesce(i.thrown, 0), coalesce(i.shells, 0), coalesce(h.hits, 0), coalesce(s.skim, 0)
    from bbc_players p
    left join (select player_id, count(*)::int tickets, count(*) filter (where status = 'won')::int won,
                      count(*) filter (where status = 'lost')::int lost, sum(stake) wagered,
                      max(payout - stake) filter (where status = 'won') best_profit
                 from bbc_bets where room_id = p_room group by player_id) b on b.player_id = p.id
    left join (select player_id, count(*) filter (where correct)::int right_, count(*) filter (where correct is not null)::int total
                 from bbc_call_answers where room_id = p_room group by player_id) c on c.player_id = p.id
    left join (select player_id, count(*)::int used,
                      count(*) filter (where target_player_id is not null and target_player_id <> player_id)::int thrown,
                      count(*) filter (where item = 'shell')::int shells
                 from bbc_items where room_id = p_room and status = 'used' group by player_id) i on i.player_id = p.id
    left join (select target_player_id pid, count(*)::int hits from bbc_items
                where room_id = p_room and status = 'used' and target_player_id is not null
                  and target_player_id <> player_id and not coalesce(blocked, false) group by 1) h on h.pid = p.id
    left join (select jinxed_by pid, sum(skimmed) skim from bbc_bets where room_id = p_room and skimmed > 0 group by 1) s on s.pid = p.id
   where p.room_id = p_room;

  select jsonb_agg(jsonb_build_object(
           'player_id', player_id, 'nickname', nickname, 'avatar', avatar, 'is_bot', is_bot, 'rank', rank,
           'bankroll', round(bankroll, 2), 'net', round(net, 2), 'tickets', tickets, 'won', won, 'lost', lost,
           'wagered', round(wagered, 2), 'calls_right', calls_right, 'calls_total', calls_total,
           'items_used', items_used, 'hits_taken', hits_taken) order by rank)
    into v_standings from _bbc_ps;

  -- awards (only the ones somebody actually earned)
  -- 💰 Biggest Hit: the most profit on one ticket
  select b.player_id, b.payout, b.payout - b.stake profit, b.american_odds,
         (select count(*) from bbc_bet_legs l where l.bet_id = b.id) legs,
         (select label from bbc_bet_legs l where l.bet_id = b.id limit 1) label
    into r from bbc_bets b where b.room_id = p_room and b.status = 'won' order by b.payout - b.stake desc limit 1;
  if r.player_id is not null and r.profit > 0 then
    v_label := case when r.legs > 1 then 'a ' || r.legs || '-leg parlay at ' || case when r.american_odds > 0 then '+' else '' end || r.american_odds else r.label end;
    v_awards := v_awards || (select jsonb_build_object('key', 'biggest_hit', 'emoji', '💰', 'title', 'Biggest Hit', 'player_id', player_id,
                  'nickname', nickname, 'avatar', avatar, 'detail', 'Cashed ' || bbc_fmt_bucks(r.payout) || ' on ' || v_label)
                  from _bbc_ps where player_id = r.player_id);
  end if;

  -- 💀 Worst Beat: the biggest parlay that died by one leg (or the biggest losing parlay)
  select b.player_id, b.potential_payout, b.bad_beat, (select count(*) from bbc_bet_legs l where l.bet_id = b.id) legs
    into r from bbc_bets b
   where b.room_id = p_room and b.status = 'lost' and (b.bad_beat or (select count(*) from bbc_bet_legs l where l.bet_id = b.id) > 1)
   order by b.bad_beat desc, b.potential_payout desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || (select jsonb_build_object('key', 'worst_beat', 'emoji', '💀', 'title', 'Worst Beat', 'player_id', player_id,
                  'nickname', nickname, 'avatar', avatar,
                  'detail', case when r.bad_beat then r.legs || '-leg parlay died by one leg. It would have paid ' || bbc_fmt_bucks(r.potential_payout)
                                 else 'Watched a ' || bbc_fmt_bucks(r.potential_payout) || ' parlay slip away' end)
                  from _bbc_ps where player_id = r.player_id);
  end if;

  -- 🎯 Sharpshooter: best ticket record (at least 3 settled)
  select * into r from _bbc_ps where won + lost >= 3 order by won::numeric / (won + lost) desc, won desc limit 1;
  if r.player_id is not null and r.won > 0 then
    v_awards := v_awards || jsonb_build_object('key', 'sharpshooter', 'emoji', '🎯', 'title', 'Sharpshooter', 'player_id', r.player_id,
                  'nickname', r.nickname, 'avatar', r.avatar, 'detail', r.won || ' of ' || (r.won + r.lost) || ' tickets cashed');
  end if;

  -- 🎲 Longshot: the longest odds that hit (+250 or longer)
  select b.player_id, b.american_odds into r from bbc_bets b
   where b.room_id = p_room and b.status = 'won' and b.american_odds >= 250 order by b.american_odds desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || (select jsonb_build_object('key', 'longshot', 'emoji', '🎲', 'title', 'Longshot', 'player_id', player_id,
                  'nickname', nickname, 'avatar', avatar, 'detail', 'Hit a +' || r.american_odds || ' ticket')
                  from _bbc_ps where player_id = r.player_id);
  end if;

  -- ⚡ Quick Draw: most Quick Calls right (at least 2)
  select * into r from _bbc_ps where calls_right >= 2 order by calls_right desc, best_streak desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || jsonb_build_object('key', 'quick_draw', 'emoji', '⚡', 'title', 'Quick Draw', 'player_id', r.player_id,
                  'nickname', r.nickname, 'avatar', r.avatar,
                  'detail', r.calls_right || ' of ' || r.calls_total || ' calls right' || case when r.best_streak >= 3 then ', best streak ' || r.best_streak else '' end);
  end if;

  -- 🔵 Chaos Agent: most items thrown at other players
  select * into r from _bbc_ps where thrown >= 1 order by thrown desc, shells desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || jsonb_build_object('key', 'chaos_agent', 'emoji', '🔵', 'title', 'Chaos Agent', 'player_id', r.player_id,
                  'nickname', r.nickname, 'avatar', r.avatar,
                  'detail', 'Threw ' || r.thrown || ' item' || case when r.thrown = 1 then '' else 's' end || ' at friends' ||
                            case when r.shells > 0 then ', including ' || r.shells || ' Blue Shell' || case when r.shells = 1 then '' else 's' end else '' end);
  end if;

  -- 🎯 Target on Their Back: hit the most (at least 2)
  select * into r from _bbc_ps where hits_taken >= 2 order by hits_taken desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || jsonb_build_object('key', 'target', 'emoji', '🥊', 'title', 'Target on Their Back', 'player_id', r.player_id,
                  'nickname', r.nickname, 'avatar', r.avatar, 'detail', 'Got hit by ' || r.hits_taken || ' items');
  end if;

  -- 🍌 Pickpocket: most Bucks skimmed with Jinxes
  select * into r from _bbc_ps where skimmed > 0 order by skimmed desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || jsonb_build_object('key', 'pickpocket', 'emoji', '🍌', 'title', 'Pickpocket', 'player_id', r.player_id,
                  'nickname', r.nickname, 'avatar', r.avatar, 'detail', 'Skimmed ' || bbc_fmt_bucks(r.skimmed) || ' Bucks with Jinxes');
  end if;

  -- 🐋 High Roller: most Bucks wagered
  select * into r from _bbc_ps where wagered > 0 order by wagered desc limit 1;
  if r.player_id is not null then
    v_awards := v_awards || jsonb_build_object('key', 'high_roller', 'emoji', '🐋', 'title', 'High Roller', 'player_id', r.player_id,
                  'nickname', r.nickname, 'avatar', r.avatar, 'detail', 'Put ' || bbc_fmt_bucks(r.wagered) || ' Bucks in play on ' || r.tickets || ' tickets');
  end if;

  select jsonb_build_object(
           'tickets', (select count(*) from bbc_bets where room_id = p_room),
           'wagered', (select coalesce(round(sum(stake), 2), 0) from bbc_bets where room_id = p_room),
           'paid_out', (select coalesce(round(sum(payout), 2), 0) from bbc_bets where room_id = p_room and status = 'won'),
           'parlays_hit', (select count(*) from bbc_bets b where room_id = p_room and status = 'won' and (select count(*) from bbc_bet_legs l where l.bet_id = b.id) > 1),
           'items_used', (select count(*) from bbc_items where room_id = p_room and status = 'used'),
           'blue_shells', (select count(*) from bbc_items where room_id = p_room and status = 'used' and item = 'shell'),
           'calls', (select count(*) from bbc_calls where room_id = p_room and status = 'resolved'),
           'live_windows', (select count(*) from bbc_live_windows where room_id = p_room and status = 'open'),
           'chats', (select count(*) from bbc_events where room_id = p_room and kind in ('chat', 'bot_chat')))
    into v_totals;

  return jsonb_build_object(
    'room', jsonb_build_object('name', v_room.name, 'code', v_room.code, 'starting_bank', v_room.starting_bank,
                               'started_at', v_room.created_at, 'ended_at', coalesce(v_room.closed_at, now()),
                               'minutes', round(extract(epoch from coalesce(v_room.closed_at, now()) - v_room.created_at) / 60),
                               'players', jsonb_array_length(coalesce(v_standings, '[]'::jsonb))),
    'standings', coalesce(v_standings, '[]'::jsonb),
    'awards', v_awards,
    'totals', v_totals);
end $$;

create or replace function public.bbc_save_summary(p_room uuid) returns void
language sql security definer set search_path = public as $$
  insert into bbc_room_summaries (room_id, summary) values (p_room, bbc_build_summary(p_room))
  on conflict (room_id) do update set summary = excluded.summary, created_at = now();
$$;

-- ───────────────────────────── closing now saves the recap ─────────────────────────────
create or replace function public.bbc_close_room_internal(p_room uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_room bbc_rooms; r record; v_winner bbc_players; v_standings jsonb; v_voided int := 0;
begin
  select * into v_room from bbc_rooms where id = p_room for update;
  if v_room.status = 'closed' then raise exception 'This room is already closed.'; end if;

  for r in select id, player_id, stake from bbc_bets where room_id = v_room.id and status = 'pending' for update loop
    update bbc_bet_legs set status = 'void', graded_by = 'host', graded_at = now() where bet_id = r.id and status = 'pending';
    update bbc_bets set status = 'void', payout = r.stake, settled_at = now() where id = r.id;
    update bbc_players set bankroll = bankroll + r.stake where id = r.player_id;
    v_voided := v_voided + 1;
  end loop;

  select * into v_winner from bbc_players where room_id = v_room.id order by bankroll desc, created_at asc limit 1;
  select jsonb_agg(jsonb_build_object('player_id', id, 'nickname', nickname, 'avatar', avatar, 'bankroll', bankroll)
                   order by bankroll desc, created_at asc)
    into v_standings from bbc_players where room_id = v_room.id;

  update bbc_rooms set status = 'closed', closed_at = now(), winner_player_id = v_winner.id where id = v_room.id;
  perform bbc_save_summary(v_room.id);
  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_room.id, 'room_closed', v_winner.id,
          case when p_reason = 'clock' then '🏁 Final whistle! ' else 'Book closed. ' end ||
          v_winner.nickname || ' takes the night with ' || bbc_fmt_bucks(v_winner.bankroll) || ' Bucks.' ||
          case when v_voided > 0 then ' (' || v_voided || ' open ticket' || case when v_voided = 1 then '' else 's' end || ' refunded.)' else '' end,
          jsonb_build_object('standings', v_standings, 'reason', p_reason));
  return jsonb_build_object('winner_player_id', v_winner.id, 'standings', v_standings);
end $$;

-- ───────────────────────────── account stats + history ─────────────────────────────
create or replace function public.bbc_my_profile() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_stats jsonb; v_history jsonb; v_awards jsonb;
begin
  if v_uid is null then raise exception 'Log in first.'; end if;

  create temp table if not exists _bbc_mine (
    player_id uuid, room_id uuid, code text, name text, status text, created_at timestamptz, closed_at timestamptz,
    starting_bank numeric, bankroll numeric, nickname text, avatar text, won boolean, rank int, players int, best_streak int
  ) on commit drop;
  delete from _bbc_mine;
  insert into _bbc_mine
  select p.id, r.id, r.code, r.name, r.status, r.created_at, r.closed_at, r.starting_bank, p.bankroll, p.nickname, p.avatar,
         r.winner_player_id = p.id,
         1 + (select count(*) from bbc_players q where q.room_id = r.id and (q.bankroll > p.bankroll or (q.bankroll = p.bankroll and q.created_at < p.created_at)))::int,
         (select count(*) from bbc_players q where q.room_id = r.id)::int,
         coalesce(p.best_streak, 0)
    from bbc_player_accounts a join bbc_players p on p.id = a.player_id join bbc_rooms r on r.id = p.room_id
   where a.user_id = v_uid;

  select coalesce(jsonb_agg(jsonb_build_object('emoji', aw->>'emoji', 'title', aw->>'title', 'key', aw->>'key', 'detail', aw->>'detail',
                                               'room', m.name, 'code', m.code, 'at', m.closed_at) order by m.closed_at desc), '[]'::jsonb)
    into v_awards
    from _bbc_mine m join bbc_room_summaries s on s.room_id = m.room_id, jsonb_array_elements(s.summary->'awards') aw
   where (aw->>'player_id')::uuid = m.player_id;

  select jsonb_build_object(
    'games', (select count(*) from _bbc_mine),
    'finished', (select count(*) from _bbc_mine where status = 'closed'),
    'wins', (select count(*) from _bbc_mine where status = 'closed' and won),
    'podiums', (select count(*) from _bbc_mine where status = 'closed' and rank <= 3),
    'net', (select coalesce(round(sum(bankroll - starting_bank), 2), 0) from _bbc_mine where status = 'closed'),
    'best_night', (select jsonb_build_object('net', round(bankroll - starting_bank, 2), 'room', name, 'code', code)
                     from _bbc_mine where status = 'closed' order by bankroll - starting_bank desc limit 1),
    'tickets', (select count(*) from bbc_bets where player_id in (select player_id from _bbc_mine)),
    'tickets_won', (select count(*) from bbc_bets where player_id in (select player_id from _bbc_mine) and status = 'won'),
    'tickets_lost', (select count(*) from bbc_bets where player_id in (select player_id from _bbc_mine) and status = 'lost'),
    'wagered', (select coalesce(round(sum(stake), 2), 0) from bbc_bets where player_id in (select player_id from _bbc_mine)),
    'biggest_payout', (select coalesce(max(payout), 0) from bbc_bets where player_id in (select player_id from _bbc_mine) and status = 'won'),
    'longest_hit', (select max(american_odds) from bbc_bets where player_id in (select player_id from _bbc_mine) and status = 'won'),
    'parlays_hit', (select count(*) from bbc_bets b where player_id in (select player_id from _bbc_mine) and status = 'won'
                      and (select count(*) from bbc_bet_legs l where l.bet_id = b.id) > 1),
    'calls_right', (select count(*) from bbc_call_answers where player_id in (select player_id from _bbc_mine) and correct),
    'calls_total', (select count(*) from bbc_call_answers where player_id in (select player_id from _bbc_mine) and correct is not null),
    'best_streak', (select coalesce(max(best_streak), 0) from _bbc_mine),
    'items_used', (select count(*) from bbc_items where player_id in (select player_id from _bbc_mine) and status = 'used'),
    'blue_shells', (select count(*) from bbc_items where player_id in (select player_id from _bbc_mine) and status = 'used' and item = 'shell'),
    'hits_taken', (select count(*) from bbc_items where target_player_id in (select player_id from _bbc_mine) and status = 'used'
                     and player_id <> target_player_id and not coalesce(blocked, false)),
    'favorite_avatar', (select avatar from _bbc_mine group by avatar order by count(*) desc, max(created_at) desc limit 1),
    'nickname', (select nickname from _bbc_mine order by created_at desc limit 1))
    into v_stats;

  select coalesce(jsonb_agg(jsonb_build_object(
           'code', m.code, 'name', m.name, 'status', m.status, 'created_at', m.created_at, 'closed_at', m.closed_at,
           'nickname', m.nickname, 'avatar', m.avatar, 'bankroll', round(m.bankroll, 2), 'net', round(m.bankroll - m.starting_bank, 2),
           'rank', m.rank, 'players', m.players, 'won', m.won,
           'awards', (select coalesce(jsonb_agg(aw->>'emoji'), '[]'::jsonb) from bbc_room_summaries s, jsonb_array_elements(s.summary->'awards') aw
                       where s.room_id = m.room_id and (aw->>'player_id')::uuid = m.player_id))
         order by (m.status = 'open') desc, m.created_at desc), '[]'::jsonb)
    into v_history from _bbc_mine m;

  return jsonb_build_object('stats', v_stats, 'awards', v_awards, 'history', v_history);
end $$;

revoke all on function public.bbc_build_summary(uuid), public.bbc_save_summary(uuid), public.bbc_my_profile() from public, anon, authenticated;
grant execute on function public.bbc_my_profile() to authenticated;
grant execute on function public.bbc_save_summary(uuid), public.bbc_build_summary(uuid) to service_role;

-- recaps for games that already finished
select bbc_save_summary(id) from bbc_rooms where status = 'closed';
