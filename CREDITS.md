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
