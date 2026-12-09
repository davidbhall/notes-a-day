# Notes a Day - piano note reading (PWA)

A small offline-capable web app for learning to read piano notes: **5 new notes every day**, flash cards, spaced review and a day streak.
It is a separate app (own name, storage key, manifest id and cache name). It contains no personal information and no accounts; progress is stored only on the device in localStorage under `notesaday.v1`.

## Run
- Online/installable: serve this folder over HTTPS (or http://localhost) and open `index.html`. In Chrome on Android: menu (three dots) > **Add to Home screen** / **Install app**.
- Single file: `single/Notes-a-Day-single-file.html` has everything inlined and runs by opening it, but it **cannot be installed and does not work offline** when opened from Google Drive or `file://` (service workers need http(s)).

## Files
index.html, style.css, app.js, sw.js (service worker, cache `notesaday-cache-v1`), manifest.webmanifest (id `notesaday-piano-note-reading`), icons/, fonts/ (Noto Music subset, SIL OFL 1.1 license in fonts/OFL.txt), build-single.mjs (makes the single file and zip), tests/.

## The 5-new-notes-per-day plan
Notes are introduced in a fixed order, 5 per day, starting at middle C and moving outward, treble clef first, then bass clef. The 30 notes take 6 days.

| Day | Clef | New notes |
|---|---|---|
| 1 | Treble | C4 (middle C), D4, E4, F4, G4 |
| 2 | Treble | A4, B4, C5, D5, E5 |
| 3 | Treble | F5, G5, A5, B5, C6 |
| 4 | Bass | C4 (middle C, bass clef), B3, A3, G3, F3 |
| 5 | Bass | E3, D3, C3, B2, A2 |
| 6 | Bass | G2, F2, E2, D2, C2 |

Treble reads upward from middle C through two octaves; bass reads downward from middle C. After day 6 every note is learned and the app moves to review only. (A note counts as a separate card per clef: C4 on treble and C4 on bass are different cards.)

## How a day works
- The plan for a day is made the first time the app is opened that (local) day and then stays fixed. **The day changes at local midnight.**
- *New notes*: the next 5 notes in the order that are not learned yet (so a skipped or unfinished day does not skip notes). Each new note is shown first with its name and sound ("Got it"), then quizzed. A new note counts as learned once answered correctly (after a miss it comes back a few cards later until it is right).
- *Reviews*: learned notes that are due (Leitner boxes with 0/1/2/4/7/14 day gaps; a miss sends a note back to box 0), at most 12 per day.
- Flash card: a note on a staff, 4 letter answers. Correct plays the note and moves on; wrong shows the right answer, plays a low "bonk" and then the right note, and the note is re-queued a few cards later.
- Streak: a day counts when all its new notes are learned and all its reviews are answered correctly. The streak is the run of counted days ending today (or yesterday if today is not finished yet).
- "Practice more" gives 10 extra cards from learned notes; it never affects the streak.

## Tests
`tests/run-tests.mjs` drives headless Chrome (playwright-core) at 412x915.
