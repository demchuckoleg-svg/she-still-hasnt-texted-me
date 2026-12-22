# Cogfall (working title)

Browser game for up to 8 friends: fight bot waves in your own arena, build a magic-tech robot from upgrades, then meet in a free-for-all. First to 5 wins.

**Status:** step 1 of 5, a local look-and-feel preview (garage plus an endless bot fight). No multiplayer yet.

```bash
npm ci
npm run dev        # play at the printed address
npm run typecheck
npm test           # simulation tests
npm run build
```

- `src/shared/`: the headless game simulation and its data tables. No browser code, no `Math.random()`.
- `src/client/`: rendering, controls and UI.

Robot parts are small models built in code (`src/client/render/robotModel.ts`) and attached to sockets, so new upgrades show up on the robot without drawn sprites.
