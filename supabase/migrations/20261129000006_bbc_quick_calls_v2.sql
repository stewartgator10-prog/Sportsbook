-- Bad Beat Club: Quick Calls 2.0. Every call names its game; four auto-settling kinds
-- (snap, drive, recap, stat) generated from ESPN; Golden boxes for 5-in-a-row streaks.

alter table public.bbc_calls
  add column game_id text references public.bbc_games(id) on delete set null,
  add column kind text not null default 'custom' check (kind in ('custom', 'snap', 'drive', 'recap', 'stat'));
alter table public.bbc_calls drop constraint bbc_calls_source_check;
alter table public.bbc_calls add constraint bbc_calls_source_check check (source in ('ai', 'host', 'auto'));

-- How an auto call settles (and, for recaps, its answer). Never readable by phones.
create table public.bbc_call_keys (
  call_id  uuid primary key references public.bbc_calls(id) on delete cascade,
  resolver jsonb not null,
  answer   text,
  checks   int not null default 0
);
alter table public.bbc_call_keys enable row level security;
revoke all on public.bbc_call_keys from anon, authenticated;

alter table public.bbc_rooms
  add column auto_calls    boolean not null default false,
  add column auto_calls_at timestamptz,
  add column host_seen_at  timestamptz;

-- ───────────── item boxes: add the Golden box ─────────────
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
  q := case when v_n > 1 then v_rank::numeric / (v_n - 1) else 0 end;

  if p_source = 'golden' then
    -- Golden box: only the strong stuff.
    w := array[35, 0, 0, 0, 0, case when v_n >= 2 then 25 else 0 end, case when v_n >= 2 then 40 else 0 end];
  elsif v_n < 2 then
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
  values (v_p.room_id, 'item_drop', p_player,
          v_p.nickname || ' pulled ' || bbc_item_name(v_item) || case when p_source = 'golden' then ' from a 🌟 Golden box!' else ' from an item box.' end,
          jsonb_build_object('item', v_item, 'source', p_source));
  return v_item;
end $$;

-- ───────────── settling a call (shared by host taps and auto resolution) ─────────────
create or replace function public.bbc_finish_call(p_call uuid, p_option text, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_call bbc_calls; v_label text; r record; v_right int := 0; v_total int := 0;
        v_fire text[] := '{}'; v_gold text[] := '{}'; v_streak int; v_game text := '';
begin
  select * into v_call from bbc_calls where id = p_call for update;
  if not found then raise exception 'That Quick Call is gone.'; end if;
  if v_call.status <> 'open' then return jsonb_build_object('skipped', true); end if;
  if v_call.game_id is not null then
    select ' (' || split_part(away_team, ' ', array_length(string_to_array(away_team, ' '), 1)) || ' @ ' ||
           split_part(home_team, ' ', array_length(string_to_array(home_team, ' '), 1)) || ')'
      into v_game from bbc_games where id = v_call.game_id;
  end if;

  if p_option is null then
    update bbc_calls set status = 'void', resolved_at = now(), closes_at = least(closes_at, now()) where id = p_call;
    insert into bbc_events (room_id, kind, player_id, message, payload)
    values (v_call.room_id, 'call_resolved', p_actor, 'Quick Call voided: ' || v_call.question || coalesce(v_game, ''),
            jsonb_build_object('call_id', p_call, 'void', true));
    return jsonb_build_object('void', true);
  end if;

  select o->>'label' into v_label from jsonb_array_elements(v_call.options) o where o->>'key' = p_option;
  if v_label is null then raise exception 'That answer is not an option.'; end if;
  update bbc_calls set status = 'resolved', correct_option = p_option, resolved_at = now(),
                       closes_at = least(closes_at, now())
   where id = p_call;
  update bbc_call_answers set correct = (option = p_option) where call_id = p_call;

  for r in select a.player_id, a.correct, p.nickname from bbc_call_answers a join bbc_players p on p.id = a.player_id
            where a.call_id = p_call order by a.created_at loop
    v_total := v_total + 1;
    if r.correct then
      v_right := v_right + 1;
      update bbc_players set streak = streak + 1, best_streak = greatest(best_streak, streak + 1)
       where id = r.player_id returning streak into v_streak;
      perform bbc_grant_item(r.player_id, 'quick_call');
      if v_streak % 5 = 0 then
        v_gold := v_gold || r.nickname;
        perform bbc_grant_item(r.player_id, 'golden');
      elsif v_streak % 3 = 0 then
        v_fire := v_fire || r.nickname;
        perform bbc_grant_item(r.player_id, 'on_fire');
      end if;
    else
      update bbc_players set streak = 0 where id = r.player_id;
    end if;
  end loop;
  -- Sitting out a call breaks your streak too.
  update bbc_players set streak = 0
   where room_id = v_call.room_id and streak > 0
     and id not in (select player_id from bbc_call_answers where call_id = p_call);

  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_call.room_id, 'call_resolved', p_actor,
          '⚡ ' || v_call.question || coalesce(v_game, '') || ' → ' || v_label || '. ' || v_right || ' of ' || v_total || ' called it.' ||
          case when array_length(v_gold, 1) > 0 then ' 🌟 ' || array_to_string(v_gold, ', ') || ': 5 in a row, Golden box!' else '' end ||
          case when array_length(v_fire, 1) > 0 then ' 🔥 ' || array_to_string(v_fire, ', ') || ' on fire!' else '' end,
          jsonb_build_object('call_id', p_call, 'right', v_right, 'total', v_total, 'on_fire', to_jsonb(v_fire), 'golden', to_jsonb(v_gold)));
  return jsonb_build_object('right', v_right, 'total', v_total);
end $$;

create or replace function public.bbc_resolve_call(p_player uuid, p_secret uuid, p_call uuid, p_option text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  if not exists (select 1 from bbc_calls where id = p_call and room_id = v_host.room_id) then raise exception 'That Quick Call is gone.'; end if;
  if (select status from bbc_calls where id = p_call) <> 'open' then raise exception 'That call is already settled.'; end if;
  return bbc_finish_call(p_call, p_option, p_player);
end $$;

-- Host-made calls now name their game.
drop function public.bbc_post_calls(uuid, uuid, jsonb, int, boolean, text);
create or replace function public.bbc_post_calls(
  p_player uuid, p_secret uuid, p_calls jsonb, p_seconds int default 60, p_draft boolean default false,
  p_source text default 'host', p_game_id text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players; v_call jsonb; v_q text; v_opts jsonb; v_lbl text; v_i int; v_count int := 0;
        v_keys text[] := array['a','b','c','d'];
begin
  v_host := bbc_require_host(p_player, p_secret);
  if (select status from bbc_rooms where id = v_host.room_id) <> 'open' then raise exception 'This room is closed.'; end if;
  if p_source not in ('ai', 'host') then p_source := 'host'; end if;
  if p_game_id is not null and not exists (select 1 from bbc_games where id = p_game_id) then p_game_id := null; end if;
  p_seconds := least(greatest(coalesce(p_seconds, 60), 10), 600);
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
    insert into bbc_calls (room_id, game_id, question, options, status, closes_at, source)
    values (v_host.room_id, p_game_id, v_q, v_opts,
            case when p_draft then 'draft' else 'open' end,
            case when p_draft then null else now() + make_interval(secs => p_seconds) end,
            p_source);
    v_count := v_count + 1;
  end loop;

  insert into bbc_events (room_id, kind, player_id, message, payload)
  values (v_host.room_id, case when p_draft then 'calls_drafted' else 'call_opened' end, p_player,
          case when p_draft then 'The Bookie has ' || v_count || ' Quick Call' || case when v_count = 1 then '' else 's' end || ' ready for the host.'
               else '⚡ Quick Call: ' || (p_calls->0->>'question') end,
          jsonb_build_object('count', v_count, 'seconds', p_seconds));
  return v_count;
end $$;

-- Auto calls (service role): post with a hidden resolver, settle later.
create or replace function public.bbc_auto_post_call(
  p_room uuid, p_game text, p_kind text, p_question text, p_options jsonb, p_seconds int, p_resolver jsonb, p_answer text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_opts jsonb := '[]'::jsonb; v_lbl text; v_i int := 0; v_id uuid; v_keys text[] := array['a','b','c','d'];
begin
  for v_lbl in select jsonb_array_elements_text(p_options) loop
    v_i := v_i + 1;
    exit when v_i > 4;
    v_opts := v_opts || jsonb_build_object('key', v_keys[v_i], 'label', left(v_lbl, 40));
  end loop;
  insert into bbc_calls (room_id, game_id, kind, question, options, status, closes_at, source)
  values (p_room, p_game, p_kind, left(p_question, 140), v_opts, 'open', now() + make_interval(secs => p_seconds), 'auto')
  returning id into v_id;
  insert into bbc_call_keys (call_id, resolver, answer) values (v_id, p_resolver, p_answer);
  update bbc_rooms set auto_calls_at = now() where id = p_room;
  insert into bbc_events (room_id, kind, message, payload)
  values (p_room, 'call_opened', '⚡ Quick Call: ' || left(p_question, 140), jsonb_build_object('seconds', p_seconds, 'kind', p_kind, 'game_id', p_game));
  return v_id;
end $$;

create or replace function public.bbc_auto_finish_call(p_call uuid, p_option text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return bbc_finish_call(p_call, p_option, null);
end $$;

create or replace function public.bbc_set_auto_calls(p_player uuid, p_secret uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_host bbc_players;
begin
  v_host := bbc_require_host(p_player, p_secret);
  update bbc_rooms set auto_calls = p_on, host_seen_at = now() where id = v_host.room_id;
  insert into bbc_events (room_id, kind, player_id, message)
  values (v_host.room_id, 'auto_calls', p_player, case when p_on then '⚡ Auto Calls are on: a new call drops every few minutes during live games.' else 'Auto Calls are off.' end);
end $$;

revoke all on function
  public.bbc_grant_item(uuid, text), public.bbc_finish_call(uuid, text, uuid), public.bbc_resolve_call(uuid, uuid, uuid, text),
  public.bbc_post_calls(uuid, uuid, jsonb, int, boolean, text, text),
  public.bbc_auto_post_call(uuid, text, text, text, jsonb, int, jsonb, text), public.bbc_auto_finish_call(uuid, text),
  public.bbc_set_auto_calls(uuid, uuid, boolean)
from public, anon, authenticated;
grant execute on function public.bbc_resolve_call(uuid, uuid, uuid, text),
                          public.bbc_post_calls(uuid, uuid, jsonb, int, boolean, text, text),
                          public.bbc_set_auto_calls(uuid, uuid, boolean)
to anon, authenticated;
grant execute on function public.bbc_auto_post_call(uuid, text, text, text, jsonb, int, jsonb, text),
                          public.bbc_auto_finish_call(uuid, text)
to service_role;
