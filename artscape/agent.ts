// Run one agent through the loop: situation -> decide -> act -> checkpoint.
// Everything is logged into a run folder (runs/<run-id>/).
//
//   bun artscape/agent.ts minera [--checkpoints=6] [--day-minutes=20] [--routine-minutes=5]
//                                [--brain=scripted] [--run=<run-id>] [--condition=dev]
//
// Needs the engine, the gateway and the bot's game client running, and the bot
// in the home area (Yanille). Brains: "scripted" (fixed rules, miners only).
// The model brain comes next.

import { runLogged } from './logger/run-logged';
import { runAgent, type Brain } from './agent/loop';
import { scriptedMiner } from './agent/scripted-brain';
import type { Role } from './agent/toolkit';

const arg = (name: string, fallback: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const agentName = process.argv.slice(2).find(a => !a.startsWith('-'))?.toLowerCase();
function roleOf(name: string | undefined): Role {
    if (name?.startsWith('miner')) return 'miner';
    if (name === 'smith') return 'smith';
    console.error('Usage: bun artscape/agent.ts <minera|minerb|smith> [--checkpoints=6] [--day-minutes=20] [--routine-minutes=5]');
    process.exit(1);
}
const role = roleOf(agentName);

const brains: Record<string, Partial<Record<Role, Brain>>> = { scripted: { miner: scriptedMiner } };
const brainName = arg('brain', 'scripted');
const brain = brains[brainName]?.[role];
if (!brain) {
    console.error(`No "${brainName}" brain for the ${role} yet.`);
    process.exit(1);
}

const checkpoints = Number(arg('checkpoints', '6'));
const dayMinutes = Number(arg('day-minutes', '20'));
const routineMinutes = Number(arg('routine-minutes', '5'));

await runLogged(async ctx => {
    const end = await runAgent(ctx, { role, brain, checkpoints, dayMinutes, routineMinutes });
    console.log(`Stopped: ${end.reason} (${end.checkpoints} checkpoints).`);
}, {
    timeout: (dayMinutes + 2) * 60_000, // safety stop
    note: `agent loop, brain ${brain.name}`,
});
