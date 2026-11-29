# Word timings from a take's character alignment, skipping [bracketed delivery cues].
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
take = sys.argv[1] if len(sys.argv) > 1 else 'vo'
d = json.load(open(os.path.join(here, 'audio', f'{take}.json')))
words, cur, depth = [], None, 0
for c, s, e in zip(d['chars'], d['starts'], d['ends']):
    if c == '[': depth += 1; continue
    if c == ']': depth -= 1; continue
    if depth: continue
    if c.isspace():
        if cur: words.append(cur); cur = None
        continue
    if cur is None: cur = {'w': '', 's': s, 'e': e}
    cur['w'] += c; cur['e'] = e
if cur: words.append(cur)
cfg = json.load(open(os.path.join(here, 'script.json')))
import re
i = 0; scenes = []
for sc in cfg['scenes']:
    n = len(re.sub(r'\[[^\]]*\]', ' ', sc['text']).split())
    scenes.append({'id': sc['id'], 'start': round(words[i]['s'], 3), 'end': round(words[i + n - 1]['e'], 3), 'words': [{'w': w['w'], 's': round(w['s'], 3), 'e': round(w['e'], 3)} for w in words[i:i + n]]})
    i += n
assert i == len(words), (i, len(words))
json.dump({'duration': d['duration'], 'scenes': scenes}, open(os.path.join(here, 'audio', f'{take}.words.json'), 'w'), indent=1)
for s in scenes:
    print(f"{s['id']:6} {s['start']:6.2f} → {s['end']:6.2f}  ({s['end']-s['start']:.1f}s)  " + ' '.join(f"{w['w']}@{w['s']:.1f}" for w in s['words'][:60]))
