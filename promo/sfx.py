# Sound effects and the music bed (ElevenLabs sound generation + music). Skips files that exist.
import json, os, sys, urllib.request
here = os.path.dirname(os.path.abspath(__file__))
H = {'content-type': 'application/json', **({'xi-api-key': os.environ['XI_API_KEY']} if os.environ.get('XI_API_KEY') else {})}
SFX = {
    'whistle':  ('Referee whistle, one sharp loud blast, American football game, clean, no crowd', 1.5),
    'crowd':    ('Huge American football stadium crowd erupting into a roar and cheering after a touchdown', 7),
    'boom':     ('Deep cinematic boom impact hit with short sub bass tail, sports broadcast logo slam', 2),
    'whoosh':   ('Fast swoosh whoosh transition, broadcast graphics sweep', 1),
    'pop':      ('Cartoon bubble pop, bright and short', 0.6),
    'powerup':  ('Arcade video game power-up, bright ascending chime arpeggio', 1.5),
    'freeze':   ('Magical ice freezing zap, frost crackle and icy shimmer, cartoon', 1.8),
    'slip':     ('Cartoon banana peel slip, descending slide whistle with a boing', 1.5),
    'shell':    ('Cartoon missile incoming, rising whistle then a big comical explosion', 2.6),
    'coins':    ('Cash register cha-ching with coins jingling', 1.5),
    'stamp':    ('Heavy rubber stamp thud on paper', 0.7),
    'tick':     ('Fast tense clock ticking, game show countdown', 2.5),
    'gold':     ('Magical golden sparkle shimmer and triumphant chime, treasure reveal', 2.5),
    'fanfare':  ('Short triumphant brass fanfare with drum hit, winner announcement', 3),
}
def post(url, body, out):
    if os.path.exists(out): return 'have'
    try:
        data = urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(body).encode(), headers=H), timeout=600).read()
    except urllib.error.HTTPError as e:
        return f"FAIL {e.code}: {e.read().decode()[:300]}"
    open(out, 'wb').write(data); return f'ok {len(data)//1024} kB'
for name, (text, dur) in SFX.items():
    print(name, post('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_192', {'text': text, 'duration_seconds': dur, 'prompt_influence': 0.5}, os.path.join(here, 'audio', f'sfx_{name}.mp3')), flush=True)
print('music', post('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192', {
    'prompt': 'Instrumental high-energy American football broadcast theme: punchy marching band drumline, bold brass stabs, driving bass, playful party-game feel. Big hit in the first two seconds, steady groove that leaves room for a voiceover, a build around 20 seconds, and a triumphant final brass hit ending at 60 seconds. No vocals.',
    'music_length_ms': 62000, 'model_id': 'music_v1', 'force_instrumental': True}, os.path.join(here, 'audio', 'music.mp3')), flush=True)
