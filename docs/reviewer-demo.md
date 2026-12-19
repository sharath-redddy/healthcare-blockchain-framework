# Reviewer Demo

Open **Reviewer Demo** from the landing page or load `/reviewer.html` directly. Use HTTPS or localhost in a modern browser. Each tab starts with two fictional patients, two doctors, one read-only administrator and two encrypted records.

## Two-minute walkthrough

1. As **Patient**, choose Mira Vale. Select **Encrypt sample note** or choose a small fictional UTF-8 text file. Never select a real clinical document.
2. Grant Dr. Nila Reed access. Under **Doctor**, open Mira's note and test denied access to Noah Linden's private record. Select Dr. Evan Lake to see that the grant belongs only to Dr. Reed.
3. Return to **Patient**, revoke access and try opening Mira's record as Dr. Reed again. Optional exercise — grant Dr. Lake access as Noah and confirm that Mira's changes have no effect on Noah.
4. Under **Administrator**, inspect the record count, active grants and simulated activity. This view cannot change accounts or open documents.
5. **Reset demo** starts over in this tab only. **Exit to portals** returns to the regular application.

## What the exercise demonstrates

The browser uses Web Crypto AES-256-GCM with a fresh IV per document and a non-exportable, per-session key. Document bodies are encrypted in memory and decrypted on demand. Titles, permissions and simulated activity are in memory too. All roles belong to one reviewer. A reviewer controls their own browser and can switch roles, so this exercise cannot prove server-side authorization or prevent screenshots and retained copies.

SIM identifiers describe simulated activity and cannot be used as blockchain receipts. The separate HTML entry does not import authentication, database, wallet, IPFS or RPC clients. Its connection policy blocks page fetches, XHR and WebSockets. There are no demo credentials, account rows, API endpoints or persisted demo cookies. An existing full-application login remains independent. Use a private window or log out before sharing a device.

Each tab has a 15-minute lifetime, five additional uploads of up to 32 KiB each and the latest 30 activity entries. There is one upload at a time. Closing, reloading, navigating away or resetting drops demo state. Suspended tabs recheck expiry on return and before operations. Browser garbage collection controls physical memory reclamation. Static assets still consume hosting bandwidth and the normal landing page still checks login status. No demographic or medical information is required. File content cannot be automatically certified fictional.

## Build and test

From frontend, run `npm ci`, `npm run test:reviewer`, `npm run test:network`, `npm run lint` and `npm run build`. Serve the entire dist directory, including reviewer.html and assets. Resolve existing static files before any SPA fallback. The demo runs without either database or a backend. For development, manually refresh the demo after changes because its connection policy blocks hot reload.

For the optional Chromium test, make Playwright available to Node in a disposable test environment with Chromium installed. Set CHROMIUM_PATH if using a system browser. Run `node tests/reviewer.browser.js` from frontend after building, with loopback port 4173 free. The check opens two tabs in one browser context and exercises all roles, authorization, reset, expiry, mobile layout and network isolation. No wallet or public service is required.

To roll back, revert the demo commit on enhancement/cloud-deployment and rebuild the frontend. Replace the previous static output completely so reviewer.html is no longer served. No API, contract, account or database migrations are needed.
