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

## fast-check (4.11.0) — dev dependency
- Author: Nicolas Dubien and contributors
- Licence: MIT — https://npmjs.com/package/fast-check
- Use: property-based tests only; not shipped to clients.
