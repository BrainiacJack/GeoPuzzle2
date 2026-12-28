# Operations

Local process: `node server/src/server.mjs` on `PORT` (default 4173), bound to 127.0.0.1.

Docker: `docker compose up --build` publishes that port.

CI runs `node scripts/smoke.mjs`.

Host routes require the `x-host-token` header issued by `POST /api/admin/trails` or `POST /api/admin/co-admins`. Player routes require `x-player-token`. `POST /api/play/open` is a player route: it grants today's queued letter when the weekday is allowed, and it does not claim a map pin. Trails are stored in memory and are gone when the process stops.
