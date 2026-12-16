# GeoPuzzle2

I want to create a new mobile application that combines traveling or maps with geocaching, using geofences and daily unlocks where by opening the app any given day you can also earn cashed uh prizes.

## Users
- Adults who host a private trail and sign in on the web.
- Players, usually kids, who join with a reusable invite link and have no password account.

## In scope
- One secret phrase per trail. Map pins may repeat a letter.
- Players collect letters by entering a pin radius and by opening the trail on an allowed weekday.
- The phrase stays hidden until the letter quota is met. Then it becomes hangman with a miss limit.
- A web admin for the host and a web field kit for the player.
- A Node HTTP API that owns the rules. Docker for local run.

## Out of scope
- Android and iOS clients in this delivery. The web field kit is the player app.
- Firebase, Google sign-in, and a hosted production project. Local auth headers are enough for the smoke test.
- Payments, public geocaching, and child password accounts.

## Acceptance
- GET /api/health returns ok and the project name.
- GET / is HTML and contains the project name.
- POST /api/admin/trails creates a trail and an invite. The response does not contain the phrase.
- POST /api/play/join accepts the invite and returns a player token.
- GET /api/play/board hides the phrase and stays locked before the quota.
- POST /api/play/claim rejects a far coordinate and accepts a coordinate on a pin.
- POST /api/play/daily grants one queued letter on an allowed weekday and rejects other weekdays.
- After the quota, the board unlocks. Guesses can solve the phrase. A wrong guess increments misses.

Transcription: vowen-bridge. Profile: field-trail-game.

# Design — GeoPuzzle2

A trail notebook and a brass compass. Warm paper, dark ink, moss, and a stamp-red accent. Talk like a parent hiding a note in the yard.

## Principles
- The word is a secret until it is earned.
- Kids are nicknames, not accounts.
- Large targets. Status is a word, not color alone.
- Reduced motion keeps the result on screen.

Body text meets WCAG AA on the paper theme and on a night theme. One stylesheet owns the tokens.

# Echo — GeoPuzzle2

Stack: node-http.

## Services
- **api.** Node HTTP server. Owns rules and persists state in memory for this delivery.
- **web.** Static pages served by the same process from web/.

## Tasks
- **Initialize the git repository.** Authority docs, Docker, CI, and the smoke contract are already on the first commit.
- **Implement the HTTP API.** Satisfy every request in scripts/smoke.mjs. Read BRIEF.md for the rules the smoke does not spell out.
- **Implement the web app.** Home page includes the project name. Hosts get an admin. Players get a field kit when the profile is a trail game.
- **Pass smoke and commit.** node scripts/smoke.mjs exits 0. Commit the result.

Approve this plan before any git repository or service is created.
