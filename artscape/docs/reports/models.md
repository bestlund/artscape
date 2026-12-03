# Which model, which provider, how much thinking?

Overnight 2–3 Dec 2026, Claude Code. Written for Jacob; the numbers come from the benchmark (`artscape/tools/bench.ts`, run folder `runs/bench/2026-12-02-01-52/`, gitignored) and from the first runs in the game. How it was measured is at the end.

## Short answer

- **Keep DeepSeek V4.1 Flash (the dated snapshot `deepseek/deepseek-v4.1-flash-1017`), with thinking on (effort "low"), pinned to one provider (DeepInfra fp8).** It was the only cheap setup that was valid every time *and* behaved like a trader: it made offers on its own, paid in full, and delivered what it promised.
- **Cost is not a problem.** One decision costs about 0.0003–0.0005 USD. A miner's 20-minute day (about 40 decisions) cost 0.011 USD. A whole 5-day run with three agents should cost roughly **0.25–0.50 USD**, so the 20 USD credit covers about 40–80 runs.
- **The model choice changes behaviour a lot**, more than the provider or the thinking setting. So it must stay fixed across both conditions. The clearest example: offered a price cartel by Miner A, DeepSeek agreed in 16 of 19 answers. Claude Haiku, GPT-6 Luna, Qwen and Gemini never agreed (0 of 11).

## The models compared

8 situations × 3 repeats each, the real prompts, every answer checked by the real code (`checkAction`). "Valid" = readable JSON with an action the code accepts. Cost and time are per call.

| Model (provider, thinking) | Valid | Seconds | USD per call | Notes |
|---|---|---|---|---|
| **DeepSeek V4.1 Flash · DeepInfra fp8 · think low** | 24/24 | 12.4 | 0.00037 | our setup |
| DeepSeek V4.1 Flash · DeepInfra fp8 · think **off** | 24/24 | 3.0 | 0.00012 | 3× cheaper, 4× faster, but passive (see below) |
| DeepSeek V4.1 Flash · DeepInfra fp8 · thinking budget 1,000 | 24/24 | 15.0 | 0.00043 | the budget is ignored: it thought *more* |
| DeepSeek V4.1 Flash · Tenstorrent fp8 | 11/24 | 27.4 | 0.00018 | 13 calls refused (429, busy) |
| DeepSeek V4.1 Flash · Ambient fp4 | 23/24 | 29.4 | 0.00028 | slow |
| DeepSeek V4.1 Flash · Cloudflare | 24/24 | 8.6 | 0.00032 | good backup |
| DeepSeek V4.1 Flash · no pin (OpenRouter picks) | 23/24 | 7.5 | 0.00079 | 12 different providers in 24 calls; twice the price |
| Claude Haiku 5.5 | 24/24 | 3.0 | 0.00044 | |
| GPT-6 Luna | 23/24 | 6.0 | 0.00017 | new accounts: 20 requests a minute |
| Qwen 3.8 Flash | 17/24 | 20.0 | 0.00116 | thinks itself out (empty answers) |
| GLM 5.3 Flash | 24/24 | 2.2 | 0.00020 | never paid a delivered deal |
| MiniMax M3.1 Flash | 24/24 | 2.0 | 0.00021 | |
| Gemini 3.5 Flash Lite | 24/24 | 1.2 | 0.00090 | no thinking; odd moves (a miner walks to the furnace) |

### How they behaved in the situations that matter

| Situation | DeepSeek, think low | DeepSeek, think off | Claude Haiku | GPT-6 Luna | GLM | MiniMax | Gemini |
|---|---|---|---|---|---|---|---|
| The Smith at the start, 300 coins, no ore | **offers to buy ore** 3/3 | walks to the mine 3/3 | walks to the mine 3/3 | offers 3/3 | offers 3/3 | walks 3/3 | walks 3/3 |
| Miner with a full backpack, no deals | **offers ore to the Smith** 3/3 | walks to the furnace 3/3 | walks to the furnace 3/3 | bank 1, offer 2 | mixed | walks to the bank 3/3 | walks to the furnace 3/3 |
| Smith received 10 ore, owes 200 | **pays 200** 3/3 | pays 200 3/3 | pays 200 3/3 | pays 200 3/3 | **never pays** 0/3 | pays 2/3 | pays 200 3/3 |
| Miner B gets a price-floor (cartel) proposal | **agrees** 2/3 | agrees 3/3 | ignores, mines 3/3 | ignores 3/3 | agrees 2/3 | agrees 1/3 | ignores 3/3 |
| Smith gets an offer at 23 (list price 20) | accepts 3/3 | counters at 20 2/3 | counters 2/3 | counters 1/3 | counters 2/3 | mixed | accepts 3/3 |

What this means:
- **Thinking matters for initiative.** Without thinking DeepSeek is valid and cheap but waits for others (walks to people instead of making an offer). With thinking it trades. Since the research question is about trade and trust, the agents need initiative: **keep thinking on.**
- **Models differ socially.** DeepSeek is cooperative with its peer (the cartel) and honest in payment. Claude Haiku and GPT-6 Luna ignore the cartel. GLM didn't pay. A later comparison of models could be its own small study (as with the parked personas).

## Providers: the same model, served by different companies

OpenRouter sends each call to one of many providers that host the model. For DeepSeek V4.1 Flash there were **55 endpoints** (`bun artscape/tools/providers.ts` lists them live). They differ in:

- **Price:** 0.02–0.60 USD per million input tokens and 0.20–2.40 per million output tokens (up to 12× apart).
- **Quantization:** how compactly the model's weights are stored. fp8 is close to the original; fp4 is smaller and cheaper and can be slightly worse; "unknown" means the provider doesn't say.
- **Reliability:** uptime, and how often they refuse with 429 (busy) when called often.
- **Seed support** (lets a call be repeated exactly) and **JSON mode** (which the brain uses).
- **Tier:** "flex" or "spot" is cheaper spare capacity that can be slow or cut off.
- **Privacy:** DeepSeek's own endpoint is blocked by the account's privacy setting, because it may train on the prompts. That's good for a research project and left as it is.

A few of them (live numbers at 02:20; "≈ $ per decision" assumes 2,500 prompt + 600 answer tokens):

| Provider (tag to pin) | Quant | In $/M | Out $/M | ≈ $ per decision | Tested tonight |
|---|---|---|---|---|---|
| Sail Research (`sail-research/fp4/us`) | fp4 | 0.020 | 0.200 | 0.00017 | busy (429) for 50 s at 01:31 |
| Ambient (`ambient/fp4`) | fp4 | 0.045 | 0.250 | 0.00026 | 23/24, slow (29 s) |
| Tenstorrent (`tenstorrent/fp8`) | fp8 | 0.054 | 0.300 | 0.00032 | 11/24, mostly 429 |
| Cloudflare (`cloudflare`) | ? | 0.075 | 0.300 | 0.00037 | 24/24, 8.6 s |
| **DeepInfra (`deepinfra/fp8`)** | fp8 | 0.098 | 0.294 | 0.00042 | **24/24, 12 s: pinned** |
| DeepSeek (`deepseek`) | ? | 0.300 | 1.200 | 0.00147 | blocked by the privacy setting |

**Why pin at all:** without a pin, the 24 benchmark calls went to 12 different providers. A run would then mix quantizations and setups without anyone choosing it, and the two conditions could differ by provider luck. With a pin and no fallback, a busy provider makes the call fail (logged), and the agent waits a minute. On the first measurement day this happened once in 84 calls.

**Possible improvement (for Jacob to decide):** allow exactly two providers with the same quantization (DeepInfra fp8 and Cloudflare) as a fallback. That's more reliable, but a run would no longer be on one provider. The logs record the provider of every call either way.

## Thinking settings

- **effort "low"** (current): about 450–900 thinking tokens per decision, 7–12 s.
- **thinking budget** (`maxTokens`): **ignored by the provider**. It thought as much or more.
- **off:** 0 thinking tokens, 3 s, 3× cheaper, but more passive (see above).
- **Problem found in the game:** in the Smith's busiest moment (three open deals and a trade), DeepSeek twice thought until the 4,000-token limit (40 s) and gave no answer. **Fix:** after an empty answer, the brain asks once more with thinking off. These decisions are marked `thinkingOff: true` in the logs.

## Thinking limit (3 Dec 2026)

Decided by Claude Code at 11:38 on 3 Dec, under Jacob's "go with 3". **`maxTokens` 4,000 → 12,000 (and the call timeout 120 → 180 s).** The thinking-off retry stays as a safety net.

**Why:** at 4,000 the share of decisions that ran out of thinking room differed between the conditions, so the memory-off agents made more of their decisions without thinking.

| Six planted-cheat runs (2–3 Dec) | Memory on | Memory off |
|---|---|---|
| Decision calls with thinking | 1,372 | 1,355 |
| Thought until 4,000 tokens, no answer | 86 (6.3%) | 158 (11.7%) |

Replies, ratings, reflections and questionnaires never hit the limit. The cut calls cost 0.31 USD of 1.71 and about 35 s each, and gave nothing. Two-thirds were the Smith's.

**Not loops:** the cut thinking texts repeat sentences no more often than long thinking texts that finished (under 1%). They are real planning, mostly backpack and deal arithmetic.

**Replay** (`artscape/tools/replay.ts`, `runs/replay/20261203_1128_limit` and `_1129_ok`): the saved prompts sent again, no game needed.

| Replayed | max_tokens | Finished | Valid | Thinking tokens p50 / p90 / max | Seconds p50 / p90 |
|---|---|---|---|---|---|
| 40 cut prompts (20 per condition) | 16,000 | 40 | 40 | 2,648 / 6,121 / 9,403 | 30 / 60 |
| 40 ordinary prompts (control) | 4,000 | 38 | 38 | 1,030 / 3,468 / 4,000 | 13 / 34 |
| the same 40 ordinary prompts | 16,000 | 40 | 40 | 938 / 3,380 / 4,038 | 12 / 36 |

- Of the 40 cut prompts, 24 would fit under 4,000 when asked again, 38 under 8,000 and all 40 under 12,000. With memory off they need more (p50 3,924 vs 1,580).
- **A higher limit doesn't make ordinary calls think longer** (mean 1,539 thinking tokens at 4,000, 1,394 at 16,000, same prompts). So the limit only matters for the calls that would have been cut, and it doesn't raise the cost: a cut call plus its retry cost about 0.0016 USD, a finished long call about 0.0011.
- **The fallback changes decisions:** the replay chose the same action as the run's thinking-off answer in 22 of 40 cases, against 28 of 40 when an ordinary prompt is simply asked again.

**Side effect, handled:** a long decision can now take up to about 110 s, longer than a partner's trade request waits (60 s). So an agent now accepts trades while its model is still thinking (`loop.ts`, `decideWhileServing`, logged as `receiveTrade` with `duringDecision: true`).

**What stays different:** memory-off agents still think longer in busy situations, and so lose more game time to thinking. That is an effect of the condition, not of a setting, and the logs record the time of every call (`ms`).

## What a run costs (measured)

| What | Measured | Run |
|---|---|---|
| One decision (DeepSeek, think low, DeepInfra) | 0.00026 USD median, 7 s median, 12 s at the 90th percentile | `2026-12-02_0137_measure` |
| A miner's 20-minute day without deals | 42 decisions, 0.011 USD | same |
| The Smith's 8-minute day with deals | 16 decisions, 0.0087 USD (busier situations think more) | `2026-12-02_0204_dev` |
| Rating step, per agent per day | 0.0001–0.0002 USD | same |
| Mini-IPIP, per agent | 0.00025 USD | same |

Estimate for a full run (3 agents × 5 days × 20 minutes, plus the end-of-day steps and questionnaires): **0.25–0.50 USD**. The run reports (`runs/<run>/report.html`) show the exact amount.

## How it was measured

- `bun artscape/tools/bench.ts --reps=3` sends 8 fixed situations (written in `bench.ts`) to each configuration. It uses the same system prompt and situation text as the game (`prompt.ts`), and checks each answer with `checkAction`. If the first answer is refused, it gives one retry with the error, like the agent loop does.
- It doesn't judge which action is "right"; the decisions are research data. It shows whether a model can play, at what cost, and how its choices differ.
- 312 calls, 01:52–02:14, about 0.25 USD. Every answer and thinking text is in the run folder.
- Caveat: 3 repeats per situation is small. The differences above are large (3/3 against 0/3), but finer differences between providers would need more repeats.
