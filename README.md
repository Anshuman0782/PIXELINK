# PIXELINK

Turns a portrait photo into art made of text, then films it. It has two sections:

- **Words**: the face is written in your own words, letters or emoji.
- **Languages**: one sentence is translated into up to 16 of 32 languages, and the face is set in whole words of every script. Zoom in up to 90×, tap any word to see its language, and film a tour through them.

Everything runs in the visitor's browser. Photos and sentences are never uploaded, and there are no accounts, keys or paid services.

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
npm run build:online
```

This first copies the translation models into the site (`public/languages`, not kept in git), then makes a `dist` folder of plain static files. Upload that folder to any static host: Netlify (drag and drop), Cloudflare Pages, Vercel, GitHub Pages or ordinary web hosting. It also works from a subfolder.

- Serve it over **https**. Browsers only allow video encoding on https or localhost.
- No file is larger than 25 MB, so it fits Cloudflare Pages' limit.
- **Vercel** needs no settings: vercel.json already runs this build. Its free plan includes 100 GB of traffic a month, and a visitor who translates into all ten languages downloads about 240 MB once.
- If another host builds from git, set its build command to `npm run build:online` and its output folder to `dist`.
- `npm run models -- hi bn ta` picks the languages, `npm run models -- all` takes all 32. Plain `npm run build` skips the models: everything works except translating new sentences on the published site.
- Opening `dist/index.html` by double-click won't work; browsers block it. Use `npm run preview` to check the build locally.

## Browser support

| | Preview and PNG | Video export |
|---|---|---|
| Chrome, Edge | yes | MP4 and WebM |
| Safari, Firefox (current versions) | yes | depends on the encoders the browser provides |

If a browser can't make the chosen file type, PIXELINK uses the other one and says so. If it can't encode video at all, the export button is disabled with an explanation.
The depth model (about 40 MB with its runtime) loads once, after the portrait is already on screen. Until then, or if it fails, a simpler depth estimate is used.

## How translation works

- Five lines are ready in all 32 languages and need no download.
- Any other sentence is translated on the device with Mozilla's Firefox Translations models and the Bergamot engine. A visitor's browser loads a language's files the first time it is used, then keeps them. The app shows the size first: the ten starting languages come to about 257 MB, one language is usually 20 to 40 MB.
- Only the model files are requested. The sentence itself is never sent anywhere.
- Languages other than English are translated through English, so check important lines with someone who speaks the language. Every translation can be edited by hand in the panel.
- On `localhost` the files come straight from Mozilla's public model store. That store only answers web pages on localhost, so a published site needs its own copy, which `npm run build:online` makes.
- Without the files, the ready lines and hand-typed translations still work.

## Looking around in the artwork

Scroll or pinch to zoom, drag to move, double-click or double-tap to jump in, click or tap a word for its language. Keys: + and − zoom, arrows move, 0 shows the whole picture. **Save this view** saves exactly the part you are looking at.

## Shortcuts

Space play or pause, C compare, R surprise me, F full screen, Ctrl+Z undo, Ctrl+Shift+Z redo. You can also drop or paste a photo anywhere.

## Where things are

- `src/engine` photo analysis, text layout, shaders, renderer, film sequences
- `src/translate` languages, the ready lines and on-device translation
- `src/audio` soundtracks and music-reactive data
- `src/export` video encoding
- `src/studio.ts` ties the engine together; `src/main.ts` is the interface; `src/state.ts` has settings, styles and formats

## Credits

three.js (MIT), Mediabunny (MPL-2.0), MediaPipe Tasks and its face and segmentation models (Apache-2.0), ONNX Runtime Web (MIT), Depth Anything V2 Small (Apache-2.0), Bergamot Translator (MPL-2.0), Firefox Translations models by Mozilla and the Bergamot project (MPL-2.0).
Fonts from Fontsource under the SIL Open Font License: Anybody, Archivo, Big Shoulders, Fraunces, Instrument Sans, JetBrains Mono, and Noto Sans for all other scripts.
Sample pictures are in the public domain: Vermeer, *Girl with a Pearl Earring*; Van Gogh, *Self-portrait*; Alexander Gardner, *Abraham Lincoln*, 1863.
