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
- The host may plant a prize with the trail. It stays out of every response until the player solves the phrase. Then the board includes it. A blank prize is omitted. The roster never includes it.
- The same invite and nickname come back with no code within 48 hours of the last bind. After that, join returns no token until the player sends the return code for the parent email on the trail. The code stays off the player response and the roster. The host reads it. A bind older than 30 days does not return that player.
- The host may add a pin to a planted trail. The response is the pin id only. It does not contain the phrase or the prize. The pin shows on the player board as unclaimed, and a coordinate on it claims its letter. A host code for another trail cannot add it.
- The host may name a pin with a place. The place shows on the player board while that pin's letter stays hidden. Claiming the pin returns the letter and the place. A blank place is omitted. Planting a trail and adding a pin do not return the place, the phrase, or the prize. A place that repeats the phrase or the prize is refused. A host code for another trail cannot add the pin.
- The host may set a pin's radius after the trail is planted. The response is the pin id and the radius only. It does not contain the letter, the place, the phrase, or the prize. The player board shows the new radius. A coordinate outside the old radius and inside the new one claims the letter. A smaller radius leaves that coordinate out of reach. A host code for another trail cannot change it.
- The host may move a pin after the trail is planted. The response is the pin id and the new latitude and longitude only. It does not contain the letter, the place, the phrase, or the prize. The player board shows the new coordinate. A coordinate on the old spot that sits outside the radius does not claim. A coordinate on the new spot claims the letter. A letter already pocketed stays pocketed. A host code for another trail cannot move it.

Transcription: vowen-bridge. Profile: field-trail-game.
