# Third-Party Notices

Ghost Light is MIT-licensed. It depends on the following MIT-licensed packages.

## ws (8.23.1)
- Author: Einar Otto Stangvik and contributors
- Licence: MIT — https://npmjs.com/package/ws
- Use: WebSocket server (rooms, signalling, relay fallback).

## js-aruco2 (2.0.0)
- Author: Damiano Falcioni; original js-aruco by Juan Mellado; based on the ArUco library
  (S. Garrido-Jurado et al., University of Córdoba).
- Licence: MIT — https://npmjs.com/package/js-aruco2
- Use: ARUCO_MIP_36h12 marker detection (phone Web Worker and synthetic tests). Served to
  the browser from this origin via /vendor/js-aruco2/.

## qrcode-generator (2.0.4)
- Author: Kazuhiko Arase
- Licence: MIT — https://npmjs.com/package/qrcode-generator
- Use: on-screen pairing QR code on the host. Served via /vendor/qrcode/qrcode.mjs.
- Note: "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

## IM Fell English (font, latin subset, regular) — bundled file, not an npm dependency
- Copyright (c) 2010, Igino Marini (mail@iginomarini.com). No Reserved Font Name.
- Licence: SIL Open Font License 1.1 — full text in `public/fonts/OFL.txt` (copied verbatim
  from the official source, github.com/google/fonts/ofl/imfellenglish/OFL.txt).
- File: `public/fonts/im-fell-english-latin-400-normal.woff2` (59,880 bytes, SHA-256
  248300DF1647BEC49155A5CADA1D65F719AE633EF48564D1F19B135A8A5B7F5F), taken unmodified from
  the npm package `@fontsource/im-fell-english@5.3.0` (OFL-1.1), which converts the
  Google Fonts original to woff2. Served from this origin; no CDN.
- Use: headings and body text on both pages. Fallback: Georgia, 'Palatino Linotype', serif.

## Poly Haven textures (CC0 1.0) — bundled files, not an npm dependency
- Source: https://polyhaven.com (licence: https://polyhaven.com/license — CC0, public-domain
  dedication; no attribution required, credited here as thanks).
- `public/textures/wallpaper.jpg`: "Decrepit Wallpaper" by Rob Tuytel (polyhaven.com/a/decrepit_wallpaper).
- `public/textures/panel.jpg`: "Dark Paneled Wood" by Dimitrios Savva (polyhaven.com/a/dark_paneled_wood).
- `public/textures/floor.jpg`: "Dark Wooden Planks" by Amal Kumar (polyhaven.com/a/dark_wooden_planks).
- Processing: the 1k diffuse JPEGs were downloaded once and resized to 512x512 JPEG
  (quality 82); no other change. Served from this origin; never fetched at runtime from
  Poly Haven.

## fast-check (4.11.0) — dev dependency
- Author: Nicolas Dubien and contributors
- Licence: MIT — https://npmjs.com/package/fast-check
- Use: property-based tests only; not shipped to clients.
