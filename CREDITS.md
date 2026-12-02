# Credits

## Fonts (SIL Open Font License 1.1)

Self-hosted in `assets/fonts/` by `npm run fonts:fetch` (`deploy/scripts/fetch-fonts.js`), downloaded from Google Fonts. Every family is licensed under the [SIL Open Font License 1.1](https://openfontlicense.org), which allows bundling and redistribution with software. The copyright belongs to each font's authors.

| Family | Designer / foundry |
|---|---|
| Orbitron | Matt McInerney |
| Audiowide | Astigmatic |
| Monoton | Vernon Adams |
| Bungee, Bungee Shade | David Jonathan Ross |
| Righteous | Astigmatic |
| Bebas Neue | Ryoichi Tsunekawa (Dharma Type) |
| Anton | Vernon Adams |
| Russo One | Jovanny Lemonad |
| Press Start 2P | CodeMan38 |
| Major Mono Display | Emre Parlak |
| Black Ops One | James Grieshaber, Eben Sorkin |
| Rubik Glitch | Hubert & Fischer, NaN, Luke Prowse |
| Exo 2 | Natanael Gama |
| Rajdhani | Indian Type Foundry |
| Pacifico | Vernon Adams, Jacques Le Bailly, Botjo Nikoltchev, Ani Petrova |
| Lobster | Pablo Impallari |
| Permanent Marker | Font Diner |
| Caveat | Impallari Type |
| Dancing Script | Impallari Type |
| Playfair Display | Claus Eggers Sørensen |
| Cinzel | Natanael Gama |
| Abril Fatface | TypeTogether |
| Inter | Rasmus Andersson |
| Poppins | Indian Type Foundry |
| JetBrains Mono | JetBrains |

If the fonts have not been fetched, slides fall back to system fonts.

## Templates, graphics and media

All templates in `assets/templates/` were made for StageSync and are original work, released under the project's MIT license. This covers the background SVGs (procedurally generated), layouts, themes, temp-slide templates, text-style presets, the shapes, HUD, icon and sticker graphics in `graphics.json`, and the demo decks. The StageSync logo (`assets/img/stagesync-logo.svg`), the demo video loop (`assets/img/demo-loop.mp4`) and the chime (`assets/img/demo-chime.mp3`) are also original; the video and chime were synthesised with FFmpeg's built-in generators. No third-party artwork is included.

### Animated backgrounds and demo content (added 2026-11-30)

The animated SVG backgrounds (`aurora-flow`, `warp-starfield`, `synthwave-grid`, `bokeh-float`, `waves-flow-light`, `pastel-mesh`, `data-rain`, `light-rays`, `confetti-gentle`, `lava-blobs`) are original, procedurally generated artwork made for StageSync and released under the project's MIT license. They animate only transforms and opacity with CSS `@keyframes`, and stop under `prefers-reduced-motion`.

The demo decks in `assets/templates/demos/` contain original example content (MIT). All people, companies and figures in them are fictional. The "Morning Light" song lyrics in the worship demo were written for StageSync (MIT). The scripture reading quotes Psalm 23:1–3 from the King James Version, which is in the public domain.

### Scripture and round-2 templates (added 2026-12-01)

**Bible texts.** StageSync lists public-domain translations only: King James Version (1769), World English Bible (and its British Edition), American Standard Version (1901), Bible in Basic English, Young's Literal Translation, Darby Bible and the Berean Standard Bible (dedicated to the public domain in 2023). None of these texts is under copyright, so they can be shown on screens and streams without a licence. (The KJV is under Crown letters patent in the United Kingdom only.)

| What | Source | Licence |
|---|---|---|
| Online lookups, optional (public-domain versions, when `YOUVERSION_APP_KEY` is set) | [YouVersion Platform API](https://developers.youversion.com) | Used under YouVersion's developer terms; texts public domain |
| Online lookups (when a version is not downloaded) | [bible-api.com](https://bible-api.com) by Tim Morgan, open source ([github.com/seven1m/bible_api](https://github.com/seven1m/bible_api)) | Service code MIT; texts public domain |
| `npm run bible:fetch -- kjv web asv ylt bbe` | [getBible API v2](https://api.getbible.net) (`https://api.getbible.net/v2/<abbr>.json`), open source ([github.com/getbible](https://github.com/getbible)) | Texts public domain |
| `npm run bible:fetch -- darby` | [scrollmapper/bible_databases](https://github.com/scrollmapper/bible_databases) (`formats/json/Darby.json`) | Repository MIT; text public domain |

Downloaded files are converted to StageSync's own format and stored in `stagesync-data/bible/`; nothing is bundled with the app. The test fixture `test/fixtures/bible/kjv.json` holds a few KJV verses (public domain).

**Templates.** The new temp slides (coffee break, back in 5, stand by, prayer, offering, scripture layouts, song lyrics, announcements, Wi-Fi, house rules, speaker intro, panel lineup, next up, raffle, group photo, feedback QR, award, sponsor wall, audience question) and the new demo decks are original StageSync content (MIT). People, companies, places and figures in them are fictional. Hymn lyrics used are in the public domain: *Amazing Grace* (John Newton, 1779) and *Holy, Holy, Holy* (Reginald Heber, 1826). Scripture quotes come from the King James Version (public domain).
