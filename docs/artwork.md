# Backcountry Run artwork

Backcountry Run uses the tagline **Off-road, off the grid.** and the brand background `#192e2c` (the page, splash, theme colour and icon tiles).

Everything below is generated, so it stays in step with the game:

```sh
npm run dev          # in one terminal
npm run artwork      # in another (ARTWORK_URL=... or `node scripts/artwork.mjs URL` if the server is not on :5173)
```

It needs Chrome (or Playwright's headless Chromium; set `CHROME_BIN` to point elsewhere) and Python with Pillow (`pip install pillow`). `scripts/artwork.mjs` drives the browser and writes raw captures to `node_modules/.cache/artwork/`; `scripts/artwork.py` crops and encodes them; `npm run startup` then draws the iOS launch images. Regenerate after changing the world graphics, the buggy or the start-screen lockup, because the social card is a live capture of the game.

## Logo

`public/assets/ui/logo.webp` is the start-screen lockup (peak and eyebrow, angled BACKCOUNTRY RUN with stripes, tagline) rendered from the real HTML and CSS with the real fonts at 220 px, transparent. `logo-blank.webp` is the same without the tagline. The eyebrow row, headline and tagline share one skewed and tilted frame (`.lockup` in `src/style.css`), so the peak sits on the left edge of the B and the tagline on the left edge of the R.

The loading screen (`#splash` in `index.html`) shows `logo-blank.webp` with a progress bar drawn where the tagline was, in the same skew and tilt. The numbers between the `/*bar*/` markers in `index.html` position that bar; `scripts/artwork.py` rewrites them whenever the logo is regenerated. The splash fades out once the start screen is ready (`dismissSplash` in `src/game/TouchControls.ts`).

## App icons

The peak mark (`src/peak.svg`) on a plain `#192e2c` background. Square and full-bleed: iOS and Android apply their own corner masks.

- `public/assets/ui/favicon-32.png`: browser favicon.
- `public/assets/ui/icon-192.png`: app icon.
- `public/assets/ui/icon-512.png`: large app icon.
- `public/assets/ui/apple-touch-icon.png`: 180 × 180 touch icon.

`public/site.webmanifest` provides the full name, short name, tagline and app-icon references.

## Social card

`public/assets/img/og-image.jpg` (1200 × 630) is a 2400 × 1260 capture of the running game, shrunk for smooth edges. The buggy and HUD are hidden, the camera is posed by the `OG` constants at the top of `scripts/artwork.mjs` (a spot relative to a teleport point, in metres), and the real start-screen lockup sits over the scene. Move the camera there if the world changes and the shot stops being scenic.

## iOS launch images

`scripts/startup-images.py` draws `logo-blank.webp` dead centre on the brand background at every iPhone and iPad size and prints the matching `<link rel="apple-touch-startup-image">` tags, which are already in `index.html` (add new devices to both). The images are not committed (`public/assets/startup/` is gitignored); CI runs the script before the build.

## Icons in the UI

Interface icons are [Hugeicons](https://hugeicons.com) (`@hugeicons/core-free-icons`, MIT). `src/game/icons.ts` renders their `[tag, attributes]` data to inline SVG strings; no framework package is used.
