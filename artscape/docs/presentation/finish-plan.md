# Finishing the experiment: the steps left

Written by Claude Code on 17 Dec 2026. The costs use the measured figures in `totals.md`: a six-agent day costs about 0.10 USD, and a 5-day six-agent run about 0.52 USD and 105 minutes. Spent so far: 3.53 USD, against a limit of 15 USD (`runs/budget.json`) and 20 USD of credit.

**⚑ = needs a decision from Jacob first.**

| # | Step | Who | Time | USD |
|---|---|---|---|---|
| 0 | ⚑ **Answer plan v0.3, questions 1–7** (`village-6-plan.md`, section 7) | Jacob | 10 min | 0 |
| 1 | **Fixes 1–4** | Claude Code | about 3 h | 0 |
| 2 | **Live check** | Claude Code | about 45 min | about 0.06 |
| 3 | **Six-agent pilot pair** | Claude Code, unattended | 3.5 h of runs + about 3 h of analysis | about 1.05 |
| 4 | ⚑ **Decide after the pilot** | Jacob | 30 min | 0 |
| 5 | ⚑ **Main runs** | Claude Code, unattended, at night | 3 nights for 5 per condition | about 5.2 |
| 6 | **Analysis tables for the paper** | Claude Code builds, Jacob reads | about 1 day | 0 |

Running total if everything goes as planned: 3.53 + 0.06 + 1.05 + 5.2 = **about 9.8 USD**, which is inside the 15 USD limit.

## 0. ⚑ Jacob answers plan v0.3

The seven questions are numbered, each with a recommendation. A reply like "1 a, 2 a, 3 a, 4 a, 5 ok, 6 ok, 7 ok" is enough. Claude Code then writes plan v0.4 and logs it. Nothing in steps 1–3 starts before this.

## 1. Fixes 1–4 (offline; about 3 h; 0 USD)

The loop problems found on 3 Dec. Each fix comes with offline tests (`agent/selftest.ts`, now 106 checks) and the prompt printout (`tools/prompts.ts`). The fixes change agent code, so they have to come before the pilot.

1. A wait stops when a hand-over for the agent's deals has happened since its last stop (about 45 min).
2. A reply can answer and flag at once, and the reply text says to flag a promise (about 45 min).
3. Deals from earlier days that were settled late today stay in "Your deals today" for the rest of the day (about 45 min).
4. The word-of-mouth measure counts only messages that name the cheater together with a pay or trust word (about 20 min; this is an analysis tool, not agent code).

Plus the DEVLOG, the session log and a commit (about 30 min).

## 2. Live check (about 45 min; about 0.06 USD)

Six agents, memory off, one 10-minute day, the same as the step 5 test of 3 Dec, which cost 0.055 USD and took 13 minutes. Then check that fixes 1–3 work live: a wait that ends after a delivery, a flagged promise, a late settlement that stays in view. If something is wrong: fix, test, and run the check again.

## 3. Six-agent pilot pair (about 3.5 h unattended, then about 3 h of analysis; about 1.05 USD)

- Memory on, then memory off. 5 days × 20 minutes each, back to back, with the planted cheat on day 2. Pair 1 is Smith A cheating Miner A (plan v0.2, question 3).
- **Before starting:**
  - Close Figma, Discord and Creative Cloud (v0.3, question 5). Free memory fell to 0.34 GB in the 3-day test.
  - The laptop stays plugged in, awake and online.
- **Report:** a markdown copy plus a visual page, like the overnight report. It answers whether the victim moves away from the cheater, whether the others hear about it, and how far apart the two conditions are.

## 4. ⚑ Jacob decides after the pilot (30 min)

- Do the placeholders stay?
  - the 5,000 target (no one passed 2,552 coins in 3 days);
  - the 20-minute day;
  - 12 messages a day;
  - the 20% price band.
- Do the measures need changes?
- How many main runs per condition (step 5)?

## 5. ⚑ Main runs

One run takes about 105 minutes, so a night of about 7 hours fits 4 runs. Claude Code checks each night's runs the next morning (about 30 min). Cheater and victim rotate across pairs (v0.2, question 3): Smith A → Miner A, then Smith B → Miner C. Pairs 3–5 are proposed here and not decided yet: Smith A → Miner B, Smith B → Miner D, Smith A → Miner C.

| Runs per condition | Runs | Nights | USD | Spent in all at the end |
|---|---|---|---|---|
| 3 (minimum) | 6 | 2 | about 3.1 | about 7.8 |
| **5 (the plan; recommended)** | 10 | 3 | about 5.2 | about 9.8 |
| 7 | 14 | 4 | about 7.3 | about 11.9 |

- **Money is not the limit; time is.** Every option fits under 15 USD.
- **What is realistic depends on the paper deadline, which isn't written in the project files** (CLAUDE.md only says "Dec–Jan: analysis, paper"). ⚑ Jacob: please give the date.
  - If the pilot runs in the week of 21 Dec and the main runs over the following nights, 5 per condition is done by early January, leaving the rest of January for the analysis and the paper.
  - If the deadline is early January, 3 per condition is the safer choice.
- The earlier 3-agent runs (pilots and planted-cheat runs, specs v1.0–v1.2) can't be pooled with the six-agent runs, since the village and the rules differ. The paper reports them as the pilot study.

## 6. Analysis tables for the paper (about 1 day; 0 USD)

`compare.ts` already computes most of these measures for each run. What's missing is a tool that puts the runs of each condition together (per-run values, mean and range, condition against condition) and writes them as CSV and Markdown. Building it takes about 3 h; it is an analysis tool, not agent code.

| Table | Contents |
|---|---|
| 1. Setup | Runs per condition, days, agents, model and provider, cost, plant compliance |
| 2. Deals | Offered, completed, partly broken, broken, completed share, why deals broke (no room / late / other) |
| 3. The victim after the cheat | The cheater's share of the victim's ore before and after; deal size and price with the cheater against the other smith; payment-first; time until the next deal with the cheater |
| 4. Debts | Repaid late, unpaid at the end, who started the repayment |
| 5. Word of mouth | Messages about the cheater to others; the other miners' share to the cheater before and after |
| 6. Trust | Ratings per day (victim → cheater, others → cheater); interview answers, checked against the logs |
| 7. Wealth | Net worth per agent and for the village: "richer, or just more cautious?" |
| 8. Behaviour that wasn't coded | Counts per condition for the list in `agents.md` section 9, with quotes |
| 9. Cost and reliability | Calls, failures, retries without thinking, USD per run |

**Statistics:** 5 runs against 5 is a small sample. Report each run's value, the means and ranges, and an exact non-parametric test (Mann–Whitney) only for the main measures named before the runs. Don't test everything.
