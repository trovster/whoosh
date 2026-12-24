# Whoosh artwork

```sh
node brand/make.mjs    # the logo, the loading screen and the icon, as SVG
npm run artwork        # the icons, the social card and the launch images
npm run startup        # only the launch images
npm run newspaper      # the flat portrait front page in brand/newspaper.webp
```

`npm run artwork` starts its own dev server and needs Playwright's headless Chromium or Chrome (set `CHROME_BIN` to point elsewhere). The launch images need Python with Pillow.

- **Logo** (`public/assets/ui/logo.svg`): a plane drawn as its creases, over letters folded from one strip. `brand/make.mjs` draws it.
- **Loading screen** (`brand/splash.svg`): the logo with the tagline as outlines, because it shows before the font has loaded. The build puts it into `index.html`, where a script lights up the dots behind the plane as the game arrives. `brand/splash.webp` is the same thing as pixels, for the launch images.
- **Icons** (`public/assets/ui/`): the same plane on the cutting mat, from `brand/icon.svg`. They are square and full-bleed, because iOS and Android cut their own corners.
- **Social card** (`public/assets/img/og-image.jpg`): a red Dart flying into the sunlight, from the running game. The script decides when time passes, so it comes out the same every time. The plane and the camera are set in part 3 of `scripts/artwork.mjs`.
- **iOS launch images** (`public/assets/startup/`): the loading screen before any dots light up, on the mat's blue. They aren't committed; the workflow makes them before each build. The matching `<link>` tags are in `index.html`, so add new devices to both.

The logo and tagline are `min(70vw, 420px, 120vh)` wide and dead centre in the launch images and `#splash`, so launching runs straight into loading. That width is in `index.html` and `scripts/startup-images.py`.

## Colours

| | |
| --- | --- |
| Mat blue (page, launch and theme colour) | `#1f5f9f` |
| Cream (lettering, trails) | `#fff8e8` |
| Orange (main button, choices) | `#ffb95e` |
| Dark blue (panels) | `#182c3c`, 88% |

The hall's colours are at the top of `src/game/HallView.ts`, and the papers' are in `src/game/Papers.ts`.

The newspaper command uses the same Chrome setup as artwork. It renders the game’s newspaper canvas directly to a 1050 × 1485 WebP. Copy the result to `source/img/games/whoosh/newspaper.webp` in games.trovster.com to update the gallery.
