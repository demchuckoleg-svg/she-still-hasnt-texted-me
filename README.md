# Cogfall (working title)

Browser game for up to 8 friends: fight bot waves in your own arena, bolt new parts onto a magic-tech robot, then turn it on each other. Works on phones (landscape) and PC.

**Status:** online matches work from lobby to rematch. Not deployed yet. No sound, one map, three weapons, four modules.

## Rules

- **2-4 players:** waves, then a free-for-all. First to 5 wins (the host can change it).
- **5-8 players:** 3 lives each. After every wave two players duel while the rest watch and bet scrap. Losing a duel or dying in a wave costs a life. One extra life can be bought. Last one standing wins.
- **Alone, or offline:** "Practice against AI" runs a whole room inside the browser tab.

## Running it

```bash
npm ci
npm run dev                             # server on 3001 plus the page; open the printed address
npm run typecheck && npm test           # rules, simulation and networking
npm run test:ws                         # scripted players against the real server, about 75 s
npm run build && npm run build:server && npm start   # production, port 3001 or $PORT
```

## Layout

- `src/shared/sim/`: the headless game. `arena.ts` is one fight, `match.ts` is the rules, `pilot.ts` is the movement and trigger code that both server and client run.
- `src/shared/net/`: `schema.ts` describes every binary field once and both ends use it; `protocol.ts` lists the messages.
- `src/server/`: `room.ts` is a lobby and its matches, `replicator.ts` decides what each player is sent.
- `src/client/`: `net/fight.ts` does prediction and smoothing, `view/` and `render/` draw, `ui/` holds the menus.

The server decides everything. Clients send only inputs, get only their own arena, and receive only what changed. Robot parts are small models built in code and attached to sockets, so every upgrade shows on the robot.
