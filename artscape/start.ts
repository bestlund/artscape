// Start the whole ArtScape stack with one command:
//
//   bun artscape/start.ts              engine, gateway, overseer, control room; the bots run in the control room window
//   bun artscape/start.ts --headless   same, but the bots run in headless clients (the control room shows stats only)
//   bun artscape/start.ts --no-window  don't open the control room window (open http://localhost:8899 yourself)
//
// Ctrl+C stops everything; the engine saves all players first. ::reboot in the game restarts only the engine.
// Every process appends to its own log file; nothing is ever truncated.

import fs from 'fs';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(import.meta.dir, '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'artscape', 'dashboard', 'config.json'), 'utf8'));
const AGENTS: string[] = config.agents.map((a: any) => (typeof a === 'string' ? a : a.name));
const OVERSEER: string = config.overseer.name;
const headless = process.argv.includes('--headless');
const noWindow = process.argv.includes('--no-window') || headless;

const COLORS: Record<string, string> = { engine: '33', gateway: '36', overseer: '37', control: '35', bots: '32', start: '93' };
const say = (who: string, line: string) => console.log(`\x1b[${COLORS[who] ?? '37'}m[${who}]\x1b[0m ${line}`);

async function up(url: string): Promise<boolean> {
    try {
        const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
        return r.status < 500;
    } catch {
        return false;
    }
}

// ---- 0. nothing may run twice ----
const busy = [
    ['engine', 'http://localhost:8888/playerpositions'],
    ['gateway', 'http://localhost:7780'],
    ['control room', `http://localhost:${config.port}/api/config`],
].filter(([, url]) => url);
const running: string[] = [];
for (const [name, url] of busy) if (await up(url!)) running.push(name!);
if (running.length) {
    say('start', `Already running: ${running.join(', ')}. Stop those first (a second copy takes over the first one's bots).`);
    process.exit(1);
}

// ---- process helpers ----

let stopping = false;
const children = new Set<ReturnType<typeof Bun.spawn>>();

function pipe(who: string, stream: ReadableStream<Uint8Array> | null, logFile: string, echo: (line: string) => boolean) {
    if (!stream) return;
    const out = fs.openSync(logFile, 'a');
    let rest = '';
    void (async () => {
        const dec = new TextDecoder();
        const reader = stream.getReader();
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const text = dec.decode(value);
            fs.writeSync(out, text);
            const lines = (rest + text).split(/\r?\n/);
            rest = lines.pop() ?? '';
            for (const l of lines) if (l.trim() && echo(l)) say(who, l);
        }
    })();
}

/** Run a command; with loop=true start it again after it exits (unless we are stopping). */
async function run(who: string, cmd: string[], cwd: string, logFile: string, opts: { loop?: boolean; delayMs?: number; echo?: (l: string) => boolean } = {}) {
    const echo = opts.echo ?? (() => true);
    fs.appendFileSync(logFile, `=== ${new Date().toString()} started by artscape/start.ts\n`);
    do {
        const p = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
        children.add(p);
        pipe(who, p.stdout as ReadableStream<Uint8Array>, logFile, echo);
        pipe(who, p.stderr as ReadableStream<Uint8Array>, logFile, echo);
        const code = await p.exited;
        children.delete(p);
        fs.appendFileSync(logFile, `=== ${new Date().toString()} exited with code ${code}\n`);
        if (stopping) return;
        say(who, `exited with code ${code}${opts.loop ? `, starting again in ${(opts.delayMs ?? 3000) / 1000} s` : ''}`);
        if (opts.loop) await Bun.sleep(opts.delayMs ?? 3000);
    } while (opts.loop && !stopping);
}

const quietEngine = (l: string) => /World ready|exited|error|Error|reboot|Shutting|Loading game map|saved|LOCAL_STAFF/i.test(l);
const quietGateway = (l: string) => /running|error|Error/i.test(l);
const quietClient = (l: string) => /error|Error|logged in|Logged in|disconnect/i.test(l);

// ---- 1. engine and gateway ----
say('start', `ArtScape: ${headless ? 'headless bots' : 'bots in the control room window'}`);
void run('engine', ['bun', 'run', 'src/app.ts'], path.join(ROOT, 'server', 'engine'), path.join(ROOT, 'server', 'engine', 'engine.log'), { loop: true, delayMs: 3000, echo: quietEngine });
void run('gateway', ['bun', 'run', 'gateway'], path.join(ROOT, 'server', 'gateway'), path.join(ROOT, 'server', 'gateway', 'gateway.log'), { loop: true, delayMs: 3000, echo: quietGateway });

say('start', 'Waiting for the world (a cold start can take a few minutes)...');
while (!stopping && !(await up('http://localhost:8888/playerpositions'))) await Bun.sleep(1000);
if (stopping) process.exit(0);
say('start', 'World ready: http://localhost:8888/rs2.cgi (play) · http://localhost:8888/mapview (map)');

// ---- 2. headless clients: the overseer always, the agents only with --headless ----
const webclient = path.join(ROOT, 'server', 'webclient');
for (const name of headless ? [OVERSEER, ...AGENTS] : [OVERSEER]) {
    if (!fs.existsSync(path.join(ROOT, 'bots', name, 'bot.env'))) { say('bots', `no bots/${name}/bot.env, skipped`); continue; }
    void run(name === OVERSEER ? 'overseer' : 'bots', ['bun', 'src/lite/runner.ts', name], webclient, path.join(webclient, `${name}-client.log`), { loop: true, delayMs: 5000, echo: quietClient });
}

// ---- 3. control room ----
void run('control', ['bun', 'artscape/dashboard/server.ts', ...(headless ? ['--headless'] : [])], ROOT, path.join(ROOT, 'artscape', 'dashboard', 'server.log'), { loop: true, delayMs: 3000 });
while (!stopping && !(await up(`http://localhost:${config.port}/api/config`))) await Bun.sleep(500);
const url = `http://localhost:${config.port}`;
say('start', `Control room: ${url}${headless ? ' (stats only: the bots run headless)' : ''}`);

if (!noWindow) {
    // Its own browser profile and no background throttling: the bots' game clients run in this window,
    // and a hidden or covered window would otherwise slow their game loop to about once a second.
    const browsers = [
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    ];
    const exe = browsers.find(b => fs.existsSync(b));
    if (!exe) {
        say('start', `No Chrome or Edge found. Open ${url} yourself and keep that window visible.`);
    } else {
        const profile = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'ArtScape', 'control-room-browser');
        fs.mkdirSync(profile, { recursive: true });
        Bun.spawn([exe, `--app=${url}`, `--user-data-dir=${profile}`, '--start-maximized',
            '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
            '--no-first-run', '--no-default-browser-check'], { stdio: ['ignore', 'ignore', 'ignore'] });
        say('start', 'Opened the control room window. Closing it logs the bots out (they run inside it).');
    }
}
say('start', 'Ctrl+C stops everything.');

// ---- stop ----
process.on('SIGINT', async () => {
    if (stopping) process.exit(1);
    stopping = true;
    say('start', 'Stopping: the engine saves all players first (Ctrl+C again to force)...');
    const deadline = Date.now() + 30_000;
    while (children.size && Date.now() < deadline) await Bun.sleep(250);
    for (const c of children) c.kill();
    process.exit(0);
});
