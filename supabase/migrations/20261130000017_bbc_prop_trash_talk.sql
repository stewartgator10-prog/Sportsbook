-- Bad Beat Club: bots trash talk when player props hit. hype_at marks a winning prop leg the
-- bots have already talked about, so each hit gets one round of chatter.
alter table public.bbc_bet_legs add column if not exists hype_at timestamptz;
