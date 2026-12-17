# Totals

Counted by Claude Code on 17 Dec 2026 from every folder in `runs/` (see `runs.csv`), with each model call's own logged cost. The account check is a read-only call to OpenRouter's `/credits` (no model call).

## Everything so far (20 Nov – 3 Dec 2026)

| | |
|---|---|
| Run folders | 37: 35 game runs, 1 model benchmark (no game), 1 replay of saved prompts (no game) |
| Game runs by purpose | 22 dev and test runs, 4 baseline pilots, 7 planted-cheat runs (1 aborted on day 1), 2 six-agent tests |
| Runs valid for results | 11: 4 baseline pilots, 6 planted-cheat runs, 1 six-agent test (as a test only) |
| Model calls | **7,180**: 6,746 in game runs, 314 in the benchmark, 120 in the replay |
| Model cost, from the logs | **3.53 USD** (3.5305): 3.3067 in game runs, 0.1339 in the benchmark, 0.0899 in the replay |
| Model cost, OpenRouter account | **3.53 USD** (3.5328 total usage, of 20 USD credit; 16.47 left). The logs miss 0.0023 USD in all (provider checks and the 15 benchmark calls that logged no cost). |
| Nothing spent after | 3 Dec 2026, 16:03 (the end of the six-agent test) |
| Real time in game runs | 1,280 minutes, about 21 hours |

**Correction:** the 2 Dec session log and `reports/models.md` give the benchmark as "about 0.25 USD". Its logged calls add up to 0.1339 USD, and the account agrees with the logged total. The recount wins.

## Per run

| Run type | Runs | Cost per run (USD) | Model calls per run | Real time per run |
|---|---|---|---|---|
| **3 agents, 5 days × 20 min** (pilots and planted-cheat runs) | 10 | mean **0.27** (0.224–0.304) | mean 541 (494–591) | mean **104 min** (102.9–105.6) |
| of these: baseline pilots (spec v1.0) | 4 | mean 0.24 | mean 526 | |
| of these: planted-cheat runs (v1.1, v1.2) | 6 | mean 0.29 | mean 551 | |
| **6 agents, 3 days × 20 min** (the only longer six-agent run) | 1 | 0.31 | 574 | 63 min |
| **6 agents, 5 days × 20 min** (estimate from the 3-day run) | 0 so far | about **0.52** | about 950 | about **105 min** |
| 6 agents, 1 day × 10 min (smoke test) | 1 | 0.05 | 118 | 13 min |
| Dev and test runs (all 22) | 22 | 0.23 in all | 580 in all | |

How the six-agent estimate was made: 0.3119 USD over 3 days, including the start (reset, Mini-IPIP) and the end (Mini-IPIP, interview), is about 0.10 USD a day. Five days come to about 0.52.

Real time is 20 minutes a day of play, plus the reset and the Mini-IPIP at the start (about 1 minute), and the ratings and reflection at each day's end (under a minute).

## What a model call costs

- A whole 5-day three-agent run costs 0.27 USD for 541 calls, so the average call costs 0.0005 USD.
- The six-agent test cost 0.0005 USD a call too (574 calls, 0.31 USD).
- The 12,000-token thinking limit (since 3 Dec) didn't make calls dearer: the six-agent test cost about the same per call as the earlier runs.
