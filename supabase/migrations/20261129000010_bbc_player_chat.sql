-- Bad Beat Club: players can talk trash in the room feed (bots already could).
-- Messages are feed events of kind 'chat'; 140 characters, at most 5 per 20 seconds.

create index if not exists bbc_events_player_kind on public.bbc_events (player_id, kind, created_at desc);

create or replace function public.bbc_chat(p_player uuid, p_secret uuid, p_message text)
returns void
language plpgsql security definer set search_path = public as $$
declare v_player bbc_players; v_msg text; v_recent int;
begin
  v_player := bbc_auth(p_player, p_secret);
  v_msg := left(btrim(regexp_replace(coalesce(p_message, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 140);
  if v_msg = '' then raise exception 'Say something first.'; end if;
  select count(*) into v_recent from bbc_events
   where player_id = p_player and kind = 'chat' and created_at > now() - interval '20 seconds';
  if v_recent >= 5 then raise exception 'Easy there. Give it a few seconds.'; end if;
  insert into bbc_events (room_id, kind, player_id, message) values (v_player.room_id, 'chat', p_player, v_msg);
end $$;

revoke all on function public.bbc_chat(uuid, uuid, text) from public;
grant execute on function public.bbc_chat(uuid, uuid, text) to anon, authenticated;
