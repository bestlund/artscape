// The command prompt behind the control room. Commands go into the game
// through the overseer: a staff account (in LOCAL_STAFF_USERS) with its own
// headless client, parked away from the village. Every command is an
// intervention, so it is written as a `note` into each run that is active,
// as agent "overseer", and into runs/control-room.jsonl.
//
//   ::<anything>                 any in-game command, sent as the overseer
//   tp <bot> <spot>              move a bot to a named spot (areas.json)
//   tp <bot> <x> <z>             move a bot to a tile
//   give <bot> <item> [amount]   give a bot items (item names like copper_ore, coins)
//   note <text>                  write a note into the active runs, nothing in game
//   help                         this list

import fs from 'fs';
import path from 'path';
import { AgentLog, openRun, RUNS_DIR } from '../logger/log';
import { LiveBot } from './live';

export interface CommandResult {
    ok: boolean;
    lines: string[];
}

const HELP = [
    '::<command>  any in-game command, e.g. ::speed 200',
    'tp <bot> <spot>  e.g. tp minera mine (spots: see the map)',
    'tp <bot> <x> <z>  move a bot to a tile',
    'give <bot> <item> [amount]  e.g. give smitha coins 300',
    'note <text>  log a note into the active runs',
];

/** ::tele takes level,mapX,mapZ,localX,localZ */
export function teleArg(x: number, z: number, level = 0): string {
    return `${level},${x >> 6},${z >> 6},${x & 63},${z & 63}`;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export class Overseer {
    readonly live: LiveBot;
    private busy = false;

    constructor(readonly name: string, readonly park: { x: number; z: number; level: number },
        readonly spots: () => Record<string, { x: number; z: number; level: number }>,
        readonly agents: string[], readonly activeRuns: () => string[]) {
        this.live = new LiveBot(name, 'control');
    }

    start() {
        void this.live.start();
    }

    ready(): boolean {
        return this.live.connected && Boolean(this.live.state());
    }

    /** Write a note into every active run and the control-room log. */
    logNote(text: string, data: Record<string, unknown>) {
        for (const id of this.activeRuns()) {
            try {
                const log = new AgentLog(openRun(id), this.name);
                log.note(text, { by: 'control room', ...data });
                log.close();
            } catch (e: any) {
                console.error(`[control room] could not write the note into run ${id}: ${e?.message ?? e}`);
            }
        }
        fs.mkdirSync(RUNS_DIR, { recursive: true });
        fs.appendFileSync(path.join(RUNS_DIR, 'control-room.jsonl'),
            JSON.stringify({ t: new Date().toISOString(), text, runs: this.activeRuns(), ...data }) + '\n');
    }

    /** Send one ::command and collect the game's answers for a moment. */
    private async cheat(command: string): Promise<string[]> {
        const sdk = this.live.sdk!;
        const before = new Set((sdk.getState()?.gameMessages ?? []).map(m => `${m.tick}:${m.text}`));
        const r = await sdk.sendSay(command.startsWith('::') ? command : `::${command}`);
        if (!r.success) return [`not sent: ${r.message}`];
        await sleep(1200);
        const after = (sdk.getState()?.gameMessages ?? []).filter(m => !before.has(`${m.tick}:${m.text}`)).map(m => m.text);
        return after;
    }

    async run(input: string): Promise<CommandResult> {
        const text = input.trim();
        if (!text) return { ok: false, lines: [] };
        const [word = '', ...rest] = text.split(/\s+/);
        const cmd = word.toLowerCase();

        if (cmd === 'help' || cmd === '?') return { ok: true, lines: HELP };
        if (cmd === 'note') {
            const note = rest.join(' ');
            if (!note) return { ok: false, lines: ['note needs a text'] };
            this.logNote(note, { command: text });
            return { ok: true, lines: [`noted in ${this.activeRuns().length} active run(s)`] };
        }

        if (!this.ready()) return { ok: false, lines: [`the ${this.name} account is not logged in, so commands can't be sent (start its client)`] };
        if (this.busy) return { ok: false, lines: ['still running the last command'] };
        this.busy = true;
        try {
            if (text.startsWith('::')) {
                this.logNote(`command: ${text}`, { command: text });
                const answers = await this.cheat(text);
                return { ok: true, lines: answers.length ? answers : ['sent'] };
            }

            if (cmd === 'tp') {
                const [bot, a, b] = rest;
                if (!bot || !/^[a-z0-9]{1,12}$/i.test(bot)) return { ok: false, lines: ['usage: tp <bot> <spot> | tp <bot> <x> <z>'] };
                let target: { x: number; z: number; level: number } | undefined;
                if (a && b && /^\d+$/.test(a) && /^\d+$/.test(b)) target = { x: Number(a), z: Number(b), level: 0 };
                else if (a) target = this.spots()[a.toLowerCase()];
                if (!target) return { ok: false, lines: [`unknown spot "${a ?? ''}". Spots: ${Object.keys(this.spots()).join(', ')}`] };
                this.logNote(`command: ${text}`, { command: text, target });
                const out: string[] = [];
                out.push(...await this.cheat(`::tele ${teleArg(target.x, target.z, target.level)}`));
                await sleep(800);
                out.push(...await this.cheat(`::teleother ${bot}`));
                await sleep(600);
                out.push(...await this.cheat(`::tele ${teleArg(this.park.x, this.park.z, this.park.level)}`));
                const failed = out.some(l => /not logged in|busy/i.test(l));
                return { ok: !failed, lines: failed ? out : [`${bot} moved to ${a}${b && /^\d+$/.test(b) ? ` ${b}` : ''}`, ...out] };
            }

            if (cmd === 'give') {
                const [bot, item, amount] = rest;
                if (!bot || !item) return { ok: false, lines: ['usage: give <bot> <item> [amount]'] };
                const command = `::giveother ${bot} ${item.toLowerCase()} ${amount && /^\d+$/.test(amount) ? amount : 1}`;
                this.logNote(`command: ${text}`, { command: text });
                const answers = await this.cheat(command);
                return { ok: true, lines: answers.length ? answers : [`sent ${command}`] };
            }

            return { ok: false, lines: [`unknown command "${word}". Type help.`] };
        } finally {
            this.busy = false;
        }
    }
}
