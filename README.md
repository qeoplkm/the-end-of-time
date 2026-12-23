# The End of Time

English | [简体中文](README.zh-CN.md)

A playable 3D artwork for the browser, built with Three.js.

A colossal clock hangs over a black mirror sea, with a black hole where its centre should be. It stopped at one minute to midnight. Its twelve hours have drifted off across the water. Find them, give them back to the clock, and time begins again, at whatever time it really is where you are.

![A run through the piece, from the broken clock to the first dawn](docs/preview.webp)

## Play

Download [`dist/index.html`](dist/index.html) and double-click it. It is a single file of about 900 KB that needs no server and no network connection. Turn the sound on.

| Input | What it does |
| --- | --- |
| Drag, or arrow keys | Look around |
| Scroll, pinch, or `+` `-` | Move closer or further away |
| Click a numeral | Return that hour to the clock |
| Hold, or space | Turn time back: the ruin puts itself together while you hold |
| Move the pointer | Stir the sand and leave a wake on the water |
| Click the sea | Send out a ripple and a shockwave |
| Small dial, bottom right | Turn towards an hour you have not found yet |
| `M` | Sound on or off |

English is the default. Switch to Chinese with the button in the top right corner, or add `?lang=zh` to the address.

![The left half of the clock restored, its cracks mended with gold](docs/kintsugi.jpg)

## Made by Claude Opus 5.6

Claude Opus 5.6 made this in Claude Code from a one-paragraph brief: the concept, art direction, shaders, sound, writing and testing. There are no 3D models, image textures or audio files in it. Everything you see and hear is generated in code, apart from two open-source typefaces.

## How it works

- **The black hole** is ray-marched. Every pixel integrates a light path through curved Schwarzschild spacetime, which produces the photon ring and the disk folding up over the shadow. Extra rays are spent near the critical radius, where the ring is one pixel wide.
- **Lensing bends the solid objects too.** The scene is split at the plane of the hole, and everything behind it is drawn into a layer that the gravity pass then distorts.
- **The colours come from Doppler shift.** The side of the disk rotating towards you is ice-white and the side moving away is ember. The same two colours light the stone.
- **The clock** is basalt fractured into Voronoi shards, each with its own pivot and spin. Restored hours are mended with gold, after kintsugi.
- **The sand** is 160,000 particles simulated on the GPU, with gravity, orbits, curl noise, your pointer and shockwaves. It really runs backwards when you hold.
- **The sea** is a planar reflection disturbed by a live wave equation.
- **The sound** is synthesised with Web Audio: a drone, a pendulum that quickens as the clock heals, and twelve bells.

![Close to the event horizon](docs/horizon.jpg)

## Performance

Time per frame on an Apple M4 Pro in Chrome:

| Window | Opening view | Close to the hole |
| --- | --- | --- |
| 1512 × 982 at 2x | 8.8 ms | 12.6 ms |
| 1920 × 1080 | 5.8 ms | 7.4 ms |
| 1280 × 800 | 3.7 ms | 4.4 ms |

Resolution drops automatically if the frame rate does. Touch devices start in a lighter mode, which you can force with `?q=low`.

It has been played through from start to finish in desktop Chrome. Phone layouts were checked in an emulated window only, and Safari and Firefox have not been tested.

## Develop

```bash
npm install
npm run dev     # http://localhost:5188
npm run build   # writes dist/index.html
npm run fonts   # rebuild the font subset after changing any copy
```

| Path | Contents |
| --- | --- |
| `src/render/blackhole.js` | Geodesic ray-march, accretion disk, photon ring |
| `src/render/pipeline.js` | Mirror pass, layer split, lensing composite, bloom, light shafts, grading |
| `src/world/monument.js` | Fractured ring, numerals, hands, steps |
| `src/world/sand.js` | GPU particles |
| `src/world/water.js` | Reflection and ripples |
| `src/story.js` | Game state and the finale |
| `src/i18n.js`, `src/moments.js` | All copy, in English and Chinese |
| `src/audio.js` | Synthesised sound |

Add `?debug` to the address to get the running scene as `window.__eot` in the console.

![The first dawn](docs/dawn.jpg)

## Credits

[Three.js](https://threejs.org) is under the MIT License. The typefaces [Imbue](https://github.com/Etcetera-Type-Co/Imbue) and Noto Serif SC are under the SIL Open Font License 1.1. The full texts are in [`licenses/`](licenses).
