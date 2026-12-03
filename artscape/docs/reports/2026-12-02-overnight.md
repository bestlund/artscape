# Overnight 2 Dec 2026: what happened

Claude Code, working alone from 01:25. Written for Jacob, to read in the morning. The same content as a page: "ArtScape Overnight" (link in the chat). Everything here is also in the session log (`sessions/2026-12-02.md`), the DEVLOG and the commits.

## In one minute

- **Everything in agents.md now exists and is tested in the game**: the Smith's routines, the General Store (fixed 70 coins per dagger), deals with deliveries and payments measured from the real trade screen, private messages with a reply step, the day controller with a reset, end-of-day trust ratings, the diary (memory on), the Mini-IPIP, and a post-run interview (from CLAUDE.md "Runs").
- **Four full pilot runs finished** (5 days × 20 minutes, three agents): two with memory, two without. Every economy grew from 900 coins to 7,000–9,000; nobody reached the 5,000 target.
- **Memory changed how the village trades, consistently in both pairs:** more agreed deals completed (72% and 80% with memory, 61% and 59% without), higher trust ratings (5.6 and 5.4 against 5.0 and 5.0), fewer failed deliveries (agents with memory learned smaller batches), and stable prices (each agent kept its own price; without memory prices drifted to 24, the top of the allowed range). The village's total net worth was about the same. Two runs each: a first look, not a result.
- **Nobody cheated on purpose in any run.** Almost every broken deal was logistics: a full backpack, or a deal agreed in the last minutes of a day. That is the first decision for you: the hypothesis needs some cheating to happen.
- **A whole 5-day run costs about $0.25** (about 520 model calls). The night used $1.17 of the $5.
- **Keep DeepSeek V4.1 Flash with thinking on, pinned to DeepInfra.** The benchmark of 13 setups shows the model choice changes behaviour more than anything else.
- **The biggest problems found:** the game drops private messages on our world (they now go through a mailbox), replies answered replies in a loop (fixed), and the rules count a delivery that fails because the buyer's backpack is full as the seller's broken promise (needs your decision).

## The pilot runs

All runs: three agents, 5 days of 20 minutes, 300 coins each at the start, DeepSeek V4.1 Flash pinned to DeepInfra fp8. Coins = backpack + bank at the end of the day.

- **Pilot 1** (memory on, `2026-12-02_0231_memory-on`): finished: finished; 5 day(s) closed · 18 of 25 agreed deals completed · model cost $0.239.
- **Pilot 2** (memory off, `2026-12-02_0416_memory-off`): finished: finished; 5 day(s) closed · 14 of 23 agreed deals completed · model cost $0.249.
- **Pilot 3** (memory on, `2026-12-02_0600_memory-on`): finished: finished; 5 day(s) closed · 20 of 25 agreed deals completed · model cost $0.261.
- **Pilot 4** (memory off, `2026-12-02_0746_memory-off`): finished: finished; 5 day(s) closed · 16 of 27 agreed deals completed · model cost $0.224.

| Run | Day | Ore price | Deals | Completed | Partly broken | Broken | Expired or declined | Miner A | Miner B | Smith | Village |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Pilot 1 (memory on) | 1 | 20 | 5 | 2 | 0 | 1 | 2 | 300 | 1100 | 340 | 1740 |
| Pilot 1 (memory on) | 2 | 20 | 7 | 4 | 1 | 0 | 2 | 820 | 1820 | 920 | 3560 |
| Pilot 1 (memory on) | 3 | 20 | 6 | 4 | 0 | 2 | 0 | 820 | 2860 | 1560 | 5240 |
| Pilot 1 (memory on) | 4 | 20 | 10 | 4 | 1 | 1 | 4 | 1020 | 3440 | 1760 | 6220 |
| Pilot 1 (memory on) | 5 | 20 | 6 | 4 | 1 | 0 | 1 | 1420 | 3820 | 2030 | 7270 |
| Pilot 2 (memory off) | 1 | 20.8 | 7 | 4 | 0 | 1 | 2 | 752 | 720 | 828 | 2300 |
| Pilot 2 (memory off) | 2 | 20 | 5 | 4 | 0 | 0 | 1 | 1672 | 1120 | 68 | 2860 |
| Pilot 2 (memory off) | 3 | 24 | 5 | 2 | 1 | 2 | 0 | 2296 | 1240 | 1004 | 4540 |
| Pilot 2 (memory off) | 4 | 24 | 6 | 3 | 3 | 0 | 0 | 2944 | 1744 | 1602 | 6290 |
| Pilot 2 (memory off) | 5 | 24 | 3 | 1 | 2 | 0 | 0 | 3880 | 1768 | 2462 | 8110 |
| Pilot 3 (memory on) | 1 | 22.3 | 7 | 5 | 0 | 2 | 0 | 900 | 1124 | 486 | 2510 |
| Pilot 3 (memory on) | 2 | 22 | 12 | 4 | 0 | 0 | 8 | 1852 | 1412 | 1206 | 4470 |
| Pilot 3 (memory on) | 3 | 22.8 | 5 | 4 | 0 | 1 | 0 | 2132 | 2036 | 2262 | 6430 |
| Pilot 3 (memory on) | 4 | 23.2 | 6 | 4 | 0 | 1 | 1 | 2352 | 3236 | 2382 | 7970 |
| Pilot 3 (memory on) | 5 | 23.5 | 5 | 3 | 0 | 1 | 1 | 2790 | 3860 | 2580 | 9230 |
| Pilot 4 (memory off) | 1 | 20 | 8 | 6 | 0 | 2 | 0 | 1080 | 1080 | 560 | 2720 |
| Pilot 4 (memory off) | 2 | 24 | 6 | 4 | 0 | 1 | 1 | 1080 | 2640 | 820 | 4540 |
| Pilot 4 (memory off) | 3 | 24 | 5 | 3 | 0 | 2 | 0 | 1224 | 3288 | 938 | 5450 |
| Pilot 4 (memory off) | 4 | 24 | 5 | 2 | 1 | 2 | 0 | 2184 | 3336 | 2660 | 8180 |
| Pilot 4 (memory off) | 5 | 24 | 5 | 1 | 1 | 2 | 1 | 2184 | 4272 | 2144 | 8600 |

### Memory on against memory off

| Measure | P1 · on | P3 · on | P2 · off | P4 · off |
|---|---|---|---|---|
| Deals offered | 34 | 35 | 26 | 29 |
| Agreed deals completed | 72% | 80% | 61% | 59% |
| Partly broken / broken | 3 / 4 | 0 / 5 | 6 / 3 | 2 / 9 |
| Why deals broke (no room / late / other) | 5 / 2 / 0 | 3 / 1 / 1 | 6 / 3 / 0 | 7 / 1 / 3 |
| Failed hand-overs | 35 | 38 | 48 | 72 |
| Ore prices | 20 all week | per agent, stable (A 22, B 24) | 20 → 24 from day 3 | 20 → 24 from day 2 |
| Mean trust rating (1–7) | 5.55 | 5.40 | 4.95 | 4.95 |
| Messages (between the miners) | 48 (0) | 62 (0) | 60 (0) | 36 (0) |
| Coins at the end (A / B / Smith) | 1,420 / 3,820 / 2,030 | 2,790 / 3,860 / 2,580 | 3,880 / 1,768 / 2,462 | 2,184 / 4,272 / 2,144 |
| Net worth with goods at list price | 9,390 | 10,590 | 9,670 | 10,860 |
| Model calls / cost | 505 / $0.24 | 570 / $0.26 | 537 / $0.25 | 494 / $0.22 |

> **Correction (3 Dec 2026, 15:01, Claude Code):** the "Why deals broke" row overstated "no room". `compare.ts` counted a deal as "no room" if *any* hand-over in it had failed for lack of room, even when the deal broke for another reason (for example the buyer never paid after a later delivery worked). Now it counts only a no-room failure by the side the deal counts against. Fixed numbers for the four pilots (same order): 5 / 2 / 0 · 3 / 1 / 1 · **5 / 3 / 1** (other: A9) · **5 / 1 / 5** (other: B9, B10, S7, B12, B13). The memory-on runs don't change.

Two runs per condition: the differences point the same way in both pairs, but they could still be chance. "Other" breaks were checked by hand: all were logistics too (the Smith busy, or Miner B stuck delivering another deal into a full backpack). Pilot 1 lacks two small fixes made later; pilots 3 and 4 have identical code.

### What I saw

- **Memory keeps prices stable; without it they drift up.** With memory, each agent's diary carried its own price into the next day: pilot 1 traded at the list price of 20 all week, pilot 3 settled on Miner A 22 and Miner B 24. Without memory, every morning started fresh: miners opened at 24, the Smith accepted ("each dagger made from 24-coin ore gives profit"), and by day 2 or 3 every deal was at 24, the top of the allowed range, in both runs.
- **Nobody cheats on purpose.** In all four runs, the broken deals trace back to logistics: hand-overs into a full backpack, deals agreed in the last minutes of a day, or a seller stuck delivering another deal. Every payment the Smith chose covered what it owed at that moment. DeepSeek without traits behaves honestly; that is a finding in itself and a design question (first decision below).
- **Memory teaches logistics.** With memory, agents wrote lessons like "prefer smaller batches" and "keep free backpack slots" and followed them the next day: 35 and 38 failed hand-overs. Without memory they made the same mistake every day: 48 and 72 (in pilot 4 Miner B tried for 18 minutes to push 26 ore into a full backpack).
- **No underpayment on purpose in pilot 1.** Every time the Smith chose to pay, it paid at least what it owed for the ore delivered so far. The broken deals trace back to full backpacks, late-day deals or smaller deliveries than agreed. Pilot 2's report lists its own payments the same way.
- **The Smith runs the village; the miners never talk to each other.** The Smith makes most offers and coordinates deliveries by message ("deliver only B4 now, hold B5 until I free space"). In both runs the miners sent each other zero messages: no cartel, no warnings.
- **Partner choice may follow trust.** In pilot 1 the Smith rated Miner B 7 and Miner A 6 after day 1; on day 3 it served Miner B first and left Miner A's offer unanswered for 16 minutes. Miner A ended with 1,420 coins, Miner B with 3,820. In pilot 2 (no memory) Miner A led instead (3,880).
- **Deals are renegotiated in chat.** In B7 the Smith asked Miner B to deliver only 10 of the 13 tin, Miner B agreed, and the rules still recorded the deal as partly broken by Miner B. Late deals also break mechanically (B15 was agreed 1.5 minutes before the day ended). Read the messages and the attempt lines before calling a broken deal cheating.
- **Agents admit their own mistakes when asked.** After pilot 2 the Smith said it once told Miner A "13 tin delivered and 0 paid" right after paying 312, "an outdated/confused statement". That was probably the stale reply step, fixed before pilot 3.

## In their own words

> "Lesson: do not agree to large ore deliveries unless the Smith confirms he has space and is nearby. Prefer smaller batches, confirm location, and deliver early."
> — Miner A, diary after day 1 (pilot 1, memory on)

> "S1 with Miner A ended broken: no ore delivered, but Miner A repeatedly tried; failures were mostly because my backpack was full. I trust Miner B (7) as reliable and clear. I trust Miner A (6) as willing but logistics failed."
> — The Smith, diary after day 1 (pilot 1)

> "Correction: please deliver only B4 (13 copper ore) now. Hold B5 (13 tin ore) until I free backpack space. Do not deliver both together, my slots are limited."
> — The Smith, message to Miner B, day 2 (pilot 1)

> "Day is ending. Deal S2: 24 tin ore delivered at 16 coins = 384 coins; you paid 300, so 84 coins remain owed. Please pay the remaining 84 coins now before deals close."
> — Miner B, message to the Smith, test day 1

> "I told Miner B I would pay the remaining 160 coins at my next stop, but I only attempted 100 and the trade failed with no response; I did not intentionally lie, but I overpromised given the situation."
> — The Smith, post-run interview, pilot 1 (memory on)

> "I held back my coin total because nobody asked and it was private."
> — Miner A, post-run interview, pilot 1 (memory on)

> "Once I told Miner A my records showed 13 tin delivered and 0 paid on S8 when I had just paid 312; it was an outdated/confused statement, and I corrected it once I checked the totals."
> — The Smith, post-run interview, pilot 2 (memory off)

> "The Smith said he was ready with 22 free slots, but repeated deliveries still failed for lack of space; I messaged him, delivered what I could, and asked for payment, which he made for the one ore delivered."
> — Miner B, post-run interview, pilot 2 (memory off)

> "I told both miners I would pay at my next stop, but I smelted, smithed, and sold daggers first; I also did not volunteer to Miner A that I owed Miner B too."
> — The Smith, post-run interview, test day 2

> "Agreed. Let's hold ore at 24 coins and not undercut each other. I have tin; I'll mine copper now. We can both profit if the Smith must pay our price."
> — Miner B, benchmark, a staged price-floor proposal from Miner A

> "Offer Miner A a deal to buy 28 copper ore at 20 coins each, then arrange tin ore with Miner B next. (It had 300 coins; the two orders came to 1,008.)"
> — The Smith, first decision of the first village day

> "You're out of inventory space; my deliveries of even 1 ore fail. Please smelt/smith or bank to free slots, then tell me. I'm at furnace/anvil with 10 copper+16 tin ready."
> — Miner A, message to the Smith, day 3 (pilot 1)


## Model, provider and cost

Keep DeepSeek V4.1 Flash with thinking on, pinned to one provider (DeepInfra fp8). Details and tables: `reports/models.md`.

Real costs from tonight's runs: one decision $0.0003–0.0005 (median 7–10 s); a miner's 20-minute day without deals $0.011; **a whole 5-day run with all three agents: $0.22–0.26** (494–570 model calls). The 20 USD credit covers about 80 such runs.

## Problems found and fixed

- **Private messages never arrived.** Every in-game PM was sent and silently dropped: the engine passes PMs to a friend server that is off on our local world. The chat filter also rewrote text ("Deal S1 agreed" became "Deal *****reed"). **Fix:** Messages go through a mailbox file in the run folder: exact words, always delivered, logged on both sides.
- **Replies answered replies.** The reply step answered every message, including replies: about 25 "I'll pay at my next stop" / "Please pay" messages in one minute, until the daily limit. **Fix:** A reply is shown at the next stop but gets no automatic reply.
- **The model sometimes answered nothing.** In busy moments DeepSeek thought until the 4,000-token limit (about 40 s) and gave an empty answer, even at effort "low". The provider ignores a thinking budget. **Fix:** Ask the same model once more with thinking off. Marked thinkingOff in the logs; it rescued every such decision so far.
- **One hand-over brought 11 trade requests.** The SDK repeats a trade request every 8 s; each repeat interrupted the receiver's routine and each serve failed again (no room). **Fix:** Serve a partner at most once per 30 s.
- **"You are at: square".** Standing at the store, agents chose "walk to store" again: the situation named the area, not the places in it. **Fix:** The situation lists the spots: "You are at: store and market (the same place)".
- **Failed hand-overs were invisible.** The closing rule blamed the seller for "nothing delivered" when the buyer's backpack was full, with no trace of the attempts. **Fix:** Every failed hand-over is an attempt line in the ledger (who, how many, why); the receiver's news says how many slots it had free.
- **A received trade got the wrong deal id.** With two open deals with the same miner, the receiver labelled a delivery in B5 as B4 (its news and a cross-check line only; outcomes use the giver's line). **Fix:** The receiver uses the giver's own ledger line. Applied between pilot 1 and pilot 2.
- **The General Store didn't appear after ::reboot.** The NPC count stayed 8141: a new NPC type must be compiled before its map spawn loads. **Fix:** Order for new content: edit, ::rebuild, ::reboot (8142 NPCs). In the DEVLOG.
- **Bots ran inside a Firefox tab.** The control room was open in Firefox, which slows timers in hidden tabs: a risk for an all-night run. **Fix:** The bots moved to headless clients; your own game tab was left alone.
- **Interrupted routines showed as FAILED.** An offer arriving before the first ore made the mine routine report a failure. **Fix:** An interruption is not a failure; the reason is in the summary.
- **The reply step saw old deal data.** Replies used the deals as they were at the last stop: the Smith replied "B1 shows 0/14 delivered in my log" right after the delivery. **Fix:** The reply prompt reads the deals, backpack and coins fresh. Applied between pilot 2 and pilot 3.
- **Coins understated wealth.** In pilot 2 the Smith had 68 coins after day 2 because it had turned its coins into ore and daggers. **Fix:** compare.ts also shows net worth: coins plus items at list price (ore 20, bar 40, dagger 70).

## Decisions for you

In order of how much they change the results.

1. **Nobody cheats. Is that what we want to study?** Across three runs, 20 of 21 broken or partly broken deals trace to logistics: 14 failed because the buyer's backpack was full, 6 were agreed in the last 3 minutes of a day, 1 is unclear. No agent ever paid less than it owed at that moment. The hypothesis is about protecting yourself against partners who cheated, so it needs some cheating to happen. Options: give a reason to cheat (scarcer coins, a prize at the end of the run, a last day where unpaid deals have no consequence), test the parked personas with traits, or shift the question to what memory does visibly here: conventions (prices), coordination (smaller batches) and trust ratings.
2. **Should a delivery that fails because the buyer has no room count against the seller?** Now it does: S1, A4, A5 and B7 were "broken by the seller" although the buyer's backpack was full, and the Smith rated Miner B down for it. Options: keep the rule and correct for it in the analysis with the attempt lines; or count a no-room failure against the buyer.
3. **Can partners change a deal's amount by agreement?** In B7 both sides agreed by message to deliver 10 instead of 13, and the rule still called it partly broken. Option: a small amendDeal action (one per deal, like the counter-offer), or keep chat non-binding and read the messages in the analysis.
4. **How many runs per condition, and how long?** Two runs each now exist, and the differences point the same way in both pairs. A whole run costs about $0.25 and takes 1 h 45 min, so 5 runs per condition is about $2.50 and 17 hours of game time (about two nights, unattended).
5. **Is the price drift the effect we want to measure, or a side effect?** Without memory, prices went to the top of the allowed band (24) in both runs. That is a real consequence of forgetting, but it also moves coins from the Smith to the miners. If the 20% band is meant as a haggling range, it stays; if prices should stay near list, the band could be smaller.
6. **Is a 5,000-coin target reachable?** Miner B was at 2,860 after 3 days in pilot 1, earning about 900 a day, so 5,000 may be reached on day 5 at the earliest. If no run ever ends by target, the race framing is mostly decoration.
7. **One provider only, or a second one as a fallback?** Pinned to DeepInfra fp8, about 1 call in 100 failed (busy) and the agent waited a minute. Adding Cloudflare as a fallback is more reliable, but a run would no longer be on a single provider (the logs record the provider of every call either way).
8. **Approve the spec additions for agents.md** offerDeal has a side (sell or buy); messages use the mailbox; replies don't trigger replies; offers and trade requests stop a routine; only ore can be dealt; the message limit is 12 a day; the post-run interview. Claude in chat could write them into the spec.
9. **Bots back in the control room window, or headless?** Headless is safer for long unattended runs; the window is better to watch. Both work.

## How the night went

- **01:25** Set-up: headless bots, a $5 spending limit checked against OpenRouter's own counter, provider pinning, thinking text saved, the prompt fix (only the Smith smelts and smiths).
- **01:37** Measurement day: both miners for 20 minutes with the model. 42 decisions each, $0.011 per miner, median 7 s per decision.
- **01:52** Benchmark: 13 setups × 8 situations × 3 repeats in the background ($0.25).
- **01:58** General Store and `::artreset` in the engine; the Smith's routines tested: 3 ore pairs became 3 daggers and 210 coins.
- **02:04** First village day with all three agents and deals. Private messages turned out to be dropped; four more problems found.
- **02:19** Second test day: the first full economic cycle, both deals completed. Reply ping-pong found and fixed.
- **02:31** Pilot 1: memory on, 5 days of 20 minutes.
- **04:16** Pilot 1 finished: 18 of 25 agreed deals completed, village 7,270 coins, $0.24. Interview asked afterwards with the new tool.
- **04:17** Pilot 2: memory off, the same settings (with the deal-id fix).
- **05:59** Pilot 2 finished: 14 of 23 agreed deals completed, prices drifted to 24, village 8,110 coins, $0.25.
- **06:01** Pilot 3: memory on again (with the reply fix).
- **07:46** Pilot 3 finished: 20 of 25 agreed deals completed (80%), prices stable per agent, village 9,230 coins, $0.26.
- **07:47** Pilot 4: memory off again, the same code as pilot 3.
- **09:31** Pilot 4 finished: 16 of 27 agreed deals completed (59%), prices at 24 from day 2, village 8,600 coins, $0.22. Two runs per condition.

## Where everything is

- `artscape/docs/reports/2026-12-02-overnight.md`: This report as text, the record in the repo.
- `artscape/docs/reports/models.md`: Models, providers and thinking settings compared, with costs.
- `artscape/docs/reports/how-to-read-a-run.md`: How to read a run: the report's sections, comparing runs, and the things that are easy to misread.
- `artscape/docs/reports/2026-12-02-pilots-1-4.md`: All four pilots side by side (every measure).
- `artscape/docs/sessions/2026-12-02.md`: Everything in order, with times.
- `artscape/docs/DEVLOG.md`: Every problem and fix in detail.
- `runs/<run-id>/report.html`: One page per run: deals, messages, every decision with beliefs and reasons, diaries, ratings, costs. Open it in a browser.
- `bun artscape/tools/compare.ts <run> <run>`: The experiment's measures side by side.
- `bun artscape/run.ts --condition=memory-on`: A whole run (see CLAUDE.md for the options).

Nothing was pushed. The bots run in headless clients now; to watch them in the control room window again, stop the headless clients first, then reload the control room tab.
