# Architecture — GeoPuzzle2

GeoPuzzle2 is one Node process. It owns the trail rules and serves the notebook from `web/`. There is no database, no Firebase project, and no separate admin host. State lives in memory and disappears when the process exits. That is enough for the local smoke test and for a family trying the trail on one machine.

## Process
`node server/src/server.mjs` listens on `process.env.PORT` (default `4173`) and on `127.0.0.1` only. Docker uses the same command. The image is `node:22-alpine`, the compose file publishes `4173`, and GitHub Actions runs `node scripts/smoke.mjs` on Node 22. The repository is public so that job uses a standard runner, which GitHub does not bill. Private-repo compute for this organization is already past the included amount for the current cycle, and a private checkout is refused before the runner starts. The smoke test picks a free port, sets `PRODUCT_NAME`, and sends SIGTERM when it finishes. SIGTERM and SIGINT close the HTTP server and exit, so the port is free before the smoke process itself exits.

The product name comes from `PRODUCT_NAME` or from `.dcc/greenfield.json`. `GET /api/health` returns `{ ok: true, name }`. `GET /` reads `web/index.html` and, if the file still says GeoPuzzle2, replaces that title with the configured name. `GET /styles.css` and `GET /app.js` are the only other assets. Unknown paths return JSON `404`. A known path with the wrong verb returns `405` and an `Allow` header.

Request bodies are JSON objects, capped at 1 MB. A larger body is `413`. Responses are `application/json; charset=utf-8` or the static type, with `cache-control: no-store` and `x-content-type-options: nosniff`.

## State
Four maps hold the game. Ids are 20-digit strings from `crypto.randomBytes`, checked against an issued-id set so a host code, invite, player token, and trail id cannot collide.

| Map | Key | Holds |
| --- | --- | --- |
| `trails` | trail id | Phrase, prize, parent email, quota, miss limit, pins, weekdays, daily queue, co-parents |
| `invites` | invite token | Trail id. The same invite joins many players. |
| `players` | player token | Nickname, claimed pin ids, collected letters, guesses, misses, pickup count, daily queue cursor, last bind, expiry, return code |
| `hosts` | host token | Trail id, role `owner` or `co-admin`, email |

Pins are created with the trail. Each pin has its own id, one letter, a latitude, a longitude, and a radius in meters. The phrase and the prize are stored only on the trail object. Create, session, progress, and co-parent responses are built without either field. The prize is a trimmed string of at most 120 characters. Whitespace alone is stored as `''`. A non-string prize is `400` and does not create a trail. The spoken "cashed prizes" in the brief is this note. The process does not move money.

The parent email is optional. It is stored lowercased on the trail and is not copied onto the create response. It exists so a return code has an address. The process does not send mail. The host reads the code.

## Who calls what
Adults use `x-host-token`. Players use `x-player-token`. The headers are not interchangeable. A missing or mismatched host code is `401` and does not reveal whether some other trail exists.

| Route | Who | Result |
| --- | --- | --- |
| `POST /api/admin/trails` | Anyone planting | `201 { trailId, inviteToken, hostToken }`. The phrase and the prize are not in the body. |
| `GET /api/admin/session` | Host code | `200 { trailId, role, email }` or `401`. |
| `GET /api/admin/progress?trailId=` | Host code for that trail | `200` players, co-parents, and counts. `401` without the code. |
| `POST /api/admin/co-admins` | Host code | `201 { coAdminId, coAdminToken }` for a new email. `400` for a bad email, `409` if that email is already on the trail, `422` after 20 co-parents. |
| `POST /api/admin/pins` | Host code for that trail | `201 { pinId }` for one new pin. The letter, the phrase, and the prize are not in the body. `400` for a bad pin, `401` for a missing code or a code from another trail, `422` after 100 pins. The owner and a co-parent use the same rule. |
| `POST /api/admin/recovery` | Host code for that trail | `200 { code }` when that nickname has asked for a return code. `404` when nobody is waiting. `401` for a host code from another trail. The code is six digits. The phrase, the prize, and the player token are not in the body. Progress never includes the code. |
| `POST /api/play/join` | Invite | `201 { playerToken }` for a new nickname. Within 48 hours of the last bind, the same nickname, compared without case or extra spaces, returns `200 { playerToken, returning: true, nickname }` and the original token. That bind refreshes the 30-day session. After 48 hours, join with no code returns `409 { recovery: true, hint }` and mints a new six-digit code. `hint` masks the parent email. The code is not in that body. The right code returns the same `200`. A wrong code is `422`. A trail with no parent email is `422` after 48 hours and does not mint a code. A bind older than 30 days forgets that player, so the same nickname is `201` again and the old token is `401`. The phrase is not in any of these bodies. |
| `GET /api/play/board` | Player | Locked until pickups reach `letterQuota`. Slots and the phrase text stay off the JSON until then. `prize` is added only when `solved` is true and the host planted a non-empty prize. An open board that is not solved, and a board that is out of misses, omit it. |
| `POST /api/play/claim` | Player | `200 { claimed: true, letter }` when `nearestPinWithinRadius` finds an unclaimed pin at `<= radiusM`. Otherwise `422 { claimed: false }`. The nearest open pin wins. |
| `POST /api/play/daily` | Player | `200 { letter }` for the next queued letter when `weekday` is allowed and this player has not taken that weekday. Otherwise `422`. This is the catch-up route. |
| `POST /api/play/open` | Player | `200 { opened: true, daily, board }`. Same queue as daily. An allowed weekday that has not been taken grants `{ granted: true, letter }` and counts as one pickup. A closed day, a repeat day, an empty queue, or a non-integer weekday stays `200` with `{ granted: false, reason }` and changes nothing. Opening never claims a pin. The board is the same snapshot as `GET /api/play/board`, so the phrase stays off it until the quota is met. Missing player token is `401`. |
| `POST /api/play/guess` | Player | Only after unlock. A letter in the phrase fills it. Any other new letter increments `misses`. `solved` is true when every letter of the phrase is collected or guessed. The guess body does not include the prize. The next board snapshot does, once `solved` is true. |

Distance uses a mean Earth radius of `6371000` meters, from `shared/haversine.mjs`. `nearestPinWithinRadius` in that same module is the only nearest-open-pin choice. The claim route and the walk watcher both call it: among the unclaimed pins, the first one whose distance is `<= radiusM` wins, and a tie keeps the earlier pin. A non-finite coordinate or radius cannot win. The field kit still imports `haversineMeters` for the meters-away line. Weekdays are `0` (Sunday) through `6` (Saturday), supplied by the client so the smoke test can choose Tuesday without waiting for the calendar. The field kit sends the phone's local weekday when the page opens, and sends the chosen trail day only from the catch-up control. Each player has their own daily cursor. `grantDaily` is the only writer of that cursor, so opening the trail and the catch-up route cannot both pay the same weekday. Claiming a pin and taking a daily letter each add one pickup, even when the letter repeats. Opening does not look at coordinates and does not mark a pin claimed.

Progress rows reuse that same status function: Locked, Open, Solved, Out of misses. Counts are players, pickups, solves, and misses. Co-parent emails are stored lowercased. Their token is returned once, at creation, and is not repeated on the progress list.

## Web
`web/app.js` is a module with no build step. It posts JSON to the routes above and renders with `textContent`. The host code and the player token live in `sessionStorage`. The theme choice lives in `localStorage`. Signing out drops the host keys in the browser and leaves the server session in place, so the same code signs in again. The field kit links a pin to OpenStreetMap. It does not embed a tile client.

The player section is `#player`. The host section is `#host`. The plant form sends `prize` and an optional `keeperEmail`, then clears both inputs. The field kit writes a solved prize into `#celebration-copy` from the board snapshot. It does not keep the prize in `sessionStorage`. Invite links use the `#player` fragment. Joining a nickname that is already on the invite, within 48 hours of the last bind, stores that same player token and the field kit says the letters are still in the pocket. After 48 hours the join form shows `#return-code` and does not store a token until the code matches. The host reads that code from `#recovery-form`. It is not written into `sessionStorage`. `#place-pin-form` posts one later pin to `POST /api/admin/pins` and clears the inputs. The note says the pin was added. It does not print the letter. The nickname match is the account. There is no password and no email for a player. The process keeps that player until it exits or the 30-day bind ends.

The bind clock is `Date.now()`. `scripts/smoke.mjs` starts the process with `GEOPUZZLE_CLOCK=smoke` and sends `x-play-now` as milliseconds. Any other launch ignores that header, so a player cannot move their own window.

After a join, and again when the page becomes visible, the field kit calls `POST /api/play/open` with `new Date().getDay()`. A granted letter is written into `#letter-found` and left on the page. A refusal is quiet, because a closed day is a normal open. The catch-up form still calls `POST /api/play/daily` for a weekday the player picks.

`Watch this walk` starts `navigator.geolocation.watchPosition`. Each fix is measured with `nearestPinWithinRadius` against the last board. Only an unclaimed pin whose distance is `<= radiusM` is posted to `POST /api/play/claim`. The server still decides. A fix outside every pin does not call the claim route. The nearest pin wins, and a second pin that also contains the same fix is claimed on the following pass. Stopping the watch, or losing the player token, calls `clearWatch`. There is no background registration. Closing the page stops the watch.

## What this process does not do
It does not send email, charge a card, register a geofence with a phone operating system, or open a Google account. The return code is read by the host on this page. The parent email is only a label for that code. A letter is pocketed from a pin only while this page is open and watching, or when the player types a coordinate. Android and iOS clients are out of scope. A restart forgets every trail. The bind address is loopback, so a laptop demo is not a public host.
