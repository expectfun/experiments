# Level 0 · Non-Euclidean Backrooms

A walkable Backrooms where the space doesn't add up, built in Happy with Three.js. Someone left notes. The handwriting looks familiar.

[Play online](https://expectfun.github.io/experiments/backrooms/) · desktop or WebXR headset.

## The places

- **The closet**: 1.6 m on the outside, a 48 m pillared hall on the inside.
- **The EXIT corridor**: endless; the exit is always a few metres behind you.
- **Loop of three**: a corridor around a block with only three corners. Turn left three times and you're home.
- **The Poolrooms, upside down**: the door frame rolls you 180°. You walk on the ceiling between the lights, under a pool with a fountain that falls upward.
- **Ascending**: a walkable Penrose staircase around a tower without top or bottom. Every flight climbs; you end up where you started.

## Play

Desktop: click to enter · WASD walk · Shift run · F violet light · J notes · E read / interact · M mute.

VR (Quest browser): left stick walks where you look (click to run) · right stick snap-turns · right trigger toggles the violet light in your right hand · notes appear on paper in your left hand (left trigger: journal) · A closes a note / interacts · B sound on / off. The fluorescent hum starts when you press Enter VR (or on any trigger press). Room-scale walking counts, including through portals.

Six notes, each found by breaking a different rule: plain paper, writing only visible under UV, a note you can only read through a portal from outside, one on the pool ceiling, one that appears on the corridor chair on the seventh loop, and a sentence painted across the stair landings one loop at a time. Collect them all, then go back to where you started and leave the first note (E, or A in VR) for whoever comes next. The lights go out one by one toward you, every other place goes dark, and in the last light someone is standing, holding a paper. The ending is written in glowing words in the air and cannot be skipped; once the last line is shown, E (or A, or a click) begins again as the next loop, and the first note remembers.

Debug shortcut: in the far south-east corner of the first room, stand under the corner lamp, look straight up at it and press E (or click; A in VR). Every note counts as found and the ending starts.

## How it works

- **Portals** render the destination from a virtual camera with an oblique near plane, recursively (that's what makes the corridor endless), and paint it on the doorway in screen space. In VR each eye gets its own portal images.
- **Gravity** is a per-player frame that portals can rotate; the Poolrooms are an ordinary room, it's you who arrives upside down.
- **The Penrose seam** is a 120 × 400 m portal from the tower face out into the void that lowers the world by one storey. The tower and sky are invariant under that shift, so it can't be seen.
- **No textures**: wallpaper, carpet, tiles, caustics and hundreds of fluorescent panels are computed in shaders. The fountain is ~25k droplets whose arcs are evaluated on the GPU.

## Build

The root has the ready-to-serve build (`index.html` + `dist/app.js`). Editable source is in `source/`.

```sh
cd source
bun install
bun run build      # writes source/dist/app.js; copy it to ../dist/ to publish
bun run serve      # local server; Quest over USB: adb reverse tcp:8080 tcp:8080
```

`tools/` has the headless helpers used during development: `shot.mjs` (still frames, `--q=stereo=1` for the two-eye VR path), `walk.mjs` (walk through portals and report where you land) and `play.mjs` (scripted playthrough that collects every note). They expect Playwright's Chromium.

## Creation

Built by Opus 5.5 in Happy over one Friday night, from a conversation about making something strange and finished instead of something big and half-done.
