# Generates the voiceover with ElevenLabs (key injected by the environment's proxy, or XI_API_KEY)
# and writes audio/vo.mp3 plus audio/vo.json (character timings + where each scene starts).
import base64, json, os, sys, urllib.request
here = os.path.dirname(os.path.abspath(__file__))
cfg = json.load(open(os.path.join(here, 'script.json')))
text = ' '.join(s['text'] for s in cfg['scenes'])
take = sys.argv[1] if len(sys.argv) > 1 else 'vo'
req = urllib.request.Request(
    f"https://api.elevenlabs.io/v1/text-to-speech/{cfg['voice_id']}/with-timestamps?output_format=mp3_44100_192",
    data=json.dumps({'text': text, 'model_id': cfg['model_id']}).encode(),
    headers={'content-type': 'application/json', **({'xi-api-key': os.environ['XI_API_KEY']} if os.environ.get('XI_API_KEY') else {})})
try:
    res = json.load(urllib.request.urlopen(req, timeout=300))
except urllib.error.HTTPError as e:
    sys.exit(f"{e.code}: {e.read().decode()[:600]}")
open(os.path.join(here, 'audio', f'{take}.mp3'), 'wb').write(base64.b64decode(res['audio_base64']))
al = res.get('alignment') or res.get('normalized_alignment')
chars, starts, ends = al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']
joined = ''.join(chars)
out = {'text': joined, 'duration': ends[-1], 'scenes': [], 'chars': chars, 'starts': starts, 'ends': ends}
pos = 0
for s in cfg['scenes']:
    spoken = s['text'].split('] ')[-1] if s['text'].startswith('[') else s['text']
    first = spoken.split()[0]
    i = joined.find(first, pos)
    out['scenes'].append({'id': s['id'], 'start': round(starts[i], 3) if i >= 0 else None, 'first': first})
    pos = max(pos, i) + len(first)
json.dump(out, open(os.path.join(here, 'audio', f'{take}.json'), 'w'))
print('duration', round(out['duration'], 2), [(s['id'], s['start']) for s in out['scenes']])
print(joined[:400])
