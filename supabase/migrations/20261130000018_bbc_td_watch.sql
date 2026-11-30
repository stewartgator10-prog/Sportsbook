-- Bad Beat Club: mid-game touchdown watch. The host's phone asks every ~30 seconds while
-- open TD picks ride on a game in progress; td_watch_at keeps it to one ESPN check per
-- room every 20 seconds. Legs the bots talked about get hype_at (migration 17).
alter table public.bbc_rooms add column if not exists td_watch_at timestamptz;
