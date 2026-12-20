# Third-Party Notices

## Software

The offline panel includes [@modelcontextprotocol/ext-apps 2.0.4](https://github.com/modelcontextprotocol/ext-apps/tree/v2.0.4). The file `vendor/ext-apps.js` is the unmodified [npm distribution](https://data.jsdelivr.com/v1/package/npm/@modelcontextprotocol/ext-apps@2.0.4/flat) at `dist/src/app-with-deps.js`. The panel adapts script tags and the module export for offline use.

The [full upstream license](docs/licenses/mcp.txt) includes Apache-2.0 and the MIT terms retained for contributions covered by the transition notice. It also covers MCP core and client 2.0.0. The CC BY 4.0 provision applies to upstream documentation.

Licenses for dependencies listed in the [upstream lockfile](https://github.com/modelcontextprotocol/ext-apps/blob/v2.0.4/package-lock.json)

- [Zod 4.6.6](docs/licenses/zod.txt) · MIT
- [content-type 1.0.5](docs/licenses/content-type.txt) · MIT
- [@standard-schema/spec 1.1.0](docs/licenses/standard-schema.txt) · MIT
- [eventsource-parser 3.0.6](docs/licenses/eventsource-parser.txt) · MIT

## Audio Assets

- **`assets/audio/rain.ogg`** — *rain ambience* by `alex36917` ([edited for seamless looping by Porrumentzio for Blanket](https://github.com/rafaelmardojai/blanket/blob/master/SOUNDS_LICENSING.md))
  - License: Creative Commons Attribution 4.0 International (CC BY 4.0)
  - Source: https://freesound.org/people/alex36917/sounds/524605/
  - Changes: excerpt from the [Blanket loop](https://github.com/rafaelmardojai/blanket/blob/master/data/resources/sounds/rain.ogg), looped and encoded as Opus.
  - License URL: https://creativecommons.org/licenses/by/4.0/

- **`assets/audio/vinyl.m4a`** — *"Deep Relaxation"* by Kevin MacLeod (`incompetech.com`)
  - License: Creative Commons Attribution 4.0 International (CC BY 4.0)
  - Source: https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1900045
  - License URL: https://creativecommons.org/licenses/by/4.0/
  - Changes: excerpt, filtering, loop crossfade, level matching, subtle room/vinyl patina, and AAC export.

- **`assets/audio/gemini-study.m4a`** — *"Waiting and Waiting"* by Matthew C. Wright (`www.matthewcwright.com`)
  - Listen at https://matthewcwright.com/iwt10
  - License: Creative Commons Attribution 4.0 International (CC BY 4.0)
  - Source: https://freemusicarchive.org/music/matthew-c-wright/beautiful-royalty-free-piano-coastal-dreams/soothing-royalty-free-piano-waiting-and-waiting/
  - License URL: https://creativecommons.org/licenses/by/4.0/
  - Changes: excerpt, filtering, loop crossfade, level matching and AAC encoding.

- **`assets/audio/study.m4a`** — *"Soft Stillness"* by Matthew C. Wright (`www.matthewcwright.com`)
  - Listen at https://matthewcwright.com/5ojgy
  - License: Creative Commons Attribution 4.0 International (CC BY 4.0)
  - Source: https://freemusicarchive.org/music/matthew-c-wright/soothing-piano-deep-winter/relaxing-royalty-free-piano-soft-stillness/
  - License URL: https://creativecommons.org/licenses/by/4.0/
  - Changes: excerpt, filtering, loop crossfade, level matching and AAC encoding.

- **`assets/audio/pad.m4a`** — *"Porch Light"* by Matthew C. Wright (`www.matthewcwright.com`)
  - Listen at https://matthewcwright.com/2uogn
  - License: Creative Commons Attribution 4.0 International (CC BY 4.0)
  - Source: https://freemusicarchive.org/music/matthew-c-wright/gentle-acoustic-guitar-lakevale-drive/simple-acoustic-guitar-porch-light/
  - License URL: https://creativecommons.org/licenses/by/4.0/
  - Changes: excerpt, filtering, loop crossfade, level matching and AAC encoding.

- **`assets/audio/train.m4a`** — Layered field recordings: *"Snowfall Ambience, City"* by `Kinoton` & *"Distant Train Passing"* by `simgo`
  - License: CC0 1.0 Universal (Public Domain Dedication)
  - Sources: https://freesound.org/people/Kinoton/sounds/719961/ ; https://freesound.org/people/simgo/sounds/380671/
  - License URL: https://creativecommons.org/publicdomain/zero/1.0/
  - Changes: excerpt, filtering, field-recording layering, loop crossfade, level matching, and AAC export.

- **`assets/audio/fireplace.m4a`** — Layered field recordings: *"Fireplace Burning"* by `AugustSandberg` & *"Distant waves breaking on the shore"* by `apintofmild`
  - License: CC0 1.0 Universal (Public Domain Dedication)
  - Sources: https://freesound.org/people/AugustSandberg/sounds/508844/ ; https://freesound.org/people/apintofmild/sounds/866070/
  - License URL: https://creativecommons.org/publicdomain/zero/1.0/
  - Changes: excerpt, filtering, field-recording layering, loop crossfade, level matching, and AAC export.

## Original Procedural / Synthesized Assets (MIT)

- **Near-field binaural room impulse response (`tools/generate_dsp_assets.py`)**: parametrically synthesized original DSP asset under this repository's MIT License.
- **Salt Gorge night soundscape (`saltSound`, `ui/js/audio_scene.js`)**: wind and chain echoes synthesized with Web Audio.
- **Procedural Canvas motion engines** (`ui/js/night_motion.js`, `ui/js/letter_motion.js`, `ui/js/supplement_motion.js`, `ui/js/finale_motion.js`, `ui/js/finale_layout.js`, `ui/js/finale_clock.js`, `ui/js/gemini_live.js`, `ui/js/scene_live.js`, `ui/js/custom_motion.js`) are project code under MIT.

- **Page turns, highlighting, pen strokes, taps and playback feedback** (`ui/js/audio_scene.js`) use procedural Web Audio.

## Gallery, fiction and brand

The 19 *After Nightfall* illustrations, variants and thumbnails (`assets/scenes/`), rendered previews (`docs/images/` and `docs/media/`), twelve story ornaments (`assets/scenes/folios.webp`), fiction (`ui/js/scenes_catalog.js` and `ui/js/i18n_dict.js`) and emblem (`assets/logo.svg` and `assets/logo.png`) have a separate [bundled-use license](docs/ASSETS_LICENSE.md). Credit HongZheng Liu for the project contributions.

**Community character designs** · Bailong (GPT) and Gemina (Gemini) by [ZipZipPipe](https://www.pixiv.net/artworks/148186519). Credit the designer and use the character art only for noncommercial purposes. See [the design credits](https://github.com/SelinLee/ai-moe-atlas/blob/main/RIGHTS.md) and [design references and their respective licenses](docs/ASSETS_LICENSE.md), including ApprenTice and lshhhhhhh.

## Recorded voice samples / 内置试听录音

Both samples use the same AI voices as the demo. / 两段试听与演示片使用相同的 AI 合成音色。

- `assets/audio/sample-en.mp3` — Google Gemini TTS, Aoede, Late Night.
- `assets/audio/sample-zh.mp3` — 阿里云百炼，龙安灵心。

## One-minute demo / 一分钟演示

[Demo credits / 演示片署名](docs/FILMS.md#credits)
