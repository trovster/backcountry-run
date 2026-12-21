![Backcountry Run: Off-road, off the grid.](public/assets/img/og-image.jpg)

# Backcountry Run

> **Off-road, off the grid.**

Backcountry Run is a Babylon.js open-world buggy game: four kilometres of hills, rivers and backroads in Willow Valley, with no menus and no finish line. Run `npm ci` and `npm run dev` with Node 24 (`.nvmrc`). `npm test` checks gameplay regressions; `npm run build` runs TypeScript and produces `dist/`.

WASD or the arrow keys drive, Space is the handbrake, R resets the buggy, P or Escape pauses and M mutes. On phones and tablets there are on-screen pads, plus optional tilt steering. Sound is on by default; the preference is saved between visits. After you press Start your engine the camera sweeps round to the chase view before the HUD fades in and the buggy takes input. `?touch=1` forces the touch layout and `?stats` shows frame statistics.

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
- `assets/engine/`: Babylon engine code and the world-generator worker.
- `assets/render/`: shader code.
- `assets/startup/`: iOS launch images, generated (not committed) by `scripts/startup-images.py`. CI runs it before the build; locally use `pip install pillow && npm run startup`.
- `assets/sound/`: synthesised game-audio code; there are no audio recordings to download.

The icons, logo and social card are generated from the running game by `npm run artwork` (start `npm run dev` first). See `docs/artwork.md`.
