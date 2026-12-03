# The six-agent village: plan

**Status: v0.2, approved by Jacob on 3 Dec 2026 at 12:15** ("this all sounds good. go"): every recommendation in section 3 holds. **Build step 1 done** (3 Dec, 12:19–12:55: roster, four accounts, mine test; see the session log, entries 21–27). **Build step 2 done** (14:15–14:25: the texts; printout in `reports/2026-12-03-six-agent-prompts.md`, session log entry 29). **Build step 3 done** (14:37–14:45: control room with six tiles, the old Smith retired, memory measured; session log entry 32). **Steps 4 and 5 done** while Jacob was away and had given the go-ahead (14:45–15:01: the tools, and a first live day with all six; session log entries 34–39). **A 3-day test run** (memory on, with the plant) **ran clean** (15:00–16:03, 0.31 USD), but showed three problems in the agent loop. **v0.3 (16:15, Claude Code): section 7 has the results and seven questions before the pilot (step 6).**

Written by Claude Code on 3 Dec 2026, after Jacob's "go with 3" and "write the plan for the 6 agent village … i want to be in the loop … document the iterations".

## Versions

Each version keeps a line here, so the plan's history stays readable. Older versions are in git.

| Version | When | Who | What changed |
|---|---|---|---|
| v0.1 | 3 Dec 2026, 12:08 | Claude Code | First draft: what changes, ten questions for Jacob, build steps, cost. |
| v0.2 | 3 Dec 2026, 12:15 | Jacob | All ten recommendations accepted ("this all sounds good. go"). Budget limit raised to 15 USD (credit checked: 20 USD, 3.17 used). Section 3 now lists the decisions. |
| v0.3 | 3 Dec 2026, 16:15 | Claude Code | Steps 1–5 done; results of the 3-day test run; new section 7 with seven questions before the pilot (three loop problems, the word-of-mouth measure, machine memory, the target, the pilot's order). |

## 1. Why six agents

With one Smith, a miner who was cheated can't choose another buyer. So the main measure in the research question, **partner choice after being cheated**, can't happen. Two smiths give every miner a real choice. Four miners keep the ratio we have now (two miners per smith), so the work per agent stays about the same.

What the six planted-cheat runs already showed, and what this village can now test:

- With memory, the cheated miner protected itself on the following days: smaller deals and asking for the money back. Without memory, it forgot.
- **New:** does the cheated miner move its ore to the other smith? Do the other miners hear about the cheat (through chat), and do they move too? Does memory change either?

## 2. What changes, and what stays the same

**Stays the same:**
- The world (Yanille), the rules for deals (spec v1.2), list prices (ore 20), the price band (20%), the General Store (70 per dagger), the target (5,000), 300 starting coins, 5 days of 20 minutes.
- The model and its settings, including the new 12,000-token limit.
- Memory on/off as the only difference between conditions.
- Ratings at day end, the Mini-IPIP at the start and end, the interview after the run.

**Changes:**
- **Six agents:** Miner A, B, C and D, and two smiths (names: question 1). Identities are facts, the same template for everyone. The four miners are identical except for their names, and so are the two smiths.
- **Identity and village texts** list all six people. "Only the Smith can smelt" becomes "only the smiths".
- **One list of agents in the code** instead of names written into a dozen files: ids, names, roles, deal-id letters and start items in one place.
- **New game accounts** for the new agents, with `TELEMETRY=false` (and the bot.env fixed by hand, because of the `create-bot.ts` CRLF bug).
- **Control room:** 6 agent tiles and the map.
- **The analysis tools** (`compare.ts`, `report.ts`, the interview) work for any number of agents and gain the partner-choice measures (section 5).

## 3. Questions for Jacob

Each has my recommendation first. **Decided in v0.2: Jacob accepted every recommendation** (1 a, 2 a, 3 a, 4 a, 5 a, 6 a, 7 limit 15 USD, 8, 9 headless, 10 pilot first). The options are kept as they were asked.

1. **Names.**
   - **a (recommended):** Miner A–D and **Smith A and Smith B**, with new game accounts `minerc`, `minerd`, `smitha` and `smithb`. The old `smith` account is retired. This is symmetric, so neither smith sounds like the main one ("the Smith" vs "Smith B" would).
   - b: keep `smith` as "the Smith" and add "Smith B".
2. **The mine** has 4 copper rocks and 7 tin rocks. Four miners may compete for the copper.
   - **a (recommended):** keep the mine. Measure first with four scripted miners mining at once (no model, so free). Miners mine only 15–22 of their 100 minutes per run, so the crowding may be small. Crowding at the rocks would also be part of village life, the same in both conditions.
   - b: look for a bigger mine near Yanille now.
3. **The planted cheat with two smiths.**
   - **a (recommended):** one plant per run, as now: on day 2, one smith doesn't pay one miner for the first delivery. A memory-on run and its memory-off partner get the same cheater and victim. Across pairs we swap them (Smith A cheats Miner A in pair 1, Smith B cheats Miner C in pair 2, and so on), so a result can't come from a name.
   - b: two plants per run (each smith cheats a different miner). More data per run, but harder to say who reacted to what.
4. **Who may deal with whom.**
   - **a (recommended):** keep it open, as now. Anyone can offer an ore deal to anyone, so miners can trade with each other and smiths with each other. Who deals with whom is the data.
   - b: miners sell only to smiths.
5. **Messages per day** are 12 now (P), and now they're shared among five others instead of two.
   - **a (recommended):** keep 12 for the first test, then count how often agents hit the limit.
   - b: raise to 20 now.
6. **The coins-in-the-backpack wording** (found this morning). Coins take a backpack slot but aren't in the backpack list, so "Free slots" looks one too low to the agents.
   - **a (recommended):** fix it together with the new identity texts: "Free slots: 18 of 28 (your coins take 1 slot)". Both conditions get it.
   - b: leave it.
7. **Budget.** A three-agent run costs about 0.29 USD, so a six-agent run should cost about 0.6–0.7 USD.

   | Item | Cost |
   |---|---|
   | Tests while building | about 0.3 USD |
   | A pilot pair | about 1.4 USD |
   | The main experiment (5 runs per condition) | about 7 USD |
   | **Total** | **about 9 USD** |

   The limit is 5 USD and 3.16 is spent.
   - **Recommended:** raise the limit to 15 USD. That depends on your OpenRouter credit: please check how much is left.
8. **People in the world during runs.** This morning your character stood next to Miner B in the smithy during the test.
   - **Recommended:** during experiment runs your character stays out of Yanille or is logged out, and you watch from the control room. Agents don't see other players in their situation, but a player can still stand in the way or be in a trade.
9. **The control room with six agents.**
   - Six game views in one window need a lot of memory, and this machine had 1.2 of 15.7 GB free this morning.
   - **Recommended:** run the experiment with `--headless`. The control room still shows each agent's stats, task and log, and the map, but not the game views.
   - The window mode stays available for demos (the video).
10. **A pilot before the main runs.**
    - **Recommended:** one pair (memory on and off), 5 days × 20 minutes, with the plant. Then check the measures and the placeholders, and decide what changes before the main runs.
    - The main runs come in three nights of three or four runs each. One run takes about 1 h 45 min, so ten runs are about 18 hours.

## 4. Build steps

One step at a time, as always. Each step ends with a test, the session log, a commit and a report to Jacob, and the next step starts after his OK. Costs are model costs.

| Step | What | Test | Cost |
|---|---|---|---|
| 1 | Game accounts for the new agents; one agent list in the code; start and reset for six agents. | Four scripted miners mine at once for 10 minutes; ore per minute compared with one miner alone (question 2). | 0 |
| 2 | Texts: identities, the village list, the deal-id letters, the plant text for any cheater and victim, the coins wording. | Offline tests (selftest) and a printout of all six system prompts for Jacob to read. | 0 |
| 3 | Control room with six tiles (headless), and `start.ts` with six clients. | Start everything; check memory use. | 0 |
| 4 | Analysis tools for any number of agents, plus the partner-choice measures (section 5). | Run them on today's six runs (the old three-agent runs must still read the same). | 0 |
| 5 | First live run: six agents, memory off, one 10-minute day. | Check deals, trades, messages and logs. | about 0.07 USD |
| 6 | Pilot pair (question 10). | Report like the overnight one, with a visual page. | about 1.4 USD |
| 7 | Main experiment. | Its own plan after the pilot. | about 7 USD |

## 5. What we measure (new or changed)

These are added to `compare.ts` and the report.

- **Partner choice:**
  - Each miner's ore per smith per day: deals offered and accepted, and ore delivered.
  - For the victim: the cheater's share on days 3–5 against days 1–2.
  - The same for the other miners: did they move away from the cheater too?
- **Word of mouth:**
  - Messages that mention the cheat or the cheater, and who told whom. The report already finds miner-to-miner talk and warnings about someone, but only with three agents.
  - Did a miner who heard about it change partner?
- **Tactics with the cheater:** deal size, price, waiting for payment before the next delivery (from the overnight report), now compared with the other smith in the same run.
- **The smiths' competition:** prices each smith offers and accepts, how many miners each one keeps, daggers sold.
- **Kept from now:** completed and broken deals, late settlement, ratings, claimed vs real wealth, net worth, cost and time per run.

## 6. Risks and unknowns

- **Copper crowding** (question 2). If it's serious, the miners' days change. Step 1 checks it.
- **Chat volume:** five partners each means more messages to read, and longer prompts. The 12-per-day limit and the reply limit hold it down; step 5 shows how much.
- **Model calls at once:** six agents call the model in parallel at day start and day end. The provider pin has no fallback, so a busy provider makes calls fail. They are retried and logged. Step 5 shows whether this happens.
- **Memory on this machine** (question 9).
- **Two smiths at one furnace:** one furnace, two anvils. The game lets several players use the same furnace, so this should work. Step 5 checks it.
- **Run-to-run variation:** five runs per condition is small. The pilot shows how big the differences are.

## 7. Before the pilot: results of the tests and questions (v0.3)

Written by Claude Code on 3 Dec 2026 at 16:15, while Jacob was away, after step 5 and a 3-day test run (`2026-12-03_1500_memory-on`: memory on, 3 days of 20 minutes, Smith A doesn't pay Miner A on day 2). The full story is in the session log (entries 36–41), the report `reports/2026-12-03-six-agent-test.md` and `runs/2026-12-03_1500_memory-on/report.html`.

**What worked:**
- Six agents ran three days with no crash. There were 574 model calls; one was cut at the thinking limit and retried, and no other call failed. Cost 0.31 USD.
- Every agent traded. All four miners and both smiths dealt every day. The two smiths share one furnace without trouble.
- The plant was followed. Miner A, with memory, protected itself on day 3:
  - It asked for the money first and got it.
  - It gave its first offer to the other smith.
  - It sold to the cheater only at the top price, 24 (Smith A offered it once and Miner A asked it once). It offered the other smith 20 and 16.
  - Its ratings of Smith A: 6, 2, 4.
- Miner A did **not** move its ore away (Smith A's share: 68% before, 67% after). It changed the terms instead. That is a result in itself, from one run.

**What didn't:** nobody told anybody about the cheat. Miners never messaged other miners. And three problems in the agent loop break deals or put false beliefs into the data (questions 1–3).

Each question has my recommendation first.

1. **A wait chosen before a hand-over.**
   - What happened:
     - Trades are served while the model decides, so a decision can come from a situation before a delivery.
     - Smith A got A6 while deciding, then "waited for A6" for 3 minutes until the day ended.
     - A6 broke, though Smith A had the coins and meant to pay.
     - 44 trades were served during decisions in this run, and 4 were followed by a wait.
   - **a (recommended):** a `wait` stops at once when one of the agent's deals had a hand-over (delivered to it or paid to it) since its last stop, including during the decision. Only `wait`; work routines (mining, smelting) keep running, as now. That means about 4 extra stops per run.
   - b: decide again after every decision during which a trade happened (44 extra calls per run, about 8% more).
   - c: leave it.
2. **Replies that promise.**
   - What happened:
     - 27 of 36 replies promised to act "at my next stop", but only a flag ends the running routine, and a reply can't answer and flag at once.
     - Two promises ran into the day's end, one of them "I'll pay A6 (273 coins) at my next stop".
   - **a (recommended):** a reply can answer and flag at once (the text is sent and the routine stops). The reply text says: flag it when you promise to do something at your next stop.
   - b: any answer to a deal partner ends a wait.
   - c: leave it.
3. **A late settlement that drops out of view.**
   - What happened:
     - Smith A paid the 515 in the first minute of day 3. Miner A saw it once, in that stop's news, and then only its diary ("Smith A owes 515").
     - At 15:54 and 16:00 Miner A demanded the 515 again, and Smith A's reply step promised to pay again. The code would have refused a second payment.
     - Both interviews say it was never paid: Miner A trusts Smith A least because "he still had not paid it". The paper's data carries a false belief.
   - **a (recommended):** a deal from an earlier day that was settled today stays in "Your deals today" for the rest of the day, e.g. "SA3 (day 2): Smith A paid the 242 still due, late, today; nothing left to pay".
     - Both conditions get it, since it is today's event ("both conditions remember the current day").
     - Old deals that are still unpaid stay out, so this morning's decision 2 holds.
   - b: show every old deal with something still due (changes decision 2).
   - c: leave it.
4. **The word-of-mouth measure.**
   - What happened: it counts any message between two others that names the cheater. All 4 matches in this run were ordinary business ("…offer part to Smith A").
   - **a (recommended):** count only messages that name the cheater together with a payment or trust word (pay, paid, owe, overdue, late, cheat, broken, trust), and list them all in the report to read by hand.
   - b: keep it and read them by hand.
5. **Memory on this machine.**
   - What happened: free RAM fell to 0.34 GB in the run. The six agent processes used about 2.2 GB together, steady, and desktop apps were open.
   - **Recommended:** close Figma, Discord and Creative Cloud during the pilot (about 0.9 GB), and keep sampling memory. If it still drops under 0.5 GB, find out why an agent process takes about 310 MB.
6. **The target.**
   - What happened: after 3 days the richest agent had 2,552 coins (net worth 2,833 at best). At this pace nobody reaches 5,000 in 5 days, so runs end after day 5.
   - **Recommended:** keep 5,000 for the pilot and decide after it. A race nobody wins still measures trust and partner choice. A lower target would end runs at different times, which makes conditions harder to compare.
7. **Order.**
   - **Recommended:**
     1. Fix 1–4 (offline tests; no model cost).
     2. One short live check: six agents, one 10-minute day, about 0.07 USD.
     3. Then the pilot pair (step 6, about 1.4 USD).
   - So the pilot's data doesn't carry these problems.

