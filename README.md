# PIXELINK

Turns a portrait photo into art made of your own words, letters or emoji, then films it.
Everything runs in the visitor's browser. Photos are never uploaded, and there are no accounts, keys or paid services.

Developed by Anshuman

## Run it

Needs Node 20.19 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5199.

## Put it online

```
npm run build
```

This makes a `dist` folder of plain static files. Upload that folder to any static host: Netlify (drag and drop), Cloudflare Pages, Vercel, GitHub Pages or ordinary web hosting. It also works from a subfolder.

- Serve it over **https**. Browsers only allow video encoding on https or localhost.
- No file is larger than 25 MB, so it fits Cloudflare Pages' limit.
- Opening `dist/index.html` by double-click won't work; browsers block it. Use `npm run preview` to check the build locally.

## Browser support

| | Preview and PNG | Video export |
|---|---|---|
| Chrome, Edge | yes | MP4 and WebM |
| Safari, Firefox (current versions) | yes | depends on the encoders the browser provides |

If a browser can't make the chosen file type, PIXELINK uses the other one and says so. If it can't encode video at all, the export button is disabled with an explanation.
The depth model (about 40 MB with its runtime) loads once, after the portrait is already on screen. Until then, or if it fails, a simpler depth estimate is used.

## Shortcuts

Space play or pause, C compare, R surprise me, F full screen, Ctrl+Z undo, Ctrl+Shift+Z redo. You can also drop or paste a photo anywhere.

## Where things are

- `src/engine` photo analysis, text layout, shaders, renderer, film sequences
- `src/audio` soundtracks and music-reactive data
- `src/export` video encoding
- `src/studio.ts` ties the engine together; `src/main.ts` is the interface; `src/state.ts` has settings, styles and formats

## Credits

three.js (MIT), Mediabunny (MPL-2.0), MediaPipe Tasks and its face and segmentation models (Apache-2.0), ONNX Runtime Web (MIT), Depth Anything V2 Small (Apache-2.0).
Fonts from Fontsource under the SIL Open Font License: Anybody, Archivo, Big Shoulders, Fraunces, Instrument Sans, JetBrains Mono, Noto Sans Devanagari.
Sample pictures are in the public domain: Vermeer, *Girl with a Pearl Earring*; Van Gogh, *Self-portrait*; Alexander Gardner, *Abraham Lincoln*, 1863.
