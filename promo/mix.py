# Mixes the soundtrack: timed voiceover + music (ducked under the voice) + sound effects on their cues.
# Writes audio/mix.wav (44.1 kHz stereo). Cue names mirror the ones in video.html.
import json, os, re, subprocess, wave
import numpy as np
here = os.path.dirname(os.path.abspath(__file__))
SR = 44100
TL = json.load(open(os.path.join(here, 'timeline.json')))
TOTAL = TL['duration']
clean = lambda s: re.sub(r'[^\w-]', '', s).lower()
def W(scene, word, n=0):
    return [w for w in TL['words'] if w['scene'] == scene and clean(w['w']) == clean(word)][n]['s']
S = {s['id']: s for s in TL['scenes']}

def load(name, ch=2):
    path = os.path.join(here, 'audio', name)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, ch).copy()

def env(x, win=0.02):
    n = max(1, int(win * SR)); m = np.abs(x).max(axis=1)
    return np.convolve(m, np.ones(n) / n, mode='same')

def sfx(name, max_len=None, fade=0.15):
    x = load(f'sfx_{name}.mp3')
    e = env(x); thr = e.max() * 0.06
    start = max(0, int(np.argmax(e > thr)) - int(0.01 * SR))   # trim leading silence
    x = x[start:]
    if max_len: x = x[:int(max_len * SR)]
    f = min(len(x), int(fade * SR)); x[-f:] *= np.linspace(1, 0, f)[:, None]
    x /= max(1e-6, np.abs(x).max())                             # peak-normalise, gains below are absolute
    return x

N = int(TOTAL * SR)
fx = np.zeros((N, 2), dtype=np.float32)
def put(x, at, gain=1.0):
    i = int(max(0, at) * SR); n = min(len(x), N - i)
    if n > 0: fx[i:i + n] += x[:n] * gain

# ── voice ──
# compress the announcer so he stays dense and on top (broadcast style)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(here, 'audio', 'vo_timed.wav'), '-af',
                'highpass=f=70,acompressor=threshold=-24dB:ratio=4:attack=4:release=90:makeup=7dB,alimiter=limit=0.95:level=false',
                os.path.join(here, 'audio', 'vo_proc.wav')], check=True)
vo = load('vo_proc.wav')[:N]
vo *= 0.92 / max(1e-6, np.abs(vo).max())
vo_env = env(vo, 0.12)
talking = np.clip(vo_env / (vo_env.max() * 0.12), 0, 1)                  # 0..1 where the announcer is speaking
talking = np.convolve(talking, np.ones(int(0.25 * SR)) / int(0.25 * SR), mode='same')

# ── music: full in the gaps, tucked under the voice ──
music = load('music.mp3')[:N]
music /= max(1e-6, np.abs(music).max())
g = 0.50 - 0.34 * np.clip(talking * 1.5, 0, 1)                           # 0.50 open → 0.16 under the voice
t = np.arange(N) / SR
g *= np.clip(t / 0.15, 0, 1) * np.clip((TOTAL - t) / 0.9, 0, 1)          # fade in/out
g[t > TOTAL - 1.9] *= 1.0
music = music * g[:len(music), None]

# ── sound effects on cues ──
cut = lambda a: S[a]['start']
cuts = [cut('room') - 0.35, cut('lines') - 0.25, cut('items') - 0.3, cut('calls') - 0.35, cut('crown') - 0.3, cut('outro') - 0.4]
whoosh = sfx('whoosh')
for c in cuts: put(whoosh, c - 0.28, 0.32)
pop, stamp, coins, boom, crowd = sfx('pop'), sfx('stamp'), sfx('coins'), sfx('boom'), sfx('crowd', fade=1.5)
club, items_t, shell_t = W('open', 'CLUB'), W('items', 'ITEMS'), W('items', 'BLUE')
hit = shell_t + 0.75
put(sfx('whistle'), 0.12, 0.38)
put(boom, club - 0.03, 0.85); put(crowd[:int(5.2 * SR)] * np.linspace(1, 0, int(5.2 * SR))[:, None] ** 0.6, club, 0.42)
put(pop, W('room', 'Grab') + 0.1, 0.45)
put(boom, W('room', 'put') + 0.5, 0.25)
put(coins, W('room', 'thousand') - 0.3, 0.42)
put(stamp, W('room', 'No') + 0.3, 0.8); put(stamp, W('room', 'just') + 0.33, 0.8)
put(stamp, W('lines', 'Real') + 0.2, 0.45); put(stamp, W('lines', 'Real', 1) + 0.2, 0.45)
put(pop, W('lines', 'Parlays') + 0.3, 0.4); put(pop, W('lines', 'same-game') + 0.3, 0.4)
put(sfx('tick', 1.8), W('lines', 'live') + 0.1, 0.3)
put(boom, items_t - 0.03, 0.9)
for i in range(7): put(pop, items_t + 0.1 + i * 0.07, 0.3)
put(whoosh, W('items', 'Boost') + 0.02, 0.3); put(sfx('powerup'), W('items', 'Boost') + 0.45, 0.6)
put(whoosh, W('items', 'Freeze'), 0.3); put(sfx('freeze'), W('items', 'Freeze') + 0.4, 0.62)
put(sfx('slip'), W('items', 'Jinx') - 0.02, 0.5); put(stamp, W('items', 'Jinx') + 0.5, 0.7); put(coins, W('items', 'Jinx') + 0.75, 0.42)
# Blue Shell: line the explosion (the loudest moment of the effect) up with the hit
sh = load('sfx_shell.mp3'); e = env(sh, 0.03); peak = int(np.argmax(e)) / SR
sh /= np.abs(sh).max()
lead = min(peak, 0.9)                                           # keep up to 0.9 s of the incoming whistle
sh = sh[int((peak - lead) * SR):]; f = int(0.03 * SR); sh[:f] *= np.linspace(0, 1, f)[:, None]
put(sh, hit - lead, 0.95)
put(crowd[int(0.3 * SR):int(3.6 * SR)] * np.linspace(1, 0, int(3.3 * SR))[:, None] ** 0.7, hit + 0.25, 0.3)
put(sfx('tick', 2.2), W('calls', 'Call') + 0.1, 0.3)
put(pop, W('calls', 'pass') + 0.42, 0.5); put(coins, W('calls', 'pass') + 0.75, 0.38)
for i in range(5): put(pop, W('calls', 'Stack') + 0.05 + i * 0.17, 0.4)
put(sfx('gold'), W('calls', 'GOLD') - 0.2, 0.62)
put(sfx('whistle'), W('crown', 'whistle') - 0.12, 0.42)
put(sfx('fanfare'), W('crown', 'crown') + 0.25, 0.45)
put(crowd[:int(3.5 * SR)] * np.linspace(1, 0, int(3.5 * SR))[:, None] ** 0.7, W('crown', 'crown') + 0.3, 0.3)
put(boom, W('outro', 'Bad') - 0.05, 0.5)
for wd, n in (('New', 0), ('new', 1), ('whole', 0)): put(pop, W('outro', wd, n), 0.42)
put(boom, W('outro', 'Stay') - 0.03, 0.8)
put(crowd[:int(2.7 * SR)] * np.linspace(1, 0, int(2.7 * SR))[:, None] ** 0.8, W('outro', 'Stay') + 0.05, 0.36)

fx *= (1 - 0.5 * np.clip(talking * 1.5, 0, 1))[:, None]                  # effects step back while he talks
mix = vo.copy(); mix[:len(music)] += music; mix += fx
peak = np.abs(mix).max()
mix = np.tanh(mix * 0.9) / np.tanh(0.9) * 0.95 if peak > 0.95 else mix  # gentle soft clip instead of turning everything down
with wave.open(os.path.join(here, 'audio', 'mix.wav'), 'wb') as f:
    f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes((mix * 32767).astype(np.int16).tobytes())
# report: how far the bed sits under the voice while he's talking
m = talking > 0.6
rms = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
mu = np.zeros_like(vo); mu[:len(music)] = music
print(f'peak before soft clip {peak:.2f} | shell explosion {int(np.argmax(e)) / SR:.2f}s into its clip')
print(f'while speaking: voice {rms(vo[m]):.1f} dB | music {rms(mu[m]):.1f} dB ({rms(vo[m]) - rms(mu[m]):.1f} below) | effects {rms(fx[m]):.1f} dB ({rms(vo[m]) - rms(fx[m]):.1f} below)')
print(f'in the gaps: music {rms(mu[~m]):.1f} dB | effects {rms(fx[~m]):.1f} dB')
