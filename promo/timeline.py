# Lays the voiceover on a 60-second timeline: a lead-in, extra pauses after key words so the
# animation can land, and a tail. Writes audio/vo_timed.wav and timeline.js (word times in video time).
import json, os, subprocess, wave
import numpy as np
here = os.path.dirname(os.path.abspath(__file__))
TOTAL, LEAD, SR = 60.0, 1.4, 44100
PAUSES = {  # (scene, word) -> seconds of extra silence after that word
    ('open', 'CLUB!'): 0.5, ('room', 'rights.'): 0.2, ('lines', 'swings!'): 0.25,
    ('items', 'twist...'): 0.3, ('items', 'ITEMS!'): 0.4, ('items', 'ticket!'): 0.45, ('items', 'buddy!'): 0.45,
    ('items', 'parlay!'): 0.45, ('items', 'it...'): 0.3, ('items', 'SHELL!'): 0.9, ('items', 'coming!'): 0.5,
    ('calls', 'pass?'): 0.3, ('calls', 'GOLD.'): 0.5, ('crown', 'night.'): 0.3,
}
d = json.load(open(os.path.join(here, 'audio', 'vo.words.json')))
flat = [(sc['id'], w) for sc in d['scenes'] for w in sc['words']]
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(here, 'audio', 'vo.mp3'), '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32)
out = np.zeros(int(TOTAL * SR), dtype=np.float32)
shift, seg_start, words, used = LEAD, 0.0, [], set()
def put(a, b, at):
    seg = pcm[int(a * SR):int(b * SR)].copy()
    f = min(len(seg) // 2, int(0.008 * SR))
    if f: seg[:f] *= np.linspace(0, 1, f); seg[-f:] *= np.linspace(1, 0, f)
    i = int(at * SR); out[i:i + len(seg)] += seg[:max(0, len(out) - i)]
for k, (scene, w) in enumerate(flat):
    words.append({'scene': scene, 'w': w['w'], 's': round(w['s'] + shift, 3), 'e': round(w['e'] + shift, 3)})
    gap = PAUSES.get((scene, w['w']))
    if gap and k + 1 < len(flat):
        used.add((scene, w['w']))
        cut = (w['e'] + flat[k + 1][1]['s']) / 2   # middle of the natural pause
        put(seg_start, cut, seg_start + shift)
        seg_start, shift = cut, shift + gap
put(seg_start, len(pcm) / SR, seg_start + shift)
missing = set(PAUSES) - used
assert not missing, f'pause words not found: {missing}'
end = words[-1]['e']
assert end < TOTAL - 1.0, f'voiceover ends at {end:.2f}s; trim pauses'
with wave.open(os.path.join(here, 'audio', 'vo_timed.wav'), 'wb') as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes(np.clip(out, -32768, 32767).astype(np.int16).tobytes())
scenes = []
for sc in d['scenes']:
    ws = [w for w in words if w['scene'] == sc['id']]
    scenes.append({'id': sc['id'], 'start': ws[0]['s'], 'end': ws[-1]['e']})
json.dump({'duration': TOTAL, 'scenes': scenes, 'words': words}, open(os.path.join(here, 'timeline.json'), 'w'), indent=1)
open(os.path.join(here, 'timeline.js'), 'w').write('window.TL = ' + json.dumps({'duration': TOTAL, 'scenes': scenes, 'words': words}) + ';\n')
print('voice ends', end, '| tail', round(TOTAL - end, 2))
for s in scenes: print(f"{s['id']:6} {s['start']:6.2f} → {s['end']:6.2f}")
