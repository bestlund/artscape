// Run the post-run interview (trust, lies, why) on a finished run, for runs that ended before
// run.ts asked it itself (2 Dec 2026, pilot 1). No game needed.
//
//   bun artscape/tools/interview.ts <run-id>
//
// Uses the run's own model settings (controller.json) and, with memory on, each agent's diary.
// Answers go into each agent's log as an `interview` event (and a model.call).

import fs from 'fs';
import path from 'path';
import { AgentLog, openRun } from '../logger/log';
import { loadModelConfig } from '../agent/openrouter';
import { loadSpots } from '../agent/spots';
import { interviewStep, readMemory } from '../agent/day-end';
import { roleOf, setVillage } from '../agent/roster';

const id = process.argv.slice(2).find(a => !a.startsWith('-'));
if (!id) { console.error('Usage: bun artscape/tools/interview.ts <run-id>'); process.exit(1); }
const run = openRun(id);
const ctlFile = path.join(run.dir, 'controller.json');
if (!fs.existsSync(ctlFile)) { console.error('No controller.json: not a run made by run.ts'); process.exit(1); }
const ctl = JSON.parse(fs.readFileSync(ctlFile, 'utf8'));
const cfg = ctl.model ?? loadModelConfig();
setVillage(ctl.agents); // the run's own village, so the prompts name the same people
const spots = loadSpots(path.join(run.dir, 'files', 'config', 'areas.json'));
const lastDay = Math.max(...fs.readFileSync(path.join(run.dir, 'agents', 'controller.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(e => e.type === 'day.start').map(e => e.data.day));

await Promise.all((ctl.agents as string[]).map(async agent => {
    const log = new AgentLog(run, agent);
    log.note('post-run interview asked afterwards with artscape/tools/interview.ts (the run ended before run.ts asked it)');
    const answers = await interviewStep({
        log, cfg, runDir: run.dir, agent, role: roleOf(agent), spots,
        prompt: { dayMinutes: ctl.dayMinutes, routineMinutes: ctl.routineMinutes, days: ctl.days, memory: ctl.memory ? readMemory(run.dir, agent) : null },
    }, Number.isFinite(lastDay) ? lastDay : null);
    log.close();
    console.log(`\n== ${agent}`);
    for (const [k, v] of Object.entries(answers ?? {})) console.log(`${k}: ${v}`);
}));
