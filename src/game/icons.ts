import {
  ArrowDown02Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowRightDoubleIcon, ArrowUp02Icon, HandIcon, Navigation06Icon,
  PauseIcon, PlayIcon, RefreshIcon, SteeringIcon, VolumeHighIcon, VolumeMute02Icon,
} from '@hugeicons/core-free-icons'

type Icon = readonly (readonly [string, { readonly [key: string]: string | number }])[]

/** Hugeicons are `[tag, attributes][]` trees: render one to an inline SVG string that inherits `currentColor` and the font size. */
export const svg = (icon: Icon) =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true" focusable="false">${icon
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${v}"`).join(' ')}/>`)
    .join('')}</svg>`

export const icons = {
  chevrons: svg(ArrowRightDoubleIcon), pause: svg(PauseIcon), play: svg(PlayIcon), sound: svg(VolumeHighIcon), muted: svg(VolumeMute02Icon),
  reset: svg(RefreshIcon), tilt: svg(SteeringIcon), left: svg(ArrowLeft01Icon), right: svg(ArrowRight01Icon), up: svg(ArrowUp02Icon),
  down: svg(ArrowDown02Icon), handbrake: svg(HandIcon), north: svg(Navigation06Icon),
}
