// The agents' toolkit (agents.md section 3): the only actions an agent can take.
// The brain (scripted for now, the model later) picks one action per checkpoint.
// checkAction() checks it before anything happens in the game; runAction() does
// it. Every action runs as one logged activity; the bot.* calls inside are
// logged as actions by the logger.

import type { LoggedContext } from '../logger/run-logged';
import { areaAt } from '../logger/areas';
import { inventoryCounts } from '../logger/instrument';
import type { Spot } from './spots';

export type Role = 'miner' | 'smith';

/** Why a checkpoint happens (agents.md section 5). 'message' comes with chat. */
export type Trigger = 'start' | 'backpack_full' | 'routine_done' | 'routine_failed' | 'time_passed';

export interface ActionCall {
    name: string;
    args: Record<string, unknown>;
}

export interface ActionResult {
    ok: boolean;
    trigger: Trigger;
    /** One plain sentence for the next situation ("Mined 9 copper ore."). */
    summary: string;
}

/** Built so far, per role. The rest of agents.md's toolkit comes with deals and smithing. */
export const TOOLKITS: Record<Role, string[]> = {
    miner: ['walkTo', 'bank', 'mine', 'wait'],
    smith: ['walkTo', 'bank', 'wait'],
};
const NOT_BUILT_YET = ['offerDeal', 'answerOffer', 'deliver', 'pay', 'message', 'smelt', 'smith', 'sellToStore'];

/** Placeholders (P). */
export const LIMITS = { maxWaitMinutes: 10, backpackSlots: 28, failureStreak: 5 };
/** After mineRock says "rejected", wait this many ticks for ore before counting a failure (see the mine routine). */
const REJECTED_WAIT_TICKS = 15;

export interface ToolkitSettings {
    /** A routine stops after this many minutes so the brain gets a checkpoint ("X minutes passed"). */
    routineMinutes: number;
}

/** What code remembers for the agent during the day (not the diary). */
export interface DayNotes {
    /** Bank contents as last seen (the bank is only visible while open); null = not opened yet. */
    bank: Record<string, number> | null;
}

/** null if the action is allowed and well-formed, else an error the brain can act on. */
export function checkAction(role: Role, call: unknown, spots: Record<string, Spot>): string | null {
    if (!call || typeof call !== 'object') return 'action must be an object: { "name": ..., "args": { ... } }';
    const { name, args } = call as { name?: unknown; args?: unknown };
    if (typeof name !== 'string') return 'action.name is missing';
    const a = (args && typeof args === 'object' ? args : {}) as Record<string, any>;
    if (!TOOLKITS[role].includes(name)) {
        if (NOT_BUILT_YET.includes(name)) return `${name} is not available yet. You can use: ${TOOLKITS[role].join(', ')}`;
        return `${name} is not in your toolkit. You can use: ${TOOLKITS[role].join(', ')}`;
    }
    switch (name) {
        case 'walkTo':
            if (typeof a.spot !== 'string' || !spots[a.spot]) return `walkTo needs args.spot, one of: ${Object.keys(spots).join(', ')}`;
            break;
        case 'bank':
            if (a.mode !== 'deposit' && a.mode !== 'withdraw') return `bank needs args.mode: "deposit" or "withdraw"`;
            if (typeof a.item !== 'string' || !a.item.trim()) return `bank needs args.item, an item name such as "copper ore"`;
            if (!(a.amount === 'all' || (Number.isInteger(a.amount) && a.amount > 0))) return `bank needs args.amount: a whole number above 0, or "all"`;
            break;
        case 'mine':
            if (a.ore !== 'copper' && a.ore !== 'tin') return `mine needs args.ore: "copper" or "tin"`;
            if (!(Number.isInteger(a.amount) && a.amount >= 1 && a.amount <= LIMITS.backpackSlots)) return `mine needs args.amount, a whole number from 1 to ${LIMITS.backpackSlots}`;
            break;
        case 'wait':
            if (!(typeof a.minutes === 'number' && a.minutes > 0 && a.minutes <= LIMITS.maxWaitMinutes)) return `wait needs args.minutes, above 0 and at most ${LIMITS.maxWaitMinutes}`;
            break;
    }
    return null;
}

// ---- helpers ----

export function whereNow(ctx: LoggedContext) {
    const p = ctx.sdk.getState()?.player;
    if (!p) return null;
    const area = areaAt(ctx.areas, p.worldX, p.worldZ, p.level);
    return { x: p.worldX, z: p.worldZ, level: p.level, area: area?.name ?? null, label: area?.label ?? null };
}

export function freeSlots(ctx: LoggedContext): number {
    return LIMITS.backpackSlots - (ctx.sdk.getState()?.inventory.length ?? 0);
}

function exactName(item: string): RegExp {
    return new RegExp(`^${item.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
}

function countIn(counts: Record<string, number>, item: string): number {
    const re = exactName(item);
    return Object.entries(counts).filter(([n]) => re.test(n)).reduce((s, [, c]) => s + c, 0);
}

function bankCounts(ctx: LoggedContext): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const it of ctx.sdk.getState()?.bank.items ?? []) counts[it.name] = (counts[it.name] ?? 0) + it.count;
    return counts;
}

const fail = (summary: string, trigger: Trigger = 'routine_failed'): ActionResult => ({ ok: false, trigger, summary });

/** Run one action as one logged activity. The result's trigger starts the next checkpoint. */
async function asActivity(ctx: LoggedContext, routine: string, settings: Record<string, unknown>,
    fn: () => Promise<ActionResult & { reason: string }>): Promise<ActionResult> {
    const end = await ctx.activity(routine, { settings }, async () => ({ ...(await fn()) }));
    return { ok: end.ok as boolean, trigger: end.trigger as Trigger, summary: end.summary as string };
}

// ---- the actions ----

export async function runAction(ctx: LoggedContext, call: ActionCall, spots: Record<string, Spot>,
    settings: ToolkitSettings, notes: DayNotes): Promise<ActionResult> {
    const a = call.args as Record<string, any>;
    const where = whereNow(ctx);
    if (!where) return fail('No game state: the game client may be disconnected.');

    switch (call.name) {
        case 'walkTo': {
            const spot = spots[a.spot];
            if (!spot) return fail(`There is no spot called ${a.spot}.`);
            if (where.area === spot.area) return { ok: true, trigger: 'routine_done', summary: `You are already at ${spot.name}.` };
            return asActivity(ctx, 'walkTo', { spot: spot.name }, async () => {
                const r = await ctx.bot.walkTo(spot.x, spot.z, 2);
                const now = whereNow(ctx);
                if (now?.area === spot.area) return { reason: 'arrived', ok: true, trigger: 'routine_done', summary: `Walked to ${spot.name}.` };
                return { reason: 'not_arrived', ok: false, trigger: 'routine_failed', summary: `Could not reach ${spot.name}: ${r.message}` };
            });
        }

        case 'bank': {
            if (where.area !== spots.bank?.area) return fail('You are not at the bank. Use walkTo with spot "bank" first.');
            const item = String(a.item).trim();
            if (a.mode === 'deposit' && countIn(inventoryCounts(ctx.sdk.getState()), item) === 0) {
                return fail(`You have no ${item} in your backpack.`);
            }
            return asActivity(ctx, 'bank', { mode: a.mode, item, amount: a.amount }, async () => {
                const open = await ctx.bot.openBank();
                if (!open.success) return { reason: 'bank_not_opened', ok: false, trigger: 'routine_failed', summary: `Could not open the bank: ${open.message}` };
                try {
                    let result: { reason: string; ok: boolean; summary: string };
                    if (a.mode === 'deposit') {
                        const r = await ctx.bot.depositItem(exactName(item), a.amount === 'all' ? -1 : a.amount);
                        const n = r.amountDeposited ?? 0;
                        result = r.success
                            ? { reason: 'deposited', ok: true, summary: `Put ${n} ${item} in the bank.` }
                            : { reason: r.reason ?? 'deposit_failed', ok: n > 0, summary: n > 0 ? `Put only ${n} ${item} in the bank (${r.message}).` : `Could not put ${item} in the bank: ${r.message}` };
                    } else {
                        const inBank = countIn(bankCounts(ctx), item);
                        if (inBank === 0) {
                            result = { reason: 'not_in_bank', ok: false, summary: `There is no ${item} in your bank.` };
                        } else {
                            const want = a.amount === 'all' ? inBank : Math.min(a.amount, inBank);
                            const r = await ctx.bot.withdrawItem(exactName(item), want);
                            const n = r.amountWithdrawn ?? 0;
                            result = r.success
                                ? { reason: 'withdrawn', ok: true, summary: `Took ${n} ${item} out of the bank${want < a.amount ? ` (only ${inBank} there)` : ''}.` }
                                : { reason: r.reason ?? 'withdraw_failed', ok: n > 0, summary: n > 0 ? `Took only ${n} ${item} out of the bank (${r.message}).` : `Could not take ${item} out of the bank: ${r.message}` };
                        }
                    }
                    await ctx.sdk.waitForTicks(1);
                    notes.bank = bankCounts(ctx);
                    return { ...result, trigger: result.ok ? 'routine_done' : 'routine_failed' };
                } finally {
                    await ctx.bot.closeBank();
                }
            });
        }

        case 'mine': {
            if (where.area !== spots.mine?.area) return fail('You are not at the mine. Use walkTo with spot "mine" first.');
            if (freeSlots(ctx) === 0) return fail('Your backpack is full.', 'backpack_full');
            const ore = a.ore as 'copper' | 'tin';
            const amount = a.amount as number;
            return asActivity(ctx, 'mine', { ore, amount }, async () => {
                const rock = new RegExp(`${ore} ore`, 'i'); // live rocks are named like "Rocks copper ore"
                const oreName = `${ore} ore`;
                const oreInBackpack = () => ctx.sdk.getInventory().filter(i => i.name.toLowerCase() === oreName).reduce((s, i) => s + i.count, 0);
                const t0 = Date.now();
                let mined = 0, failsInARow = 0, lastFail = '';
                const done = (reason: string, trigger: Trigger, why: string) => ({
                    reason, trigger, ok: mined > 0, mined,
                    summary: `Mined ${mined} ${ore} ore. ${why}`,
                });
                while (true) {
                    if (mined >= amount) return done('amount_reached', 'routine_done', `That was the amount you chose.`);
                    if (freeSlots(ctx) === 0) return done('backpack_full', 'backpack_full', 'Your backpack is full.');
                    if (Date.now() - t0 >= settings.routineMinutes * 60_000) return done('time_limit', 'time_passed', `${settings.routineMinutes} minutes passed.`);
                    if (failsInARow >= LIMITS.failureStreak) return done('failure_streak', 'routine_failed', `Mining failed ${failsInARow} times in a row (${lastFail}).`);
                    const before = oreInBackpack();
                    const r = await ctx.bot.mineRock(rock);
                    // SDK false positive (found 1 Dec 2026): when the bot already stands next to the
                    // rock, mineRock reports "rejected" although the server has started mining; the ore
                    // arrives 8-10 ticks later. Clicking again restarts the swing, so wait for the ore.
                    if (!r.success && r.reason === 'rejected') {
                        for (let t = 0; t < REJECTED_WAIT_TICKS && oreInBackpack() <= before; t++) await ctx.sdk.waitForTicks(1);
                    }
                    const gained = oreInBackpack() - before; // count from the backpack, not from the SDK's answer
                    if (gained > 0) {
                        mined += gained;
                        failsInARow = 0;
                        ctx.log.event('activity.progress', { routine: 'mine', done: Math.min(mined, amount), target: amount, unit: 'ore' });
                    } else if (r.reason !== 'inventory_full') {
                        failsInARow++;
                        lastFail = r.reason === 'loc_not_found' ? `no ${ore} rock with ore left nearby` : r.message;
                        if (r.reason === 'loc_not_found') await ctx.sdk.waitForTicks(3); // rocks grow back
                    }
                }
            });
        }

        case 'wait': {
            const minutes = a.minutes as number;
            return asActivity(ctx, 'wait', { minutes }, async () => {
                await new Promise(r => setTimeout(r, minutes * 60_000));
                return { reason: 'waited', ok: true, trigger: 'time_passed', summary: `Waited ${minutes} minutes.` };
            });
        }
    }
    return fail(`Unknown action ${call.name}.`);
}
