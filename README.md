# GeoPuzzle2

I want to create a new mobile application that combines traveling or maps with geocaching, using geofences and daily unlocks where by opening the app any given day you can also earn cashed uh prizes.

## Run

```bash
node server/src/server.mjs
```

## Prove it

```bash
node scripts/smoke.mjs
```

## Hosts

Planting a trail returns an invite for players and a host code for the adult. Send the host code as `x-host-token` on `GET /api/admin/session`, `GET /api/admin/progress?trailId=`, `POST /api/admin/co-admins`, and `POST /api/admin/pins`. The progress JSON does not include the secret phrase. A co-parent gets a separate host code and sees the same roster.

`POST /api/admin/pins` accepts `{ trailId, letter, lat, lng, radiusM, place }` and returns `201 { pinId }`. `place` is optional, at most 40 characters. The letter, the place, the phrase, and the prize are not in that body. The next player board lists the pin as unclaimed and includes `place` when it is not blank. The letter stays off that row until the pin is claimed. Standing on it claims that letter and returns `place` with the letter when the pin has a name. A blank place is omitted. A place that repeats the phrase or the prize is `400`. A host code for a different trail is `401`. A trail stops at 100 pins. Planting a trail accepts the same `place` on each pin and still does not return the place.

`POST /api/admin/pins/radius` accepts `{ trailId, pinId, radiusM }` and returns `200 { pinId, radiusM }`. The letter, the place, the phrase, and the prize are not in that body. `radiusM` is a finite number from 0 to 100000. A missing circle is `404`. A host code for a different trail is `401`. The owner and a co-parent use the same rule. Progress lists each pin as `{ id, lat, lng, radiusM }` and includes `place` when it is not blank, still without the letter. The player board then shows the new radius, and a claim uses it.

`POST /api/admin/pins/move` accepts `{ trailId, pinId, lat, lng }` and returns `200 { pinId, lat, lng }`. The letter, the place, the phrase, and the prize are not in that body. Latitude is a finite number from -90 to 90. Longitude is a finite number from -180 to 180. A missing circle is `404`. A host code for a different trail is `401`. The owner and a co-parent use the same rule. The pin id does not change, so a letter already pocketed stays pocketed. The player board then shows the new coordinate, and a claim uses it.

## Players

Opening the field kit calls `POST /api/play/open` with the phone's weekday and `x-player-token`. An allowed weekday grants the next queued letter once. A closed weekday returns 200 and grants nothing. The same queue serves `POST /api/play/daily`, so a weekday cannot be collected twice. Walking into a pin still uses `POST /api/play/claim`. Neither response includes the phrase before the letter quota is met.

`POST /api/play/join` with an invite and a nickname that is already on that trail returns `200 { playerToken, returning: true, nickname }` and the original token when the last bind was within 48 hours. `nickname` is the spelling from the first join. Letters already pocketed stay pocketed. A new nickname still returns `201`.

After 48 hours the same join returns `409 { recovery: true, hint }` and no token. `hint` is the parent email with the name masked. The player then sends `{ inviteToken, nickname, code }`. The code is six digits. A wrong code is `422` and does not reveal the right one. Asking again replaces the code. `POST /api/admin/recovery` with the host code and `{ trailId, nickname }` returns `{ code }` while one is waiting. The roster does not include it. This page does not send mail.

A bind lasts 30 days from the last successful join. After that, the old token stops working and the same nickname starts over.

## Prize

`POST /api/admin/trails` accepts an optional `prize` string of at most 120 characters. The create response, the host session, the roster, pin claims, daily letters, and a locked or merely open board omit it. After the phrase is solved, `GET /api/play/board` includes `prize`. A blank prize is stored as empty and stays off the board. This is the note the host hid, not a payment.
