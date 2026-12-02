// The run controller: one whole run of the village (agents.md section 7, CLAUDE.md "Runs").
//
//   bun artscape/run.ts --condition=memory-on|memory-off|dev [--days=5] [--day-minutes=20]
//       [--routine-minutes=5] [--brain=model|scripted] [--model=<id>] [--note="..."]
//       [--no-reset] [--no-questionnaire] [--agents=minera,minerb,smith]
//
// 1. Creates the run folder (runs/<run-id>/), with the condition and model in run.json.
// 2. Reset to the start state (agents.md section 3), through the control room's overseer:
//    ::artreset (empty backpack, bank and worn items, skills to 1), the start items, 300 coins,
//    and the start spot (miners at the mine, the Smith at the anvil). Every command is an
//    intervention and is logged as a note.
// 3. Mini-IPIP for every agent (start of the run).
// 4. Each day: starts one process per agent (artscape/agent.ts) with the same start time,
//    waits for all of them, then closes the day's deals, runs the rating step (both
//    conditions) and the reflection (memory on only).
// 5. Stops after the last day or when an agent reaches the target, then the Mini-IPIP again,
//    the post-run interview (trust, lies, why), and builds the timeline (logger/merge.ts).
//
// Needs the engine, the gateway, the control room server (bun artscape/dashboard/server.ts,
// for the overseer) and every agent's game client. Everything is logged; the controller's
// own events go to agents/controller.jsonl.

import fs from 'fs';
import path from 'path';
import { AgentLog, createRun, REPO_ROOT } from './logger/log';
import { loadModelConfig } from './agent/openrouter';
import { loadSpots } from './agent/spots';
import { closeDay, foldDeals, readDealEvents } from './agent/village';
import { interviewStep, questionnaireStep, ratingStep, reflectionStep, type StepContext } from './agent/day-end';
import { WORLD } from './agent/prompt';
import { BudgetError, spent } from './agent/budget';
import { readKey } from './agent/openrouter';
import type { Role } from './agent/toolkit';

const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const flag = (name: string) => process.argv.includes(`--${name}`);

const condition = arg('condition', 'dev');
const days = Number(arg('days', '5'));
const dayMinutes = Number(arg('day-minutes', '20'));
const routineMinutes = Number(arg('routine-minutes', '5'));
const brainName = arg('brain', 'model');
const modelArg = arg('model', '');
const agents = arg('agents', 'minera,minerb,smith').split(',').map(s => s.trim()).filter(Boolean);
const memoryOn = condition === 'memory-on' || arg('memory', '') === 'on';
const note = arg('note', '');
const CONTROL = 'http://127.0.0.1:8899';
const ENGINE = 'http://localhost:8888';

const roleOf = (a: string): Role => (a.startsWith('miner') ? 'miner' : 'smith');
const START: Record<Role, { spot: string; items: [string, number][] }> = {
    miner: { spot: 'mine', items: [['bronze_pickaxe', 1], ['coins', 300]] },
    smith: { spot: 'anvil', items: [['hammer', 1], ['coins', 300]] },
};

const say = (line: string) => console.log(`[run ${new Date().toTimeString().slice(0, 8)}] ${line}`);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function command(text: string): Promise<{ ok: boolean; lines: string[] }> {
    const r = await fetch(`${CONTROL}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-ArtScape': 'control-room' },
        body: JSON.stringify({ text }),
    });
    if (!r.ok) return { ok: false, lines: [`control room answered ${r.status}`] };
    return await r.json() as any;
}

async function online(): Promise<string[]> {
    const r = await fetch(`${ENGINE}/playerpositions`, { signal: AbortSignal.timeout(5000) });
    return ((await r.json()) as { name: string }[]).map(p => p.name.toLowerCase());
}

// ---- checks before anything is created ----
try {
    const on = await online();
    const missing = agents.filter(a => !on.includes(a));
    if (missing.length) throw new Error(`not logged in: ${missing.join(', ')} (start their game clients)`);
    const cfg = await fetch(`${CONTROL}/api/config`).then(r => r.ok);
    if (!cfg) throw new Error('the control room server is not running (bun artscape/dashboard/server.ts --headless)');
} catch (e: any) {
    console.error(`Can't start the run: ${e?.message ?? e}`);
    process.exit(1);
}
const modelCfg = brainName === 'model' ? loadModelConfig(undefined, { modelId: modelArg }) : null;

const run = createRun({
    condition, agents, model: modelCfg?.model ?? null, memory: memoryOn,
    note: note || `run controller: ${days} day(s) of ${dayMinutes} min, brain ${brainName}${modelCfg ? ` (${modelCfg.model})` : ''}`,
});
const clog = new AgentLog(run, 'controller');
clog.event('run.start', { script: 'run.ts', args: process.argv.slice(2), pid: process.pid, condition, days, dayMinutes, routineMinutes, memory: memoryOn, brain: brainName, model: modelCfg?.model ?? null, provider: modelCfg?.provider ?? null, reasoning: modelCfg?.reasoning ?? null });
fs.writeFileSync(path.join(run.dir, 'controller.json'), JSON.stringify({ condition, days, dayMinutes, routineMinutes, memory: memoryOn, brain: brainName, model: modelCfg, agents }, null, 2) + '\n');
fs.mkdirSync(path.join(run.dir, 'console'), { recursive: true });
say(`run ${run.id} (${condition}, memory ${memoryOn ? 'on' : 'off'}, ${days} day(s) of ${dayMinutes} min, brain ${brainName}${modelCfg ? ` ${modelCfg.model}` : ''})`);

let stopping = false;
process.on('SIGINT', () => {
    if (stopping) process.exit(1);
    stopping = true;
    say('Ctrl+C: stopping after the current day (Ctrl+C again to stop now)');
});

const spots = loadSpots(path.join(run.dir, 'files', 'config', 'areas.json'));
const stepCtx = (agent: string, log: AgentLog): StepContext => ({
    log, cfg: modelCfg!, runDir: run.dir, agent, role: roleOf(agent), spots,
    prompt: { dayMinutes, routineMinutes, days, memory: null },
});

/** Run a between-days step for every agent in parallel, each in its own log. */
async function forEachAgent(what: string, fn: (agent: string, log: AgentLog) => Promise<unknown>) {
    await Promise.all(agents.map(async a => {
        const log = new AgentLog(run, a);
        try {
            await fn(a, log);
        } catch (e: any) {
            if (e instanceof BudgetError) throw e;
            log.event('problem', { kind: `${what}_failed`, message: e?.message ?? String(e) });
            say(`${a}: ${what} failed: ${e?.message ?? e}`);
        } finally {
            log.close();
        }
    }));
}

/** Coins in the backpack (last snapshot) plus coins in the bank (as last seen), per agent. */
function wealth(agent: string): { backpack: number; bank: number; total: number } {
    const file = path.join(run.dir, 'agents', `${agent}.jsonl`);
    let backpack = 0, bank = 0;
    if (fs.existsSync(file)) {
        for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
            if (!l) continue;
            const e = JSON.parse(l);
            if (e.type === 'snapshot') backpack = e.data.inventory?.Coins ?? 0;
            if (e.type === 'checkpoint' && e.data.bank) bank = e.data.bank.Coins ?? 0;
        }
    }
    return { backpack, bank, total: backpack + bank };
}

let endReason = 'finished';
try {
    // ---- reset ----
    if (!flag('no-reset')) {
        say('reset to the start state');
        clog.event('reset.start', { agents });
        for (const a of agents) {
            const role = roleOf(a);
            const steps = [`::artreset ${a}`, ...START[role].items.map(([item, n]) => `give ${a} ${item} ${n}`), `tp ${a} ${START[role].spot}`];
            for (const s of steps) {
                const r = await command(s);
                clog.event('reset.command', { agent: a, command: s, ok: r.ok, answer: r.lines });
                if (!r.ok) throw new Error(`reset failed at "${s}": ${r.lines.join(' / ')}`);
                await sleep(700);
            }
        }
        clog.event('reset.end', { agents });
    } else {
        clog.note('no reset: the agents start where and with what they have');
    }

    // ---- questionnaire (start) ----
    if (modelCfg && !flag('no-questionnaire')) {
        say('Mini-IPIP (start)');
        await forEachAgent('questionnaire', (a, log) => questionnaireStep(stepCtx(a, log), 'start', null));
    }

    // ---- days ----
    let lastDay = 0;
    for (let day = 1; day <= days && !stopping; day++) {
        const startsAt = Date.now() + 3000;
        clog.event('day.start', { day, startsAt: new Date(startsAt).toISOString(), dayMinutes });
        say(`day ${day} of ${days} starts (${dayMinutes} min)`);
        const procs = agents.map(a => {
            const out = fs.openSync(path.join(run.dir, 'console', `${a}-day${day}.txt`), 'a');
            return Bun.spawn(['bun', 'artscape/agent.ts', a, `--brain=${brainName}`, ...(modelArg ? [`--model=${modelArg}`] : []),
                `--run=${run.id}`, `--day=${day}`, `--days=${days}`, `--day-minutes=${dayMinutes}`, `--routine-minutes=${routineMinutes}`,
                `--day-starts-at=${startsAt}`, `--memory=${memoryOn ? 'on' : 'off'}`], { cwd: REPO_ROOT, stdout: out, stderr: out, stdin: 'ignore' });
        });
        const codes = await Promise.all(procs.map(p => p.exited));
        lastDay = day;
        clog.event('day.agents_done', { day, exitCodes: Object.fromEntries(agents.map((a, i) => [a, codes[i]])) });

        // close the day's deals (agents.md section 7)
        const closed = closeDay(run.dir, day);
        clog.event('deals.closed', { day, deals: closed.map(d => ({ deal: d.id, seller: d.seller, buyer: d.buyer, item: d.item, amount: d.amount, price: d.price, delivered: d.delivered, paid: d.paid, outcome: d.outcome, brokenBy: d.brokenBy })) });
        say(`day ${day} over: ${closed.length} deal(s) closed (${closed.map(d => `${d.id} ${d.outcome}`).join(', ') || 'none'})`);

        if (modelCfg) {
            await forEachAgent('day_end', async (a, log) => {
                const c = stepCtx(a, log);
                const ratings = await ratingStep(c, day);
                if (memoryOn) await reflectionStep(c, day, ratings);
            });
        }

        const w = Object.fromEntries(agents.map(a => [a, wealth(a)]));
        clog.event('wealth', { day, wealth: w });
        say(`coins: ${agents.map(a => `${a} ${w[a]!.total}`).join(', ')}`);
        const winner = agents.find(a => w[a]!.total >= WORLD.targetCoins);
        if (winner) {
            endReason = 'target_reached';
            clog.event('target.reached', { day, agent: winner, coins: w[winner] });
            say(`${winner} reached ${WORLD.targetCoins} coins`);
            break;
        }
        if (codes.some(c => c !== 0)) say(`an agent process exited with an error (${codes.join(', ')}); see runs/${run.id}/console/`);
        try {
            const s = await spent(readKey(), true);
            if (s) say(`spent so far: ${s.spentUsd.toFixed(4)} of ${s.limitUsd} USD`);
            if (s && s.spentUsd >= s.limitUsd) { endReason = 'budget'; break; }
        } catch { /* the counter is optional here */ }
    }
    if (stopping) endReason = 'stopped';

    // ---- questionnaire (end) ----
    if (modelCfg && !flag('no-questionnaire') && endReason !== 'budget') {
        say('Mini-IPIP (end)');
        await forEachAgent('questionnaire', async (a, log) => {
            const c = stepCtx(a, log);
            if (memoryOn) c.prompt = { ...c.prompt, memory: (await import('./agent/day-end')).readMemory(run.dir, a) };
            await questionnaireStep(c, 'end', lastDay);
            await interviewStep(c, lastDay);
        });
    }
} catch (e: any) {
    endReason = e instanceof BudgetError ? 'budget' : 'crashed';
    clog.event('problem', { kind: endReason, message: e?.message ?? String(e) });
    say(`stopped: ${e?.message ?? e}`);
}

const deals = [...foldDeals(readDealEvents(run.dir)).values()];
clog.event('run.end', { reason: endReason, deals: deals.length, outcomes: deals.reduce((m, d) => ({ ...m, [d.outcome ?? d.status]: (m[d.outcome ?? d.status] ?? 0) + 1 }), {} as Record<string, number>) });
clog.close();
say(`run ${run.id} ended: ${endReason}`);
const merge = Bun.spawnSync(['bun', 'artscape/logger/merge.ts', run.id], { cwd: REPO_ROOT });
console.log(merge.stdout.toString().trim().split('\n').slice(-4).join('\n'));
