# Cogfall (working title)

Browser game for up to 8 friends: fight bot waves in your own arena, bolt new parts onto a magic-tech robot, then turn it on each other. Works on phones (landscape) and PC.

**Status:** online matches work from lobby to rematch. One arena map plus the hub, 12 weapons, 19 abilities, 30 pieces of gear, 10 kinds of enemy, 8 wave themes and two bosses.

## Rules

- **2-4 players:** waves, then a free-for-all. First to 5 wins (the host can change it).
- **5-8 players:** 3 lives each. After every wave two players duel while the rest watch and bet scrap. Losing a duel or dying in a wave costs a life. One extra life can be bought. Last one standing wins.
- **Between fights** everyone meets in the hub: pick a part, then walk to the stalls. The yellow one sells extra parts (each dearer than the last), the green one upgrades what you wear and sells a life, the purple one takes bets. When everyone stands on the gate, the next round starts early.
- **Abilities:** two at most, and Dash is one of them.
- **Parts roll their strength**, from Standard to Masterwork. Upgrades from the green stall always add the average amount.
- **Picking a part:** six choices, or skip for a little scrap. Letting the minute run out never throws away a part you chose.
- **No top level:** weapons and abilities keep levelling, and the price climbs by half each time. Percentage gear gives less with every copy and has a hard limit (Barbed Hull 30%, Siphon 9%). Robots gain 4% of their base health each wave.
- **Combos:** Split Barrel adds rockets, blades and bombs; Ricochet suits saws and discs; Arc Rounds makes the Arc Coil jump further. Cards say what they combine with.
- **The betting stall** shows both fighters' full builds. Tap or hover a part to read it.
- **Themed waves:** swarms, a few giants, snipers, shields and more. The hub names the next one so you can build for it.
- **Boss:** one of two leads every 10th wave and gets furious at half health. If it outlasts the timer you lose a life (in free-for-all matches you only miss the bounty).
- **Alone, or offline:** "Practice against AI" runs a whole room inside the browser tab.

## Running it

```bash
npm ci
npm run dev                             # server on 3001 plus the page; open the printed address
npm run typecheck && npm test           # rules, simulation and networking
npm run test:ws                         # scripted players against the real server, about 75 s
npm run sim:balance                     # win rate of every part, and how hard each wave theme is per weapon
npm run build && npm run build:server && npm start   # production, port 3001 or $PORT
```

## Layout

- `src/shared/sim/`: the headless game. `arena.ts` is one fight, `match.ts` is the rules, `pilot.ts` is the movement and trigger code that both server and client run.
- `src/shared/net/`: `schema.ts` describes every binary field once and both ends use it; `protocol.ts` lists the messages.
- `src/server/`: `room.ts` is a lobby and its matches, `replicator.ts` decides what each player is sent.
- `src/client/`: `net/fight.ts` does prediction and smoothing, `view/` and `render/` draw, `ui/` holds the menus.

The server decides everything. Clients send only inputs, get only their own arena, and receive only what changed. Robot parts are small models built in code and attached to sockets, so every upgrade shows on the robot.

## Deploying

`deploy/install.sh` sets the game up on the VPS next to Pastel Survivors (service `cogfall-game`, port 3001, its own subdomain). `deploy/deploy-cogfall.yml` is the workflow that runs it; it belongs in the Pastel repo, where the VPS secrets already are.
