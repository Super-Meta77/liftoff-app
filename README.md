# ✈ LIFTOFF: private crash-game demo for Cory

A real-time, play-money crash game (Lucky Jet-style gameplay, completely original look) built as a **Black Friday gift demo**. Only two people can get in: **Cory** (the client) and **Yohan** (the developer). Everything is saved on the server, so nothing resets on refresh, on another device, or when the server restarts.

> **Demo credits only.** There are no deposits, withdrawals or payments, and credits have no value. All bots are labelled `BOT`.

---

## What's inside

| Area | What it does |
|---|---|
| **Game engine** | Server-run rounds (betting → flight → crash), two bets per round, auto cash-out, auto bet, bets queued for the next round, max-win cap |
| **Provably fair** | SHA-256 hash chain + HMAC crash points. The crash point never reaches the browser before the crash. Tap any past multiplier to verify it in the browser |
| **Bots** | ~120 simulated players per room, betting 24/7 (so "Your Casino" has overnight numbers). Always labelled |
| **Visuals** | Canvas renderer with 6 altitude zones (City → Clouds → Stratosphere → Space → Moon → Galaxy), sky that follows the local time, holiday snow, particle trails, mascot moods tied to the multiplier, crash animation, big-win confetti |
| **Character Studio** | 4 characters × 3 rides × 8 hats × 4 eyewear × 3 neck items × 6 trails, colour pickers, skin tones, name, up to 10 saved looks. Original SVG art drawn in code |
| **Branding** | Upload a logo → its colours become a theme for the whole game, and the logo can appear on the mascot's ride |
| **Private chat** | Cory ↔ Yohan only: real-time, history, typing indicator, read receipts, online/last-seen, current screen, image paste/upload, unread badges, floating emoji reactions on the canvas |
| **Updates loop** | Yohan publishes "What's new" entries from the dev panel → Cory gets a 🎁 toast + a chat card. Redeploying shows Cory "New update from Yohan, tap to reload" |
| **Gift boxes** | 4 boxes, one a day (in Cory's time zone), each unlocking new features |
| **Extras** | Weekend Cup leaderboard, welcome-back summary, reality check every 30 minutes, keyboard shortcuts, sound effects (synthesized, no audio files), mobile layout with bottom tabs |

### Gift box schedule (`GIFT_START_DATE`, default Fri 27 Nov 2026, in `CLIENT_TZ`)

| Box | Opens | Unlocks |
|---|---|---|
| 🎁 Black Friday | Fri 00:00 | The game, Character Studio, Black Friday theme, the Cup |
| 🎁 Saturday | Sat 09:00 | **Your Casino**: revenue, RTP convergence, crash distribution, live risk meter, house-edge/bot/max-win controls |
| 🎁 Sunday | Sun 09:00 | **Turbo room** (2× speed, its own hash chain) + **X-ray mode** (live engine overlay, press `X`) |
| 🎁 Cyber Monday | Mon 09:00 | Cyber Monday theme, **Weekend report** (printable), **thank-you card** |

Cory sees a wrapped gift the first time he opens his link. If he opens it before Friday, he sees a countdown instead. As the developer, you always see every feature.

---

## Run it locally

Requires **Node.js 22.13+** (uses the built-in `node:sqlite`, so no database to install).

```bash
npm install
npm run build
npm start
```

The terminal prints both private links:

```
Cory's private link:  http://localhost:3000/join/xxxxxxxx
Yohan's private link: http://localhost:3000/join/yyyyyyyy
```

Open Yohan's link in one browser and Cory's in another (or a private window) to try both sides.

**While developing:** `npm run dev` runs the server on :3000 and Vite with hot reload on :5173. Open `http://localhost:5173/join/<key>`.

---

## Deploy (Railway, about 10 minutes)

The app is one Docker container plus a small persistent disk.

1. Push this folder to a **private** GitHub repo.
2. In [Railway](https://railway.app): **New project → Deploy from GitHub repo**. It detects the `Dockerfile`.
3. **Add a volume** to the service with **mount path `/data`**. ⚠️ This is what makes everything persist. Without it, every redeploy wipes the database.
4. **Variables** (see `.env.example`):
   - `CLIENT_TZ`: Cory's time zone, e.g. `America/Los_Angeles`, `Europe/London`
   - `PUBLIC_URL`: your Railway domain, e.g. `https://liftoff-production.up.railway.app`
   - Optional: `BRAND_NAME`, `GIFT_START_DATE`, `CLIENT_NAME`, `DEV_NAME`
5. **Settings → Networking → Generate domain.** Set the health check path to `/healthz`.
6. Open **Deploy logs** and copy the two private links (they're also in the dev panel).

The server must stay running 24/7 so the bots keep playing, so avoid free tiers that sleep. Railway's Hobby plan or a small Fly.io machine (with a volume mounted at `/data`) both work. Any VPS works too:

```bash
docker build -t liftoff .
docker run -d --name liftoff -p 3000:3000 -v liftoff-data:/data \
  -e CLIENT_TZ=America/New_York -e PUBLIC_URL=https://your.domain liftoff
```

WebSockets are required. Railway, Fly.io and a plain Docker host all support them.

---

## Your weekend workflow

**Before sending:**
1. Open your developer link → **🛠 Developer panel** (☰ menu).
2. Rehearse: set each box to **Unlock now**, try everything from Cory's link, then click **Reset "opened"** and set the boxes back to **On schedule**.
3. Send Cory his private link (copy it from the panel).

**When Cory asks for something:**
1. Reply in the chat (💬), which updates for him in real time.
2. Make the change in code and redeploy. His open tab shows *"New update from Yohan, tap to reload"*.
3. In the dev panel, **Ship an update** with a short title, e.g. *"Gold coin trail added (your request)"*. He gets a 🎁 toast, a card in the chat and an entry in What's new.

**Quick wins that need no code:** grant him credits, unlock a box early, edit the Monday thank-you message, or change house edge, bots and max win from Your Casino.

### Where to change things

| Want to… | Edit |
|---|---|
| Add a character part (hat, ride, trail…) | `client/character/parts.ts` (registry) + its drawing in `client/character/svg.ts` |
| Add or adjust a theme | `client/lib/themes.ts` |
| Change gift box contents/schedule | `server/features.ts` (`BOXES`) |
| Change game speed / house edge defaults | `server/game/room.ts` (`DEFAULT_SETTINGS`) or live from Your Casino |
| Change bot behaviour | `server/game/bots.ts` |
| Visual effects, zones, mascot motion | `client/game/renderer.ts` |

---

## How the fairness works (for Cory's questions)

- At first boot the server builds a SHA-256 hash chain per room and stores only the **commitment** (the last hash). Rounds use the chain backwards.
- Crash point = `HMAC-SHA256(round hash, public salt)` → 52-bit number → `floor(100 × (1 − edge) / (1 − X)) / 100`, minimum 1.00x.
- That gives `P(crash ≥ m) = (1 − edge) / m`, so RTP is exactly `1 − edge` for every cash-out strategy. A unit test checks this over 1,000,000 rounds.
- The crash point stays on the server until the round ends. Cash-outs are decided by the server clock. A test asserts the value never appears in any message before `round:crashed`.

**Don't change `CHAIN_SEED` or `CHAIN_LENGTH` after the first deploy.** The server refuses to start if the commitment doesn't match.

---

## Tests

```bash
npm test                     # provably-fair math: chain linkage, determinism, 1M-round RTP check
node tests/server-e2e.mjs    # boots the real server: auth, bets, cash-outs, no crash-point leak,
                             # refresh persistence, kill -9 mid-round → refund, chat, prefs
npm run typecheck
```

## Project structure

```
server/            Fastify + Socket.IO + SQLite (node:sqlite)
  index.ts         routes, sockets, boot
  game/room.ts     round engine (one instance per room)
  game/bots.ts     simulated players
  features.ts      gift boxes → feature flags (time-zone aware)
  chat.ts          private chat + presence
  stats.ts         casino stats, Cup, report, changelog
shared/            code used by both sides
  fair.ts          provably-fair math (single source of truth)
client/            React + Vite
  game/renderer.ts canvas game renderer
  character/       mascot parts + SVG builder
  components/      game, chat, studio, casino, pages, modals
tests/
```
