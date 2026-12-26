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
