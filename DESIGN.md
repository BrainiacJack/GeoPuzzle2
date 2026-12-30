# Design — GeoPuzzle2

A trail notebook and a brass compass. Warm paper, dark ink, moss, and a stamp-red accent. Talk like a parent hiding a note in the yard. The page is one notebook spread: the host plants the trail on the left, the player pockets letters on the right. On a phone the two sheets stack.

## Principles
- The word is a secret until it is earned. The host screen never prints the phrase after it is planted. Progress shows nicknames, counts, and pocketed letters, not the folded sentence.
- Kids are nicknames, not accounts. Adults sign in with a host code. A co-parent gets a different code. Neither code is a password account for a child.
- Large targets. Status is a word, not color alone: Locked, Open, Solved, Out of misses.
- Reduced motion keeps the result on screen. The celebration and the ink flash stay visible with animation turned off.

Body text meets WCAG AA on the paper theme and on a night theme. One stylesheet, `web/styles.css`, owns the tokens. Scripts do not set hex colors.

## Aesthetic
The sheet corners are uneven on purpose (`1.2rem 0.45rem 1rem 0.55rem` on cards, a smaller cousin on roster rows) so the page feels torn from a notebook rather than stamped out of a dashboard. Pins are separated with a dashed rule. The compass mark is a 3.25rem brass dial: north is ink, south is stamp red. Buttons are pills. The secret, once solved, is announced in stamp-red capitals and stays on the page.

Voice is short and domestic. "Plant the trail." "Pocket the letter." "No one has joined this trail yet." Errors say what to do next and live in the page, never in a browser alert.

## Color
Paper is the default. Night is set with `data-theme="night"` on the root, or by `prefers-color-scheme: dark` when the visitor has not chosen. The theme button reads "Theme: Paper" or "Theme: Night".

| Token | Paper | Night | Use |
| --- | --- | --- | --- |
| `--paper` | `#f3ecdf` | `#121812` | Page background, roster row fill |
| `--ink` | `#1c2416` | `#f6f1e7` | Body text, focus ring, compass north, secondary button border |
| `--muted` | `#3f4b37` | `#ddd6c8` | Disabled labels |
| `--moss` | `#1d5a3a` | `#c5e0d1` | Links |
| `--stamp` | `#8e2f2f` | `#f3c1bb` | Errors, celebration, compass south |
| `--card` | `#fffaf2` | `#1c261e` | Sheets, inputs, letter keys |
| `--line` | `#c9b89a` | `#8ea392` | Borders, dashed pin rules |
| `--fill` | `#1d5a3a` | `#2f6b4a` | Primary buttons |
| `--on-fill` | `#f8f4ec` | `#f8f4ec` | Primary button label |
| `--stamp-fill` | `#8e2f2f` | `#8e2f2f` | Ink-flash start |
| `--on-stamp` | `#fff8f4` | `#fff8f4` | Ink-flash label |
| `--focus` | `#1c2416` | `#f6f1e7` | 3px outline, 3px offset |
| `--shadow` | `rgb(28 36 22 / 0.08)` | `rgb(0 0 0 / 0.35)` | Sheet drop shadow |

Primary buttons put `#f8f4ec` on `#1d5a3a` (paper) or `#2f6b4a` (night). Body text is ink on paper or ink on card. The stamp error color is the same hue as the celebration, and the message is a word, so color is never the only signal. `prefers-contrast: more` thickens borders from 2px to 3px.

## Type and spacing
The face is `"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif`. Body is `1.125rem` with line-height `1.5`. Headings are 700 weight: h1 `2.1rem`, h2 `1.6rem`, h3 `1.3rem`, celebration `2.6rem` with `0.08em` tracking and uppercase. The notebook is `72rem` wide, padded `1.5rem 1rem 3rem`. Sheets are padded `1.25rem`. Forms stack with `0.9rem` gaps. The two sheets sit in a `1.25rem` grid and become columns at `900px`.

Targets are at least `3rem` tall for inputs and `3.15rem` for buttons. Below `640px` the page padding tightens to `0.75rem` and primary, secondary, and theme buttons go full width. Latitude and longitude pair at `640px`. A pin row becomes letter, latitude, longitude, radius, remove at `800px`. Letter keys use `minmax(2.8rem, 1fr)`.

## Motion
When the visitor allows motion, a primary button presses down `1px`, a fresh pocket or daily letter runs the `ink` flash for `700ms` (stamp fill back to the card), and the celebration, including the letter card, settles from `scale(0.98)` over `400ms`. `prefers-reduced-motion: reduce` sets those animations to none. The solved state, the pocketed letter, the status word, and the roster counts remain.

## Screens
**Host (`#host`).** Sign in with a host code, or plant a trail. The plant form takes the secret, then an optional prize (`#prize-note`, 120 characters, placeholder "Ice cream after dinner"). The label is "Prize they earn by solving". The intro says the prize stays folded until the word is solved. Planting clears both the secret and the prize from the inputs. The planted card shows the invite and the host code, not the prize. Planting returns an invite for the kids and a host code for the adult, then signs that browser in. The roster ("Who is on the trail") lists each nickname, the status word, letters pocketed against the quota, misses, and the letters in hand. Counts sit above the list: players, letters pocketed, solved, misses. An empty trail says "No one has joined this trail yet." The roster never prints the prize, including after someone solves. The co-parent form takes an email and reveals that person's host code on the page, with a copy button. Sign out clears the browser session only. The code still works on the next visit. The plant form also takes an optional parent email (`#keeper-email`, placeholder "parent@example.com"). Planting clears it with the secret and the prize. The roster form `#recovery-form` reads a return code for a nickname. The code uses the same `.token` line as a host code. The roster list never prints it. A nickname with no code waiting writes "No return code is waiting." into the alert. The roster form `#place-pin-form` adds a pin after the trail is planted: an optional place (`#extra-place`, 40 characters, placeholder "The oak"), one letter, a latitude, a longitude, and a radius in meters. The button says "Add a pin". On success the inputs clear, including the place, and the status line says "Pin added. It starts unclaimed." The letter and the place are not written back onto the page. A refusal stays in `#place-pin-error`, including "Name the place without the hidden words." The plant form uses the same place field above each pin row. `#pins` stacks those blocks with a `0.9rem` gap, the same gap as the form. At `800px` the row is still letter, latitude, longitude, radius, remove. The place stays full width above that row. The roster form `#radius-form` changes a circle that is already on the trail. The menu names the place when there is one, then the radius in meters, as in "The oak, 80 meters". A circle with no place reads "Circle 1, 80 meters". The menu does not name the letter. The number is "Radius in meters". The button says "Save the radius". On success the status line says "Saved. Players must stand within 80 meters. The letter stays folded." The number in that sentence is the radius that was saved. A refusal stays in `#radius-error`. A trail with no pins shows "No circles yet" and the button is disabled. The roster form `#move-form` puts that same circle on a different spot. The menu uses the same place-and-radius label and does not name the letter. Latitude and longitude sit in a pair, the same pair as a new pin. Choosing a circle fills those fields with the spot it has now, and typing in either field is left alone while progress refreshes. The button says "Save the spot". On success the status line says "Saved. The circle now stands at 41, -75. The letter stays folded." The two numbers are the latitude and longitude that were saved. A refusal stays in `#move-error`. A trail with no pins shows "No circles yet" and the button is disabled.

**Player (`#player`).** The field kit. Join with the invite and a nickname. The same invite and the same nickname, ignoring case and extra spaces, come back as that player when the last bind was within 48 hours. The greeting is then "Welcome back, {nickname}. Your letters are still in your pocket." After 48 hours the join stays on the form, `#return-code` is shown, the field kit hides, and the alert names the masked parent email. A new nickname still starts empty. A bind older than 30 days starts empty too. Opening the page on an allowed weekday pockets the next daily letter by itself and leaves a letter card on the page: a 4rem stamp-colored letter, the words "Letter pocketed", and a sentence that says the letter came from opening the trail. A closed day does not show an error. Walking is a separate control, "Watch this walk". While it is pressed, the label changes to "Stop watching" and the button uses the fill color. Entering a pin pockets that letter. When the pin has a place, the card says "You unlocked {place}. The letter is {letter}." A pin with no place still says "You walked into a pin." Typing a latitude and longitude and pressing "Pocket the letter" still works when the phone will not share a location, and a named pin uses that same "You unlocked" sentence. The pin list leads with the place when there is one, then "Not pocketed" or "Pocketed {letter}". The map link reads "Open the map for {place}". A pin with no place stays "Pin {n}" and "Open the map". The place is on the page before the letter is. The letter is not. The catch-up form, "Pick another trail day only when you are catching up", posts a chosen weekday. Guess only after the notebook is open. The celebration heading "Solved" is the larger ending: 2.6rem uppercase, and it takes focus when it first appears. If the host planted a prize, the sentence under that heading names it. Until the word is solved, the field kit does not show the prize. It is not a modal. The letter card does not take focus, so a pocket during a walk does not pull the keyboard away from the page.

## Components
- `.sheet` is the notebook card.
- `.status` is the pill that carries Locked, Open, Solved, or Out of misses.
- `.alert` is stamp-colored text in `role="alert"`. An empty alert is `display: none`.
- `.token` is the invite or host code: `1.35rem`, bold, allowed to break anywhere.
- `.roster` rows reuse paper, line, and the status pill. They introduce no new color.
- `.slots` are the hangman blanks. A gap has no baseline. A hidden letter is an empty slot with `role="img"` and `aria-label="blank"`, so the name is allowed on that element. The row is `role="group"` so the filled count is a valid accessible name.
- `.celebration` is a `4px` stamp border, centered. It is part of the page, not a dialog. When the board includes a prize, `#celebration-copy` reads "The prize is {prize}. It stays on this page." A solved board with no prize keeps "The word was earned. It stays on this page." The prize uses the body face and ink color. The heading "Solved" stays the stamp-red capitals. The prize is text, so color is not the only signal.
- `.letter-found` is that same card, used before the puzzle is solved. The letter itself is `4rem`, line-height 1, stamp on the card. The heading drops to `1.6rem` so "Solved" stays the louder moment. The card has `role="status"` and `aria-atomic="true"`. It stays put under reduced motion. The ink flash still runs only when motion is allowed.
- `#watch` spans the action row. `aria-pressed="true"` uses the primary fill and the words "Stop watching". Color is not the only signal.
- The skip link is off-screen until focus, then sits `0.75rem` from the corner on the fill color.

## Feedback
Every failure is written into the sheet: a bad host code, a trail that did not plant, an invite that did not work, a pin out of reach, a closed weekday, a guess the server refused, a co-parent email the server refused. Nothing calls `alert`, `confirm`, or `prompt`. Copy buttons say "copied" or tell the adult to select the code by hand when the clipboard is blocked.
