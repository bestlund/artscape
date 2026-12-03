# The six-agent village: plan

**Status: v0.2, approved by Jacob on 3 Dec 2026 at 12:15** ("this all sounds good. go"): every recommendation in section 3 holds. **Build step 1 done** (3 Dec, 12:19–12:55: roster, four accounts, mine test; see the session log, entries 21–27). **Build step 2 done** (14:15–14:25: the texts; printout in `reports/2026-12-03-six-agent-prompts.md`, session log entry 29). **Build step 3 done** (14:37–14:45: control room with six tiles, the old Smith retired, memory measured; session log entry 32). **Steps 4 and 5 done** while Jacob was away and had given the go-ahead (14:45–15:01: the tools, and a first live day with all six; session log entries 34–39). A longer test run (memory on, 3 days, with the plant) is under way.

Written by Claude Code on 3 Dec 2026, after Jacob's "go with 3" and "write the plan for the 6 agent village … i want to be in the loop … document the iterations".

## Versions

Each version keeps a line here, so the plan's history stays readable. Older versions are in git.

| Version | When | Who | What changed |
|---|---|---|---|
| v0.1 | 3 Dec 2026, 12:08 | Claude Code | First draft: what changes, ten questions for Jacob, build steps, cost. |
| v0.2 | 3 Dec 2026, 12:15 | Jacob | All ten recommendations accepted ("this all sounds good. go"). Budget limit raised to 15 USD (credit checked: 20 USD, 3.17 used). Section 3 now lists the decisions. |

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
