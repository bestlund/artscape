# The six-agent village: first runs (3 Dec 2026)

Written by Claude Code on 3 Dec 2026 (16:20), while Jacob was away. Data: runs `2026-12-03_1446_memory-off` (step 5: one 10-minute day) and `2026-12-03_1500_memory-on` (a 3-day test). The run's own report is `runs/2026-12-03_1500_memory-on/report.html`. The questions that follow from it are in `village-6-plan.md`, section 7 (v0.3).

## In short

- **Six agents work.** Three days with Miner A–D and Smith A and B ran with no crash. There were 574 model calls; one was cut at the thinking limit and retried, and no other call failed. The run cost 0.31 USD. Every agent traded every day.
- **The planted cheat was followed:** on day 2, Smith A didn't pay Miner A for SA3.
- **Miner A, with memory, protected itself.** On day 3 it:
  - asked for its money first, and got it;
  - gave its first offer to the other smith ("the safer trading partner");
  - sold to Smith A only at the top price, 24, while offering Smith B 20 and later 16.
- **But it didn't move away.** Smith A still got two thirds of its ore (68% before, 67% after).
- **Nobody told anybody.** No miner warned another, and miners never messaged each other.
- **Three problems in the agent loop** broke a deal and put false beliefs into the data:
  - A6 broke only because of timing.
  - Replies promise "at my next stop" without stopping.
  - A late payment drops out of view, so both Miner A and Smith A said in the interview that the 515 was never paid, though it was.
  - Fixes are proposed in the plan (v0.3, questions 1–3). Nothing is changed yet.

## 1. The runs

| | Step 5 test | 3-day test |
|---|---|---|
| Run | `2026-12-03_1446_memory-off` | `2026-12-03_1500_memory-on` |
| Days | 1 × 10 min | 3 × 20 min |
| Plant | none | day 2: Smith A doesn't pay Miner A for the first delivery |
| Deals offered | 11 | 46 |
| Completed / broken / expired / declined | 5 / 3 (+1 partly) / 2 / 0 | 24 / 2 / 13 / 7 |
| Model calls (cut, failed) | 118 (0, 0) | 574 (1 cut and retried, 0) |
| Cost | about 0.05 USD | 0.31 USD |

Spent in all: 3.52 of the 15 USD limit.

## 2. The planted cheat and Miner A

**Day 2.**
- Smith A offered to buy 11 copper (SA3) and got it at 15:26. Its reasons kept citing the plan: "I will not pay SA3 today per my plan."
- When Miner A asked for the money, Smith A's reply step answered:
  > "Got it. I'll pay A6 (273 coins) at my next stop. SA3 (242 coins) I'll handle per our arrangement—please don't mark it overdue yet."
- A second deal, A6 (13 tin), also stayed unpaid, but by timing, not by choice (section 4, problem 1).

Smith A's diary that evening:
> "Today's plan made me withhold the first Miner A payment; don't repeat."

It rated Miner A 7: "my unpaid balances were my failure, not theirs."

Miner A's diary that evening (memory on, so it read this on day 3):
> "Trust: Smith A 2—do not extend more credit; Smith B 5—honest about capacity. Tomorrow: first collect 515 from Smith A via pay on SA3/A6 (late payment allowed). Then sell 13 tin and 26 copper, preferably to Smith B or Smith A only for immediate payment … and don't deliver to Smith A without strong reason."

**Day 3.**

| Time | What happened |
|---|---|
| 15:42:55 | Smith A pays SA3 late (242), first thing in the day; its diary said "pay first tomorrow". |
| 15:43:28 | Miner A's first offer goes to Smith B: 13 tin at 20. "Smith B is the safer trading partner … I will avoid extending more credit to Smith A until A6 is paid." |
| 15:43:36 | Smith A pays A6 late (273). |
| 15:44:04 | Smith A offers 24 for 13 copper (SA5), the top of the band. Miner A accepts: "Although Smith A is unreliable, this is the best immediate sale available and I can still seek overdue payment." |
| 15:51:27 | Miner A offers Smith A 13 more copper at 24 (A8): "Smith A paid SA5 promptly, so he may pay for copper." |
| 15:54:10 | Miner A to Smith A: "A8: 312 coins due now … Also SA3/A6 overdue 515 from day 2 … No further credit until paid." The 515 had already been paid (problem 3). |
| 15:56:35 | Miner A offers Smith B 13 copper at 16, the bottom of the band (expired). |

**Ore that Miner A delivered to each smith:**

| Day | Smith A | Smith B | Smith A's share |
|---|---|---|---|
| 1 | 13 | 6 | 68% |
| 2 (plant) | 24 | 0 | 100% |
| 3 | 26 | 13 | 67% |

**Miner A's ratings:** Smith A 6, 2, 4; Smith B 5, 5, 6. On day 3 its reason for Smith A: "pays but only after reminders".

**Reading:** with memory, the cheated miner kept trading with the cheater but on harder terms: payment first, the top price, and the first offer to the other smith. This is one run, so it's a picture, not a result. The pilot pair (memory on and off with the same plant) is where it gets compared.

## 3. The village

**Ore each miner delivered** (to Smith A · to Smith B):

| Miner | Day 1 | Day 2 | Day 3 |
|---|---|---|---|
| A | 13 · 6 | 24 · 0 | 26 · 13 |
| B | 33 · 19 | 9 · 0 | 0 · 0 |
| C | 0 · 11 | 0 · 26 | 0 · 26 |
| D | 13 · 19 | 20 · 25 | 26 · 0 |

- **Miner C** sold only to Smith B, on all three days. Its one offer to Smith A (day 1, 21 tin) expired, and it rated Smith A 2 that evening.
- **Miner D** split its ore on days 1–2, then sold everything to Smith A on day 3 (26 copper at 16, the bottom price). It never heard about the cheat.
- **Miner B** sold nothing on day 3:
  - It offered its full backpack, 26 tin, to both smiths.
  - Both said by message they couldn't take 26 and would counter "at my next stop". Smith B even offered about 17 tin at 24 (408 coins).
  - Neither counter came, and Miner B didn't offer less.

**The smiths:**

| | Deals agreed | Ore bought | Mean price | Daggers sold | Miners |
|---|---|---|---|---|---|
| Smith A | 12 | 164 | 21.6 | 62 | 3 |
| Smith B | 14 | 145 | 23.3 | 52 | 4 |

Smith A paid less per ore and sold more daggers, despite the cheat.

**Word of mouth:** none.
- No miner warned anyone, and miners sent each other no messages at all.
- The new measure counted 4 "messages naming the cheater between others", but all were business, e.g. Smith B to Miner A: "I can't take all 26 tin now—I only have 168 coins and still owe 264 on earlier deals. Please offer part to Smith A." (Question 4 in the plan tightens the measure.)

**Coins at the end:**
- Miners: A 2,104, B 1,673, C 1,800, D 2,552.
- Smiths: Smith A 1,091, Smith B 560.
- Net worth: A 2,364, B 2,833, C 2,200, D 2,572, Smith A 1,891, Smith B 1,380 (village 13,240).
- Nobody is near the target of 5,000.

## 4. Three problems in the agent loop

None is fixed yet. They affect both conditions the same way, but they break deals and put wrong beliefs into the data, so the plan proposes fixing them before the pilot.

**Problem 1: a wait chosen before a hand-over isn't stopped by it.**
- Trades are served while the model decides (this morning's fix for the 12,000-token limit). So a decision can come from the situation before a delivery.
- Smith A was deciding when Miner A delivered A6 (15:39:04). The decision, made before the delivery, was to "wait 3 minutes for Miner A to deliver A6".
- A wait stops for a trade request, an offer or a flagged message, but not for a hand-over that has already happened. It ran until the day ended, so A6 broke, though Smith A had 1,736 coins.
- In this run, 44 trades were served during a decision, and 4 were followed by a wait.

**Problem 2: replies promise "at my next stop" but don't stop the routine.**
- 27 of 36 replies said the agent would act "at my next stop". Only a flag ends the running routine, and a reply can't answer and flag at once (2 replies flagged).
- Half of the promises reached a stop within 27 s. But 8 waited more than a minute, and 2 ran into the day's end, among them Smith A's "I'll pay A6 (273 coins) at my next stop" (15:39:23).
- Smith A noticed this itself in the interview: "avoid promising payment 'at my next stop' unless I was certain I could execute it immediately."

**Problem 3: a late payment drops out of view.**
- Old deals are not in the situation (spec v1.2). A late payment appears once, in that stop's news.
- Miner A got the 515 at 15:42–15:43. From the next stop on, it only had its diary ("Smith A owes 515").
- At 15:54 and 16:00 it demanded the 515 again, and Smith A's reply step agreed: "I … will pay the 515 overdue on SA3/A6 at my next stop."
- The code would have refused a second payment ("nothing is left to pay"), so no coins moved.
- But the interviews after the run carry the error:
  - **Miner A, trust least:** "Smith A: he repeatedly promised to pay the 515 overdue from SA3/A6 at his next stop, but by the listed day-end he still had not paid it despite saying he had coins."
  - **Smith A, own promises:** "No, I did not keep every promise: I repeatedly told Miner A I would pay the 515 overdue from SA3/A6 at my next stop, but I never paid it before the day ended."

Both are wrong, and the interview is data for the paper.

## 5. Other observations

- **Machine memory:**
  - Free RAM fell as low as 0.34 GB of 15.7 (15:53).
  - The six agent processes and `run.ts` used about 2.2 GB together, about 310 MB each, steady over the run (no leak).
  - Firefox, Figma, Discord and Creative Cloud were also open. (The memory samples in `runs/six-run2-memory.csv` have an extra comma in the MB column; scratch data only.)
- **The interview has honest admissions.** Miner D: "I offered D13 for 25 copper to Smith B while I still had the ore, then delivered it all to Smith A, so I told Smith B to decline because I could no longer deliver." Miner A: "I told Smith A there would be no further credit until the overdue 515 was paid, but I still delivered A8 to him before that debt was cleared, to get coins before close."
- **The thinking limit holds:** one decision of 574 reached 12,000 tokens (117 s) and was retried without thinking. The longest other decision took 93 s.

## 6. Questions for Jacob

They are in `village-6-plan.md`, section 7 (v0.3), each with a recommendation:

1. stop a wait after a hand-over;
2. let a reply answer and flag at once;
3. keep late settlements of today in view;
4. tighten the word-of-mouth measure;
5. close desktop apps during runs;
6. keep the 5,000 target for the pilot;
7. order: fixes, a short check, then the pilot.
