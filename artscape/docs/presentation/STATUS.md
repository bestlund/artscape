# ArtScape: status on 17 Dec 2026

Written by Claude Code from the session logs, `DEVLOG.md`, the run logs and the tools. Nothing has run since 3 Dec: the newest run folder is from 3 Dec, and the OpenRouter account shows no spending since then (3.53 of 20 USD used in total). The other pack files hold the details: `runs.csv`, `results.csv`, `quotes.md`, `totals.md`, `finish-plan.md` and `screenshots.md`.

## What's built (date it first worked)

| Part | First worked |
|---|---|
| Local game: the rs-sdk / LostCity engine, gateway and bot clients, run on this machine only | 21 Oct |
| Agent accounts and a trade between two bots | 19 Nov |
| Home area in Yanille: mine, bank, furnace and anvil (20 Nov), the General Store that buys daggers for 70, and the `::artreset` reset (2 Dec) | 20 Nov / 2 Dec |
| Logger: typed JSONL per agent, merged into one timeline | 20 Nov |
| Agent loop: stop → BDI decision → coded routine → outcome; scripted brain, then the model | 1 Dec |
| Control room (live map, feed, stats, in-game commands) and `start.ts` (everything in one command) | 1 Dec |
| Model: DeepSeek V4.1 Flash through OpenRouter, pinned to one provider, with a spending limit | 1–2 Dec |
| Messages through a mailbox file (in-game private messages don't arrive on a local world) | 2 Dec |
| Deal ledger: offer, one counter-offer, deliver, pay, day-end close (completed / partly broken / broken) | 2 Dec |
| End of day: ratings 1–7 (both conditions), diary (memory on); Mini-IPIP at the start and end; interview after the run | 2 Dec |
| Run controller `run.ts`: days, reset, the memory flag, the planted cheat (`--plant`) | 2 Dec |
| Reading tools `report.ts` and `compare.ts`; model benchmark `bench.ts` | 2 Dec |
| Deal rules v1.1 (change an amount; a full backpack counts against the receiver) | 2 Dec 16:20 |
| Deal rules v1.2 (a clear paid line; old debts can be settled late) | 3 Dec 00:36 |
| Thinking limit 12,000; trades served while the model decides | 3 Dec 11:51 |
| Engine commands `::teleto`, `::home` and the spawn in Yanille, `::mine`, `::furnace` | 3 Dec |
| Six-agent village: 4 miners, 2 smiths, every tool for any number of agents; `prompts.ts`, `replay.ts` | 3 Dec |

## Tested live, and not yet

**Tested:**
- 35 game runs: 22 development runs, 4 baseline pilots, 7 planted-cheat runs (1 aborted) and 2 six-agent tests. 11 are valid for results.
- The three-agent village over 5 days, in both conditions, with and without a plant.
- The six-agent village: one 1-day run without memory, and one 3-day run with memory and the plant.
- The benchmark (314 calls) and the replay tool (120 calls).
- In total: 7,180 model calls for 3.53 USD.

**Not tested yet:**
- Fixes 1–4 (not written yet).
- A 5-day six-agent run, and a six-agent memory-off run longer than one 10-minute day.
- The six-agent pilot pair, and the planted cheat in any pair other than Smith → Miner A.
- A cold start of everything with `start.ts` after a reboot, and the six-agent control room with game views (it ran headless).

## Known problems

1. **A wait chosen before a hand-over isn't stopped by it.** A decision can be based on a situation from before a delivery. Smith A "waited for A6" until the day ended, and A6 broke.
2. **Replies that promise.** 27 of 36 replies said "at my next stop", but a reply can't also stop the running routine.
3. **A late payment drops out of view.** Smith A paid the 515, yet both interviews say it was never paid. That is a false belief in the data.
4. **The word-of-mouth measure** counts ordinary business messages (4 of 4 in the six-agent run).
5. **Machine memory:** free RAM fell to 0.34 GB in the six-agent run (six agent processes, about 2.2 GB).
6. **The provider ignores the thinking budget.** A call cut at the limit is retried once without thinking. That happened 1–52 times per result run; it works, but it is logged and should be reported.
7. **The 5,000 target was reached once in 35 runs:** Miner A in `0431`, on day 5. Other runs end after day 5.

Problems 1–3 are the "three loop problems" of 3 Dec. Fixes 1–4 are planned in `finish-plan.md`.

## Open decisions (village-6-plan v0.3; recommendation first)

1. **A wait before a hand-over:** a wait stops when one of the agent's deals had a hand-over since its last stop (about 4 extra stops per run).
2. **Replies that promise:** a reply can answer and stop the routine at once.
3. **A late payment:** an old deal settled today stays in "Your deals today" for the rest of the day, in both conditions.
4. **Word of mouth:** count only messages that name the cheater with a payment or trust word, and list them for reading by hand.
5. **Memory:** close desktop apps during runs and keep sampling.
6. **Target:** keep 5,000 for the pilot and decide after it.
7. **Order:** fixes 1–4, then a 10-minute live check, then the pilot pair.

Not in v0.3 but needed:
- **The paper deadline**, which sets how many main runs fit (`finish-plan.md`).
- **Plant pairs 3–5 of the rota**, which are proposed but not decided.

## Not written in the other files until today

- **A correction:** in `0102`, Miner A's mean deal size on days 3–5 is 11.3 ore, not 12.4 (and the mean price 22.7, not 22.4). The report missed deal S5. The conclusion holds. A note was added to `reports/2026-12-03-planted-cheat-overnight.md`.
- **A correction:** the benchmark cost 0.13 USD, not "about 0.25".
- **Cost:** a 3-agent 5-day run costs 0.27 USD on average (0.22–0.30) and takes about 104 minutes. A 6-agent 5-day run is estimated at 0.52 USD.
- **No miner ever messaged another miner**, in any of the 35 game runs.
- **No agent paid or delivered less on purpose without the plant.** Checked: 318 payments and 343 deliveries in the 11 result runs.
- **Memory made Miner A cautious even with no plant.** Its deal size on days 3–5 was 8 and 10 with memory against 14.3 and 19.7 without, in the four pilots.
- **The village was not richer with memory:** net worth at the end was 11,338 on average with memory and 11,290 without, over 5 runs each.
- **The Smith disobeyed the plant on its own** in `0247`. It paid the deal 56 seconds after naming the instruction (`quotes.md`, quote 2).
