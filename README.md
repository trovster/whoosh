![Whoosh: Fold, throw, fly.](public/assets/img/og-image.jpg)

# Whoosh

> **Fold, throw, fly.**

[![Play Whoosh](play-the-game.svg)](https://whoosh.games.trovster.com)
<br>
[Find out more](https://games.trovster.com/whoosh/)

A relaxing paper-plane game, built with three.js. Choose your paper, fold a plane and throw it across a sunny sports hall. There's no score, no timer and nothing to unlock.

There are six planes (Dart, Classic, Glider, Swift, Hammer and Arrow) and nine papers: lined, graph, newspaper and six colours. Swipe along each crease to fold the plane yourself, or watch it fold.

The plane glides on its own. Hold to lift the nose and let go to dip it: lift a little too long and it stalls, so the best flights have a rhythm. Wherever it lands, pick it up and throw it again. A wall crumples its nose, and the basketball net holds on to it until you shake it loose. Both send you back to the start.

| | Touch | Mouse | Keyboard |
| --- | --- | --- | --- |
| Fold | Swipe along the crease | Drag along the crease | Space |
| Throw | Drag back and let go | Drag back and let go | Hold Space and let go |
| Lift the nose | Hold anywhere | Hold the button | Hold Space, ↑ or W |
| Steer | The arrow buttons, or tilt | Move left or right | ← / → or A / D |
| Shake it out of the net | Tap | Click | Space |
| Pause / take a screenshot | Buttons, top right | Buttons, top right | P or Escape / C |
| Make a new plane | In the pause menu | In the pause menu | N |
| Mute | Button, top left | Button, top left | M |

A longer drag is a harder throw, and its direction doesn't matter. Pull it all the way back and it goes by itself. Tilt is off each time you open the game, until you press its button next to the sound on a phone or tablet. It takes the place of the arrow buttons, and however you're holding the device when you throw counts as level. It needs https, and iOS asks for permission first.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci`, then `npm run dev`. `npm test` checks the folding, the flight, the hall and a thousand random throws. `npm run build` type-checks and builds `dist/`.

Add these to the URL to jump to a view:

- `?plane=dart|classic|glider|swift|hammer|arrow` and `?paper=lined|graph|news|red|orange|yellow|green|blue|pink` choose for you.
- `?at=fold|hand|air|net` skips ahead.
- `?touch` shows the touch controls on a computer.
- `?stats` shows the frame rate and flight numbers.

`window.game` is available in development.

## How it works

A plane is a list of creases. `src/sim/Fold.ts` cuts the sheet along each one, turns the paper over it and works out where every layer ends up, so the plane that flies is the sheet you folded, print and all. To add a plane, add its creases and how it flies to `src/sim/Designs.ts`. The tests check that it's symmetrical, lies flat and uses the whole sheet.

- `src/sim/`: the folding, the flight, the hall and what happens in it. It doesn't use three.js and runs on a fixed 60 Hz step, so tests can replay it exactly.
- `src/game/`: the paper (`Papers.ts`), the plane (`PlaneView.ts`), the hall (`HallView.ts`), the trails, the controls, the synthesised sound, and the camera and game loop (`Game.ts`).

If a device can't keep up, the game draws fewer pixels.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` tests, builds and deploys the game on every push to `main`. Set the repository's Pages source to **GitHub Actions**. It gets the public URL and base path from GitHub, so it works at a repository path and at a custom domain. To build for a particular URL by hand:

```sh
VITE_SITE_URL=https://example.com/whoosh/ npm run build -- --base=/whoosh/
```

The build also emits `sw.js`, which stores the whole game so that it plays offline after the first visit (on https or localhost).

## Assets

The paper, the planes and the hall are built in code, and the sound is synthesised, so there are no models, textures or recordings to download. The logo, icons and social card are described in [docs/artwork.md](docs/artwork.md). The lettering is [Outfit](https://github.com/Outfitio/Outfit-Fonts) (SIL Open Font License). The licences are in `public/assets/licenses/`.
