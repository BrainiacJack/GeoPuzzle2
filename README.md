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

Planting a trail returns an invite for players and a host code for the adult. Send the host code as `x-host-token` on `GET /api/admin/session`, `GET /api/admin/progress?trailId=`, and `POST /api/admin/co-admins`. The progress JSON does not include the secret phrase. A co-parent gets a separate host code and sees the same roster.

## Players

Opening the field kit calls `POST /api/play/open` with the phone's weekday and `x-player-token`. An allowed weekday grants the next queued letter once. A closed weekday returns 200 and grants nothing. The same queue serves `POST /api/play/daily`, so a weekday cannot be collected twice. Walking into a pin still uses `POST /api/play/claim`. Neither response includes the phrase before the letter quota is met.

`POST /api/play/join` with an invite and a nickname that is already on that trail returns `200 { playerToken, returning: true, nickname }` and the original token. `nickname` is the spelling from the first join. Letters already pocketed stay pocketed. A new nickname still returns `201`.

## Prize

`POST /api/admin/trails` accepts an optional `prize` string of at most 120 characters. The create response, the host session, the roster, pin claims, daily letters, and a locked or merely open board omit it. After the phrase is solved, `GET /api/play/board` includes `prize`. A blank prize is stored as empty and stays off the board. This is the note the host hid, not a payment.
