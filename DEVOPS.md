# Operations

Local process: `node server/src/server.mjs` on `PORT` (default 4173), bound to 127.0.0.1.

Docker: `docker compose up --build` publishes that port.

CI is `.github/workflows/ci.yml`. The `smoke` job checks out the repo, installs Node 22, and runs `node scripts/smoke.mjs` on `ubuntu-latest` with a 3 minute limit. It only requests `contents: read`. A push and the matching pull request each have their own concurrency group (`github.ref` differs), and a newer run cancels the older one in that group. Both events still run, so a branch push shows two `smoke` checks.

BrainiacJack is on GitHub Free. Private repositories share $12 of Actions compute, about 2,000 Linux minutes. December 2026 usage is past that (2,032 Linux minutes as of this change), and the organization Actions budget is $0 with stop-usage on. GitHub then refuses the job before any step and annotates `.github` with "recent account payments have failed or your spending limit needs to be increased." No step runs, and the script is not what failed. There is no failed charge to pay. The included private minutes reset at the next billing cycle. Raising the Actions budget above $0 would also let private jobs start, and that spend is intentional billing, not a code change.

Standard GitHub-hosted runners in a public repository do not draw on that private pool. This repository is public so the smoke job can start. The script exits 0 when every assertion passes, and it kills the server with SIGTERM so the job does not wait on an open port. Making the repository private again before the quota resets brings the same refusal back.

Host routes require the `x-host-token` header issued by `POST /api/admin/trails` or `POST /api/admin/co-admins`. Player routes require `x-player-token`. `POST /api/play/open` is a player route: it grants today's queued letter when the weekday is allowed, and it does not claim a map pin. Trails are stored in memory and are gone when the process stops.
