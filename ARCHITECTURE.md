# Architecture — GeoPuzzle2

GeoPuzzle2 is one Node process. It owns the trail rules and serves the notebook from `web/`. There is no database, no Firebase project, and no separate admin host. State lives in memory and disappears when the process exits. That is enough for the local smoke test and for a family trying the trail on one machine.

## Process
`node server/src/server.mjs` listens on `process.env.PORT` (default `4173`) and on `127.0.0.1` only. Docker uses the same command. The image is `node:22-alpine`, the compose file publishes `4173`, and GitHub Actions runs `node scripts/smoke.mjs` on Node 22. The smoke test picks a free port, sets `PRODUCT_NAME`, and kills the child when it finishes.

The product name comes from `PRODUCT_NAME` or from `.dcc/greenfield.json`. `GET /api/health` returns `{ ok: true, name }`. `GET /` reads `web/index.html` and, if the file still says GeoPuzzle2, replaces that title with the configured name. `GET /styles.css` and `GET /app.js` are the only other assets. Unknown paths return JSON `404`. A known path with the wrong verb returns `405` and an `Allow` header.

Request bodies are JSON objects, capped at 1 MB. A larger body is `413`. Responses are `application/json; charset=utf-8` or the static type, with `cache-control: no-store` and `x-content-type-options: nosniff`.

## State
Four maps hold the game. Ids are 20-digit strings from `crypto.randomBytes`, checked against an issued-id set so a host code, invite, player token, and trail id cannot collide.

| Map | Key | Holds |
| --- | --- | --- |
| `trails` | trail id | Phrase, quota, miss limit, pins, weekdays, daily queue, owner token, co-parents |
| `invites` | invite token | Trail id. The same invite joins many players. |
| `players` | player token | Nickname, claimed pin ids, collected letters, guesses, misses, pickup count, daily queue cursor |
| `hosts` | host token | Trail id, role `owner` or `co-admin`, email |

Pins are created with the trail. Each pin has its own id, one letter, a latitude, a longitude, and a radius in meters. The phrase is stored only on the trail object. Create, session, progress, and co-parent responses are built without that field.

## Who calls what
Adults use `x-host-token`. Players use `x-player-token`. The headers are not interchangeable. A missing or mismatched host code is `401` and does not reveal whether some other trail exists.

| Route | Who | Result |
| --- | --- | --- |
| `POST /api/admin/trails` | Anyone planting | `201 { trailId, inviteToken, hostToken }`. The phrase is not in the body. |
| `GET /api/admin/session` | Host code | `200 { trailId, role, email }` or `401`. |
| `GET /api/admin/progress?trailId=` | Host code for that trail | `200` players, co-parents, and counts. `401` without the code. |
| `POST /api/admin/co-admins` | Host code | `201 { coAdminId, coAdminToken }` for a new email. `400` for a bad email, `409` if that email is already on the trail, `422` after 20 co-parents. |
| `POST /api/play/join` | Invite | `201 { playerToken }`. A nickname is required, at most 40 characters. |
| `GET /api/play/board` | Player | Locked until pickups reach `letterQuota`. Slots and the phrase text stay off the JSON until then. |
| `POST /api/play/claim` | Player | `200 { claimed: true, letter }` when haversine distance to an unclaimed pin is `<= radiusM`. Otherwise `422 { claimed: false }`. The nearest open pin wins. |
| `POST /api/play/daily` | Player | `200 { letter }` for the next queued letter when `weekday` is allowed and this player has not taken that weekday. Otherwise `422`. |
| `POST /api/play/guess` | Player | Only after unlock. A letter in the phrase fills it. Any other new letter increments `misses`. `solved` is true when every letter of the phrase is collected or guessed. |

Distance uses a mean Earth radius of `6371000` meters. Weekdays are `0` (Sunday) through `6` (Saturday), supplied by the client so the smoke test can choose Tuesday without waiting for the calendar. Each player has their own daily cursor. Claiming a pin and taking a daily letter each add one pickup, even when the letter repeats.

Progress rows reuse that same status function: Locked, Open, Solved, Out of misses. Counts are players, pickups, solves, and misses. Co-parent emails are stored lowercased. Their token is returned once, at creation, and is not repeated on the progress list.

## Web
`web/app.js` is a module with no build step. It posts JSON to the routes above and renders with `textContent`. The host code and the player token live in `sessionStorage`. The theme choice lives in `localStorage`. Signing out drops the host keys in the browser and leaves the server session in place, so the same code signs in again. The field kit links a pin to OpenStreetMap. It does not embed a tile client.

The player section is `#player`. The host section is `#host`. Invite links use the `#player` fragment.

## What this process does not do
It does not send email, charge a card, register a geofence with a phone operating system, or open a Google account. Android and iOS clients are out of scope. A restart forgets every trail. The bind address is loopback, so a laptop demo is not a public host.
