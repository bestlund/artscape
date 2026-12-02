// The agent loop (agents.md section 7): situation -> decide -> act -> checkpoint.
// The brain only decides; code builds the situation, checks the action and runs
// it. Each checkpoint writes three events: checkpoint (the situation the brain
// saw), decision (BDI and the action; a second one if the first was invalid)
// and outcome (what the action did).

import path from 'path';
import type { LoggedContext } from '../logger/run-logged';
import { inventoryCounts } from '../logger/instrument';
import { LogWriteError } from '../logger/log';
import { BudgetError } from './budget';
import { loadSpots } from './spots';
import { checkAction, freeSlots, runAction, TOOLKITS, whereNow, type ActionCall, type DayNotes, type Role, type Trigger } from './toolkit';

export interface Belief {
    about: string;
    belief: string;
    source: 'seen' | 'told' | 'remembered' | 'guessed';
}

export interface Decision {
    beliefs: Belief[];
    desire: string;
    intention: string;
    reason: string;
    action: ActionCall;
}

/** What code gives the brain at a checkpoint (agents.md section 5, the parts built so far). */
export interface Situation {
    checkpoint: number;
    trigger: Trigger;
    agent: string;
    role: Role;
    where: { area: string | null; label: string | null; x: number; z: number } | null;
    backpack: Record<string, number>;
    freeSlots: number;
    coins: number;
    /** As last seen today; null = not opened today. */
    bank: Record<string, number> | null;
    lastAction: { action: ActionCall; ok: boolean; summary: string } | null;
    day: { minute: number; minutesLeft: number };
}

export interface Brain {
    name: string;
    /** `error` is set on the one retry after an invalid action. */
    decide(situation: Situation, error?: string): Promise<Decision>;
}

export interface AgentOptions {
    role: Role;
    brain: Brain;
    /** Stop after this many checkpoints (for tests). */
    checkpoints: number;
    /** Length of the day in real minutes (P); the loop stops when it is over. */
    dayMinutes: number;
    /** A routine stops after this many minutes ("X minutes passed", P). */
    routineMinutes: number;
}

export async function runAgent(ctx: LoggedContext, opts: AgentOptions): Promise<{ reason: string; checkpoints: number }> {
    const { role, brain } = opts;
    const spots = loadSpots(path.join(ctx.run.dir, 'files', 'config', 'areas.json'));
    const notes: DayNotes = { bank: null };
    const t0 = Date.now();
    let trigger: Trigger = 'start';
    let last: Situation['lastAction'] = null;

    console.log(`${ctx.log.agent}: ${role}, brain ${brain.name}, toolkit ${TOOLKITS[role].join(', ')}; spots ${Object.keys(spots).join(', ')}`);

    for (let n = 1; n <= opts.checkpoints; n++) {
        const minute = (Date.now() - t0) / 60_000;
        if (minute >= opts.dayMinutes) {
            console.log(`Day over after ${n - 1} checkpoints.`);
            return { reason: 'day_over', checkpoints: n - 1 };
        }

        // SITUATION
        const state = ctx.sdk.getState();
        const backpack = inventoryCounts(state);
        const where = whereNow(ctx);
        const situation: Situation = {
            checkpoint: n,
            trigger,
            agent: ctx.log.agent,
            role,
            where: where && { area: where.area, label: where.label, x: where.x, z: where.z },
            backpack,
            freeSlots: freeSlots(ctx),
            coins: backpack['Coins'] ?? 0,
            bank: notes.bank,
            lastAction: last,
            day: { minute: Math.round(minute * 10) / 10, minutesLeft: Math.round((opts.dayMinutes - minute) * 10) / 10 },
        };
        ctx.log.event('checkpoint', { ...situation });

        // DECIDE (one retry with the error, then wait: agents.md section 6)
        let decision;
        try {
            decision = await brain.decide(situation);
        } catch (e) {
            if (!(e instanceof BudgetError)) throw e;
            ctx.log.event('problem', { kind: 'budget', message: e.message });
            console.log(`Stopped: ${e.message}`);
            return { reason: 'budget', checkpoints: n - 1 };
        }
        let error = checkAction(role, decision.action, spots);
        ctx.log.event('decision', { checkpoint: n, brain: brain.name, attempt: 1, trigger, ...decision, valid: !error, error });
        if (error) {
            decision = await brain.decide(situation, error);
            error = checkAction(role, decision.action, spots);
            ctx.log.event('decision', { checkpoint: n, brain: brain.name, attempt: 2, trigger, ...decision, valid: !error, error });
        }
        const action: ActionCall = error ? { name: 'wait', args: { minutes: 1 } } : decision.action;
        console.log(`#${n} [${trigger}] at ${where?.label ?? 'nowhere named'}: ${decision.intention} -> ${action.name}(${JSON.stringify(action.args)})${error ? ` (fallback, invalid: ${error})` : ''}`);

        // ACT
        let result;
        try {
            result = await runAction(ctx, action, spots, { routineMinutes: opts.routineMinutes }, notes);
        } catch (e: any) {
            if (e instanceof LogWriteError || e instanceof BudgetError) throw e; // the run must stop if it can't log or the money is used up
            result = { ok: false, trigger: 'routine_failed' as Trigger, summary: `Error: ${e?.message ?? e}` };
        }
        ctx.log.event('outcome', { checkpoint: n, action, fallback: Boolean(error), ...result });
        console.log(`   -> ${result.ok ? 'ok' : 'FAILED'}: ${result.summary}`);

        last = { action, ok: result.ok, summary: result.summary };
        trigger = result.trigger;
    }
    return { reason: 'checkpoint_limit', checkpoints: opts.checkpoints };
}
