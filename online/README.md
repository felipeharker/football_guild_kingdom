# Football Guild Kingdom Online

A browser version of the tabletop game for 2 to 6 Managers, with bots to fill empty seats. One small Node server runs the rules and serves the web client. Players join a private room with a four-letter code.

## Run it locally

```
cd online
npm install
npm run build
npm start          # then open http://localhost:3000
```

For development, run `npm run dev:server` and `npm run dev:client` in two terminals and open the address Vite prints.

`npm test` plays a few hundred full seasons between bots and checks the rules hold. `npx tsx test/e2e.manual.mts` plays a season through a running server on port 3999, and `npx tsx test/persist.manual.mts` checks that a game survives a restart.

## How it is built

| Folder | What it is |
|---|---|
| `src/engine` | The rules. A deterministic state machine with no network or browser code. `cards.json` is generated from the tabletop PowerPoint files. |
| `src/server` | Rooms, seats, reconnection, bots and timers over WebSockets. It is the only place real games run, so dice, decks and hidden hands never reach a browser. |
| `client` | React client. It only ever receives the view its Manager is allowed to see. |
| `tools/extract_cards.py` | Regenerates `cards.json` and the tile images from `../tabletop_1e`. Run it after editing the cards. |

## Rulings made for the online version

The 1.8E rulebook leaves these open, so the engine picks one reading. Each is a small change if the tabletop ruling differs.

- **Board.** The 16 tiles are drawn from the 21 printed (6 Village, 6 Market, 6 Metropolis, 3 Water) and laid as four offset rows of hexes. Every land tile gets a number token from two sets of 2 to 12 without 7.
- **Turn order** is random, standing in for the opening dice roll.
- **Number rolls.** A Scouting Network, Academy or Stadium draws the resource of the tile it stands on.
- **Matchday deck.** All 140 printed cards (tiers I to V, Home and Away) are shuffled into one deck. Home and Away play the same.
- **Dice.** Only a Player's Star dice explode, count 1s and are checked for injury. Matchup dice such as "+1D6 Grudge Match" are rolled afterwards and added; "-1D6" rolls a die and subtracts it. Re-rolled dice do not explode, and a re-rolled 1 raises the Difficulty.
- **Re-rolls** (Defender, Captain, Training Ground, O.A.R.) replace the chosen Player's lowest die. O.A.R. played against a Manager re-rolls a Player's two highest dice.
- **Goalkeepers** turn 1s into 2s automatically. Sports Medicine Centre is applied automatically where it prevents an injury.
- **Auctions** are one round of sealed bids among Managers with room in their squad.
- **Reaction windows.** When another Manager may play a Prestige Card, the game waits for them to play or pass. The host can turn on a 30-second timer for live games. Only Managers holding a playable card are asked.
- **Trades** are immediate swaps of resources and Players, offered by the Manager whose turn it is. Loans and trading cards or Academies are not in yet.
- **Kingdom Cup.** Bonuses are applied automatically and Prestige Cards are not played during Cup matches. With five or six Managers the lowest league finishers play the Opening Round. With two or three Managers the bracket shrinks to fit.
- **Fans' Choice and Market Growth** are only awarded when one Manager is clearly ahead.
- **Not in yet:** Mercenary Contract and Facility Insurance are left out of the Investment deck.

## Saved games and playing over several days

- Every change is saved within two seconds and again on shutdown, so games survive restarts and deploys. Rooms are kept for 60 days after the last move (14 days once the season is over).
- Set `DATABASE_URL` to a Postgres connection string to save games in a database (a free Neon database is enough). Without it, games are saved as files in `DATA_DIR`, which only lasts as long as that disk does.
- A human seat is only ever played by its human. Bots play bot seats and nothing else. The optional 30-second reaction timer, off by default, is the only thing that can pass on a human's behalf.
- Each Manager has a personal link (the "My link" button) that carries their seat to another browser or device.

## Hosting

`render.yaml` at the top of the repo describes a Render web service. On the free plan the server sleeps after a quiet spell and takes up to a minute to wake. With `DATABASE_URL` set, sleeping and redeploys do not lose games.
