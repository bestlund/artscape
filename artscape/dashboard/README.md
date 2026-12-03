# Control room

One window that shows every agent at once, in the RuneScape (2004) interface style. Built 1 Dec 2026.

```sh
bun artscape/start.ts              # everything, and the control room window (the bots run inside it)
bun artscape/start.ts --headless   # bots in headless clients; the control room shows stats only
bun artscape/dashboard/server.ts   # only the control room server: http://localhost:8899
```

`http://localhost:8899/?preview` shows the layout without logging the bots in (placeholders instead of game views).

## Two tabs in one window

- **Control room** (`#room`): the agents, below.
- **My game** (`#game`): your own game client (`rs2.cgi`, log in as `jacob`). It loads the first time you open the tab.

Both views stay loaded: switching only changes which one lies on top, so the bots keep running while you play and your game stays logged in while you watch. (Nothing is ever hidden with `display: none`, which Chrome may slow down; the "one agent large" view works the same way.)

## The tiles

Each agent tile (since 3 Dec 2026 the six-agent village: Miner A–D, Smith A and Smith B):

- **Header:** status orb and text (acting, thinking, waiting, idle, offline, problem), model and condition, model spend, time left in the day, and the **Watch / Control** toggle (Watch = mouse clicks can't reach the game view).
- **Task row:** the running routine, its progress bar (ore mined, tiles walked, wait time), the routine's time limit, and the named area the bot is in.
- **Game view:** the bot's own game client. While the control room is open, the bots run **inside it** (it replaces the headless client), so closing the window logs them out. A view that stays offline for 45 s is loaded again by itself.
- **Side:** hitpoints, Mining, Smithing, coins; the live backpack with the real item icons; **Mind** = the last decision (intention, reason, result; hover for the beliefs and desire).
- **Headless** (`--headless`): there is no game view, so the backpack and the panels fill the tile.

Click an agent's name to show only that tile; click again to go back.

The last tile is the village: the world map centred on the home area (pan and zoom it), the live feed (decisions, results, problems, commands), active runs, total model spend, and the **Commands** button.

**Layout:** up to three agents, 2 × 2. More agents, headless: two rows, with the village two tiles wide (six agents: the miners on top, the smiths and the village below). More agents with game views: rows of three, with the village as a full-width bottom row.

## Commands

Open with the button or the `` ` `` key; Esc closes; arrow keys go through the history.

| Command | Does |
|---|---|
| `::<command>` | Any in-game command, e.g. `::speed 200` |
| `tp <bot> <spot>` | Move a bot to a named spot (`mine`, `bank`, `furnace`, `anvil`) |
| `tp <bot> <x> <z>` | Move a bot to a tile |
| `give <bot> <item> [amount]` | Give a bot items, e.g. `give smith coins 300` (item names as in `::give`) |
| `note <text>` | Write a note into the active runs (nothing in the game) |
| `help` | The list |

Commands are sent as the **overseer**, a staff account (`LOCAL_STAFF_USERS` in `server/engine/.env`) with a headless client, parked in Lumbridge. `tp` moves the overseer to the spot, pulls the bot there with `::teleother`, and moves the overseer back. **Every command is an intervention:** it is written as a `note` event (agent `overseer`) into every active run, and into `runs/control-room.jsonl`.

## How it works

| File | What it does |
|---|---|
| `server.ts` | Serves the page, sends the state once a second (server-sent events), runs commands. Listens on 127.0.0.1 only, refuses other Host headers, and commands need the page's own header |
| `live.ts` | Each bot's live game state through the gateway in **observe** mode (never takes control from the agent script) |
| `watch.ts` | Follows each agent's newest run log (last 12 hours) and keeps a summary plus the feed |
| `overseer.ts` | The command prompt (above) |
| `config.json` | Which agents (ids; names and roles come from `artscape/agent/roster.ts`), port, map centre, overseer name and parking spot. `start.ts` starts a client for each listed agent |
| `public/` | The page: `index.html`, `style.css`, `app.js`, the font |

Images come from the engine: item icons (`/sprite/item/<id>-<count>.png`), skill icons and the stone textures (`/img/...`). The map is the engine's `/mapview`, opened on the home area with `?x=&z=&zoom=` (a small change in `server/webclient/src/mapview/MapView.ts`).

**The window must not be throttled.** The bots' game clients run their loop on browser timers, which Chrome slows to about once a second (later once a minute) in hidden or covered windows. `start.ts` opens the control room in its own Chrome profile with `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows` (and `--mute-audio`). If you open `http://localhost:8899` in a normal browser tab instead, keep that tab visible.

Font: `public/fonts/README.md`.
