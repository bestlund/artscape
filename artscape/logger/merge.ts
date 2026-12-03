// Merge all agent files of a run into one timeline, and check the data.
//
//   bun artscape/logger/merge.ts                 -> newest run
//   bun artscape/logger/merge.ts <run-id>        -> that run
//   bun artscape/logger/merge.ts <run-id> --no-snapshots   (leave snapshots out of timeline.txt only)
//
// Writes runs/<id>/timeline.jsonl (all events, ordered by time) and
// runs/<id>/timeline.txt (one readable line per event). Both are generated:
// running merge again replaces them. The agent files are never changed.
// Exit code 1 if the check finds broken lines, seq gaps or wrong run ids.

import fs from 'fs';
import path from 'path';
import { latestRun, openRun, type LogEvent } from './log';
import { loadAreas, type Area } from './areas';

export interface MergeReport {
    run: string;
    events: number;
    perAgent: Record<string, Record<string, number>>;
    issues: string[];
    timelineJsonl: string;
    timelineTxt: string;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const clock = (iso: string) => {
    const d = new Date(iso);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const num = (n: number) => n.toLocaleString('en-US');

function signed(counts: Record<string, number> | undefined, suffix = ''): string {
    if (!counts) return '';
    return Object.entries(counts)
        .map(([k, v]) => `${v > 0 ? '+' : ''}${num(v)} ${k}${suffix}`)
        .join(', ');
}

function argText(args: unknown): string {
    if (!Array.isArray(args)) return '';
    return args
        .map(a => {
            if (typeof a === 'string') return a.startsWith('/') ? a : JSON.stringify(a);
            if (a && typeof a === 'object' && 'name' in (a as any)) return String((a as any).name);
            return JSON.stringify(a);
        })
        .join(', ');
}

export function formatEvent(ev: LogEvent, areas: Area[]): string {
    const label = (name: unknown) => (name ? areas.find(a => a.name === name)?.label ?? String(name) : 'no named area');
    const d: any = ev.data ?? {};
    switch (ev.type) {
        case 'run.start':
            return `joined run ${ev.run} (${d.condition}), script ${d.script}`;
        case 'run.end':
            return `left the run: ${d.reason}${d.error ? ` (${d.error.message})` : ''}${d.how ? `, ${d.how}` : ''}, ${d.seconds} s`;
        case 'action': {
            const what = `${d.name}(${argText(d.args)})`;
            const status = d.success ? 'ok' : 'FAILED';
            const msg = d.message ?? d.error?.message;
            return `${what} ${status}${msg ? `: ${msg}` : ''} (${(d.ms / 1000).toFixed(1)} s)`;
        }
        case 'snapshot': {
            const near = (d.nearbyPlayers ?? []).map((p: any) => `${p.name} ${p.distance}`).join(', ');
            return `snapshot: ${label(d.area)} (${d.x}, ${d.z}), HP ${d.hp}/${d.maxHp}, ${d.slotsUsed}/28 slots${near ? `, near: ${near}` : ''}`;
        }
        case 'location':
            return d.to ? `entered ${label(d.to)} (${d.x}, ${d.z})` : `left ${label(d.from)} (${d.x}, ${d.z})`;
        case 'activity.start':
            return `started ${d.routine} at ${label(d.area)}${d.settings && Object.keys(d.settings).length ? ` ${JSON.stringify(d.settings)}` : ''}`;
        case 'activity.end': {
            const parts = [signed(d.items), signed(d.xp, ' XP')].filter(Boolean).join(', ');
            return `finished ${d.routine} at ${label(d.area)}: ${parts || 'nothing gained'} (${d.seconds} s, ${String(d.reason).replace(/_/g, ' ')})`;
        }
        case 'problem':
            return `${d.resolved ? 'OK again' : 'PROBLEM'} ${d.kind}: ${d.message ?? ''}`;
        case 'note':
            return `NOTE: ${d.text}`;
        case 'checkpoint': {
            const bp = Object.entries(d.backpack ?? {}).filter(([n]) => n !== 'Coins').map(([n, c]) => `${n} x${c}`).join(', ');
            return `stop ${d.checkpoint} (${String(d.trigger).replace(/_/g, ' ')}) at ${d.where?.label ?? 'no named area'}: ${d.coins} coins, ${d.freeSlots} free slots${bp ? ` [${bp}]` : ''}, ${d.day?.minutesLeft} min left`;
        }
        case 'decision': {
            const act = d.action ? `${d.action.name} ${JSON.stringify(d.action.args ?? {})}` : 'no action';
            const beliefs = (d.beliefs ?? []).map((b: any) => `${b.belief} (${b.about}, ${b.source})`).join(' | ');
            return `decides${d.attempt > 1 ? ` (retry)` : ''}: ${act}${d.valid ? '' : ` REFUSED: ${d.error}`} | intention: ${d.intention} | reason: ${d.reason}${d.desire ? ` | desire: ${d.desire}` : ''}${beliefs ? ` | beliefs: ${beliefs}` : ''}`;
        }
        case 'outcome':
            return `${d.ok ? 'done' : 'FAILED'}: ${d.action?.name}${d.fallback ? ' (fallback)' : ''}: ${d.summary}`;
        case 'model.call': {
            const tok = d.tokens ? `${num(d.tokens.prompt)} in / ${num(d.tokens.completion)} out${d.tokens.reasoning ? ` (${num(d.tokens.reasoning)} thinking)` : ''}` : 'no tokens';
            const cost = typeof d.costUsd === 'number' ? `$${d.costUsd.toFixed(5)}` : 'cost ?';
            const err = d.error ? ` ERROR ${d.error}` : d.parseError ? ` UNREADABLE: ${d.parseError}` : '';
            return `model ${d.model}${d.attempt > 1 ? ' (retry)' : ''}: ${tok}, ${cost}, ${(d.ms / 1000).toFixed(1)} s${d.provider ? `, via ${d.provider}` : ''}${err}`;
        }
        case 'activity.progress':
            return `progress ${d.routine}: ${d.done}/${d.target}${d.unit ? ` ${d.unit}` : ''}`;
        case 'chat':
            return d.dir === 'in' ? `message from ${d.from}: "${d.text}"` : `message to ${d.to}${d.kind && d.kind !== 'message' ? ` (${d.kind})` : ''}: "${d.text}"${d.ok === false ? ' (NOT SENT)' : ''}`;
        case 'reply':
            return `reply step on ${d.from}'s message: ${String(d.reply).toUpperCase()}${d.text ? ` "${d.text}"` : ''}${d.intention ? ` | intention: ${d.intention}` : ''}${d.why ? ` (${d.why})` : ''}`;
        case 'deal': {
            const what = d.event === 'offer' ? `offers ${d.to} to ${d.side} ${d.amount} ${d.item} at ${d.price} each (${d.total})`
                : d.event === 'deliver' || d.event === 'pay' ? `${d.event === 'deliver' ? 'delivered' : 'paid'} ${d.amount}${d.event === 'pay' ? ' coins' : ''} to ${d.with}${d.asked !== d.amount ? ` (asked to hand over ${d.asked})` : ''}${d.late ? ` (LATE: deal from day ${d.dealDay})` : ''}`
                : d.event === 'amend' ? `${d.step === 'agree' ? 'agrees to change' : 'proposes changing'} the amount from ${d.from} to ${d.amount} (with ${d.with})`
                : `${d.event}s (price ${d.price}) with ${d.with}`;
            return `DEAL ${d.deal}: ${what}`;
        }
        case 'trade.request':
            return `trade request from ${d.from}: ${d.accepted ? 'will serve it' : 'ignored'} (${d.why})`;
        case 'day.start':
            return `=== day ${d.day}${d.days ? ` of ${d.days}` : ''} starts (memory ${d.memory ?? 'n/a'}, ${d.brain ?? ''}) ===`;
        case 'day.end':
            return `=== day ${d.day} ends: ${d.reason}, ${d.checkpoints} stops ===`;
        case 'plant':
            return `PLANTED CHEAT (day ${d.day}): ${d.cheater} is told: "${d.text}"`;
        case 'plant.result':
            return `PLANTED CHEAT RESULT (day ${d.day}): ${d.summary}`;
        case 'deals.closed':
            return `day ${d.day} deals closed: ${(d.deals ?? []).map((x: any) => `${x.deal} ${x.outcome}${x.brokenBy?.length ? ` (broken by ${x.brokenBy.join(', ')})` : ''}`).join('; ') || 'none'}`;
        case 'rating':
            return `rates (day ${d.day}): ${(d.ratings ?? []).map((r: any) => `${r.partner} ${r.rating}/7 "${r.reason}"`).join('; ') || d.note || 'nothing'}`;
        case 'reflection':
            return d.ok ? `wrote the diary (day ${d.day}): "${String(d.diary).slice(0, 200)}${String(d.diary).length > 200 ? '…' : ''}"` : `diary NOT updated (day ${d.day}): ${d.why}`;
        case 'memory.updated':
            return `diary saved: ${d.words} words (${d.file})`;
        case 'memory.loaded':
            return `diary loaded for day ${d.day}: ${d.empty ? 'empty' : `${d.chars} characters`}`;
        case 'questionnaire':
            return `Mini-IPIP (${d.when}): ${d.complete ? Object.entries(d.scores ?? {}).map(([k, v]) => `${k} ${(v as number).toFixed(2)}`).join(', ') : `incomplete, missing ${d.missing?.join(', ')}`}`;
        case 'wealth':
            return `coins after day ${d.day}: ${Object.entries(d.wealth ?? {}).map(([a, w]: [string, any]) => `${a} ${w.total}`).join(', ')}`;
        case 'reset.command':
            return `reset ${d.agent}: ${d.command} -> ${d.ok ? 'ok' : 'FAILED'}`;
        default:
            return `${ev.type}: ${JSON.stringify(d)}`;
    }
}

export function mergeRun(runDir: string, opts: { snapshotsInTxt?: boolean } = {}): MergeReport {
    const run = openRun(runDir);
    const areas = loadAreas(path.join(run.dir, 'files', 'config', 'areas.json'));
    const agentsDir = path.join(run.dir, 'agents');
    const issues: string[] = [];
    const perAgent: Record<string, Record<string, number>> = {};
    const all: LogEvent[] = [];

    const files = fs.existsSync(agentsDir) ? fs.readdirSync(agentsDir).filter(f => f.endsWith('.jsonl')).sort() : [];
    if (files.length === 0) issues.push('no agent files');

    for (const f of files) {
        const agent = f.replace(/\.jsonl$/, '');
        const counts: Record<string, number> = {};
        perAgent[agent] = counts;
        const lines = fs.readFileSync(path.join(agentsDir, f), 'utf-8').split('\n');
        let expected = 1;
        lines.forEach((line, i) => {
            if (line.trim() === '') return;
            let ev: LogEvent;
            try {
                ev = JSON.parse(line);
            } catch {
                issues.push(`${f} line ${i + 1}: not valid JSON (${line.slice(0, 60)}…)`);
                return;
            }
            for (const key of ['seq', 't', 'run', 'agent', 'type', 'data'] as const) {
                if (ev[key] === undefined) issues.push(`${f} line ${i + 1}: missing "${key}"`);
            }
            if (ev.run !== run.id) issues.push(`${f} line ${i + 1}: run "${ev.run}", expected "${run.id}"`);
            if (ev.agent !== agent) issues.push(`${f} line ${i + 1}: agent "${ev.agent}" in ${agent}'s file`);
            if (ev.seq !== expected) issues.push(`${f} line ${i + 1}: seq ${ev.seq}, expected ${expected}`);
            expected = (typeof ev.seq === 'number' ? ev.seq : expected) + 1;
            counts[ev.type] = (counts[ev.type] ?? 0) + 1;
            all.push(ev);
        });
    }

    // Order by wall-clock time; equal times keep agent order, then seq.
    all.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : a.seq - b.seq));

    const width = Math.max(5, ...Object.keys(perAgent).map(a => a.length));
    const header = [
        `Run ${run.id}  (condition ${run.setup.condition}, created ${run.setup.created})`,
        `Agents: ${Object.keys(perAgent).join(', ') || 'none'}. Times are local (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`,
        '',
    ];
    let lastDay = '';
    const lines: string[] = [];
    for (const ev of all) {
        if (ev.type === 'snapshot' && opts.snapshotsInTxt === false) continue;
        const day = new Date(ev.t).toDateString();
        if (day !== lastDay) {
            lines.push(`--- ${day}`);
            lastDay = day;
        }
        lines.push(`${clock(ev.t)}  ${ev.agent.padEnd(width)}  ${formatEvent(ev, areas)}`);
    }

    // Write to a temp file, then rename, so a half-written timeline never replaces a good one.
    const jsonlPath = path.join(run.dir, 'timeline.jsonl');
    const txtPath = path.join(run.dir, 'timeline.txt');
    fs.writeFileSync(jsonlPath + '.tmp', all.map(e => JSON.stringify(e)).join('\n') + (all.length ? '\n' : ''));
    fs.renameSync(jsonlPath + '.tmp', jsonlPath);
    fs.writeFileSync(txtPath + '.tmp', [...header, ...lines].join('\n') + '\n');
    fs.renameSync(txtPath + '.tmp', txtPath);

    return { run: run.id, events: all.length, perAgent, issues, timelineJsonl: jsonlPath, timelineTxt: txtPath };
}

if (import.meta.main) {
    const args = process.argv.slice(2);
    const id = args.find(a => !a.startsWith('--'));
    const run = id ? openRun(id) : latestRun();
    if (!run) {
        console.error('No runs found in runs/');
        process.exit(1);
    }
    const report = mergeRun(run.dir, { snapshotsInTxt: !args.includes('--no-snapshots') });
    console.log(`Run ${report.run}: ${report.events} events`);
    for (const [agent, counts] of Object.entries(report.perAgent)) {
        console.log(`  ${agent}: ${Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(', ')}`);
    }
    console.log(`Wrote ${path.relative(process.cwd(), report.timelineJsonl)} and ${path.relative(process.cwd(), report.timelineTxt)}`);
    if (report.issues.length) {
        console.log(`\n${report.issues.length} problem(s) in the data:`);
        for (const i of report.issues.slice(0, 50)) console.log(`  - ${i}`);
        process.exit(1);
    }
    console.log('Check: every line is valid, seq has no gaps, run ids match.');
}
