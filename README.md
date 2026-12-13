# Countersign

A secret agent party game for 4–15 players on their phones. Every agent is secretly paired with a partner who shares their codeword. Find your partner through vague signals, then lock onto each other. The first pair to make contact wins the round. With an odd number of players, one agent is the Rogue, who wins by tricking someone into making contact with them.

## Current version (0.1)

- Lobby with a 4-digit code, up to 15 players, host can remove players
- Host settings: number of rounds, a set mode or a random mode from a pool each round, word categories, points, and whether everyone can see who has locked onto whom (on by default)
- Random pairing each round, plus the Rogue Agent for odd player counts
- **Codespeak** mode: send a nonsense word from a dealt hand; the other agent rates how well it fits their codeword: Absurd!, Doubtful., Hmph., True. or Indubitably! Words that look or sound too close to a codeword in play are never dealt.
- Rogue sees a hint about each agent's codeword in that agent's channel
- Lock-ins: both agents must lock onto each other. Right partner wins the round, Rogue wins if someone makes contact with them, wrong partners are both burned.
- When agents make contact, everyone watches their conversation replay message by message. Afterwards, each player can privately pick any agent and replay their other conversations from the round, including wrong contacts that got them burned.
- Round reveal, scoreboard and final results
- **Spectrum** mode: you're dealt a random pair of opposites (like Hot ⟷ Cold) and place a marker on a 7-notch scale; the other agent rates how well it fits their codeword. "New spectrum" deals another pair.
- **Insignia** mode: you're dealt 6 shapes (3 regular, 3 abstract), pick one and colour it with a colour wheel and a dark-to-light slider; the other agent rates how well it fits their codeword. "New shapes" deals another 6.
- **Frequency** mode: you're dealt 6 sounds (each from a different group: voices, crowds, body noises, animals, cartoon, music, booms, everyday), tap them to hear them, and line up 3 to play one after another. The other agent hears your three sounds and rates how well they fit their codeword. "New sounds" deals another 6. A new incoming frequency plays by itself once; ▶ plays it again. Frequencies also play during the contact replay.

## Debug mode (testing with bots)

In the lobby, the host can turn on **Debug mode** under Testing. That lets the host:

- add bots (up to 15 players in total) and start with as few as 2 players
- switch between "You" and any bot in the "Playing as" bar during a round, and send, answer and lock on as that bot. A red badge shows how many signals each one has waiting, and ★ marks the Rogue.
- open "Debug · Show pairs" to see every pair's codeword and who the Rogue is

Other players see a DEBUG tag so they know it's a test game. Turning debug mode off removes all the bots.

## Home-screen app

Add the site to your home screen (Safari: Share → Add to Home Screen; Chrome: menu → Install app or Add to Home screen). It opens full screen with its own icon, like a normal app.

The app keeps a copy of itself on the phone. When the Render server is asleep, it opens straight away and shows an "Establishing contact" screen until the server wakes up, then carries on by itself. With no internet, it shows a "No signal" screen and reconnects when you're back online. The very first visit on a phone still has to wait for the server, because nothing has been saved yet.

Icons live in `public/icons`. To change the icon, edit `public/icons/icon.svg` and export new PNGs at the same sizes. After changing the app's files, bump `VERSION` in `public/sw.js` so phones pick up the new copy.

## Run it locally

No packages to install. Needs Node 18 or newer.

```
node server.js
```

Then open http://localhost:3000 in a few browser tabs (use a private window for each extra player).

## Deploy to Render

1. Push this folder to a GitHub repo.
2. On Render, create a **Web Service** from the repo.
3. Build command: `npm install` (nothing to install, but Render expects one). Start command: `node server.js`.
4. Share the URL. Players can also join with `?code=1234` at the end of the link.

Games live in the server's memory, so a restart or redeploy ends any games in progress. On Render's free plan the server sleeps when idle, so the first visit can take up to a minute.

## Files

- `server.js`: game logic, lobby and live updates
- `public/index.html`: the phone screens
- `public/sw.js`: saves the app on the phone and handles the wake-up screen
- `public/manifest.webmanifest`: app name, colours and icons for the home screen
- `spectrums.txt`: Spectrum mode's pairs of opposites, one per line as `Left | Right`. Edit this to add more.
- `public/sounds.json` and `public/sounds/`: Frequency's 82 sounds (id, label, group, length in seconds) and the MP3s. All CC0; where each one came from is in `SOUNDS.md`.
- `public/soundbank.html`: open `/soundbank.html` on the game's site to hear every Frequency sound, mark sounds to cut, and name new clips waiting in `public/inbox/` (listed in `public/inbox.json`). It builds a list of changes to copy and send back.
- `public/shapes.json`: Insignia's shapes (id, name, regular or abstract, and the SVG drawing on a 100×100 grid using `currentColor`).
- `words.csv`: codewords with their categories and Rogue hints. Each word has several hints separated by `;`, and one is picked at random each round. Try to reuse hints across words, so that no hint points to just one codeword.
