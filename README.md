![Backcountry Run: Off-road, off the grid.](public/assets/img/og-image.jpg)

# Backcountry Run

> **Off-road, off the grid.**

Backcountry Run is a Three.js buggy game set in Willow Valley, a four-kilometre-wide open world with hills, rivers, backroads and jumps.

- **Free roam** lets you explore the valley at your own pace.
- **Race** generates a closed dirt circuit on the valley terrain. Preview its shape and length or choose **New track** for another route. Pick **2, 3 or 5 laps** and **Easy, Medium or Hard** opponents, then start against five other buggies. Follow the red and white edges, bend signs and minimap. Crossing the gantry from the grid starts the first lap. If you leave the course, reset to rejoin at your last valid position.

Drive with WASD or the arrow keys. Hold the brake to reverse. Space operates the handbrake, R resets the buggy, P or Escape pauses and M mutes. The pause menu lets you restart the same race or return to the main menu. Phones and tablets have touch controls and optional tilt steering. The sound preference is saved between visits.

## Development

Use Node 24 (`.nvmrc`). Run `npm ci` followed by `npm run dev`. Run `npm test` for the driving, terrain, model and racing tests and `npm run build` for TypeScript checks and a production build. The query options include `?touch=1`, `?stats`, `?quality=low` and `?seed=1847`. The terrain seed is independent of the random race route.

The original buggy is included as `public/assets/models/buggy.glb`. Edit `scripts/buggy.mjs` and run `npm run model` to regenerate it. The model uses metres, +Z forward and named wheel, wishbone and strut nodes driven by the suspension simulation. All six buggies share geometry and have independent paint and brake lamps.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` builds the game and deploys it to GitHub Pages. Set the repository's Pages source to **GitHub Actions**. A push to `main`, or a manual workflow run, builds and deploys `dist/`. No server or secret API key is needed. The workflow obtains the site's base path and public URL from GitHub, so both repository sites and custom domains work. For a local production preview use `npm run build` and `npm run preview`.

To build for a particular URL manually:

```sh
VITE_SITE_URL=https://example.com/backcountry-run/ npm run build -- --base=/backcountry-run/
```

`VITE_SITE_URL` supplies the absolute social-sharing URLs and defaults to `https://trovster.github.io/backcountry-run/`. GitHub Actions supplies the actual Pages URL automatically. Set `VITE_SITE_URL` and `--base` for a different repository path or domain. The build also emits `sw.js`, which precaches the whole game so it runs offline once it has loaded online (https or localhost only).

## Assets

Vite copies `public/` into `dist/`. Production files are organised as:

- `assets/img/`: the social card.
- `assets/ui/`: app/UI JavaScript, fonts, the logo, favicon and app icons.
- `assets/css/`: stylesheets.
- `assets/engine/`: Three.js core and loaders and the world-generator worker.
- `assets/render/`: Three.js WebGL renderer.
- `assets/models/`: the animated buggy model.
- `assets/startup/`: iOS launch images, generated (not committed) by `scripts/startup-images.py`. CI runs it before the build; locally use `pip install pillow && npm run startup`.
- `assets/sound/`: synthesised game-audio code; there are no audio recordings to download.

The icons, logo and social card are generated from the running game by `npm run artwork` (start `npm run dev` first). See `docs/artwork.md`.
