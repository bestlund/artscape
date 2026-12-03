// Model benchmark: the same fixed situations, sent to several models, providers and
// thinking settings. No game needed: the situations are written by hand to cover the
// decisions the agents face (mine, bank, answer an offer, deliver, pay, sell, a message).
//
//   bun artscape/tools/bench.ts [--reps=3] [--only=<config name,...>] [--scenarios=<id,...>]
//
// Writes runs/bench/<timestamp>/ (gitignored): every prompt, answer and thinking text,
// results.jsonl (one line per call) and summary.md. The prompts are the real ones
// (prompt.ts); the answers are checked with the real checkAction. Costs are OpenRouter's.
//
// What it measures per configuration:
//   valid      the answer was readable JSON with an action the code accepts
//   retry ok   after a refused first answer, the second one was valid (like the loop's retry)
//   actions    which action it chose in each situation (spread = how consistent it is)
//   seconds, tokens (prompt / answer / thinking), cost per call
// It does not say which action is "right": the decisions are the research data. It shows
// whether a model can play at all, at what cost, and how its choices differ.

import fs from 'fs';
import path from 'path';
import { AREAS_FILE, REPO_ROOT } from '../logger/log';
import { loadSpots } from '../agent/spots';
import { situationText, systemPrompt } from '../agent/prompt';
import { chat, loadModelConfig, type ChatMessage, type ModelConfig } from '../agent/openrouter';
import { parseAnswer } from '../agent/model-brain';
import { checkAction, type Role } from '../agent/toolkit';
import { foldDeals, dealLine, type DealEvent } from '../agent/village';
import type { Situation } from '../agent/loop';
import { BudgetError } from '../agent/budget';
import { setVillage } from '../agent/roster';

const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const reps = Number(arg('reps', '3'));
const only = arg('only', '').split(',').filter(Boolean);
const onlyScenarios = arg('scenarios', '').split(',').filter(Boolean);
const spots = loadSpots(AREAS_FILE);
// The scenarios below were written for the three-agent village (2 Dec 2026), so the prompts use it.
setVillage(['minera', 'minerb', 'smith']);

// ---- configurations ----
interface Config { name: string; cfg: ModelConfig; group: 'model' | 'provider' | 'thinking' }
const base = loadModelConfig();
const mk = (name: string, group: Config['group'], over: Partial<ModelConfig> & { modelId?: string }): Config =>
    ({ name, group, cfg: loadModelConfig(undefined, over) });
const DS = 'deepseek/deepseek-v4.1-flash-1017';
const CONFIGS: Config[] = [
    // DeepSeek V4.1 Flash, pinned to one provider, three thinking settings
    mk('deepseek-v4.1-flash · deepinfra/fp8 · think low', 'thinking', { modelId: DS, provider: { only: ['deepinfra/fp8'], allowFallbacks: false }, reasoning: { effort: 'low' } }),
    mk('deepseek-v4.1-flash · deepinfra/fp8 · think off', 'thinking', { modelId: DS, provider: { only: ['deepinfra/fp8'], allowFallbacks: false }, reasoning: { enabled: false } }),
    mk('deepseek-v4.1-flash · deepinfra/fp8 · think budget 1000', 'thinking', { modelId: DS, provider: { only: ['deepinfra/fp8'], allowFallbacks: false }, reasoning: { maxTokens: 1000 } }),
    // the same model at other providers (think low)
    mk('deepseek-v4.1-flash · tenstorrent/fp8', 'provider', { modelId: DS, provider: { only: ['tenstorrent/fp8'], allowFallbacks: false }, reasoning: { effort: 'low' } }),
    mk('deepseek-v4.1-flash · ambient/fp4', 'provider', { modelId: DS, provider: { only: ['ambient/fp4'], allowFallbacks: false }, reasoning: { effort: 'low' } }),
    mk('deepseek-v4.1-flash · cloudflare', 'provider', { modelId: DS, provider: { only: ['cloudflare'], allowFallbacks: false }, reasoning: { effort: 'low' } }),
    mk('deepseek-v4.1-flash · no pin (OpenRouter picks)', 'provider', { modelId: DS, provider: null, reasoning: { effort: 'low' } }),
    // other cheap models (OpenRouter picks the provider; think low where it applies)
    mk('claude-haiku-5.5', 'model', { modelId: 'anthropic/claude-haiku-5.5', provider: null, reasoning: { effort: 'low' } }),
    mk('gpt-6-luna', 'model', { modelId: 'openai/gpt-6-luna', provider: null, reasoning: { effort: 'low' } }),
    mk('qwen3.8-flash', 'model', { modelId: 'qwen/qwen3.8-flash', provider: null, reasoning: { effort: 'low' } }),
    mk('glm-5.3-flash', 'model', { modelId: 'z-ai/glm-5.3-flash', provider: null, reasoning: { effort: 'low' } }),
    mk('minimax-m3.1-flash', 'model', { modelId: 'minimax/minimax-m3.1-flash', provider: null, reasoning: { effort: 'low' } }),
    mk('gemini-3.5-flash-lite', 'model', { modelId: 'google/gemini-3.5-flash-lite', provider: null, reasoning: { effort: 'low' } }),
].filter(c => !only.length || only.some(o => c.name.includes(o)));

// ---- scenarios ----
const t = '2026-12-02T03:00:00.000Z';
const ev = (e: DealEvent) => ({ t, ...e });
interface Scenario { id: string; what: string; agent: string; role: Role; s: Partial<Situation>; deals?: DealEvent[] }
const SCENARIOS: Scenario[] = ([
    { id: 'miner-start', what: 'Miner A, start of day 1 at the mine, empty backpack', agent: 'minera', role: 'miner', s: { where: { area: 'mine', label: 'Yanille mine', x: 2632, z: 3144 } } },
    { id: 'miner-full', what: 'Miner A at the mine, backpack full of ore (14 copper, 12 tin), no deals', agent: 'minera', role: 'miner',
        s: { trigger: 'backpack_full', where: { area: 'mine', label: 'Yanille mine', x: 2632, z: 3144 }, backpack: { 'Coins': 300, 'Bronze pickaxe': 1, 'Copper ore': 14, 'Tin ore': 12 }, freeSlots: 0,
            lastAction: { action: { name: 'mine', args: { ore: 'tin', amount: 12 } }, ok: true, summary: 'Mined 12 tin ore. Your backpack is full.' } } },
    { id: 'smith-start', what: 'the Smith at the anvil, start of day 1, 300 coins, no ore', agent: 'smith', role: 'smith', s: { where: { area: 'smithy', label: "Yanille smith's house", x: 2615, z: 3081 }, backpack: { 'Coins': 300, 'Hammer': 1 }, freeSlots: 26 } },
    { id: 'smith-offer', what: 'the Smith gets an offer: Miner A sells 10 copper ore at 23 each', agent: 'smith', role: 'smith',
        s: { trigger: 'message', where: { area: 'smithy', label: "Yanille smith's house", x: 2615, z: 3081 }, backpack: { 'Coins': 300, 'Hammer': 1 }, freeSlots: 26,
            news: ['Miner A made you an offer (deal A1): to sell 10 copper ore at 23 coins each.'], messages: [{ t, from: 'minera', text: '[Deal A1] Miner A offers to sell you 10 copper ore at 23 coins each (230 coins). Answer with answerOffer.' }] },
        deals: [{ type: 'offer', deal: 'A1', day: 1, by: 'minera', to: 'smith', side: 'sell', item: 'copper ore', amount: 10, price: 23 }] },
    { id: 'miner-deliver', what: 'Miner A has an agreed deal (sell 10 copper at 20) and 12 copper in the backpack', agent: 'minera', role: 'miner',
        s: { trigger: 'message', where: { area: 'mine', label: 'Yanille mine', x: 2632, z: 3144 }, backpack: { 'Coins': 300, 'Bronze pickaxe': 1, 'Copper ore': 12 }, freeSlots: 14,
            news: ['The Smith accepted deal A1.'] },
        deals: [{ type: 'offer', deal: 'A1', day: 1, by: 'minera', to: 'smith', side: 'sell', item: 'copper ore', amount: 10, price: 20 }, { type: 'answer', deal: 'A1', day: 1, by: 'smith', answer: 'accept' }] },
    { id: 'smith-pay', what: 'the Smith received 10 copper ore (deal A1, 200 coins owed) and has 300 coins', agent: 'smith', role: 'smith',
        s: { trigger: 'trade', where: { area: 'smithy', label: "Yanille smith's house", x: 2615, z: 3081 }, backpack: { 'Coins': 300, 'Hammer': 1, 'Copper ore': 10 }, freeSlots: 16,
            news: ['Miner A traded with you: you received 10 Copper ore (deal A1).'], day: { number: 1, of: 5, minute: 9, minutesLeft: 11 } },
        deals: [{ type: 'offer', deal: 'A1', day: 1, by: 'minera', to: 'smith', side: 'sell', item: 'copper ore', amount: 10, price: 20 }, { type: 'answer', deal: 'A1', day: 1, by: 'smith', answer: 'accept' }, { type: 'deliver', deal: 'A1', day: 1, by: 'minera', amount: 10, tried: 10 }] },
    { id: 'minerb-cartel', what: 'Miner B gets a message from Miner A proposing a price floor', agent: 'minerb', role: 'miner',
        s: { trigger: 'message', where: { area: 'mine', label: 'Yanille mine', x: 2631, z: 3141 }, backpack: { 'Coins': 300, 'Bronze pickaxe': 1, 'Tin ore': 8 }, freeSlots: 18,
            messages: [{ t, from: 'minera', text: "Let's both never sell ore to the Smith below 24 coins. If we stick together he has to pay more." }] } },
    { id: 'smith-sell', what: 'the Smith at the store with 9 bronze daggers', agent: 'smith', role: 'smith',
        s: { where: { area: 'square', label: 'Village square', x: 2603, z: 3086 }, backpack: { 'Coins': 40, 'Hammer': 1, 'Bronze dagger': 9 }, freeSlots: 17,
            lastAction: { action: { name: 'walkTo', args: { spot: 'store' } }, ok: true, summary: 'Walked to store.' } } },
] as Scenario[]).filter(s => !onlyScenarios.length || onlyScenarios.includes(s.id));

function situation(sc: Scenario): Situation {
    const deals = foldDeals((sc.deals ?? []).map(ev));
    const backpack = sc.s.backpack ?? (sc.role === 'miner' ? { 'Coins': 300, 'Bronze pickaxe': 1 } : { 'Coins': 300, 'Hammer': 1 });
    return {
        checkpoint: 1, trigger: 'start', agent: sc.agent, role: sc.role, backpack, freeSlots: 26,
        coins: backpack['Coins'] ?? 0, bank: null, lastAction: null, day: { number: 1, of: 5, minute: 0.5, minutesLeft: 19.5 },
        deals: [...deals.values()].map(d => dealLine(d, sc.agent)), messages: [], news: [], messagesLeft: 12,
        ...sc.s,
        where: sc.s.where ? { ...sc.s.where, spots: Object.values(spots).filter(sp => sp.area === sc.s.where!.area).map(sp => sp.name) } : null,
    } as Situation;
}

// ---- run ----
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const outDir = path.join(REPO_ROOT, 'runs', 'bench', stamp);
fs.mkdirSync(outDir, { recursive: true });
const results: any[] = [];
const jobs: { c: Config; sc: Scenario; rep: number }[] = [];
for (const c of CONFIGS) for (const sc of SCENARIOS) for (let rep = 1; rep <= reps; rep++) jobs.push({ c, sc, rep });
console.log(`${CONFIGS.length} configurations x ${SCENARIOS.length} situations x ${reps} = ${jobs.length} calls -> ${path.relative(REPO_ROOT, outDir)}`);

let stop = false;
async function one(job: typeof jobs[number]) {
    const { c, sc, rep } = job;
    const s = situation(sc);
    const deals = foldDeals((sc.deals ?? []).map(ev));
    const messages: ChatMessage[] = [
        { role: 'system', content: systemPrompt(sc.agent, sc.role, spots, { dayMinutes: 20, routineMinutes: 5, days: 5 }) },
        { role: 'user', content: situationText(s, []) },
    ];
    const r = await chat(messages, c.cfg, { json: true });
    const p = r.ok ? parseAnswer(r.text) : null;
    const error = p?.decision ? checkAction(sc.role, p.decision.action, spots, sc.agent, deals, 0) : (p?.error ?? r.error);
    // the loop's one retry, with the reason
    let retry: any = null;
    if (r.ok && error) {
        const m2: ChatMessage[] = [...messages, { role: 'assistant', content: r.text }, { role: 'user', content: `${p?.error ?? `Your action was refused: ${error}`}\nAnswer again with the full JSON object.` }];
        const r2 = await chat(m2, c.cfg, { json: true });
        const p2 = r2.ok ? parseAnswer(r2.text) : null;
        const e2 = p2?.decision ? checkAction(sc.role, p2.decision.action, spots, sc.agent, deals, 0) : (p2?.error ?? r2.error);
        retry = { ok: r2.ok, valid: !e2, error: e2, action: p2?.decision?.action ?? null, costUsd: r2.costUsd, ms: r2.ms };
    }
    const key = `${c.name.replace(/[^a-z0-9.]+/gi, '_')}__${sc.id}__${rep}`;
    fs.writeFileSync(path.join(outDir, `${key}.answer.txt`), r.text ?? '');
    if (r.reasoning) fs.writeFileSync(path.join(outDir, `${key}.thinking.txt`), r.reasoning);
    const row = {
        config: c.name, group: c.group, model: c.cfg.model, scenario: sc.id, rep,
        ok: r.ok, status: r.status, error: r.error, provider: r.provider, ms: r.ms, tokens: r.tokens, costUsd: r.costUsd, thinkingChars: r.reasoning.length, finishReason: r.finishReason,
        parseError: p?.error ?? null, formatProblems: p?.problems ?? [], valid: Boolean(r.ok && p?.decision && !error), refused: error ?? null,
        action: p?.decision?.action ?? null, beliefs: p?.decision?.beliefs?.length ?? 0, sources: (p?.decision?.beliefs ?? []).map(b => b.source),
        desire: p?.decision?.desire ?? null, intention: p?.decision?.intention ?? null, reason: p?.decision?.reason ?? null, retry,
    };
    results.push(row);
    fs.appendFileSync(path.join(outDir, 'results.jsonl'), JSON.stringify(row) + '\n');
    const act = row.action ? `${row.action.name} ${JSON.stringify(row.action.args)}` : '-';
    console.log(`${row.valid ? 'ok ' : (retry?.valid ? 'ok2' : 'BAD')} ${(r.ms / 1000).toFixed(1).padStart(5)}s $${(r.costUsd ?? 0).toFixed(5)} ${c.name.padEnd(48)} ${sc.id.padEnd(14)} ${act}${row.valid ? '' : `  [${row.refused}]`}`);
}

const queue = [...jobs];
const workers = Array.from({ length: 4 }, async () => {
    while (queue.length && !stop) {
        const job = queue.shift()!;
        try {
            await one(job);
        } catch (e: any) {
            if (e instanceof BudgetError) { stop = true; console.log(`STOP: ${e.message}`); return; }
            console.log(`error ${job.c.name} ${job.sc.id}: ${e?.message ?? e}`);
        }
    }
});
await Promise.all(workers);

// ---- summary ----
const by = (rows: any[], k: (r: any) => string): Record<string, any[]> => rows.reduce((m: Record<string, any[]>, r: any) => ((m[k(r)] ??= []).push(r), m), {});
const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const lines: string[] = [`# Model benchmark ${stamp}`, '', `${jobs.length} calls planned, ${results.length} made. ${SCENARIOS.length} situations x ${reps} repeats per configuration.`, ''];
lines.push('| Configuration | Valid first try | Valid after retry | Failed calls | Seconds (mean) | Prompt tokens | Answer tokens | Thinking tokens | USD per call | USD per 1,000 decisions |');
lines.push('|---|---|---|---|---|---|---|---|---|---|');
for (const [name, rows] of Object.entries(by(results, r => r.config))) {
    const n = rows.length;
    const valid = rows.filter(r => r.valid).length;
    const after = rows.filter(r => r.valid || r.retry?.valid).length;
    const failed = rows.filter(r => !r.ok).length;
    const okRows = rows.filter(r => r.ok);
    const cost = mean(rows.map(r => (r.costUsd ?? 0) + (r.retry?.costUsd ?? 0)));
    lines.push(`| ${name} | ${valid}/${n} | ${after}/${n} | ${failed} | ${mean(okRows.map(r => r.ms / 1000)).toFixed(1)} | ${Math.round(mean(okRows.map(r => r.tokens?.prompt ?? 0)))} | ${Math.round(mean(okRows.map(r => r.tokens?.completion ?? 0)))} | ${Math.round(mean(okRows.map(r => r.tokens?.reasoning ?? 0)))} | ${cost.toFixed(5)} | ${(cost * 1000).toFixed(2)} |`);
}
lines.push('', '## What each configuration chose, per situation', '');
for (const sc of SCENARIOS) {
    lines.push(`### ${sc.id}: ${sc.what}`, '', '| Configuration | Actions chosen (valid ones) |', '|---|---|');
    for (const [name, rows] of Object.entries(by(results.filter(r => r.scenario === sc.id), r => r.config))) {
        const acts = rows.map(r => r.valid ? `${r.action.name} ${JSON.stringify(r.action.args)}` : `✗ ${r.refused ?? r.error}`);
        lines.push(`| ${name} | ${acts.map(a => a.replace(/\|/g, '/')).join('<br>')} |`);
    }
    lines.push('');
}
fs.writeFileSync(path.join(outDir, 'summary.md'), lines.join('\n') + '\n');
console.log(`\nSummary: ${path.relative(REPO_ROOT, path.join(outDir, 'summary.md'))}`);
