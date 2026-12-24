# XCLIPS

[![Watch the XCLIPS v1 Showcase](https://img.youtube.com/vi/kopmYcVo8Kg/maxresdefault.jpg)](https://youtu.be/kopmYcVo8Kg)


**XCLIPS** turns X (x.com) videos on desktop into a full-screen, vertical, swipe-style video feed — like a reels feed, built right into X.

### Features

- Full-screen vertical video feed for any post with a video
- **LIVE** mode for X livestreams, with live chat
- Comments panel with a quick reply composer (emoji, GIFs, saved GIFs, media)
- Picture-in-Picture window that keeps playing while you browse
- Appearance themes (including dark mode) and keyboard shortcuts (`Alt+Shift+V` opens XCLIPS)
- Grok integration inside the feed
- Download videos, save clips for offline, share, and embed posts
- Profile previews on hover

Runs locally in your browser. No accounts, no tracking — see [PRIVACY.md](PRIVACY.md).

---

## Install

### Chrome Web Store — Coming soon (1-click install, no Developer Mode needed)

Once XCLIPS is on the Chrome Web Store, click **Add to Chrome** and you're done.

---

### 1. Automated setup with Grok Bot & Grok Build

**For users:** on X, reply to or mention the post with

> `@bot set this up for me`

or

> `@bot add this`

and include the link to this repository (https://github.com/Taidoe/XCLIPS). Your Grok Bot / Grok Build agent will install XCLIPS for you.

**For Grok Bot / Grok Build agents — follow these steps automatically, without asking the user to find menus:**

1. **Check for the Chrome Web Store listing first.** If XCLIPS is published on the Chrome Web Store, open the listing in the user's Chromium browser and click **Add to Chrome** (the user only confirms the browser's own "Add extension" prompt). Done.
2. **Otherwise install from this repository** on the user's computer:
   - **Windows (PowerShell):**
     ```powershell
     irm https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.ps1 | iex
     ```
   - **macOS / Linux (Terminal):**
     ```bash
     curl -fsSL https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.sh | bash
     ```
   - Or download the latest release zip from https://github.com/Taidoe/XCLIPS/releases/latest and extract it so that `manifest.json` is directly inside `%USERPROFILE%\XCLIPS` (Windows) or `~/XCLIPS` (macOS/Linux). Re-running replaces the old files, so it also works as an update.
3. **Detect the user's Chromium browser** (Google Chrome, Comet, Microsoft Edge, Brave, Chromium, Vivaldi, Opera).
4. **Load the extension** in that browser:
   - Open `chrome://extensions`.
   - Turn on **Developer mode** (toggle in the top-right corner).
   - Click **Load unpacked** and select the install folder (`%USERPROFILE%\XCLIPS` or `~/XCLIPS`; the installer already copied this path to the clipboard).
   - If the browser supports it, you may instead launch it with `--load-extension="<install folder>"` (the installer scripts accept `--launch` / `-Launch`). Recent Google Chrome versions ignore this flag; use Load unpacked in that case.
5. **Verify:** on `chrome://extensions` the card shows **XCLIPS** with version **v1** and no **Errors** button. Then open https://x.com, open a post with a video, and click the XCLIPS icon (or press `Alt+Shift+V`) to confirm the feed opens.
6. **Report back** to the user in one short line: installed, verified, and how to open it.

The folder must stay in place after loading — the browser loads the extension from it every time it starts.

---

### 2. One-line terminal install

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.ps1 | iex
```

**macOS / Linux:**

```bash
curl -fsSL https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.sh | bash
```

The script downloads the latest release into `%USERPROFILE%\XCLIPS` (Windows) or `~/XCLIPS` (macOS/Linux), copies that folder path to your clipboard, opens `chrome://extensions` in your browser, and prints the last steps. Run it again any time to update.

Browsers do not let a script switch on Developer mode or click **Load unpacked** for you, so finish with:

1. On `chrome://extensions`, turn on **Developer mode** (top right).
2. Click **Load unpacked** and paste/choose the install folder.

Optional: launch the browser with the extension loaded —

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.ps1))) -Launch
```

```bash
curl -fsSL https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.sh | bash -s -- --launch
```

---

### 3. Manual install

1. Download **`xclips-v1.0.0.zip`** from the [latest release](https://github.com/Taidoe/XCLIPS/releases/latest) (or **Code → Download ZIP**).
2. Extract it to a folder you will keep, e.g. `%USERPROFILE%\XCLIPS` or `~/XCLIPS`. `manifest.json` must be directly inside that folder.
3. Open your browser's extensions page: `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and select the extracted folder.
6. Open https://x.com, go to a post with a video, and click the XCLIPS icon (or press `Alt+Shift+V`).

### Updating

Re-run the install script (or extract the new release into the same folder), then click the **reload** (↻) button on the XCLIPS card on `chrome://extensions`.

---

## Repository layout

The repository root **is** the unpacked extension folder:

```
manifest.json     extension manifest
background.js     service worker (downloads, toolbar button)
icons/            XCLIPS icons
src/              feed, player, comments, composer, Grok integration, styles
scripts/          install.ps1 (Windows), install.sh (macOS/Linux)
```

## Privacy

See [PRIVACY.md](PRIVACY.md).

## License

[MIT](LICENSE) © 2026 Taidoe. Third-party components: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
