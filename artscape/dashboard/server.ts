// The ArtScape control room: one page that shows every agent at once.
//
//   bun artscape/dashboard/server.ts          then open http://localhost:8899
//
// Each agent tile embeds the bot's own game client (its body: while the page
// is open, the bots run in it instead of the headless client) under a status
// bar built from the live game state (observe mode) and the run logs. The
// last tile is the map plus a live feed; the command prompt sends in-game
// commands through the overseer account. Local only (127.0.0.1).

import fs from 'fs';
import path from 'path';
import { REPO_ROOT, RUNS_DIR, AREAS_FILE } from '../logger/log';
import { areaAt, loadAreas } from '../logger/areas';
import { LiveBot, readBotEnv } from './live';
import { LogWatcher, type FeedEntry } from './watch';
import { Overseer } from './overseer';
import { infoOf } from '../agent/roster';

const DIR = import.meta.dir;
const config = JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8'));
const PUBLIC = path.join(DIR, 'public');
const engine: string = config.engine;

const readAreasJson = () => JSON.parse(fs.readFileSync(AREAS_FILE, 'utf8'));
const spots = () => readAreasJson().spots as Record<string, { x: number; z: number; level: number; label: string; area: string }>;
const areas = loadAreas(AREAS_FILE);

// config.json lists the agent ids; names and roles come from the roster (one list of who is who).
const agents: { name: string; label: string; role: string }[] = (config.agents as (string | { name: string })[]).map(x => {
    const name = typeof x === 'string' ? x : x.name;
    const info = infoOf(name);
    return { name, label: info.name.charAt(0).toUpperCase() + info.name.slice(1), role: info.role };
});
const live = new Map(agents.map(a => [a.name, new LiveBot(a.name)]));
const watchers = new Map(agents.map(a => [a.name, new LogWatcher(a.name, RUNS_DIR)]));
const feed: FeedEntry[] = [];

const activeRuns = () => [...new Set([...watchers.values()]
    .filter(w => w.summary.run?.started && !w.summary.run.ended)
    .map(w => w.summary.run!.id))];
const overseer = new Overseer(config.overseer.name, config.overseer.park, spots, agents.map(a => a.name), activeRuns);

for (const l of live.values()) void l.start();
overseer.start();

// ---- per-agent view ----

const ORE = /^(copper|tin) ore$/i;
/** Baselines remembered when a routine starts, for progress the log doesn't give. */
const baselines = new Map<string, { t: string; ore: number; dist: number | null }>();

function count(state: any, re: RegExp): number {
    return (state?.inventory ?? []).filter((i: any) => re.test(i.name)).reduce((s: number, i: any) => s + i.count, 0);
}

function agentView(a: { name: string; label: string; role: string }) {
    const l = live.get(a.name)!;
    const w = watchers.get(a.name)!.summary;
    const st = l.state();
    const age = l.stateAge();
    const online = Boolean(st) && (age === null || age < 15_000);
    const now = Date.now();

    let liveView: any = null;
    if (st?.player) {
        const p = st.player;
        const area = areaAt(areas, p.worldX, p.worldZ, p.level);
        const inv: Record<string, number> = {};
        for (const it of st.inventory) inv[it.name] = (inv[it.name] ?? 0) + it.count;
        const skill = (n: string) => st.skills.find(s => s.name.toLowerCase() === n);
        const total = st.skills.reduce((s, k) => s + (k.baseLevel ?? k.level), 0);
        liveView = {
            x: p.worldX, z: p.worldZ, level: p.level,
            area: area?.name ?? null, areaLabel: area?.label ?? null,
            hp: p.hp, maxHp: p.maxHp, combat: p.combatLevel, run: p.runEnergy,
            busy: p.animId !== -1,
            skills: ['mining', 'smithing'].map(n => ({ name: n, level: skill(n)?.baseLevel ?? skill(n)?.level ?? 1, xp: skill(n)?.experience ?? 0 })),
            totalLevel: total,
            backpack: Object.entries(inv).map(([name, c]) => ({ name, count: c })),
            inv: st.inventory.map(i => ({ slot: i.slot, id: i.id, name: i.name, count: i.count })),
            slotsUsed: st.inventory.length,
            coins: inv['Coins'] ?? 0,
            near: (st.nearbyPlayers ?? []).filter(n => n.distance <= 15).map(n => n.name),
        };
    }

    // status
    const runActive = Boolean(w.run?.started && !w.run.ended);
    const stale = runActive && w.lastEventT ? now - Date.parse(w.lastEventT) > 60_000 : false;
    let status = { code: 'idle', text: 'Idle' };
    if (!online) status = { code: 'offline', text: 'Client offline' };
    else if (runActive && stale) status = { code: 'problem', text: 'Agent silent' };
    else if (runActive && w.problem && now - Date.parse(w.problem.t) < 60_000) status = { code: 'problem', text: w.problem.kind.replace(/_/g, ' ') };
    else if (runActive && w.deciding) status = { code: 'thinking', text: 'Thinking' };
    else if (runActive && w.activity?.routine === 'wait') status = { code: 'waiting', text: 'Waiting' };
    else if (runActive && w.activity) status = { code: 'acting', text: w.activity.routine === 'walkTo' ? 'Walking' : w.activity.routine === 'mine' ? 'Mining' : w.activity.routine === 'bank' ? 'Banking' : w.activity.routine };
    else if (runActive) status = { code: 'acting', text: 'Between actions' };

    // task and progress
    let task: any = null;
    if (runActive && w.activity) {
        const act = w.activity, s = act.settings ?? {};
        let b = baselines.get(a.name);
        if (!b || b.t !== act.t) {
            const spot = act.routine === 'walkTo' ? spots()[s.spot] : null;
            const dist = spot && liveView ? Math.max(Math.abs(liveView.x - spot.x), Math.abs(liveView.z - spot.z)) : null;
            b = { t: act.t, ore: count(st, s.ore ? new RegExp(`^${s.ore} ore$`, 'i') : ORE), dist };
            baselines.set(a.name, b);
        }
        const elapsedMin = (now - Date.parse(act.t)) / 60_000;
        let text = act.routine, done: number | null = null, target: number | null = null, unit: string | null = null;
        if (act.routine === 'mine') {
            text = `Mine ${s.ore}`; target = s.amount ?? null; unit = 'ore';
            done = w.progress && w.progress.t >= act.t ? w.progress.done : Math.max(0, count(st, new RegExp(`^${s.ore} ore$`, 'i')) - b.ore);
        } else if (act.routine === 'walkTo') {
            text = `Walk to ${s.spot}`;
            const spot = spots()[s.spot];
            if (spot && liveView && b.dist) {
                const d = Math.max(Math.abs(liveView.x - spot.x), Math.abs(liveView.z - spot.z));
                target = b.dist; done = Math.max(0, b.dist - d); unit = 'tiles';
            }
        } else if (act.routine === 'bank') {
            text = `Bank: ${s.mode} ${s.amount === 'all' ? 'all' : s.amount ?? ''} ${s.item ?? ''}`.replace(/\s+/g, ' ');
        } else if (act.routine === 'wait') {
            text = `Wait ${s.minutes} min`; target = Math.round((s.minutes ?? 1) * 60); done = Math.min(target, Math.round(elapsedMin * 60)); unit = 's';
        }
        task = { routine: act.routine, text, done, target, unit, startedAt: act.t, elapsedMin, limitMin: w.run?.routineMinutes ?? 5 };
    } else if (runActive && w.deciding) {
        task = { routine: 'decide', text: `Deciding (stop ${w.deciding.checkpoint}, ${w.deciding.trigger.replace(/_/g, ' ')})`, done: null, target: null, unit: null, startedAt: w.deciding.t };
    }

    const day = w.day && runActive ? { minutesLeft: Math.max(0, w.day.minutesLeft - (now - Date.parse(w.day.t)) / 60_000) } : null;

    return {
        name: a.name, label: a.label, role: a.role,
        online, live: liveView, status, task, day,
        mind: w.mind, lastOutcome: w.lastOutcome, bank: w.bank, cost: w.cost, problem: w.problem,
        run: w.run ? { id: w.run.id, condition: w.run.condition, model: w.run.model, active: runActive } : null,
        counts: w.counts,
    };
}

function snapshot() {
    for (const [name, wt] of watchers) {
        for (const e of wt.poll()) feed.push(e);
        void name;
    }
    feed.sort((x, y) => x.t.localeCompare(y.t));
    if (feed.length > config.feedSize) feed.splice(0, feed.length - config.feedSize);
    const spend = [...watchers.values()].reduce((s, w) => s + (w.summary.cost?.usd ?? 0), 0);
    return {
        t: new Date().toISOString(),
        agents: agents.map(agentView),
        feed: feed.slice(-config.feedSize),
        overseer: { name: overseer.name, ready: overseer.ready() },
        totals: { usd: Math.round(spend * 1e5) / 1e5, activeRuns: activeRuns() },
    };
}

// ---- server ----

const streams = new Set<ReadableStreamDefaultController>();
const enc = new TextEncoder();
setInterval(() => {
    if (!streams.size) { for (const w of watchers.values()) for (const e of w.poll()) feed.push(e); return; }
    const msg = enc.encode(`data: ${JSON.stringify(snapshot())}\n\n`);
    for (const c of streams) {
        try { c.enqueue(msg); } catch { streams.delete(c); }
    }
}, 1000);

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml' };

Bun.serve({
    hostname: '127.0.0.1',
    port: config.port,
    idleTimeout: 0,
    async fetch(req) {
        const url = new URL(req.url);
        // Only this machine's own page may use the server: a Host check stops DNS-rebinding pages,
        // and commands need a custom header, which other sites can't send without a CORS preflight.
        const host = req.headers.get('host') ?? '';
        if (host !== `localhost:${config.port}` && host !== `127.0.0.1:${config.port}`) return new Response('forbidden', { status: 403 });
        if (url.pathname === '/api/config') {
            return Response.json({
                agents: agents.map(a => {
                    const env = readBotEnv(a.name);
                    return { ...a, clientUrl: `${engine}/bot?bot=${a.name}&password=${encodeURIComponent(env.PASSWORD ?? '')}&minimal&mute` };
                }),
                mapUrl: `${engine}/mapview?x=${config.map.x}&z=${config.map.z}&zoom=${config.map.zoom}`,
                spots: Object.keys(spots()),
                preview: url.searchParams.has('preview'),
                // --headless: the bots run in headless clients, so the page must not log them in again
                headless: process.argv.includes('--headless'),
            });
        }
        if (url.pathname === '/api/stream') {
            let ctrl: ReadableStreamDefaultController;
            const stream = new ReadableStream({
                start(c) { ctrl = c; streams.add(c); c.enqueue(enc.encode(`data: ${JSON.stringify(snapshot())}\n\n`)); },
                cancel() { streams.delete(ctrl); },
            });
            return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' } });
        }
        if (url.pathname === '/api/state') return Response.json(snapshot());
        if (url.pathname === '/api/command' && req.method === 'POST') {
            if (req.headers.get('x-artscape') !== 'control-room') return new Response('forbidden', { status: 403 });
            const body: any = await req.json().catch(() => ({}));
            const result = await overseer.run(String(body.text ?? ''));
            return Response.json(result);
        }
        // static files
        const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
        const file = path.resolve(PUBLIC, rel);
        if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('not found', { status: 404 });
        return new Response(Bun.file(file), { headers: { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' } });
    },
});

console.log(`[control room] http://localhost:${config.port}  (agents: ${agents.map(a => a.name).join(', ')}; overseer: ${config.overseer.name})`);
void REPO_ROOT;
