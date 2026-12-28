# Operations

Local process: `node server/src/server.mjs` on `PORT` (default 4173), bound to 127.0.0.1.

Docker: `docker compose up --build` publishes that port.

CI is `.github/workflows/ci.yml`. The `smoke` job checks out the repo, installs Node 22, and runs `node scripts/smoke.mjs` on `ubuntu-latest` with a 3 minute limit. A push and the matching pull request share one concurrency group, and a newer run cancels the older one.

A red `smoke` check whose annotation says the job was not started because payments failed or the spending limit must be increased never ran the script. That refusal is on the BrainiacJack billing account. Fix the payment method or the Actions budget, then re-run the job. The script itself exits 0 when every assertion passes, and it kills the server with SIGTERM so the job does not wait on an open port.

Host routes require the `x-host-token` header issued by `POST /api/admin/trails` or `POST /api/admin/co-admins`. Player routes require `x-player-token`. `POST /api/play/open` is a player route: it grants today's queued letter when the weekday is allowed, and it does not claim a map pin. Trails are stored in memory and are gone when the process stops.
