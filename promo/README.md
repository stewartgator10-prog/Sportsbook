# Bad Beat Club intro video (60 s)

A scripted animation rendered frame by frame, with an ElevenLabs announcer, effects and music.

| File | What it is |
|---|---|
| `script.json` | The narration, one entry per scene, with delivery cues in [brackets] |
| `tts.py` | Generates the voiceover (ElevenLabs, with character timings) |
| `words.py` | Turns the timings into word times per scene |
| `timeline.py` | Lays the voice on a 60 s timeline with extra pauses → `timeline.js`, `audio/vo_timed.wav` |
| `sfx.py` | Generates the sound effects and music bed (ElevenLabs) |
| `video.html` | The animation. Every cue is tied to a spoken word from `timeline.js` |
| `shot.cjs` | Preview stills: `node shot.cjs 4.9 33.4` → `preview/` |
| `render.cjs` | Renders all frames at 30 fps → `frames/` |
| `mix.py` | Mixes voice, music and effects → `audio/mix.wav` |
| `build.sh` | Timeline → frames → mix → `bad-beat-club-intro.mp4` |

Characters in `avatars/` are 720 px renders from `../art/characters.py`.

## Change the script or the voice

1. Edit `script.json` (text, `voice_id`, `model_id`).
2. `XI_API_KEY=… python3 tts.py vo && python3 words.py vo` (a new take; costs about 900 ElevenLabs credits).
3. `./build.sh`

Visual-only changes need only `./build.sh`. If you reword a line, check the cue words at the top of `video.html` still exist.
