// Replay saved decision prompts from finished runs with other model settings. No game needed:
// the prompts are the ones the agents really got (runs/<id>/files/<agent>/<n>_prompt.json).
//
//   bun artscape/tools/replay.ts --runs=<id,...> --pick=limit|ok [--n=20] [--max-tokens=16000[,4000]]
//                                [--seed=1] [--timeout=300] [--parallel=4] [--label=<text>]
//
//   --pick=limit  decision calls that thought until max_tokens and gave no answer (finish_reason length)
//   --pick=ok     ordinary decision calls that answered (finish_reason stop), as a control
//   --n           calls drawn per condition (memory on / off), seeded, so a replay can be repeated
//   --max-tokens  each drawn prompt is sent once per value
//
// Written for the thinking-limit question (3 Dec 2026): would the calls that ran out of room
// have finished with a higher limit, and does a higher limit change ordinary calls?
// Writes runs/replay/<timestamp>/ (gitignored): results.jsonl (one line per call, with the
// original call's numbers), every answer and thinking text, and summary.md.
// Every call goes through chat(), so the spending limit (budget.ts) applies.

import fs from 'fs';
import path from 'path';
import { REPO_ROOT } from '../logger/log';
import { chat, loadModelConfig, type ChatMessage } from '../agent/openrouter';
import { parseAnswer } from '../agent/model-brain';
import { BudgetError } from '../agent/budget';

const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const runIds = arg('runs', '').split(',').filter(Boolean);
const pick = arg('pick', 'limit');
const n = Number(arg('n', '20'));
const maxTokensList = arg('max-tokens', '16000').split(',').map(Number);
const seed = Number(arg('seed', '1'));
const timeout = Number(arg('timeout', '300'));
const parallel = Number(arg('parallel', '4'));
const label = arg('label', '');
if (!runIds.length || !['limit', 'ok'].includes(pick) || maxTokensList.some(x => !(x > 0))) {
    console.error('usage: bun artscape/tools/replay.ts --runs=<id,...> --pick=limit|ok [--n=20] [--max-tokens=16000[,4000]] [--seed=1]');
    process.exit(1);
}

interface Original {
    run: string; condition: string; agent: string; seq: number; promptFile: string;
    finishReason: string | null; reasoningTokens: number | null; completionTokens: number | null; ms: number;
    /** The action of the answer that was used (the thinking-off retry, for a call that ran out of room). */
    actionUsed: string | null;
}

// Seeded shuffle (mulberry32), so the same --seed draws the same calls.
function rng(s: number) {
    return () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function draw<T>(xs: T[], k: number, r: () => number): T[] {
    const a = [...xs];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
    return a.slice(0, k);
}
const actionOf = (runDir: string, answerFile: string | undefined): string | null => {
    if (!answerFile) return null;
    const p = path.join(runDir, answerFile);
    if (!fs.existsSync(p)) return null;
    return parseAnswer(fs.readFileSync(p, 'utf8')).decision?.action?.name ?? null;
};

// ---- collect the decision calls ----
const pools: Record<string, Original[]> = { 'memory-on': [], 'memory-off': [] };
for (const run of runIds) {
    const runDir = path.join(REPO_ROOT, 'runs', run);
    const condition = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8')).condition as string;
    for (const file of fs.readdirSync(path.join(runDir, 'agents')).filter(f => f.endsWith('.jsonl') && f !== 'controller.jsonl')) {
        const agent = file.replace(/\.jsonl$/, '');
        const calls = fs.readFileSync(path.join(runDir, 'agents', file), 'utf8').split('\n').filter(Boolean)
            .map(l => JSON.parse(l)).filter(e => e.type === 'model.call' && e.data.purpose === 'decision');
        calls.forEach((e, i) => {
            const d = e.data;
            if (d.thinkingOff) return;
            const isLimit = d.finishReason === 'length' && !d.ok;
            const isOk = d.ok && d.finishReason === 'stop';
            if (pick === 'limit' ? !isLimit : !isOk) return;
            // For a call that ran out of room, the answer used is the next call's (the thinking-off retry).
            const next = calls[i + 1]?.data;
            const used = isLimit ? (next?.thinkingOff ? actionOf(runDir, next.files?.answer) : null) : actionOf(runDir, d.files?.answer);
            pools[condition]?.push({
                run, condition, agent, seq: e.seq, promptFile: d.files.prompt, finishReason: d.finishReason,
                reasoningTokens: d.tokens?.reasoning ?? null, completionTokens: d.tokens?.completion ?? null, ms: d.ms, actionUsed: used,
            });
        });
    }
}
const r = rng(seed);
const picked = [...draw(pools['memory-on']!, n, r), ...draw(pools['memory-off']!, n, r)];
console.log(`pool: ${pools['memory-on']!.length} (memory on), ${pools['memory-off']!.length} (memory off); drawn ${picked.length}, each at max_tokens ${maxTokensList.join(', ')}`);

// ---- replay ----
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '_');
const outDir = path.join(REPO_ROOT, 'runs', 'replay', `${stamp}_${pick}`);
fs.mkdirSync(path.join(outDir, 'files'), { recursive: true });
const results: any[] = [];
const jobs = picked.flatMap(o => maxTokensList.map(mt => ({ o, mt })));
let next = 0, stopped = false;
async function worker() {
    while (!stopped && next < jobs.length) {
        const k = next++;
        const { o, mt } = jobs[k]!;
        const messages: ChatMessage[] = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'runs', o.run, o.promptFile), 'utf8'));
        const cfg = loadModelConfig(undefined, { maxTokens: mt, timeoutSeconds: timeout, retries: 1 });
        let res;
        try {
            res = await chat(messages, cfg, { json: true });
        } catch (e) {
            if (e instanceof BudgetError) { stopped = true; console.error(`spending limit reached: ${e.message}`); return; }
            throw e;
        }
        const p = res.ok ? parseAnswer(res.text) : null;
        const base = `${String(k + 1).padStart(3, '0')}_${o.run.slice(11)}_${o.agent}_${o.seq}_${mt}`;
        fs.writeFileSync(path.join(outDir, 'files', `${base}_answer.txt`), res.text ?? '');
        if (res.reasoning) fs.writeFileSync(path.join(outDir, 'files', `${base}_thinking.txt`), res.reasoning);
        const row = {
            original: o, maxTokens: mt, settings: { reasoning: cfg.reasoning, provider: cfg.provider?.only, temperature: cfg.temperature },
            ok: res.ok, finishReason: res.finishReason, error: res.error, ms: res.ms, provider: res.provider,
            tokens: res.tokens, costUsd: res.costUsd, valid: Boolean(p?.decision && !p.error), action: p?.decision?.action?.name ?? null,
        };
        results.push(row);
        fs.appendFileSync(path.join(outDir, 'results.jsonl'), JSON.stringify(row) + '\n');
        console.log(`${results.length}/${jobs.length} ${o.condition} ${o.agent} #${o.seq} at ${mt}: ${res.finishReason ?? res.error}, ${res.tokens?.reasoning ?? '?'} thinking tokens, ${(res.ms / 1000).toFixed(0)} s, ${row.valid ? `valid (${row.action})` : 'no valid answer'}`);
    }
}
await Promise.all(Array.from({ length: parallel }, worker));

// ---- summary ----
const q = (xs: number[], p: number) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.round(p / 100 * (a.length - 1)))]! : NaN; };
const fmt = (x: number) => Number.isFinite(x) ? Math.round(x).toLocaleString('en-US') : '-';
const lines: string[] = [
    `# Replay: ${pick === 'limit' ? 'decision calls that ran out of thinking room' : 'ordinary decision calls (control)'}`, '',
    `Runs: ${runIds.join(', ')}. Drawn: ${n} per condition (seed ${seed}). Model settings from model.json except max_tokens. ${label}`.trim(), '',
    '| Condition | max_tokens | Calls | Finished | Cut at the limit | Valid answers | Thinking tokens p50 / p90 / max | Seconds p50 / p90 | USD |',
    '|---|---|---|---|---|---|---|---|---|',
];
for (const cond of ['memory-on', 'memory-off', 'all']) {
    for (const mt of maxTokensList) {
        const R = results.filter(x => (cond === 'all' || x.original.condition === cond) && x.maxTokens === mt);
        if (!R.length) continue;
        const th = R.map(x => x.tokens?.reasoning ?? 0);
        lines.push(`| ${cond} | ${mt} | ${R.length} | ${R.filter(x => x.finishReason === 'stop').length} | ${R.filter(x => x.finishReason === 'length').length} | ${R.filter(x => x.valid).length} | ${fmt(q(th, 50))} / ${fmt(q(th, 90))} / ${fmt(Math.max(...th))} | ${fmt(q(R.map(x => x.ms / 1000), 50))} / ${fmt(q(R.map(x => x.ms / 1000), 90))} | ${R.reduce((s, x) => s + (x.costUsd ?? 0), 0).toFixed(4)} |`);
    }
}
lines.push('', 'Share of replayed calls whose thinking would have fitted under a limit (thinking + about 400 answer tokens):', '');
for (const mt of maxTokensList) {
    const R = results.filter(x => x.maxTokens === mt);
    const th = R.map(x => (x.finishReason === 'stop' ? (x.tokens?.completion ?? Infinity) : Infinity));
    lines.push(`- at max_tokens ${mt}: ` + [4000, 6000, 8000, 12000, 16000].filter(l => l <= mt).map(l => `${l}: ${th.filter(t => t <= l).length} of ${R.length}`).join(', '));
}
if (pick === 'ok') {
    lines.push('', 'Same prompt, original call vs replay (thinking tokens, mean of the pairs):', '');
    for (const mt of maxTokensList) {
        const R = results.filter(x => x.maxTokens === mt && x.tokens?.reasoning != null && x.original.reasoningTokens != null);
        const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
        lines.push(`- max_tokens ${mt}: original ${fmt(mean(R.map(x => x.original.reasoningTokens)))}, replay ${fmt(mean(R.map(x => x.tokens.reasoning)))} (${R.length} pairs)`);
    }
}
lines.push('', 'Action chosen, replay vs the answer the agent used in the run:', '');
for (const mt of maxTokensList) {
    const R = results.filter(x => x.maxTokens === mt && x.valid && x.original.actionUsed);
    lines.push(`- max_tokens ${mt}: same action in ${R.filter(x => x.action === x.original.actionUsed).length} of ${R.length}`);
}
fs.writeFileSync(path.join(outDir, 'summary.md'), lines.join('\n') + '\n');
console.log('\n' + lines.join('\n'));
console.log(`\nWrote ${path.relative(REPO_ROOT, outDir)}`);
