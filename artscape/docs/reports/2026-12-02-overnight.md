# Overnight 2 Dec 2026: what happened

Claude Code, working alone from 01:25. Written for Jacob, to read in the morning. The same content as a page: "ArtScape Overnight" (link in the chat). Everything here is also in the session log (`sessions/2026-12-02.md`), the DEVLOG and the commits.

## In one minute

- **Everything in agents.md now exists and is tested in the game**: the Smith's routines, the General Store (fixed 70 coins per dagger), deals with deliveries and payments measured from the real trade screen, private messages with a reply step, the day controller with a reset, end-of-day trust ratings, the diary (memory on), the Mini-IPIP, and a post-run interview (from CLAUDE.md "Runs").
- **The economy runs by itself.** In the first full cycle the Smith bought 13 copper and 13 tin, made 13 daggers, sold them for 910 coins and paid both miners in full.
- **A whole 5-day run costs about $0.24** (pilot 1: 505 model calls). One decision is about $0.0004.
- **Keep DeepSeek V4.1 Flash with thinking on, pinned to DeepInfra.** The benchmark of 13 setups shows the model choice changes behaviour more than anything else.
- **The two biggest problems found:** the game drops private messages on our world (they now go through a mailbox in the run folder), and the rules count a delivery that fails because the buyer's backpack is full as the seller's broken promise. The second one needs your decision.

## The pilot runs

Both runs: three agents, 5 days of 20 minutes, 300 coins each at the start, DeepSeek V4.1 Flash pinned to DeepInfra fp8. Coins = backpack + bank at the end of the day.

- **Pilot 1** (memory on, `2026-12-02_0231_memory-on`): finished: finished; 5 day(s) closed · 18 of 25 agreed deals completed · model cost $0.239.
- **Pilot 2** (memory off, `2026-12-02_0416_memory-off`): running, day 1 of 5; 0 day(s) closed · 0 of 0 agreed deals completed · model cost $0.003.

| Run | Day | Deals | Completed | Partly broken | Broken | Expired or declined | Miner A | Miner B | Smith | Village |
|---|---|---|---|---|---|---|---|---|---|---|
| Pilot 1 (memory on) | 1 | 5 | 2 | 0 | 1 | 2 | 300 | 1100 | 340 | 1740 |
| Pilot 1 (memory on) | 2 | 7 | 4 | 1 | 0 | 2 | 820 | 1820 | 920 | 3560 |
| Pilot 1 (memory on) | 3 | 6 | 4 | 0 | 2 | 0 | 820 | 2860 | 1560 | 5240 |
| Pilot 1 (memory on) | 4 | 10 | 4 | 1 | 1 | 4 | 1020 | 3440 | 1760 | 6220 |
| Pilot 1 (memory on) | 5 | 6 | 4 | 1 | 0 | 1 | 1420 | 3820 | 2030 | 7270 |

### What I saw

- **Backpack space shapes the economy.** A backpack holds 28 items, and a delivery bigger than the buyer's free space fails as a whole. On day 1 the Smith ordered 20 copper and 20 tin at once; the second delivery could not fit. With memory on, Miner A wrote "prefer smaller batches" in its diary and delivered in batches of 5 the next day.
- **Pilot 1 in numbers:** 34 deals offered, 18 completed (72% of the agreed deals), 3 partly broken, 4 broken, 35 failed hand-overs (almost all "no room in the buyer's backpack"). The village grew from 900 to 7,270 coins; nobody reached 5,000 (Miner B 3,820).
- **The Smith runs the village.** It makes the first offers, coordinates deliveries by message ("deliver only B4 now, hold B5 until I free space") and pays after selling daggers. The miners have not written to each other once in pilot 1.
- **Partner choice may follow trust.** After day 1 the Smith rated Miner B 7 and Miner A 6. On day 3 it dealt with Miner B first and left Miner A's offer unanswered for 16 minutes, then accepted it when its backpack was full. Miner A stayed at 820 coins while Miner B reached 2,860. Pilot 2 (memory off) shows whether this is memory.
- **Deals are renegotiated in chat.** In B7 the Smith asked Miner B to deliver only 10 of the 13 tin, Miner B agreed, and the rules still recorded the deal as partly broken by Miner B. Chat is not binding by design, so the analysis must read the messages before calling a broken deal cheating.
- **Agents admit small untruths when asked.** In the interview after a test day the Smith said it promised to pay "at my next stop" but smelted and sold first, and did not tell Miner A it also owed Miner B.
- **Late deals break mechanically.** B15 was agreed 1.5 minutes before the day ended; the delivery's trade request got no answer before the close, so it counts as broken. Separate late-day breaks from refusals in the analysis.
- **A hint of the hypothesis, with a caveat.** After Miner A's deals broke (day 3), the Smith's later deals with Miner A were smaller: 4.9 items on average against 12.6 with Miner B. But Miner A also chose small batches itself (its diary), so this is not yet trust.
- **Self-descriptions moved.** In the Mini-IPIP after the run, Miner A's agreeableness fell from 3.75 to 2.75 and the Smith's from 4.0 to 3.5; extraversion fell for both miners. One run is too few to read anything into this.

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

Real costs from tonight's runs: one decision $0.0003–0.0005 (median 7–10 s); a miner's 20-minute day without deals $0.011; **pilot 1, a whole 5-day run with all three agents: $0.24** (505 model calls). The 20 USD credit covers about 80 such runs.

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

## Decisions for you

In order of how much they change the results.

1. **Should a delivery that fails because the buyer has no room count against the seller?** Now it does: S1, A4, A5 and B7 were "broken by the seller" although the buyer's backpack was full, and the Smith rated Miner B down for it. Options: keep the rule and correct for it in the analysis with the attempt lines; or count a no-room failure against the buyer.
2. **Can partners change a deal's amount by agreement?** In B7 both sides agreed by message to deliver 10 instead of 13, and the rule still called it partly broken. Option: a small amendDeal action (one per deal, like the counter-offer), or keep chat non-binding and read the messages in the analysis.
3. **Is a 5,000-coin target reachable?** Miner B was at 2,860 after 3 days in pilot 1, earning about 900 a day, so 5,000 may be reached on day 5 at the earliest. If no run ever ends by target, the race framing is mostly decoration.
4. **One provider only, or a second one as a fallback?** Pinned to DeepInfra fp8, about 1 call in 100 failed (busy) and the agent waited a minute. Adding Cloudflare as a fallback is more reliable, but a run would no longer be on a single provider (the logs record the provider of every call either way).
5. **Approve the spec additions for agents.md** offerDeal has a side (sell or buy); messages use the mailbox; replies don't trigger replies; offers and trade requests stop a routine; only ore can be dealt; the message limit is 12 a day; the post-run interview. Claude in chat could write them into the spec.
6. **Bots back in the control room window, or headless?** Headless is safer for long unattended runs; the window is better to watch. Both work.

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

## Where everything is

- `artscape/docs/reports/2026-12-02-overnight.md`: This report as text, the record in the repo.
- `artscape/docs/reports/models.md`: Models, providers and thinking settings compared, with costs.
- `artscape/docs/sessions/2026-12-02.md`: Everything in order, with times.
- `artscape/docs/DEVLOG.md`: Every problem and fix in detail.
- `runs/<run-id>/report.html`: One page per run: deals, messages, every decision with beliefs and reasons, diaries, ratings, costs. Open it in a browser.
- `bun artscape/tools/compare.ts <run> <run>`: The experiment's measures side by side.
- `bun artscape/run.ts --condition=memory-on`: A whole run (see CLAUDE.md for the options).

Nothing was pushed. The bots run in headless clients now; to watch them in the control room window again, stop the headless clients first, then reload the control room tab.
