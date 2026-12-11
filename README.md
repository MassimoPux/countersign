# Countersign

A secret agent party game for 4–15 players on their phones. Every agent is secretly paired with a partner who shares their codeword. Find your partner through vague signals, then lock onto each other. The first pair to make contact wins the round. With an odd number of players, one agent is the Rogue, who wins by tricking someone into making contact with them.

## Current version (0.1)

- Lobby with a 4-digit code, up to 15 players, host can remove players
- Host settings: number of rounds, a set mode or a random mode from a pool each round, word categories, points, and whether everyone can see who has locked onto whom (on by default)
- Random pairing each round, plus the Rogue Agent for odd player counts
- **Codespeak** mode: send a nonsense word from a dealt hand, the other agent answers yes or no. Words that look or sound too close to a codeword in play are never dealt.
- Rogue sees a hint about each agent's codeword in that agent's channel
- Lock-ins: both agents must lock onto each other. Right partner wins the round, Rogue wins if someone makes contact with them, wrong partners are both burned.
- Round reveal, scoreboard and final results
- Spectrum, Frequency and Insignia appear in the lobby as "soon"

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
- `words.csv`: codewords with their categories and Rogue hints. Edit this to change the word list.
