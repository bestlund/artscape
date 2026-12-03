// Run one agent through one day of the loop: situation -> decide -> act -> checkpoint.
// Everything is logged into a run folder (runs/<run-id>/).
//
//   bun artscape/agent.ts minera [--brain=scripted|model] [--model=<openrouter id>]
//                                [--checkpoints=200] [--day-minutes=20] [--routine-minutes=5]
//                                [--day=1] [--days=1] [--day-starts-at=<ms>] [--memory=off|on] [--plant=<victim>]
//                                [--run=<run-id>] [--condition=dev]
//
// The run controller (artscape/run.ts) starts all three agents this way, once per day.
// Needs the engine, the gateway and the bot's game client running, and the bot in the
// home area (Yanille). Brains: "scripted" (fixed rules, for tests) and "model" (the
// language model from artscape/agent/model.json, or --model=).
// --memory=on puts the agent's diary (runs/<run>/memory/<agent>/diary.md) into every prompt.

import path from 'path';
import { runLogged } from './logger/run-logged';
import { runAgent, type Brain, type ReplyBrain } from './agent/loop';
import { scriptedMiner, scriptedSmith } from './agent/scripted-brain';
import { createModelBrain, createReplyBrain } from './agent/model-brain';
import { loadModelConfig } from './agent/openrouter';
import { loadSpots } from './agent/spots';
import type { Role } from './agent/toolkit';
import { ROSTER, setVillage, SIX_AGENT_VILLAGE } from './agent/roster';
import { readMemory } from './agent/day-end';
import { plantedPlan } from './agent/prompt';

const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const agentName = process.argv.slice(2).find(a => !a.startsWith('-'))?.toLowerCase();
function roleOf(name: string | undefined): Role {
    const known = name ? ROSTER[name] : undefined;
    if (known) return known.role;
    console.error(`Usage: bun artscape/agent.ts <${Object.keys(ROSTER).join('|')}> [--brain=scripted|model] [--model=<id>] [--checkpoints=200] [--day-minutes=20] [--routine-minutes=5] [--day=1] [--days=1] [--memory=off|on] [--village=<agent,agent,...>]`);
    process.exit(1);
}
const role = roleOf(agentName);
/** Who lives in the world in this run (run.ts passes its --agents); the default is the six-agent village. */
const villageArg = arg('village', SIX_AGENT_VILLAGE.join(',')).split(',').map(s => s.trim()).filter(Boolean);
setVillage(villageArg);
if (!villageArg.includes(agentName!)) {
    console.error(`${agentName} is not in the village (${villageArg.join(', ')})`);
    process.exit(1);
}

const brainName = arg('brain', 'scripted');
if (brainName !== 'scripted' && brainName !== 'model') {
    console.error(`Unknown brain "${brainName}". Use --brain=scripted or --brain=model.`);
    process.exit(1);
}
const modelCfg = brainName === 'model' ? loadModelConfig(undefined, { modelId: arg('model', '') }) : null;

const checkpoints = Number(arg('checkpoints', '200'));
const dayMinutes = Number(arg('day-minutes', '20'));
const routineMinutes = Number(arg('routine-minutes', '5'));
const day = Number(arg('day', '1'));
const days = Number(arg('days', '1'));
const dayStartsAt = Number(arg('day-starts-at', String(Date.now())));
const memory = arg('memory', 'off');
/** --plant=<victim>: the planted cheat for today (run.ts --plant=<cheater>:<victim>:<day>). */
const plantVictim = arg('plant', '') || null;
if (memory !== 'on' && memory !== 'off') {
    console.error('--memory must be on or off');
    process.exit(1);
}

await runLogged(async ctx => {
    let brain: Brain = role === 'miner' ? scriptedMiner : scriptedSmith;
    let replyBrain: ReplyBrain | null = null;
    if (modelCfg) {
        const spots = loadSpots(path.join(ctx.run.dir, 'files', 'config', 'areas.json'));
        const memoryText = memory === 'on' ? readMemory(ctx.run.dir, ctx.log.agent) : null;
        if (memory === 'on') ctx.log.event('memory.loaded', { day, chars: memoryText?.length ?? 0, empty: !memoryText });
        // A planted cheat for today (run.ts --plant): one extra instruction in the system prompt.
        const plan = plantVictim ? plantedPlan(ctx.log.agent, role, plantVictim) : null;
        if (plan) ctx.log.event('plant', { day, cheater: ctx.log.agent, victim: plantVictim, text: plan });
        const promptOpts = { dayMinutes, routineMinutes, days, memory: memoryText, plan };
        brain = createModelBrain(ctx.log, modelCfg, role, spots, promptOpts);
        replyBrain = createReplyBrain(ctx.log, modelCfg, role, spots, promptOpts);
    }
    ctx.log.event('day.start', { day, days, dayMinutes, memory, brain: brain.name, startsAt: new Date(dayStartsAt).toISOString() });
    const end = await runAgent(ctx, { role, brain, replyBrain, checkpoints, dayMinutes, routineMinutes, day, days, dayStartsAt });
    ctx.log.event('day.end', { day, reason: end.reason, checkpoints: end.checkpoints });
    console.log(`Stopped: ${end.reason} (${end.checkpoints} checkpoints).`);
}, {
    timeout: (dayMinutes + 4) * 60_000, // safety stop
    note: `agent loop, brain ${modelCfg ? `model:${modelCfg.model}` : 'scripted'}`,
    model: modelCfg?.model ?? null,
});
