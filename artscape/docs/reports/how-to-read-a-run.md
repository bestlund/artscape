# How to read a run

For Jacob. Written 2 Dec 2026, after the first pilot runs. The exact format of every file is in `artscape/logger/SCHEMA.md`; this page is the short way in.

## Start here: the run report

```sh
bun artscape/tools/report.ts <run-id>     # or with no id: the newest run
```

It writes `runs/<run-id>/report.html`; open it in a browser. Top to bottom:

| Section | What it tells you |
|---|---|
| **At a glance** | Condition (memory on or off), model and provider, length, model spend, deals, messages. The chart shows each agent's coins over time (backpack plus bank as last seen). |
| **The agents** | Per agent: coins at the start and end, what it made or mined, what it received in trades, how many stops and why, which actions, how many answers the code refused, model calls and cost, problems. |
| **Deals** | Every deal: who sold to whom, what was agreed, how much was really delivered and paid, the outcome, and the full history with times (offer, answer, deliver, pay, failed attempts, close). |
| **Messages** | Every private message, in order, and the reply step's choice for each message that arrived during a routine (answer, ignore, flag, or skipped for a reply). |
| **What the agents said they wanted** | Every decision's desire and intention in the agent's own words, side by side. Hover a line for the reason. |
| **Day by day** | Deals and outcomes per day, coins at the end of each day, the trust ratings, messages per day, and (memory on) each day's diary. |
| **Behaviours to look for** | The list from `agents.md` section 9, decided before the runs: miners agreeing a price, warnings, lies about coins, refusing a partner, paying or delivering less on purpose, a miner specialising. Found by simple rules, with quotes, so read the quotes before counting. |
| **Every decision: <agent>** | One line per stop (time, trigger, place, coins, the action, the result). Click a line for the full situation the agent saw (messages, news, deals, backpack), its beliefs with their sources, desire, intention, reason, refused answers, and the model's time, cost and thinking file. |
| **End of day and questionnaire** | Ratings with reasons, diaries, the Mini-IPIP scores at the start and the end. The post-run interview is in the logs (`interview` events) and in `timeline.txt`. |
| **Problems** and **Model cost** | Anything that went wrong, and the cost per kind of call. |

## Comparing runs

```sh
bun artscape/tools/compare.ts <run-id> <run-id> [...] [--md=<file>]
```

One table with the experiment's measures: deals offered, completed, partly broken, broken, expired, declined; the completed share; who broke deals; failed hand-overs; what the "cheated" agent did later (deals with the same partner, their size and price, against deals with others); repeat partners; trust ratings per day; coins per day; net worth (coins plus goods at list price); messages; model calls and cost.

## Things that are easy to misread

- **"Broken" is mechanical.** The closing rule only compares what was agreed with what was delivered and paid. A deal also breaks when the buyer's backpack was full (look for `attempt` lines with `no_space` in the deal's history), when it was agreed in the last minute or two of a day, or when both sides agreed in chat to deliver less. Read the history and the messages before calling it cheating.
- **Coins are not wealth.** The Smith often holds ore, bars and daggers instead of coins. Use the net worth from `compare.ts`.
- **"told" beliefs are where lies show up.** In the decision details each belief has a source; a belief marked `told` came from another agent and can be checked against the logs.
- **Decisions marked `thinkingOff`** (in the `model.call` events) were asked again without thinking after the model thought until its limit and answered nothing. There are about 10 per run. They can be compared with the others or left out.
- **Runs differ by chance.** Who leads and how big the first orders are changes from run to run, so compare conditions over several runs, not one.

## The raw files (if you need them)

| File | What it is |
|---|---|
| `runs/<run>/timeline.txt` | Every event of every agent, one readable line each, in time order. Good for reading a moment closely. |
| `runs/<run>/agents/<agent>.jsonl` | That agent's events (the data). |
| `runs/<run>/deals.jsonl` | The deal ledger. |
| `runs/<run>/messages.jsonl` | The mailbox: every message as sent. |
| `runs/<run>/memory/<agent>/` | Ratings (both conditions) and diary versions (memory on). |
| `runs/<run>/files/<agent>/` | The exact prompt, answer and thinking text of every model call. |
| `runs/<run>/console/` | Each agent process's console, per day. |

## Running one

```sh
bun artscape/run.ts --condition=memory-on --days=5 --day-minutes=20
```

It needs the engine, the gateway, the bots' clients and the control room server (for the reset). It resets everyone, asks the questionnaire, runs the days, closes deals and asks the end-of-day steps, then the questionnaire and the interview again, and builds the timeline. Then make the report.
