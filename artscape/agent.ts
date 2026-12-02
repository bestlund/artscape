// Run one agent through the loop: situation -> decide -> act -> checkpoint.
// Everything is logged into a run folder (runs/<run-id>/).
//
//   bun artscape/agent.ts minera [--brain=scripted|model] [--model=<openrouter id>]
//                                [--checkpoints=6] [--day-minutes=20] [--routine-minutes=5]
//                                [--run=<run-id>] [--condition=dev]
//
// Needs the engine, the gateway and the bot's game client running, and the bot
// in the home area (Yanille). Brains: "scripted" (fixed rules, miners only) and
// "model" (the language model from artscape/agent/model.json, or --model=).

import path from 'path';
import { runLogged } from './logger/run-logged';
import { runAgent, type Brain } from './agent/loop';
import { scriptedMiner } from './agent/scripted-brain';
import { createModelBrain } from './agent/model-brain';
import { loadModelConfig } from './agent/openrouter';
import { loadSpots } from './agent/spots';
import type { Role } from './agent/toolkit';

const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const agentName = process.argv.slice(2).find(a => !a.startsWith('-'))?.toLowerCase();
function roleOf(name: string | undefined): Role {
    if (name?.startsWith('miner')) return 'miner';
    if (name === 'smith') return 'smith';
    console.error('Usage: bun artscape/agent.ts <minera|minerb|smith> [--brain=scripted|model] [--model=<id>] [--checkpoints=6] [--day-minutes=20] [--routine-minutes=5]');
    process.exit(1);
}
const role = roleOf(agentName);

const brainName = arg('brain', 'scripted');
if (brainName !== 'scripted' && brainName !== 'model') {
    console.error(`Unknown brain "${brainName}". Use --brain=scripted or --brain=model.`);
    process.exit(1);
}
if (brainName === 'scripted' && role !== 'miner') {
    console.error(`No scripted brain for the ${role} yet.`);
    process.exit(1);
}
const modelCfg = brainName === 'model' ? loadModelConfig(undefined, { modelId: arg('model', '') }) : null;

const checkpoints = Number(arg('checkpoints', '6'));
const dayMinutes = Number(arg('day-minutes', '20'));
const routineMinutes = Number(arg('routine-minutes', '5'));

await runLogged(async ctx => {
    let brain: Brain = scriptedMiner;
    if (modelCfg) {
        const spots = loadSpots(path.join(ctx.run.dir, 'files', 'config', 'areas.json'));
        brain = createModelBrain(ctx.log, modelCfg, role, spots, { dayMinutes, routineMinutes });
    }
    const end = await runAgent(ctx, { role, brain, checkpoints, dayMinutes, routineMinutes });
    console.log(`Stopped: ${end.reason} (${end.checkpoints} checkpoints).`);
}, {
    timeout: (dayMinutes + 2) * 60_000, // safety stop
    note: `agent loop, brain ${modelCfg ? `model:${modelCfg.model}` : 'scripted-miner'}`,
    model: modelCfg?.model ?? null,
});
