# colour-hunt
A daily photo game: everyone gets the same colour each day and fills a card with 9, 12 or 15 photos of it.

Plain HTML, CSS and JavaScript. No build step, no accounts, no backend: everything is stored on the phone.

## Run it locally

```bash
python3 -m http.server 5173
```

Then open http://localhost:5173. The camera, offline use and install prompt need the site to be served over HTTPS.

## Hosting

The app is a static site with no build step, so it is served straight from this repository by GitHub Pages (Settings > Pages > Deploy from a branch > `main`, `/ (root)`). Every push to `main` republishes it. `.nojekyll` tells Pages to serve the files as they are.

All paths are relative, so the app works from a sub-path such as `/colour-hunt/`. Cards, photos and colours are stored in the browser on each device; nothing is uploaded.

## Layout

- `index.html` – page shell
- `js/app.js` – screens, navigation and actions
- `js/util.js` – storage, daily colour, capture-date check, colour families, card export
- `js/mark.js` – the viewfinder mark; single source for the header logo, the browser-tab icon and the app icon files
- `tools/make-icons.py` – regenerates `assets/icon.svg` and the PNG app icons from the mark (macOS)
- `css/styles.css` – design tokens and components from the Figma file
- `assets/` – app icon and Figma icons
- `sw.js`, `manifest.webmanifest` – offline support and install
