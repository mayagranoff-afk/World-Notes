# World Notes

An interactive world map for keeping your own notes on countries. Pinch to zoom, drag to pan, tap a country (or search for it) to see your bullet points and sources. Countries with notes are green.

## 1. Put it on GitHub Pages (one time, ~5 minutes, works from a phone browser)

1. Sign in at github.com and create a **new repository**, for example `world-notes`. It must be **Public** if you're on a free GitHub plan (Pages needs that). Tick "Add a README file" so the repo isn't empty.
2. In the repo, tap **Add file → Upload files** and upload **everything in this folder, keeping the folders** (`index.html`, `app.js`, `style.css`, `manifest.webmanifest`, the icons, `.nojekyll`, `vendor/` and `data/`).
   *Uploading folders is easiest from a computer: drag the whole unzipped folder's contents onto the upload page.*
3. Go to **Settings → Pages**. Under "Build and deployment", choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and Save.
4. After a minute or so your site is live at `https://YOUR-USERNAME.github.io/world-notes/`.
5. On your phone, open that address and use **Share → Add to Home Screen** (iPhone) or **⋮ → Add to Home screen** (Android) so it opens like an app.

## 2. Let the app save your edits to GitHub (recommended)

Without this step, notes you type are saved only in that phone's browser. With it, every edit is committed to `data/notes.json` in your repo, so it's backed up and shows on every device.

1. On GitHub: profile picture → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Give it a name, set an expiration, under **Repository access** pick **Only select repositories** → your `world-notes` repo.
3. Under **Permissions → Repository permissions**, set **Contents** to **Read and write**. Generate and copy the token.
4. In the app: **☰ → Sync & backup**, check your username and repo name (usually filled in already), paste the token, and tap **Save & connect**.

Do step 4 once on each phone or computer you use. The token is stored only in that browser.

## Using it

- **Tap a country** → its panel opens. **Edit** to add/remove bullet points and sources (title + link), **Done** to save.
- **Search** box finds small countries that are hard to tap.
- **☰ → My countries** lists everything you've written about.
- **☰ → Sync & backup** can also download all notes as a `.json` file or import one.
- Link straight to a country: `…/world-notes/#France`.

## Good to know

- With a public repo, `data/notes.json` is public too. Anyone with the link can read your notes (but not change them).
- You can also edit `data/notes.json` directly on GitHub. Format:

```json
{
  "France": {
    "bullets": ["Capital: Paris"],
    "sources": [{ "title": "Wikipedia", "url": "https://en.wikipedia.org/wiki/France" }]
  }
}
```

  Country names must match the map's names (e.g. `United States of America`, `Dem. Rep. Congo`). Use the search box to check the spelling.
- Map data: Natural Earth via [world-atlas](https://github.com/topojson/world-atlas) (public domain). Map library: [Leaflet](https://leafletjs.com) (BSD-2).
