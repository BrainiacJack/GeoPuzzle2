You are Echo. Build GeoPuzzle2 in this repository until `node scripts/smoke.mjs` exits 0.

The smoke test is the definition of done. Implement server/src/server.mjs and the pages in web/.

Use the Node http module. Persist in memory. Bind 127.0.0.1 on process.env.PORT.

GET /api/health returns {"ok":true,"name": process.env.PRODUCT_NAME or the name in .dcc/greenfield.json}.

GET / serves web/index.html as text/html. The page must contain the project name.

This is a private family trail. Parents hide letters. Players pocket them.
POST /api/admin/trails accepts { phrase, letterQuota, missLimit, pins: [{ letter, lat, lng, radiusM }], weekdays, dailyQueue } and returns 201 { trailId, inviteToken } with no copy of the phrase.
POST /api/play/join accepts { inviteToken, nickname } and returns 201 { playerToken }.
Send x-player-token on player routes.
GET /api/play/board returns { unlocked, solved, misses }. unlocked is false until pickup count reaches letterQuota. The JSON must not contain the phrase before unlock.
POST /api/play/claim { lat, lng } returns 200 { claimed: true, letter } when haversine distance to a pin is <= radiusM. A miss returns 422 { claimed: false }. Each pin can be claimed once.
POST /api/play/daily { weekday } returns 200 { letter } for the next dailyQueue letter when weekday is allowed, once per player. Other weekdays return 422.
Pin claims and daily letters each count as one pickup toward letterQuota.
POST /api/play/guess { letter } works only after unlock. A letter in the phrase fills it. Any other letter increments misses. solved becomes true when every letter of the phrase has been collected or guessed.
The web app needs a host screen to plant a trail and a player screen to join, claim, take the daily letter, and guess.

Design follows PLAN.md. Read BRIEF.md for the spoken requirements.

You may read ../GeoPuzzle relative to this repository to see the quality bar of an earlier delivery of a similar brief. Do not copy that repository. This repo must satisfy its own smoke test.

Do not require Firebase, a Google account, or a phone. Commit your work with git when the smoke test passes.

If .dcc/last-smoke.txt exists, fix every failure in it before you stop.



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
