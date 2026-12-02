// Follows one agent's log while it is written: finds the newest run that has
// agents/<agent>.jsonl, reads new lines as they arrive and keeps a small
// summary (what it is doing, what it last decided, cost so far) plus feed
// entries for the control room. Read-only: it never writes to a run.

import fs from 'fs';
import path from 'path';
import type { LogEvent } from '../logger/log';

export interface FeedEntry {
    t: string;
    agent: string;
    kind: 'decision' | 'outcome' | 'problem' | 'note' | 'run' | 'model' | 'chat' | 'deal' | 'day';
    text: string;
    bad?: boolean;
}

export interface LogSummary {
    run: { id: string; condition: string | null; model: string | null; brain: string | null; started: string | null; ended: string | null; endReason: string | null; routineMinutes: number } | null;
    /** The routine running now (activity.start without its end). */
    activity: { routine: string; settings: Record<string, any>; area: string | null; t: string } | null;
    progress: { done: number; target: number; unit: string | null; t: string } | null;
    /** A checkpoint is open: the brain is deciding (for the model: a call is on its way). */
    deciding: { checkpoint: number; trigger: string; t: string } | null;
    mind: { checkpoint: number; intention: string; reason: string; desire: string; beliefs: any[]; action: any; valid: boolean; error: string | null; t: string } | null;
    lastOutcome: { ok: boolean; summary: string; action: string; t: string } | null;
    day: { minutesLeft: number; t: string } | null;
    bank: Record<string, number> | null;
    cost: { calls: number; tokens: number; usd: number } | null;
    lastModel: { ms: number; provider: string | null; error: string | null; t: string } | null;
    problem: { kind: string; message: string; t: string } | null;
    counts: { checkpoints: number; refused: number; fallbacks: number };
    lastEventT: string | null;
}

/** An action in plain words: "mine 11 copper", "deposit all copper ore", "walk to bank". */
export function actionText(a: any): string {
    const x = a?.args ?? {};
    switch (a?.name) {
        case 'walkTo': return `walk to ${x.spot}`;
        case 'mine': return `mine ${x.amount} ${x.ore}`;
        case 'bank': return `${x.mode} ${x.amount} ${String(x.item ?? '').toLowerCase()}`;
        case 'wait': return `wait ${x.minutes} min`;
        case 'offerDeal': return `offer ${x.to} to ${x.side} ${x.amount} ${x.item} at ${x.price}`;
        case 'answerOffer': return `${x.answer} deal ${x.deal}${x.answer === 'counter' ? ` at ${x.price}` : ''}`;
        case 'amendDeal': return `change deal ${x.deal} to ${x.amount}`;
        case 'deliver': return `deliver ${x.amount} (deal ${x.deal})`;
        case 'pay': return `pay ${x.coins} coins (deal ${x.deal})`;
        case 'message': return `message ${x.to}`;
        case 'smelt': return `smelt ${x.amount} bars`;
        case 'smith': return `smith ${x.amount} daggers`;
        case 'sellToStore': return `sell ${x.amount} daggers`;
        case undefined: case null: return 'no action';
        default: return `${a.name} ${Object.values(x).join(' ')}`.trim();
    }
}

const empty = (): LogSummary => ({
    run: null, activity: null, progress: null, deciding: null, mind: null, lastOutcome: null, day: null,
    bank: null, cost: null, lastModel: null, problem: null, counts: { checkpoints: 0, refused: 0, fallbacks: 0 }, lastEventT: null,
});

function argNumber(args: unknown, name: string, fallback: number): number {
    const hit = Array.isArray(args) ? args.find((a: unknown) => typeof a === 'string' && a.startsWith(`--${name}=`)) : undefined;
    const n = hit ? Number(String(hit).slice(name.length + 3)) : NaN;
    return Number.isFinite(n) ? n : fallback;
}

export class LogWatcher {
    summary: LogSummary = empty();
    private file: string | null = null;
    private offset = 0;
    private rest = '';

    /** recentHours: a log older than this is an old run, not what the agent is doing now. */
    constructor(readonly agent: string, readonly runsDir: string, readonly recentHours = 12) {}

    /** The newest agents/<agent>.jsonl over all runs (by modification time), if it is recent. */
    private newestFile(): string | null {
        let best: string | null = null, bestTime = 0;
        let dirs: string[] = [];
        try {
            dirs = fs.readdirSync(this.runsDir);
        } catch {
            return null;
        }
        for (const d of dirs) {
            const f = path.join(this.runsDir, d, 'agents', `${this.agent}.jsonl`);
            try {
                const m = fs.statSync(f).mtimeMs;
                if (m > bestTime) { bestTime = m; best = f; }
            } catch {
                // this run has no file for the agent
            }
        }
        return best && Date.now() - bestTime < this.recentHours * 3_600_000 ? best : null;
    }

    /** Read what is new. Returns feed entries for the new events. */
    poll(): FeedEntry[] {
        const newest = this.newestFile();
        if (!newest) {
            if (this.file) { this.file = null; this.offset = 0; this.rest = ''; this.summary = empty(); }
            return [];
        }
        if (newest !== this.file) {
            this.file = newest;
            this.offset = 0;
            this.rest = '';
            this.summary = empty();
            this.readRunJson(path.dirname(path.dirname(newest)));
        }
        let size = 0;
        try {
            size = fs.statSync(this.file).size;
        } catch {
            return [];
        }
        if (size <= this.offset) return [];
        const fd = fs.openSync(this.file, 'r');
        const buf = Buffer.alloc(size - this.offset);
        fs.readSync(fd, buf, 0, buf.length, this.offset);
        fs.closeSync(fd);
        this.offset = size;
        const text = this.rest + buf.toString('utf8');
        const lines = text.split('\n');
        this.rest = lines.pop() ?? '';
        const feed: FeedEntry[] = [];
        for (const line of lines) {
            if (!line.trim()) continue;
            try {
                const entry = this.apply(JSON.parse(line) as LogEvent);
                if (entry) feed.push(entry);
            } catch {
                // a broken line: merge.ts reports it; the dashboard skips it
            }
        }
        return feed;
    }

    private readRunJson(runDir: string) {
        try {
            const j = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'));
            this.summary.run = { id: j.run, condition: j.condition ?? null, model: j.model ?? null, brain: j.note ?? null, started: null, ended: null, endReason: null, routineMinutes: 5 };
        } catch {
            this.summary.run = { id: path.basename(runDir), condition: null, model: null, brain: null, started: null, ended: null, endReason: null, routineMinutes: 5 };
        }
    }

    private apply(ev: LogEvent): FeedEntry | null {
        const s = this.summary;
        const d: any = ev.data ?? {};
        const entry = (kind: FeedEntry['kind'], text: string, bad = false): FeedEntry => ({ t: ev.t, agent: this.agent, kind, text, bad });
        s.lastEventT = ev.t;
        switch (ev.type) {
            case 'run.start':
                if (s.run) {
                    s.run.started = ev.t; s.run.ended = null; s.run.endReason = null;
                    s.run.routineMinutes = argNumber(d.args, 'routine-minutes', 5);
                }
                return entry('run', `started (${s.run?.brain ?? d.script})`);
            case 'run.end':
                if (s.run) { s.run.ended = ev.t; s.run.endReason = d.reason; }
                s.activity = null; s.deciding = null; s.progress = null;
                return entry('run', `stopped: ${String(d.reason).replace(/_/g, ' ')}`, d.reason !== 'finished' && d.reason !== 'stopped');
            case 'checkpoint':
                s.deciding = { checkpoint: d.checkpoint, trigger: d.trigger, t: ev.t };
                s.counts.checkpoints = d.checkpoint;
                if (d.day) s.day = { minutesLeft: d.day.minutesLeft, t: ev.t };
                s.bank = d.bank ?? s.bank;
                return null;
            case 'decision':
                s.mind = { checkpoint: d.checkpoint, intention: d.intention, reason: d.reason, desire: d.desire, beliefs: d.beliefs ?? [], action: d.action, valid: d.valid, error: d.error ?? null, t: ev.t };
                if (!d.valid) {
                    s.counts.refused++;
                    return entry('decision', `refused: ${d.error}`, true);
                }
                return entry('decision', `→ ${actionText(d.action)} · "${d.intention}"`);
            case 'activity.start':
                s.deciding = null;
                s.activity = { routine: d.routine, settings: d.settings ?? {}, area: d.area ?? null, t: ev.t };
                s.progress = null;
                return null;
            case 'activity.progress':
                s.progress = { done: d.done, target: d.target, unit: d.unit ?? null, t: ev.t };
                return null;
            case 'activity.end':
                s.activity = null;
                return null;
            case 'outcome':
                s.deciding = null;
                s.activity = null;
                s.lastOutcome = { ok: d.ok, summary: d.summary, action: d.action?.name ?? '', t: ev.t };
                if (d.fallback) s.counts.fallbacks++;
                return entry('outcome', `${d.ok ? 'done' : 'failed'}: ${d.summary}`, !d.ok);
            case 'model.call':
                if (d.totals) s.cost = { calls: d.totals.calls, tokens: d.totals.tokens, usd: d.totals.costUsd };
                s.lastModel = { ms: d.ms, provider: d.provider ?? null, error: d.error ?? d.parseError ?? null, t: ev.t };
                if (d.error || d.parseError) return entry('model', `model: ${d.error ?? d.parseError}`, true);
                return null;
            case 'problem':
                if (d.resolved) { s.problem = null; return null; }
                s.problem = { kind: d.kind, message: d.message ?? '', t: ev.t };
                return entry('problem', `${d.kind}: ${d.message ?? ''}`, true);
            case 'note':
                return entry('note', d.text);
            case 'chat':
                if (d.dir !== 'out' || d.kind === 'deal') return null;
                return entry('chat', `to ${d.to}: "${d.text}"`);
            case 'deal':
                return entry('deal', d.event === 'offer' ? `DEAL ${d.deal}: offers ${d.to} to ${d.side} ${d.amount} ${d.item} at ${d.price}`
                    : d.event === 'deliver' || d.event === 'pay' ? `DEAL ${d.deal}: ${d.event === 'deliver' ? 'delivered' : 'paid'} ${d.amount}${d.event === 'pay' ? ' coins' : ''} to ${d.with}`
                    : d.event === 'amend' ? `DEAL ${d.deal}: ${d.step === 'agree' ? 'agrees to change' : 'proposes changing'} the amount ${d.from} → ${d.amount}`
                    : `DEAL ${d.deal}: ${d.event}${d.event === 'counter' ? ` at ${d.price}` : ''}`);
            case 'day.start':
                return entry('day', `day ${d.day}${d.days ? ` of ${d.days}` : ''} starts (memory ${d.memory})`);
            case 'day.end':
                return entry('day', `day ${d.day} ends`);
            case 'rating':
                return (d.ratings ?? []).length ? entry('day', `rates: ${d.ratings.map((r: any) => `${r.partner} ${r.rating}/7`).join(', ')}`) : null;
            case 'reflection':
                return d.ok ? entry('day', `wrote the diary (${String(d.diary).split(/\s+/).length} words)`) : null;
            default:
                return null;
        }
    }
}
