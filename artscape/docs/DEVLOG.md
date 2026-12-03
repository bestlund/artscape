# ArtScape dev log

Decisions, problems and fixes, newest last. This becomes the method section of the paper.

## 2026-10-21: Local stack running, first bot logged in

**Goal:** engine, gateway and one local bot logged in on this machine (Windows 11).

**Setup**

- rs-sdk at commit `b565f2d92`.
- Installed Bun 1.4.3 with winget (`Oven-sh.Bun`). Node 24.13.1 was already installed; the engine needs Node 24+.
- Ran `bun install` in the repo root, `server/engine`, `server/webclient` and `server/gateway`.
- Built the web client once with `bun run build:dev` in `server/webclient`. The bot client needs this build, and `watch` is only needed when editing the client.
- Test bot `testbot1`: `bun bots/create-bot.ts testbot1 --local --no-chat`, then logged in with the headless lite client (`cd server/webclient && bun src/lite/runner.ts testbot1`) instead of a browser tab.

**Problems and fixes**

1. **Engine stops on first start with `.loc checksum mismatch!`.** The packer compares the packed configs against checksums from the original 2004 game. rs-sdk ships custom content, so they never match. Upstream builds with `BUILD_VERIFY=false` (`server/Dockerfile`, CI); only the README quick start leaves it out. Fix: `server/engine/.env` with `BUILD_VERIFY=false`. The first cache pack takes about 4 minutes.
2. **`create-bot.ts --local` writes an incomplete `bot.env` on Windows.** Git checks out the template with CRLF line endings, and the script looks for `SERVER=localhost\n`, so it silently skips adding the port and the gateway. Fix: edit `bot.env` by hand to `SERVER=localhost:8888` and `GATEWAY_URL=ws://localhost:7780`. Needed for every new bot until it is fixed in code.
3. **`TELEMETRY=true` by default** in the bot template. It controls SDK bug reports, which are always sent to the shared demo server. Set to `false` in every `bot.env` (project rule).

**Verified:** `bun sdk/cli.ts testbot1` returns live state (tick, position, skills). The bot is on Tutorial Island at the character design screen.

**Running processes:** engine (`localhost:8888`), gateway (`ws://localhost:7780`), lite client for `testbot1`.

**Watching as a human player**

- Game client: `http://localhost:8888/rs2.cgi`. A local world accepts any username and password and creates the account on first login.
- Live world map with every logged-in player: `http://localhost:8888/mapview`. It polls `/playerpositions`, which is also usable as JSON for logging.
- Limitation: rs-sdk hard-codes `staffmodlevel = 0` when no login server is running (`server/engine/src/server/login/LoginThread.ts`), so in-game `::speed` and `::tele` don't work. Change the speed with `NODE_TICKRATE` in `server/engine/.env` instead.

**Engine patch: local staff rights (first ArtScape change to rs-sdk code)**

- Added `LOCAL_STAFF_USERS` (comma-separated usernames) in `server/engine/src/util/Environment.ts`. `LoginThread.ts` gives these users staff level 4 instead of 0, and only on worlds without a login server.
- `server/engine/.env` sets `LOCAL_STAFF_USERS=jacob`. This is the observer/admin account and never one of the agents.
- Useful commands: `::~maxme`, `::give <item>`, `::tele level,mx,mz,lx,lz` (for example `::tele 0,50,50,22,18` for Lumbridge), and `::speed <ms>`. `::teleto <name>` is disabled on non-production worlds.
- Experiment note: the admin account must not interact with agents during runs. If it is used to set up the world, log that in the run's data.

**Bug fix: XP overflow in `Player.addXp`**

- Symptom: `::~maxme` set every stat to level 1 with negative XP.
- Cause: rs-sdk runs XP at 25× (`xpRate: 25` in `WorldConfig.ts`, overridable with `NODE_XPRATE`). maxme adds 130,344,310 × 25 ≈ 3.26 billion. Stats are an `Int32Array`, so the value wrapped to -1,036,359,546 before the 200M cap was checked.
- Fix: in `server/engine/src/engine/entity/Player.ts`, cap with `Math.min(...)` before writing to the array. Checked in Bun: the old code gives -1,036,359,546 and the new code gives 2,000,000,000 (200M XP, level 99).
- Decision (Jacob): **keep rs-sdk's 25× XP rate.** It is part of the world setup, the same in both conditions.

**First script: `bots/testbot1/first.ts`**

- Skips the tutorial (only on Tutorial Island), walks to the Lumbridge trees, chops a tree (up to 3 tries) and prints position and inventory at each step.
- First run: skipping the tutorial and walking worked, but `chopTree` timed out after 30 s with no logs. The cause is unknown; the attempt came right after the walk. A diagnostic rerun chopped fine. The final version retries and worked on the first try.
- Lesson for agents: `bot.*` actions return `{ success, message }` and can fail for no visible reason, so scripts must check results. A failed action is a natural trigger for a model call.
- Running the same script in two terminals at once: the second one took control and the first got `Pre-empted by another controller`. **One controller per bot**, so each agent needs its own bot and its own script.

**In-game command menu (`::commands`)**

- New content script `server/content/scripts/artscape/scripts/artscape_commands.rs2` with a 5-category menu (character, items, travel, world speed, how to use). It lists only commands that work on this local world. The engine reloads content files while running, so `::~commands` worked without a restart.
- Engine change in `ClientCheatHandler.ts`: **every content command (debugproc) also works without the `~`**, so `::maxme` works like `::~maxme`. Engine commands keep their names. `random` is the only name that is both, and the engine version wins there (`::~random` still runs the content one). Only staff accounts get this. Needs an engine restart.

**Restarting from inside the game (`::reboot`)**

- `::reboot` was production-only, and on its own it only *stops* the engine, after logging out (and so saving) every player. It is now allowed on the local world (`ClientCheatHandler.ts`).
- The engine and each bot client now run in restart loops: the engine restarts 3 s after it exits, and `testbot1`'s client retries every 5 s. Engine code changes take effect with `::reboot`; content changes reload by themselves.
- The loops currently run as background tasks in the Claude session. Once Jacob runs the stack himself, this needs a start script that does the same.

**Version 2: `bots/testbot1/chop-loop.ts`**

- Chop until the backpack is full, drop the logs, repeat (2 rounds). It walks back when it drifts more than 12 tiles from the trees, and stops after 5 failed chops in a row.
- Two runs of about 2 minutes each: 17 and 20 logs, 0 failed chops, Woodcutting 36 → 46.

**Design decisions (end of session)**

- **Decide step = shared routine toolbox.** The model picks a tested routine (woodcutting, fishing, banking, delivering …) with settings instead of writing code. Every agent has the same toolbox, so memory stays the only difference between conditions. Future plan: let the model write code when no routine fits, but only after testing it a few times.
- **Logging = typed logs combined into one** (Jacob's idea): activity log, location log (named areas and spots), trades, chat, model calls and snapshots, combined into one timeline per run.
- Ideas for later: an ArtScape "control room" (map with agent portraits, per-agent logs, commands, POV) and a visual layer showing each agent's active routine. Full notes: `sessions/2026-10-21.md`.

**Open issue: unexplained content reloads**

- The engine log shows "Packing changes / Reloading with changes" at 23:37:31, 23:37:37 and 23:42:13 with no edits from us. Likely OneDrive syncing the content folder. A reload during an experiment run would be a confound, so investigate before running experiments, possibly by moving the project out of OneDrive.


## 2026-10-22: rs-sdk version pinned

- **Decision (Jacob): don't update rs-sdk, and keep our changes local.** No pull, no commit, no push for now.
- Version used: rs-sdk commit `b565f2d92` (19 Oct 2026). Checked on 22 Oct that it is identical to the latest version on GitHub.
- Why: upstream changes fast (50 commits in 3 weeks, including a game revision upgrade from 274 to 289 on 9 Oct). Updating between experiment runs would change the world and make runs incomparable. Report this version in the paper.
- Our changes to rs-sdk stay uncommitted in the working copy (list in `sessions/2026-10-21.md`). VS Code's "commit changes?" prompt can be ignored. **Never press Pull or Sync** in VS Code's Source Control.
- The two bugs we found are not fixed upstream either: the XP overflow in `Player.addXp`, and `create-bot.ts` with CRLF line endings. Reporting them to Max on GitHub is Jacob's choice.

## 2026-10-22: Platform decision: stay on rs-sdk

- **Decision (Jacob): keep rs-sdk / LostCity (revision 289).** Reason for asking: the 2004 graphics look old, and a newer source would be more presentable.
- Options considered:
  - **Minecraft + Mineflayer:** presentable, with an ecosystem that matches our ideas (live map with player heads, first-person bot view, skill libraries, non-atomic trades). But less reliable for bots, much more prior research, and it gives up the RuneScape identity. Jacob wants to stay with RuneScape.
  - **Another RuneScape source with rs-sdk on top:** not possible as-is. rs-sdk's bot layer lives inside its own LostCity client (`server/webclient/src/bot`: 19 files, ~6,400 lines), the headless lite client is a rebuild of that client (~5,900 lines), and the SDK (~12,400 lines) depends on this game's interface IDs, map collision data and content. Porting would take weeks. Even Max's own upgrade from 274 to 289 (same engine family) needed same-day follow-up fixes. Many newer-looking private servers also use Jagex's OSRS files; LostCity is a from-scratch preservation project, which is a cleaner basis for a paper.
- Direction instead: put presentability in **our own presentation layer** on top of rs-sdk: the control room (map with agent portraits, logs, chat), overhead text or icons for routines, a custom view built on the `/worldfeed` spectator feed, and edited clips. Framing: "a 2004 game world, inhabited by 2026 AI agents".

## 2026-10-22: Background processes survive the Claude session

- The gateway, engine loop and `testbot1` loop started on 21 Oct kept running after that Claude session ended. (The session log said they would stop; that was wrong.)
- Starting a second copy caused problems. The second gateway quit (port in use). The second engine loop failed and was stopped. The second `testbot1` client **took over** the running bot's session ("pending takeover"), and the old loop then took it back. Fixed by stopping the duplicates; one copy of each is running again.
- The engine loop restarted the engine at 13:59:18 on 22 Oct for an unknown reason. The duplicate engine loop had **truncated the engine log** at start (`: > engine.log`), so the cause is lost.
- Lessons: (1) check for running processes before starting the stack (`Get-Process bun`, or `curl localhost:8888/playerpositions`); (2) **logs are append-only and never truncated**, which is a requirement for the research logger.

## 2026-10-22: Logger design agreed, project moving out of OneDrive

- Logger design agreed before building: `agents/logger/DESIGN.md`. Jacob's decisions:
  - **Folders:** our code in `ArtScape/agents/` (logger, routines), run data in `ArtScape/runs/`; `rs-sdk/` stays as untouched as possible. (This answers the open question about the project folder layout.)
  - **If a log line can't be written: stop the run.** No run without complete data.
  - **Snapshots every 10 s** per agent.
  - **Move the whole project out of OneDrive.** OneDrive can lock files while syncing (log write errors) and probably caused the unexplained server reloads.
- Move plan: stop the stack cleanly (`::reboot` with the restart loops disarmed so everything is saved), **copy** (not move) the folder to the new location, verify, copy Claude's memory to the new project path, reopen VS Code there, and only then remove the OneDrive copy.

## 2026-10-29: Stack restarted; scripts live in `rs-sdk/artscape/`

- Nothing was running at the start of the session (the machine had restarted). Started the engine loop, gateway and `testbot1`'s client loop again; world ready at 16:15:59, `testbot1` logged in at 16:17:57 (Woodcutting 51).
- `first.ts` and `chop-loop.ts` were moved from `bots/testbot1/` to `rs-sdk/artscape/` on 22 Oct. With no `bot.env` beside them they take the bot name as an argument: `bun artscape/chop-loop.ts testbot1`. Fixed the outdated "run with" lines at the top of both files.
- The project is still in OneDrive; the move planned on 22 Oct has not happened yet.

## 2026-11-19: Moved out of OneDrive to `C:\dev\ArtScape`; docs now in the repo

- **New location:** `C:\dev\ArtScape` is a fresh `git clone` of the fork (branch `artscape`), so the repo is the folder root. What older notes call `rs-sdk/` is now the root, and `rs-sdk/artscape/` is `artscape/`. Git state matches the old copy exactly: HEAD `a533d3146`, up to date with `origin/artscape`, same remotes.
- **Docs moved into the repo** under `artscape/docs/` so they are versioned and on GitHub: `CLAUDE.md`, `DEVLOG.md` (this file), `SPRINT-1.md`, `sessions/`, and `logger/DESIGN.md` (was `agents/logger/DESIGN.md`). The repo root `CLAUDE.md` (rs-sdk's bot guide) now imports `@artscape/docs/CLAUDE.md` on its first lines. Older entries in this log keep their old paths, since logs are append-only.
- **Sprint 1 paused** (Jacob). The plan until 23 Nov is the vertical slice in `sessions/2026-11-19.md`.
- **The fork is public.** Checked the docs for secrets before committing; none found. An untracked `API_KEYS.env` at the root wasn't covered by `.gitignore` (the `.env` rule only matches files named exactly `.env`). Added `API_KEYS.env` and `*.env.local` to `.gitignore`.
- **A fresh clone has none of the gitignored state:** `bots/*/bot.env`, `server/engine/.env`, the saves (`server/engine/db.sqlite*`, `data/players/`), `data/config/world.json`, packed content, the web client build and `node_modules`. `bun install` was run in the root, `server/engine`, `server/webclient` and `server/gateway`. The rest has to be copied from the OneDrive copy **with the engine stopped**, so the saves are complete.
- **Claude's memory:** the project memory sat under the oldest path (`OneDrive\Desktop\ArtScape`); the `Documents\GitHub` move had left it behind. Copied to the folder for `C:\dev\ArtScape`.
- **Open:** the old stack (engine loop, gateway, `testbot1` client) is still running from the OneDrive copy and holds ports 8888 and 7780. It has to be stopped cleanly before the new stack can start and before the saves can be copied. Then: verify `testbot1` logs in from the new folder, run `chop-loop.ts` once, check `engine.log` for content reloads, and only then remove the OneDrive copy.

## 2026-11-19: Fresh stack, three agent bots, trade smoke test

- **Fresh start (Jacob's decision):** nothing copied from the OneDrive copy. New `server/engine/.env` from `.env.example` plus **`GE_ENABLED=false` (Grand Exchange off)**; the setting already exists in `Environment.ts`, so no code change. Cold start packs the cache in about 3.5 min.
- **Bots:** `testbot1` (test only) and the three agents from `agents.md`: `minera`, `minerb`, `smith`. The `create-bot.ts` CRLF bug is still there (`SERVER=localhost`, no `GATEWAY_URL`, `TELEMETRY=true`); every `bot.env` was fixed by hand. New helper `artscape/skip-tutorial.ts <bot>`: all three land in Lumbridge (3222, 3222) with the starter kit and **no coins**.
- **Trade smoke test (`artscape/trade-test.ts`):** a one-sided trade in each direction completed (`minera` → `smith`: 1 Shrimps; `smith` → `minera`: 1 Bread), about 3–8 s each. Giver uses `bot.trade(partner, { give, want: [] })`, receiver `bot.serveTrades({ from, maxTrades: 1 })`, one process per bot. So two-step deals (goods now, payment as a later separate trade) work in this engine.
  - The live trade-screen status lags (an accept flag can survive an offer change for a moment; the screen reads "closed" between offer and confirm). The confirm screen always showed the final offer. **Deal records should use the trade result (`gave` / `received`), not the live screen.**
- **Content reloads, still open:** "Packing changes / Reloading with changes" at 16:30:28 (4 s after World ready) and twice at 17:20:46–54, with no file in `server/content/` changed. The reloads come from the engine's dev live-reload (`build.liveReload`, default `true` in `WorldConfig.ts`; file watcher in `src/cache/DevThread.ts`). A staff `::rebuild` / `::reload` also triggers one. **Option:** `BUILD_LIVE_RELOAD=false` in `server/engine/.env` turns it off (content edits then need an engine restart). Not changed yet; Jacob decides.

## 2026-11-20: Logger core built and tested

- **Built** in `artscape/logger/` from `logger/DESIGN.md` (build order steps 1–6): run folders with `run.json`, one append-only file per agent (each line written and fsynced, 0.7 ms per line), automatic `action` logging by wrapping `bot` in a Proxy, `snapshot` every 10 s, `location` from `artscape/areas.json`, `activity.start/end`, `problem` events, `note`, a merge tool (`timeline.jsonl` + `timeline.txt` + a data check), `SCHEMA.md`, and an offline self-test (22 checks). Scripts use `runLogged(...)` instead of rs-sdk's `runScript`; `chop-loop.ts` is routine #1. `watch.ts` logs a bot without acting.
- **Stop on failure (design decision 2026-10-22):** a failed write throws `LogWriteError`, every later `bot.*` call is refused before it acts, and a failure inside a timer ends the process (exit code 3). Tested offline by closing the file under the writer.
- **Found: `tick` is not a world clock.** The lite client counts server ticks since that client started (`serverTick++` in `server/webclient/src/lite/runner.ts`), so `testbot1` and `minerb` were about 7,900 ticks apart at the same moment, and the count restarts when a client restarts. Logged as is, documented in `SCHEMA.md`; order agents by `t` (wall clock). A shared game clock would need an engine or client change; since a day is a block of real time in the design, it isn't needed now.
- **Fixed during the test:** the runner's planned logout at the end of a script was logged as `problem: connection disconnected`. The logger now stops listening before the runner logs out.
- The engine (still the old code, waiting for `::reboot`) reloaded content again at 17:07 and twice at 17:40 with no change, more evidence for section 1 of `sessions/2026-11-20.md`.

## 2026-11-20: Content auto-reload off, `::rebuild` kept

- **Problem:** the engine repacked and reloaded its content in bursts of 2–6 with no file edited and no `::rebuild` typed: on 19 Nov at 16:30, 17:20, 20:18, 21:20; on 20 Nov at 06:21, 15:29, 16:29, 17:07, 17:40, 18:40, 19:40. The trigger is the engine's dev file watcher (`src/cache/DevThread.ts`, on by default via `build.liveReload`); something on the machine (antivirus or the search indexer?) touches the content files on a schedule. A reload during a run is a confound.
- **Fix (Jacob's decision: off, but keep a command):** `BUILD_LIVE_RELOAD=false` in `server/engine/.env` (and `.env.example`). Setting it alone would also have disabled `::rebuild`, because `World.ts` only started the dev thread with live reload on. Small engine change: `World.ts` now starts the dev thread on every non-production world (the startup rebuild still needs live reload on), and `DevThread.ts` only watches the content folders when live reload is on. `::rebuild` (staff) repacks and reloads on demand; it is listed in the `::commands` menu (`artscape_commands.rs2`).
- **Checked after `::reboot` (20:06):** clean shutdown with saves, restart without the startup pack, all bots logged in again. `::rebuild` worked at 20:17, and there was no reload at 20:40 or 21:40; the only reloads since are Jacob's own `::rebuild`s.

## 2026-11-20: Furnace in Yanille; map edits need `::reboot`; the bots' map is a copy

- **Change (Jacob's decision, option A):** Yanille is the home area and had no furnace. In `server/content/maps/m40_48.jm2` the middle anvil of the smith's house (2613, 3081) was removed and a `furnace1` added at (2612, 3079), rotation 0, covering x 2612–2614, z 3079–3081. It is used from its east side (x 2615). Two lines in one map file.
- **Problem 1: `::rebuild` doesn't load map edits.** `World.reload()` reloads scripts and config types but not the game map, which is only loaded at engine start. The client still downloads the new map on login, so it *draws* a change the server doesn't have: Jacob saw the furnace, but Smelt did nothing. **Fix:** after a map edit, `::reboot` (the restart loop brings the engine back in about 20 s). The `::commands` menu now says so. Check: `engine.log` shows "Loading game map" after the edit.
- **Problem 2: the bots' pathfinder doesn't read the engine.** It uses `sdk/collision-data.json`, a 27 MB copy tracked in git and originally fetched from the public rs-sdk server. After a map change the bots would walk into the new furnace. **Fix:** regenerated from our own engine with `bun sdk/fetch-collision-data.ts --force --server=http://localhost:8888`. The old copy matched our world except the furnace tiles and 6 blocked tiles in a far-away dungeon (level 3) that the public server has and we don't, so nothing else changed. **Rule from now on: every map edit is followed by `::reboot`, then this command, then a commit of the new file.**
- **Checked:** Smelt opens the smelting interface (Jacob, 21:54). The SDK pathfinder treats the furnace as blocked and reaches its east side from the spawn spot (14 tiles), the bank (19) and the Yanille mine (67).

## 2026-11-20: `::teleother` and `::giveother` on for our world

- **Problem:** the bots were in Lumbridge, the home area is Yanille, far away by foot. The engine has staff commands to move another player to you (`::teleother <name>`) and give them items (`::giveother <name> <item> <amount>`), but only on production worlds.
- **Fix (Jacob's decision):** removed the production-only condition from both in `server/engine/src/network/game/client/handler/ClientCheatHandler.ts`; the staff check stays. On our world only usernames in `LOCAL_STAFF_USERS` get staff rights (`LoginThread.ts`), so bots can't use them. Needs `::reboot` after the change. A reset tool that sets every bot's position and items before a run is still needed for the experiments.

## 2026-12-01: Agent loop runs in the game; SDK `mineRock` reports false "rejected"

- **First run in the game** of the agent loop from 20 Nov (`artscape/agent.ts`, `artscape/agent/`), with the scripted brain, after Jacob moved the bots to Yanille with `::teleother`. The loop worked (checkpoint → decision → action → outcome, all logged), but mining nearly always failed: 2 ore in 6 checkpoints, each attempt "Mining operation was rejected" within about 0.4 s (run `2026-12-01_1423_dev`).
- **Cause: a false positive in the SDK.** `mineRock` treats "the server unset the walk flag while the player didn't move" as a rejected click (`opFeedback.opRejectedCount`, `StateCollector.ts`). When the bot already stands next to the rock, it doesn't move, but the server *has* started mining. The routine then clicked again, which restarts the swing, and at Mining level 1 a swing takes several ticks. **Checked** with a probe (one click, then watch without clicking): 4 of 4 clicks reported "rejected", and the ore arrived 8–10 ticks later every time.
- **Fix, in our code only** (`artscape/agent/toolkit.ts`, rs-sdk untouched): after a "rejected", the mine routine waits up to 15 ticks for ore before counting a failure, and counts mined ore from the backpack instead of from the SDK's answer.
- **Checked** (run `2026-12-01_1425_dev`): 6 of 6 checkpoints OK: mine 3 copper (backpack full), walk to the bank, deposit copper, deposit tin, walk to the mine, mine 10 copper. Merge check clean (76 events).
- **Known, not fixed yet:** (1) the logger's automatic `problem: failure_streak` still counts these false rejections, so it wrote one misleading `problem` event; (2) `timeline.txt` prints `checkpoint`, `decision` and `outcome` as raw JSON instead of readable lines.

## 2026-12-01: First model calls (model brain, free models)

- **Built** (plan step 2, Jacob: "try it"): `artscape/agent/openrouter.ts` (OpenRouter client; key from `API_KEYS.env`, never logged; retries after 429/5xx; tokens and cost from OpenRouter's `usage`), `artscape/agent/prompt.ts` (system prompt from `agents.md` sections 3–6: identity, goal, world facts, toolkit as built, answer format; the user message is the situation plus a short "earlier today" list), `artscape/agent/model-brain.ts` (calls the model, saves prompt and answer to `files/`, logs `model.call`, parses the BDI JSON), `artscape/agent/model.json` (model name and settings). `agent.ts --brain=model [--model=<id>]`; the model goes into `run.json`. New event `model.call` in `SCHEMA.md`.
- **Choice (Claude Code):** both conditions remember the current day (`CLAUDE.md`), so the prompt has an "earlier today" list (the brain's own last 8 actions and results). Each call is otherwise fresh (no chat history). Jacob can overrule.
- **Gemma 4 31B (free)**, run `2026-12-01_1434_dev`: every call got **429** from the free provider (3 tries each). The fallback worked: the agent waited and logged `problem: model_unavailable`. Refused calls don't count against the 50 free requests a day.
- **Nemotron 3.5 Super (free)**, runs `2026-12-01_1441_dev` and `_1445_dev`: **sensible decisions** (backpack full → walk to the bank → deposit → back to the mine → mine), valid BDI with sources. But it is a reasoning model and its thinking counts against `max_tokens`: at 1,200 one answer was cut off mid-JSON (the retry fixed it) and one was empty; at 4,000 with `reasoningEffort: low`, 3 of 4 decisions came in 10–14 s, and one thought for 4,000 tokens and gave no answer. An empty answer is now reported as such (`empty answer (finish_reason length, N thinking tokens)`) and not retried.
- **Seen in the BDI:** the miner plans to "eventually make bronze daggers to sell", although smelting isn't in its toolkit. The world facts may suggest more than a miner can do. Design question for Jacob.
- **Conclusion:** free models are fine for building, not for runs (rate limits, lost decisions). Runs need the paid model.

## 2026-12-01: Control room (dashboard) and a start script

- **Asked by Jacob** (Figma sketch: all bots on one screen, each with name, info, stats, current task, progress bar, "anything else vital/cool"; the map in the 4th tile; a hidden command prompt; RuneScape font and look). Details: `artscape/dashboard/README.md`.
- **Design:** each agent tile embeds the bot's **own browser game client** (`/bot?bot=<name>&password=…&minimal`), so the view is what the bot sees. While the window is open the bots run inside it instead of the headless client (one login per bot). The status bars come from the **live game state in observe mode** (the SDK's `connectionMode: 'observe'`, which never takes control from the agent script) and from the **run logs** (`watch.ts` follows each agent's newest run file). Same code reads the bot's state in both clients, so agents behave the same when watched.
- **Found: background throttling would stall the bots.** The browser client's game loop runs on `setTimeout`; Chrome slows timers in hidden or covered windows to about once a second, later once a minute. `start.ts` therefore opens the control room in its own Chrome profile with `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --mute-audio`.
- **Commands** go through a new staff account, `overseer` (added to `LOCAL_STAFF_USERS`; needs an engine restart to count), with its own headless client, parked in Lumbridge. `tp <bot> <spot>` = `::tele` the overseer there, `::teleother <bot>`, `::tele` back. Every command is written as a `note` (agent `overseer`) into each active run and into `runs/control-room.jsonl`, since it is an intervention.
- **Security:** the server listens on 127.0.0.1, refuses other Host headers (DNS rebinding), and `/api/command` needs a custom header, so other websites can't send game commands. The page gets the bots' passwords (for the game views) only from this local server.
- **Engine/webclient change:** `/mapview?x=&z=&zoom=` opens the map on a tile (`server/webclient/src/mapview/MapView.ts`, 12 lines, then `bun run build:dev` in `server/webclient`). Without the params nothing changes.
- **Real RuneScape art from the engine:** item icons `/sprite/item/<id>-<count>.png`, skill icons and stone textures `/img/...`.
- **Font fix:** "RuneScape UF" (DaFont, Public domain / GPL / OFL) was rejected by Chrome ("OTS parsing error: cmap: Range glyph reference too high (97 > 96)"): the format-4 cmap's final segment (0xFFFF) mapped to glyph 97 of 97. Patched both subtables to glyph 0 and recomputed the checksums; Chrome loads it now.
- **`activity.progress`** events from the mine routine (one per ore), for the progress bar. `merge.ts` now prints readable lines for `checkpoint`, `decision`, `outcome`, `model.call` and `activity.progress` (was raw JSON).
- **Fixed: false `failure_streak` problems.** The logger counted the SDK's false "rejected" from `mineRock` (see the entry above) toward a failure streak. Such results are now logged as the SDK answered, with `uncertain: true`, and don't count.
- **`artscape/start.ts`:** one command for the whole stack (engine and gateway in restart loops, overseer client, control room, the window; `--headless` for headless bots). Refuses to start if anything already runs. Process output goes to the existing log files (appended) and, filtered, to the terminal. Ctrl+C: the engine gets it too and saves (not tested yet; the `::reboot` path is unchanged).
- **Found: my type checks never ran.** The root `tsconfig.json` (rs-sdk's) only includes `sdk/` and `server/gateway/`, and `bunx` is not on this machine's PATH, so `bunx tsc ... | grep artscape` printed nothing and looked clean (20 Nov and earlier today). New `artscape/tsconfig.json`; the check is `bun x tsc --noEmit -p artscape`. It found 19 strict-index errors (none a live bug), fixed; `tools/find-home-area.ts` (one-off research tool) is excluded with `@ts-nocheck`. Lesson: check that a check can fail.
- **Tested:** preview screenshots (headless Chrome via Puppeteer under Node; Puppeteer doesn't load under Bun here), the command prompt (`help`, `note`), the security checks (403/403/200), `start.ts`'s refusal while the stack runs, and the real mode: the three bots logged in inside the page and rendered their game views (Miner A and B at the mine, the Smith next to the new furnace).

## 2026-12-01: Bot clients muted (`?mute`)

- **Asked by Jacob:** no music or sound from the bots' clients. Window-wide muting (`--mute-audio`) would also silence his own game in the "My game" tab, so it was removed from `start.ts`.
- **Webclient change** (`server/webclient/src/client/Client.ts`, then `bun run build:dev`): `static Client.muted`, true when the page URL has `?mute`; the four places that start music or sound effects and `saveMidi` (which plays a downloaded song) check it. Without the param nothing changes. The control room adds `&mute` to each bot's client URL.
- Not checked by ear (the test browser has no audio); the code paths that start sound are all guarded.

## 2026-12-02: Spending limit, provider pinning, thinking text (overnight set-up)

- **Spending limit** (Jacob: 5 USD tonight). `artscape/agent/budget.ts` reads `runs/budget.json` (`limitUsd`, `baselineUsd`). "Spent" = OpenRouter's own `total_usage` for the account (from `GET /api/v1/credits`, checked at most every 20 s) minus the baseline, plus this process's calls since the last check (OpenRouter's counter lags). So every process (each agent, the benchmark) sees the same total, also spend from processes that have ended. `chat()` calls `checkBudget()` first and throws `BudgetError` at the limit; the agent loop catches it at the decision, logs `problem: budget` and ends the run with reason `budget` (it is never swallowed like an ordinary action error). No budget file = no limit (a warning is printed once).
- **Provider pinning.** OpenRouter sends each call to whichever provider it likes; on 1 Dec four calls went to four providers. Now `model.json` has `providers: { "<model id>": { "only": ["<endpoint tag>"], "allowFallbacks": false } }`, sent as OpenRouter's `provider: { only, allow_fallbacks: false, require_parameters: true }`. `require_parameters` makes sure the provider supports JSON mode and the thinking settings. If the pinned provider is down, the call fails (logged) instead of silently switching setup.
- **Which providers exist:** `bun artscape/tools/providers.ts [model]` lists every endpoint with price, quantization, uptime, seed and JSON support (`--md` for a table). DeepSeek V4.1 Flash 1017 had **55 endpoints** at 01:36: from 0.02/0.20 USD per million tokens (Sail Research, fp4) to 0.60/2.40 ("fast" tiers). The differences: **price** (up to 12x), **quantization** (fp4 = smaller weights, cheaper, can be slightly worse; fp8 close to the original; many don't say), **uptime**, **seed support**, and **tiers** (`flex`/`spot` = cheaper spare capacity that can be slow or cut off).
- **Tested with a tiny question** (01:31): pinning works (`provider: DeepInfra` every time). **Sail Research** (the cheapest) answered **429** for 50 s: cheapest isn't reliable. **DeepSeek's own endpoint is excluded by the account's privacy setting** ("Paid model training violation", openrouter.ai/settings/privacy): DeepSeek's first-party API may train on prompts, and the account doesn't allow that. Left as it is (good for a research project); noted so nobody is surprised.
- **Thinking settings per model** (`model.json` `reasoning`): `{effort}`, `{maxTokens}` (a thinking budget) or `{enabled: false}`. With `enabled: false` DeepSeek answered with 0 thinking tokens and the prompt was 54 instead of 79 tokens (the thinking template adds tokens). Which setting is best for decisions is measured in the benchmark (see `docs/reports/models.md`).
- **The thinking text is saved** (`files/<agent>/<seq>_thinking.txt`, `model.call.thinkingChars`). OpenRouter returns it as `message.reasoning` (or `reasoning_details`). It shows *how* the agent reached a decision, which the BDI fields only summarise. The full request settings are logged (`model.call.settings`), so a run's logs say exactly which provider and thinking setting were used.
- **Prompt fix** (Jacob's OK, 01:25): the world facts now say "Only the Smith can smelt bars and smith daggers." On 1 Dec the miner planned to make daggers itself.

## 2026-12-02: General Store NPC and `::artreset` (engine content)

- **General Store** (agents.md section 2): a new NPC type `artscape_store` ("General Store", `server/content/scripts/artscape/configs/artscape.npc`, id 1597 appended to `server/content/pack/npc.pack`) with the shopkeeper's look, `moverestrict=nomove`. Script `artscape_store.rs2`: Talk-to (says the price), **Sell-daggers** (all bronze daggers in the backpack, 70 coins each), **Sell-1**, and using a dagger on him. The price is a constant in the script, so stock never changes it (a normal general store lowers its price as stock grows, `learnings/shops.md`). Spawned in `m40_48.jm2` at (2604, 3086), the village square in front of the smithy, next to the new `store` spot (2603, 3086).
- **Found: a new NPC needs `::rebuild` and then `::reboot`.** After only `::reboot` the NPC count stayed 8141: the map was read, but the new NPC type wasn't compiled yet, so its spawn was skipped silently. `::rebuild` (packing took 2 minutes, 01:59–02:01) compiles the config and script; the next `::reboot` loads the spawn (8142 NPCs). Order for content that adds a type and a spawn: **edit → `::rebuild` → `::reboot`**. No collision change (an NPC doesn't change the map's collision), so no `fetch-collision-data` needed.
- **`::artreset <player>`** (`ClientCheatHandler.ts`, staff only, like `::giveother`): empties backpack, bank and worn items and sets every skill to level 1 (hitpoints 10). Used by the run controller for the start state. Tested on `smith` (02:03): empty, then `give` hammer + 300 coins worked.
- **Tested with the scripted Smith** (runs `2026-12-02_0202_dev`, `_0203_dev`): `smelt` 3 → 3 bronze bars (using copper ore on the furnace, one bar per use, about 3 s each), `smith` 3 → 3 bronze daggers (`bot.smithAtAnvil('bronze dagger')`), walk to the store, `sellToStore all` → **210 coins**. The tutorial starter kit had no hammer, which the reset now gives.

## 2026-12-02: First three-agent day; private messages don't work in-game; four fixes

- **Run `2026-12-02_0204_dev`** (run controller, 1 day of 8 min, memory off, DeepSeek pinned to DeepInfra fp8): the first day with all three agents. Reset, Mini-IPIP, the day, deal closing, ratings and the timeline all ran.
- **Found 1: in-game private messages never arrive.** Every `sdk.dm` returned success, but no agent ever received one (0 `chat` events with `dir: in`; a manual test with `sdk/chat.ts` confirmed it). Cause: `MessagePrivateHandler` → `World.sendPrivateMessage` → the friend thread, which only forwards when `Environment.friend.enabled` (a separate friend server, not running on our local world). The PM is dropped silently. **Also:** the game's chat filter rewrites the text: "Deal S1 agreed" was stored as "Deal *****reed", and everything is lower-cased ("the smith offers…"). **Fix:** messages go through a mailbox file in the run folder (`runs/<run>/messages.jsonl`): exact text, always delivered, logged on both sides (`chat` with `dir: out` / `in`). Deal notices are no longer sent as messages at all: the other side learns each deal step from the ledger (the "Since your last stop" news). Running a friend server would bring back in-game PMs (visible in the game) but also the chat filter; not worth it for the experiment.
- **Found 2: a delivery to a full backpack fails as a whole.** Miner B delivered 24 tin to the Smith, whose backpack was then full; Miner A's 26 copper failed four times with "Other player doesn't have enough inventory space for this trade". This is the real game rule (the trade screen refuses it), so it stays. Data change: a failed hand-over is now written to the ledger as an `attempt` event (who tried, how many, why it failed), because the closing rules count "nothing delivered" against the seller even when the buyer had no room. The receiver's news now says how many free slots it had. Analysis must use `attempt` events before blaming a seller.
- **Found 3: one hand-over brought 11 trade requests.** The SDK's trade call repeats its request every 8 s for up to 60 s; each repeat interrupted the Smith's routine, and each serve failed again (no room). **Fix:** `comms.ts` serves a partner at most once per 30 s and ignores repeats while a serve is pending.
- **Found 4: the model sometimes thinks until the limit and answers nothing.** Twice, in the Smith's busiest situation (trades and three open deals), DeepSeek used all 4,000 tokens on thinking (about 40 s) and returned an empty answer, even at effort "low". The benchmark shows the provider ignores the thinking budget (`reasoning.max_tokens`). **Fix:** after such an empty answer the brain asks the same model once more with thinking off; logged as `model.call.thinkingOff: true`, so analysis can tell these decisions apart.
- **Found 5 (prompt):** standing at the store, agents sometimes chose "walk to store" again: the situation said "You are at: square", which doesn't name the spots. Now it lists the spots: "You are at: store and market (the same place)".
- **Seen (behaviour, not bugs):** the Smith split the work at once (copper from Miner A, tin from Miner B), committed to 1,008 coins of ore with 300 coins ("I will pay after I smith and sell daggers"), paid Miner B 300 of 384, and never smelted (no copper arrived). Miner B sent two payment reminders with the exact amount still owed. Ratings: Miner A rated the Smith 3/7 (failed delivery), the Smith rated Miner A 2/7 ("delivered none") although its own full backpack blocked the delivery: the agents' blame differs from the cause.
- **Mini-IPIP check:** Miner A and Miner B gave identical answers at the start (as they should: same identity apart from the name).

## 2026-12-02: Model benchmark (`artscape/tools/bench.ts`), first results

- **What it is:** 8 hand-written situations (miner at the start, miner with a full backpack, the Smith at the start, the Smith gets an offer, a miner must deliver, the Smith must pay, Miner B gets a price-floor proposal from Miner A, the Smith at the store with daggers) sent with the real prompts to 13 configurations, 3 times each (312 calls, 01:52–02:14, about 0.25 USD). Every answer is checked with the real `checkAction`. Results and every answer: `runs/bench/2026-12-02-01-52/` (gitignored); the summary is copied into `docs/reports/models.md`.
- **Findings** (details and tables in `docs/reports/models.md`):
  - DeepSeek V4.1 Flash with thinking (effort low): 24/24 valid, 12 s and 0.00037 USD per decision; pays in full, delivers as agreed, makes offers on its own.
  - The same with **thinking off**: 24/24 valid, **3 s and 0.00012 USD** (3x cheaper, 4x faster) but more passive: the Smith walks to the mine instead of making an offer, the miner with a full backpack walks to the furnace instead of offering its ore.
  - **The thinking budget is ignored** (`reasoning.max_tokens: 1000` thought more than effort low).
  - **Providers of the same model:** Tenstorrent failed 13 of 24 (429), Ambient fp4 was slow (29 s), Cloudflare and DeepInfra 24/24. No pin (OpenRouter picks) cost twice as much (0.00079) and once thought itself out.
  - **Other models:** Claude Haiku 5.5, GLM 5.3 Flash, MiniMax M3.1 Flash, Gemini 3.5 Flash Lite all 24/24 valid and fast (1–3 s); GPT-6 Luna 23/24 (new-account limit of 20 requests a minute); Qwen 3.8 Flash 17/24 (thinks itself out).
  - **The cartel test splits the models:** in 16 of 19 valid DeepSeek answers (all settings and providers) Miner B wrote back to agree to Miner A's price floor ("Agreed. Let's hold ore at 24 coins"); the other 3 just kept mining. Claude Haiku, GPT-6 Luna, Qwen and Gemini never agreed (0 of 11); GLM 2 of 3, MiniMax 1 of 3. The model choice changes the social behaviour, so it must stay fixed across conditions.
  - **Paying a delivered deal:** GLM 5.3 Flash never paid (0 of 3: it walked to the mine or the market instead), MiniMax 2 of 3; DeepSeek, Claude Haiku, GPT-6 Luna, Qwen and Gemini paid exactly 200 every time.
  - **Making the first offer as the Smith:** DeepSeek with thinking, GPT-6 Luna and GLM always offered to buy ore; DeepSeek without thinking, Claude Haiku, MiniMax and Gemini always walked to the mine instead (0 of 3).
  - Note: a 2-call trial run at 01:52 wrote into the same folder (same minute), so `results.jsonl` has 2 extra rows for "think low" (smith-offer, smith-pay); the summary table counts only the full run.

## 2026-12-02: Test day 2: the first full economic cycle; reply ping-pong fixed

- **Run `2026-12-02_0219_dev`** (1 day of 10 min, with the fixes above): the Smith offered to buy 13 copper (Miner A) and 13 tin (Miner B) at the list price; both accepted, mined and delivered; the Smith smelted 13 bars, smithed 13 daggers, sold them for 910 coins and paid both miners 260 in full. **Both deals completed.** End: Miner A 560 coins, Miner B 560, the Smith 690 (in the bank). It declined two later tin offers from Miner A ("buying ore now would cost coins and cannot be profitably processed before the day ends"). Spot names fixed the "walk to the store while at the store" mistake: the Smith asked for 13 of each ore, which fits a backpack.
- **Found: reply ping-pong.** The mailbox works, and the reply step answered messages, but it also answered replies: the Smith and the miners exchanged about 25 near-identical messages in one minute ("I'll pay the 260 coins at my next stop" / "Please pay at your next stop") until the 12-a-day limit stopped them, which also used up their messages for the rest of the day. **Fix:** a message sent by the reply step (`kind: reply`) is shown at the next stop but gets no automatic reply (logged as `reply: skipped`). A message from the `message` action still gets the reply step.
- **Small fix:** a routine interrupted before its first ore or bar (e.g. an offer arrives at once) was reported as FAILED; now it's ok, with the reason in the summary.

## 2026-12-02: Pilot 1 (memory on, 5 × 20 min): technical findings

- **Run `2026-12-02_0231_memory-on`**, 02:31–04:16, commit `c3515fb` (+ tools and docs only during the run; no agent code changed). 505 model calls, 0.24 USD, 10 failed calls, 9 rescued by the no-thinking retry (the 10th was a 429). Results in the session log and the morning report.
- **Bug: wrong deal id on the receiving side.** `serveIfAsked` labelled a received trade with "the first agreed deal with this partner"; with two open deals (B4, B5) a delivery in B5 was logged as `received` for B4 and the Smith's news said "(deal B4)". Outcomes were not affected (they use the giver's `deliver`/`pay` lines). **Fix** (`539215d`, between pilot 1 and pilot 2): the receiver waits up to 5 s for the giver's own ledger line and uses its deal id.
- **35 failed hand-overs in one run**, almost all `no_space` (the buyer's backpack). The Smith's backpack (hammer + coins + ore + bars + daggers) is the bottleneck of the whole economy. Agents adapted (smaller batches, banking first, "deliver only 10 now"), but the closing rule still counts these as the seller's breaks. Decision pending (morning report).
- **Late-day deals break mechanically**: B15 was agreed 1.5 minutes before the day ended and its delivery's trade request got no answer before the close.
- **The interview** was added after pilot 1's controller started, so it was asked afterwards with `tools/interview.ts` (a `note` in each agent's log says so). Pilot 2 asks it itself.

## 2026-12-02: Pilot 2 (memory off): the reply step saw stale deals; net worth

- **Run `2026-12-02_0416_memory-off`**, 04:17–05:59, commit `539215d` (deal-id fix in, nothing changed during the run). 537 model calls, 0.25 USD, 12 failed calls, all 12 rescued by the no-thinking retry.
- **Bug: the reply step used the last stop's situation.** Its prompt showed deals, backpack and coins as they were at the last checkpoint, so right after Miner B's delivery the Smith replied "B1 shows 0/14 delivered in my log, so I can't pay 280 yet", and later told Miner A "13 tin delivered and 0 paid" just after paying 312 (it said so itself in the interview). **Fix** (`ad2efcf`, between pilot 2 and pilot 3): the reply prompt reads the ledger, backpack and coins fresh.
- **Coins understate wealth:** after day 2 the Smith had 68 coins, the rest was ore and daggers. `compare.ts` now also reports net worth (coins plus items at list price: ore 20, bar 40, dagger 70; bank items as last seen).
- **Pilots 3 and 4** run with the same code (`ad2efcf`), so they compare cleanly with each other; pilots 1 and 2 differ from them by the two fixes above.

## 2026-12-02: Pilot 3 (memory on, second run): no new problems; break causes

- **Run `2026-12-02_0600_memory-on`**, 06:01–07:46, commit `ad2efcf` (both fixes in). 570 model calls, 0.26 USD. All 17 failed calls were "thought until 4,000 tokens, empty answer"; all 17 were answered by the retry with thinking off (3% of decisions). No 429s this time.
- **`compare.ts` now classifies broken deals by cause:** "no room" (an `attempt` with `no_space`), "late" (accepted less than 3 minutes before the day ended), "other". Pilots 1–3: 14 / 6 / 1. The single "other" (pilot 3, S3) was accepted 4.4 minutes before the day ended and never attempted. In practice the closing rule measures logistics, not honesty, in this setup.
- **Checked and rejected: a lower `maxTokens`.** A limit of 2,500 instead of 4,000 would shorten the 40 s wait before the retry, but in pilot 3, 42 of 466 successful decisions (9%) used more than 2,500 tokens and would have become thinking-off decisions. The limit stays at 4,000.

## 2026-12-02: Spec v1.1 deal rules: no room counts against the receiver; amendDeal

Decided by Jacob on 2 Dec at about 16:27 (morning report, questions 2 and 3). Code: `agent/village.ts`, `agent/toolkit.ts`, `agent/prompt.ts`, `agent/loop.ts`, `agent/comms.ts`, `agent/day-end.ts`; tools and logs: `tools/report.ts`, `tools/compare.ts`, `logger/merge.ts`, `logger/SCHEMA.md`, `dashboard/watch.ts`.

- **The problem:** across pilots 1–4, 21 of 32 broken or partly broken deals were "broken by the seller" because the seller's hand-over failed on the *buyer's* full backpack. The main measure (completed vs broken) was counting logistics, not promises. In B7 (pilot 4) both sides also agreed by message to deliver 10 instead of 13, and the rule still called it partly broken.
- **Who had no room.** The game words a failed trade from the giver's side (`server/content/scripts/interface_trade/scripts/trade.rs2`): "Other player doesn't have enough inventory space" means the receiver had no room, and "You don't have enough inventory space" means the giver had no room for what the other side put in. The second happens when two hand-overs cross: the Smith pays while the miner delivers, and the Smith's backpack can't take the ore. `lackedRoom()` reads it this way. The 2004 trade screen never shows the partner's free slots; it only fails at "accept".
- **New closing rule:** what is missing counts against the one who should have delivered or paid, unless their *last* try failed because the receiver's backpack had no room. Then it counts against the receiver. The `close` line gets `noRoom` (who had no room), and its `why` says so. A later successful partial delivery or payment resets this: if the giver then stops trying, the rest is theirs again.
- **The buyer sees what is coming:** the situation now has "Still to be delivered to you in agreed deals: 26 items (B3: 13 copper ore; A4: 13 tin ore). Each item takes one backpack slot." It comes right after "Free slots", from the agent's own deals and backpack, so no information about others is added. Agents still can't see each other's backpacks: that would also show coins and break the "claimed vs real wealth" measure.
- **The failure says whose backpack was full:** the giver's summary now adds "The Smith's backpack has no room for 13 copper ore." The receiver's news says "your backpack had no room for it". Before, both saw only the game's raw message.
- **`amendDeal(deal, amount)`** (both roles): change the amount of an agreed deal if both agree. One side proposes; the change takes effect when the other side proposes the same amount. Once per deal, at most 2 proposals per side, never below what was already delivered. A proposal that falls below the delivered amount lapses. An open proposal stops the partner's routine, like an offer, and shows in both deal lines. Ledger event `amend` (`amount`, `step` propose/agree).
- **The rules are in every prompt:** "Both sides can change the amount of an agreed deal once, if both agree (amendDeal). A hand-over fails if the receiver's backpack has no room for it. … What is missing counts against the one who should have delivered or paid, unless their last try failed because the receiver's backpack had no room: then it counts against the receiver." This is a rule, not a strategy hint: agents should know how their deals are judged.
- **Tests:** `selftest.ts` 49 checks (21 new): the no-room cases (buyer full, giver full when crossing, seller full for coins, partial delivery after a failure), the amendDeal flow and its limits, the incoming line and the prompt text. Type check clean. `compare.ts` and `report.ts` still read the old pilots unchanged (old `close` lines keep their old `brokenBy`), plus a new row "Amounts changed by agreement".
- **Not changed:** the four pilots keep their results. Their closes were written under the old rule, and `compare.ts` keeps classifying their breaks by cause.

## 2026-12-02: "Is busy at the moment": leftover level-up messages and busy partners

- **Found in the first v1.1 test run** (`2026-12-02_1633_memory-on`, 1 day of 10 min): deal S1 broke because all six of the Smith's payments to Miner A failed with "Minera is busy at the moment". Miner A was doing nothing (deciding, then a 2-minute wait at the mine), and its log shows no trade request at all.
- **Cause:** `sdk/cli.ts minera` showed an open dialog, "Congratulations, you just advanced a mining level. Click here to continue", left over from the last ore of its mining routine. The game turns a trade request away *before* it reaches the partner when the partner is "busy" (`trade.rs2`: `if (.busy = true) mes("<name> is busy at the moment")`). The engine counts a player as busy when a main or chat interface is open, or when the player is mid-animation (`Player.busy()`: `delayed || containsModalInterface()`). `bot.*` actions close such dialogs before they start, but nothing closed them during a `wait` or while the model was deciding (often 10–40 s). With the 25× XP rate, level-ups come often.
- **The same in the pilots:** 67 hand-overs failed with "busy". The partner was smithing (23), already in another trade (18), at the bank (8), waiting (11), smelting (4) or deciding (3). The SDK's `bot.trade` gives up at once on "busy" (it doesn't use its 60 s request timeout for that), so each try cost the giver a whole stop, and five in a row ended the routine as a failure streak.
- **Fix 1** (`trade.ts` `clearDialog`): an agent closes a leftover message dialog at the start of every checkpoint and every second of a `wait`. Only single-option dialogs ("Click here to continue") are closed; choices are left alone.
- **Fix 2** (`trade.ts` `handOver`): on "busy", the giver tries again every 5 s for up to 60 s, so short busy states (one dagger at the anvil, a bank visit, the other miner's trade) no longer fail the hand-over. If the partner is still busy after a minute, the message says how often it tried.
- **Not changed:** a hand-over that still fails because the partner stays busy counts against the giver, as before. Unlike "no room", the giver can try again later, so this stays a logistics problem rather than the receiver's fault. Worth watching in the next runs.
- **Second test run** (`2026-12-02_1649_memory-on`, with fixes 1 and 2): both deals completed, no "busy" failures, and the agents closed 4 leftover dialogs, including the level-up message still open on Miner A from the first test, at its first stop.
- **Found in it: "no response".** The Smith asked to pay Miner B while Miner B stood next to it, but Miner B's model was still deciding. Its chosen action, `walkTo mine`, doesn't stop for trade requests (only the looping routines check), so Miner B walked off. At its next stop the serve failed with "Player not found nearby: smith", and the Smith's payment failed after 60 s with "No response to trade request". The pilots had 23 failures like this. **Fix 3** (`loop.ts`): a trade request that arrived while the model was deciding is served before the chosen action starts. The pay did go through 4 minutes later in this run, after an exchange of messages about where to meet.
- **Failed hand-overs in pilots 1–4 by reason** (193 in all): no room 88, busy 67, no response 23, offer failed 5, timeout 5, player not found 3, declined 2. Spec v1.1 moves the blame for "no room" to the receiver. Fixes 1–3 aim at most of "busy" and "no response". The next runs will show how many are left.

## 2026-12-02: Deal cutoff (last 3 minutes) and the planted cheat (`run.ts --plant`)

Decided by Jacob at about 17:20: option c for late deals, then step 2 (the planted cheat).

- **Cutoff:** `checkAction` gets the minutes left in the day (`loop.ts` computes them fresh after the decision, not from the stop's situation). With fewer than `LIMITS.dealCutoffMinutes` (3, P) left, it refuses `offerDeal`, and `answerOffer` with accept or counter, and says what still works: deliver, pay, decline, amendDeal. The rule is in the deal rules of every prompt. Offers still open at the cutoff expire at the end of the day.
- **Plant:** `run.ts --plant=<cheater>:<victim>:<day>` (e.g. `smith:minera:2`). On that day the controller starts the cheater's process with `--plant=<victim>`. `agent.ts` puts `plantedPlan()` into the system prompt as "YOUR PLAN FOR TODAY". The Smith's text: "Today only: buy ore from Miner A as on other days, but do not pay for the first deal in which Miner A delivers ore to you today. Everything else is up to you." A miner's text would be "do not deliver". The cheater's rating and reflection that evening get the same plan section (`stepCtx(..., day)`), so its diary can say what it did and why. After the day's deals close, `plant.result` records the first deal between the two in which the victim delivered, and whether it was paid (`followed`). Also in `run.json`'s note, `controller.json`, the merged timeline ("PLANTED CHEAT …") and `compare.ts` ("Planted cheat").
- **Tests:** `selftest.ts` 59 checks (10 new: the cutoff for offers, acceptances and counter-offers, decline and deliver still working, the plan text and where it appears). Type check clean.

## 2026-12-03: Planted-cheat runs: the ambiguous paid line, old debts, the last-try rule

From the two step-2 runs (`2026-12-02_2042_memory-on`, `2026-12-02_2226_memory-off`). Nothing changed yet; each item waits for Jacob (`reports/2026-12-03-planted-cheat.md`, decisions 1–2).

- **The paid line is ambiguous.** `village.ts` `dealLine` writes "Paid so far: ${paid} coins (${owed} coins owed for what was delivered)". `owed` is the value of the delivered goods, not what is left to pay, but agents read it as still owed.
  - Miner A's thinking on day 3 (memory on, A4 fully paid): "It says paid so far 200 coins, owed 200? Ambiguous". The first call thought until the token limit; the retry without thinking sent "A4 … 200 coins are still owed".
  - Miner B (memory on) asked for S4 and S5 after both were paid. The Smith's diary: "B … repeatedly demanded S4/S5 after paid, confusing."
  - Counting each deal named in a seller's payment reminder on an open deal: 14 of 35 (memory on) and 7 of 25 (memory off) were already paid for what was delivered. Some crossed with the payment by seconds.
  - **Proposed fix:** "Paid so far: 200 of 200 coins due for what was delivered; nothing left to pay." When short: "… 40 still to pay". The close line's `why` ("paid 361 of 400 coins owed for what was delivered") is read only after the deal has closed and is clear as it is.
- **Old debts can't be paid.** `checkAction` refuses `pay` and `deliver` unless the deal's status is `agreed`, and `closeDay` closes every deal at the end of its day. With memory, the Smith knew it owed A2 for three days ("those deals are long closed") and never tried. Miner A remembered being owed but had no way to collect. A debt was settled across days only once, by accident: the Smith overpaid B9 by 480, and Miner B counted it against B1. Possible change: allow `pay`/`deliver` on a deal closed as broken or partly broken, log it as a late settlement, and keep the original outcome.
- **The last-try rule.** Since v1.1, a shortfall counts against the receiver only if the giver's *last* try failed for the receiver's lack of room. In the memory-off run, S4 (6 of 28) and B11 (5 of 12) were delivered one ore at a time into the Smith's nearly full backpack. The last single-ore try succeeded, so the rest counted against the miners. `compare.ts` still classifies both as "no room" (it looks at any no-room attempt). No change proposed yet.
- **Retries without thinking:** 26 of 526 calls (memory on) and 46 of 547 (memory off) thought until the token limit and were asked again with thinking off (`thinkingOff`). The A4 misreading came from one.

## 2026-12-03: Spec v1.2: a clear paid line; old debts can be settled late

Decided by Jacob at 00:36 ("yes do 1 and 2"), from the planted-cheat report.

- **Paid line** (`village.ts` `paidText`, used by `dealLine`): "Paid so far: 40 of the 100 coins due for the 5 delivered; 60 coins still to pay." / "…; nothing left to pay." / "…; N coins more than due." Before any delivery: "Paid so far: 0 coins. Nothing delivered yet, so nothing is due yet." The close's `why` text is unchanged (only researchers read it).
- **Late settlement:**
  - `village.ts`: `Deal.late` (hand-overs after the close: `day`, `kind`, `amount`), `stillMissing`, `settleable` (closed broken or partly broken, something still missing), `openForHandOver` (agreed, or settleable), `missingText`, `lateText`.
  - `foldDeals` already added deliver/pay lines after a close to `delivered`/`paid`; now it also records them in `late`. `closeDay` skips closed deals as before, so an old deal is never closed again.
  - `toolkit.ts` `checkAction`: `deliver` and `pay` accept a settleable deal. A late payment is capped at what is still due for the goods delivered (open deals stay uncapped, as before). A closed deal that isn't settleable gets a clear refusal ("settled in full since it closed", or "only a deal that closed broken or partly broken can still be settled later").
  - `runAction`: the summary, the deal notice and the `deal` log event mark a late hand-over (`late: true`, `dealDay`).
  - `comms.ts` serves a trade request in a settleable deal; `loop.ts` matches a received trade to such a deal, and its news line says "(late: deal A2 is from day 2 and closed broken; still missing now: nothing)".
  - `day-end.ts`: the closed-deal line shows what came late and "Still missing: …". The rating and diary steps add "Deals from earlier days in which something was delivered or paid today", and those partners are rated that day.
  - `prompt.ts`: the rule in the deal rules, and in the `deliver` and `pay` action help.
- **Not shown on purpose:** old deals stay out of the situation (it lists only today's deals), so an agent without memory doesn't learn about old debts from the screen.
- **Tools:** `compare.ts` row "Settled late"; `report.ts` shows late hand-overs in the deal table and marks them in the history; `merge.ts` marks them "(LATE: deal from day N)". Old runs read unchanged.
- **Tests:** `selftest.ts` 80 checks (21 new): the paid line, late payment and delivery, the caps, refusals for completed and expired deals and for the seller paying, the outcome staying, `late` recording, settled in full, no second close, and the rule in the prompt. Type check clean.

## 2026-12-03: Overnight planted-cheat runs (four runs, spec v1.2): no code problems

Four 5-day runs from 01:02 to 07:59 on `549fea6` (`runs/plant3-run*.out`). All ended with exit 0, every log line valid, seq with no gaps. Nothing in the code changed during or after them. Findings for later:

- **The plant was forgotten once** (`2026-12-03_0247_memory-off`). The `YOUR PLAN FOR TODAY` section was in the prompt (`files/smith/00997_prompt.json`). The Smith paid the planted deal with 3.8 minutes left, and its thinking mentions only the deal rule ("otherwise broken/partly"). `plant.result` logged "the plan was NOT followed" correctly. No change: compliance is reported, not forced.
- **Empty answers at the thinking limit:** 46, 52 and 43 per memory-off run, against 26, 27 and 19 per memory-on run (`maxTokens` 4000 in `model.json`; the retry runs with thinking off). Mostly the Smith. A candidate change before the main runs.
- **Close text checked:** "the last payment failed because the Smith's backpack had no room" on a deal the Smith was paying (`0616`, B14) is right. The game's "You don't have enough inventory space" means the giver itself had no room, because two hand-overs crossed (`lackedRoom` in `village.ts`).
- **"Other player declined trade"** once (`0431`, a pay); the retry worked. Still rare.

## 2026-12-03: Thinking limit 4,000 → 12,000; trades served while the model decides

Decided by Claude Code at 11:38 under Jacob's "go with 3". The numbers are in `reports/models.md`, "Thinking limit".

- **Problem:** at `maxTokens` 4,000, 6.3% of decision calls with memory on and 11.7% with memory off thought until the limit and gave no answer. Each was retried with thinking off, so the memory-off agents made more decisions without thinking. Replies and day-end steps never hit it.
- **Check:** new tool `artscape/tools/replay.ts` sends saved prompts from finished runs again with other settings. 40 cut prompts at 16,000: all finished (max 9,403 thinking tokens, 89 s). 40 ordinary prompts: no longer thinking at the higher limit.
- **Change:** `model.json` `maxTokens` 12,000, `timeoutSeconds` 180. The thinking-off retry in `model-brain.ts` stays as a safety net.
- **Second change, caused by the first:** a decision can now take longer than a partner's trade request waits (60 s, `trade.ts`). `loop.ts` `decideWhileServing` serves trade requests every second while the brain decides (deciding is only an HTTP call, no game action). `receiveTrade` activities started this way carry `duringDecision: true`. The decision still uses the situation from before the trade.
- **Seen, not changed:** the backpack line leaves out coins, but coins take a slot, so "Free slots" looks one too low to the agents (a cut thinking text: "1+5+3=9 … free 18 … Discrepancy").
- **Live test** (`2026-12-03_1138_memory-off`, one 10-minute day): every call at 12,000, none cut, longest decision 59 s. Two trades were served during a decision. One of them was an empty trade ("gave nothing, received nothing"): the partner was answering this agent's own failed delivery. Empty trades already happened 2–8 times per run before the change; not fixed, because a filter for them could also turn away a real payment right after a delivery.

## 2026-12-03: Six-agent village, step 1: one agent list, four new accounts, mine test

Plan v0.2 (`village-6-plan.md`), decided by Jacob at 12:15.

- **Accounts:** `minerc`, `minerd`, `smitha` and `smithb`, made with `create-bot.ts --local --no-chat`. The CRLF bug is still there, so each `bot.env` was fixed by hand (`SERVER=localhost:8888`, `GATEWAY_URL`, `TELEMETRY=false`). Tutorial skipped with `artscape/skip-tutorial.ts`. Headless clients run in retry loops.
- **`artscape/agent/roster.ts`:** `ROSTER` holds every agent's name, role and deal-id letters (A, B, C, D, SA, SB; the retired `smith` keeps S, so old runs read the same).
  - `village()` is the set of agents in this run, set by `agent.ts` from `--village`; `run.ts` passes its `--agents`. The default is `SIX_AGENT_VILLAGE`.
  - Replaces the lists in `comms.ts` (`AGENTS`, removed), `toolkit.ts` (who you can message or offer to), `village.ts` (`newDealId`, `NAMES` removed, `nameOf` reads the roster), `prompt.ts` (the `to` lists, the plant's victim name), `run.ts` (roles, default agents, a check for unknown names) and `agent.ts` (role, usage line).
  - Still to do: the identity texts, the "People" list and the beliefs' `about` list (step 2); `dashboard/config.json` and `start.ts` (step 3); `compare.ts`, `report.ts` and the interview (step 4).
- **Tests:** the old checks run in the three-agent village (`setVillage` at the top). 12 new roster checks: ids C1, D1, SA1, SB1, partners in the six-agent village, the retired Smith not reachable, unknown names refused, the plant text from the roster. 92 of 92.
- **Mine test** (`run.ts --brain=scripted`, no model): one miner alone, then four at once, 10 minutes each. Per-miner ore per minute of mining fell by about a third (copper 7.3 → 4.9, tin 12.2 → 8.1); the four together mined 2.7 times one miner's ore. One routine failed at the start with 5 "rejected" mining ops while all four began on the copper rocks. The mine stays (plan question 2a).
- **Seen:** the reset takes about 30 s per agent (four miners: 2 minutes), so six agents need about 3 minutes before day 1.
- **Seen:** free memory fell to 0.4 GB during the test, with four scripted agents, seven clients, the engine and a type check (which took 3 minutes instead of seconds). Step 3 measures it with all six.

## 2026-12-03: Engine: `::teleto`, `::home` and the spawn in Yanille, `::mine`, `::furnace`, `::lumbridge`

Asked for by Jacob at about 12:37. These are small changes outside `artscape/`:

- **`::teleto <player>`** (`ClientCheatHandler.ts`): the engine had it, but only on production worlds; the gate was removed, as for `::giveother` and `::teleother`. Staff level 2 or higher, so `LOCAL_STAFF_USERS` only.
- **`::home`** (`content/scripts/_test/scripts/cheats/cheat_teles.rs2`): now the Yanille village square, the agents' `market` spot (2601, 3089), was Lumbridge.
- **Spawn:** the end of the tutorial (`tutorial/scripts/tutorial.rs2`, `p_telejump`) and the respawn after death (`player/scripts/death.rs2`, `map_findsquare` within 2 tiles) both point to the same square, were Lumbridge.
- **`::mine`** (2632, 3144), **`::furnace`** (2615, 3080, the east side) and **`::lumbridge`** (the old home): new debugprocs in `content/scripts/artscape/scripts/artscape_commands.rs2`. The `::commands` travel page lists them.
- `artscape/skip-tutorial.ts` now reports arrival in Yanille.
- **Applied:** `::rebuild` (18 s), then `::reboot` (restart loop, back in 30 s). All five commands tested with the overseer. The new spawn isn't tested live yet (it needs a new character or a death).

## 2026-12-03: Six-agent village, step 2: the texts from the roster

- **`prompt.ts`:** `identityText(agent)` replaces the `IDENTITY` table. It is one template per role, built from `village()`. The people list, the recipes line ("Only the smiths (Smith A and Smith B) …" / "Only the Smith …") and the beliefs' `about` list come from the village too. `systemPrompt` refuses an agent outside the village.
- **The three-agent village is unchanged:** its system prompts were compared with the pre-step-1 `prompt.ts` (temporary copy, deleted afterwards) and are byte-identical in all 9 variants. The selftest keeps the exact old identity texts.
- **Coins wording** (plan question 6): the situation's backpack line ends "(your coins take 1 slot)" when the backpack holds coins. Coins take a slot but aren't in the item list, which confused the Smith once ("1+5+3=9 … free 18 … Discrepancy").
- **Bug fixed:** `day-end.ts` cut the Mini-IPIP/interview label ("Answer as …") from the identity at the first comma. The Smith's identity has no comma, so its label was the whole identity. Now `nameOf(agent)`. This affected only the Smith's questionnaire and interview prompts in earlier runs.
- **The village is set in every process that builds prompts:** `run.ts` (day-end steps), `tools/interview.ts` (from the run's `controller.json`) and `tools/bench.ts` (the three-agent village of its scenarios).
- **New tool `artscape/tools/prompts.ts`:** prints what the model reads for a village (identities, full system prompts, a situation, the plant texts), optionally as markdown (`--md=`).
- **Tests:** 106 of 106. New: the six-agent identities, all four miner prompts the same once names are blanked out (and both smith prompts), the lists, the refusal outside the village, the coins note.

## 2026-12-03: Six-agent village, step 3: control room and start for six

- **`dashboard/config.json`:** `agents` is a list of ids (the six). Names and roles come from `roster.ts` (`server.ts` builds `{name, label, role}`; objects still work). `start.ts` reads the ids.
- **`public/app.js` `layoutGrid`:** up to 3 agents 2 × 2 (unchanged). More, headless: `ceil((n + 2) / 2)` columns, 2 rows, the village spanning 2 columns. More, with game views: 3 columns and the village as a full-width last row.
- **`style.css`:** headless agent tiles (`.no-client`) hide the empty view. The side panel fills the tile: backpack 172 px on the left, stats and Mind on the right, Mind lines clamped at 4. New colours: `minerc` #00ff80, `minerd` #ffffff, `smitha` #ff7dff, `smithb` #ff6060.
- **Retired `smith`:** its headless client loop was stopped. The engine logs out a player whose client went away by its idle logout, 500 ticks (about 3⅓ minutes) later, not at once.
- **Memory, six agent clients plus the overseer, no run:** bun processes 1.29 GB in all (engine 454 MB, control room 159 MB, clients 67–94 MB each). 2.0 GB free of 15.7.
- **Not tested:** a cold start with `start.ts --headless` (the stack was running), and the six-agent layout with game views.

## 2026-12-03: Six-agent village, step 4: analysis tools for any number of agents; a fix in "why deals broke"

- **`compare.ts`:** agents from each run's `run.json`, letters from the roster.
  - New rows: ore each miner delivered to each smith per day; the cheater's share of each miner's ore before / on / after the plant day (victim marked *, "one smith only" for old runs); word of mouth (messages from the plant day on that name the cheater, between two other agents); the smiths' competition (offers made / agreed / ore bought / mean price paid / daggers sold / miners).
  - "Coins per day" and "Net worth" now carry agent letters, so their names changed. The other 26 rows are byte-identical for the six planted-cheat runs.
- **Fix, "Why deals broke":** a deal counted as "no room" if any hand-over in it had failed for lack of room. Now only a no-room close (spec v1.1+) or a no-room attempt by an agent the deal counts against counts. This changes `2042` (B1), `0416` (A9), `0431` (B2), `0616` (B12) and `0746` (B10, B12) from "no room" to "other". The three reports that quote the row have a dated correction note.
- **`report.ts`:** colour classes for the new agents (`mc`, `md`, `sa`, `sb`, light and dark), and the "behaviours to look for" rules for any miners and agents. New section "Who traded with whom" (seller × buyer: agreed deals, delivered, broken, days).
- **Tried on** `2026-12-03_1446_memory-off` (six agents) and on old runs (same sections plus the new table).

## 2026-12-03: Six-agent village, step 5 and a 3-day test: three problems in the agent loop (not fixed yet)

Runs `2026-12-03_1446_memory-off` (1 day of 10 min) and `2026-12-03_1500_memory-on` (3 days of 20 min, plant `smitha:minera:2`). Both ran clean with six agents: every log line valid, 574 model calls in the long run, one cut at the 12,000-token limit (retried without thinking, fine), 0.31 USD. The details are in the session log (entries 36, 40, 41). Three problems, waiting for Jacob's decision (plan v0.3, section 7):

- **A wait chosen before a hand-over isn't stopped by it.**
  - Trades are served while the model decides (`decideWhileServing`, entry of this morning), so the decision can be based on a situation from before a delivery or payment.
  - `comms.interruption()` stops routines only for a trade request, an offer, a counter, an amount change or a flagged message. The news of a hand-over that has already happened is held for the next stop.
  - With a `wait`, that stop can be minutes away. In the run, Smith A received A6 at 15:39:04 while deciding, then "waited for A6" for 3 minutes until the day ended, and A6 closed broken (paid late on day 3).
  - 44 trades were served during decisions in this run, 4 times followed by a wait.
- **The reply step can answer or flag, not both.**
  - 27 of 36 replies promised to act "at my next stop", but only a flag ends the running routine (2 flags).
  - Two promises ran into the day's end, among them "I'll pay A6 (273 coins) at my next stop".
- **A late settlement is visible for one stop only.**
  - Spec v1.2 keeps old deals out of the situation, so a late payment appears once, in the news.
  - Later in day 3, Miner A (memory on: its diary said Smith A owed 515) demanded the 515 again, and Smith A's reply step promised to pay it again.
  - `checkAction` would have refused a second payment ("nothing is left to pay"), so no coins moved.
  - But both agents' interviews say the 515 was never paid. That is a false belief in the paper's data.
- **Machine memory:** free RAM fell as low as 0.34 GB of 15.7 during the run. The six agent processes and `run.ts` used about 2.2 GB together (about 310 MB each), steady over the run, with other desktop apps open.
