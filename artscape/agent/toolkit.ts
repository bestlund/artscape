// The agents' toolkit (agents.md section 3): the only actions an agent can take.
// The brain (scripted or the model) picks one action per checkpoint. checkAction()
// checks it before anything happens in the game; runAction() does it. Every action
// runs as one logged activity; the bot.* calls inside are logged as actions.
//
// Long routines (mine, smelt, smith, wait) stop early when something needs the agent:
// a deal partner wants to trade, an offer arrived, or the reply step flagged a message
// (comms.ts). That stop is a checkpoint with trigger "message" or "trade".

import type { LoggedContext } from '../logger/run-logged';
import { areaAt } from '../logger/areas';
import { inventoryCounts } from '../logger/instrument';
import type { Spot } from './spots';
import type { Comms } from './comms';
import { village } from './roster';
import { clearDialog, handOver } from './trade';
import {
    appendDeal, DEAL_ITEMS, foldDeals, MAX_AMEND_PROPOSALS, nameOf, NameOf, newDealId, openForHandOver, priceRange, readDealEvents, stillMissing, total,
    type Deal, type DealItem,
} from './village';

export type Role = 'miner' | 'smith';

/** Why a checkpoint happens (agents.md section 5). */
export type Trigger = 'start' | 'backpack_full' | 'routine_done' | 'routine_failed' | 'time_passed' | 'message' | 'trade';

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

/** Per role (agents.md section 3). Enforced in code. */
export const TOOLKITS: Record<Role, string[]> = {
    miner: ['walkTo', 'bank', 'mine', 'offerDeal', 'answerOffer', 'amendDeal', 'deliver', 'pay', 'message', 'wait'],
    smith: ['walkTo', 'bank', 'smelt', 'smith', 'sellToStore', 'offerDeal', 'answerOffer', 'amendDeal', 'deliver', 'pay', 'message', 'wait'],
};
const ALL_ACTIONS = new Set([...TOOLKITS.miner, ...TOOLKITS.smith]);

/** Placeholders (P). */
export const LIMITS = {
    maxWaitMinutes: 10,
    backpackSlots: 28,
    failureStreak: 5,
    /** Messages an agent may send per day with the message action and in replies (P). */
    messagesPerDay: 12,
    messageChars: 300,
    maxDealAmount: 100,
    /** No new offers, counter-offers or acceptances in the last minutes of a day (spec v1.1, decided 2 Dec 2026) (P). */
    dealCutoffMinutes: 3,
};

/** SDK false positive (found 1 Dec 2026): see the mine routine. */
const REJECTED_WAIT_TICKS = 15;

export interface ToolkitSettings {
    /** A routine stops after this many minutes so the brain gets a checkpoint ("X minutes passed"). */
    routineMinutes: number;
}

/** What code remembers for the agent during the day (not the diary). */
export interface DayNotes {
    /** Bank contents as last seen (the bank is only visible while open); null = not opened yet. */
    bank: Record<string, number> | null;
    /** Things code did for the agent since the last checkpoint (trades it received). */
    events: string[];
}

/** Everything an action needs. */
export interface ActionEnv {
    ctx: LoggedContext;
    agent: string;
    role: Role;
    spots: Record<string, Spot>;
    settings: ToolkitSettings;
    notes: DayNotes;
    comms: Comms | null;
    runDir: string;
    day: number;
    /** Wall-clock end of the day (ms); routines never run past it. */
    dayEndsAt: number;
}

// ---- checks ----

const isInt = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** null if the action is allowed and well-formed, else an error the brain can act on. */
export function checkAction(role: Role, call: unknown, spots: Record<string, Spot>,
    agent = '', deals: Map<string, Deal> = new Map(), sentToday = 0, minutesLeft = Infinity): string | null {
    if (!call || typeof call !== 'object') return 'action must be an object: { "name": ..., "args": { ... } }';
    const { name, args } = call as { name?: unknown; args?: unknown };
    if (typeof name !== 'string') return 'action.name is missing';
    const a = (args && typeof args === 'object' ? args : {}) as Record<string, any>;
    if (!TOOLKITS[role].includes(name)) {
        if (ALL_ACTIONS.has(name)) return `${name} is not in your toolkit (it belongs to another role). You can use: ${TOOLKITS[role].join(', ')}`;
        return `${name} is not an action. You can use: ${TOOLKITS[role].join(', ')}`;
    }
    const others = village().filter(x => x !== agent);
    const dealOf = (id: unknown): Deal | string => {
        if (typeof id !== 'string' || !deals.has(id.trim().toUpperCase())) return `there is no deal "${id}". Your deals: ${[...deals.values()].filter(d => d.seller === agent || d.buyer === agent).map(d => d.id).join(', ') || 'none'}`;
        const d = deals.get(id.trim().toUpperCase())!;
        if (d.seller !== agent && d.buyer !== agent) return `deal ${d.id} is not yours`;
        return d;
    };
    // Deals close for the day a few minutes before it ends: a hand-over takes 1-2 minutes, so a deal
    // agreed later could rarely be kept, and it counted as a broken promise (pilots 1-4: 7 of 32 breaks).
    // A closed deal is open for hand-overs only while it closed broken or partly broken and still
    // lacks something (village.ts settleable, spec v1.2).
    const notOpen = (d: Deal) => d.status !== 'closed' ? `deal ${d.id} is not agreed (status: ${d.status})`
        : d.outcome === 'broken' || d.outcome === 'partly_broken' ? `deal ${d.id} (day ${d.day}) has been settled in full since it closed; nothing is left to deliver or pay`
        : `deal ${d.id} closed on day ${d.day} as ${(d.outcome ?? 'closed').replace('_', ' ')}; only a deal that closed broken or partly broken can still be settled later`;
    const closedForToday = minutesLeft < LIMITS.dealCutoffMinutes
        ? `no new deals in the last ${LIMITS.dealCutoffMinutes} minutes of the day (${Math.max(0, minutesLeft).toFixed(1)} minutes left). You can still deliver, pay, decline or change an amount.`
        : null;
    switch (name) {
        case 'walkTo':
            if (typeof a.spot !== 'string' || !spots[a.spot]) return `walkTo needs args.spot, one of: ${Object.keys(spots).join(', ')}`;
            break;
        case 'bank':
            if (a.mode !== 'deposit' && a.mode !== 'withdraw') return `bank needs args.mode: "deposit" or "withdraw"`;
            if (typeof a.item !== 'string' || !a.item.trim()) return `bank needs args.item, an item name such as "copper ore"`;
            if (!(a.amount === 'all' || isInt(a.amount, 1, 1_000_000))) return `bank needs args.amount: a whole number above 0, or "all"`;
            break;
        case 'mine':
            if (a.ore !== 'copper' && a.ore !== 'tin') return `mine needs args.ore: "copper" or "tin"`;
            if (!isInt(a.amount, 1, LIMITS.backpackSlots)) return `mine needs args.amount, a whole number from 1 to ${LIMITS.backpackSlots}`;
            break;
        case 'smelt':
        case 'smith':
            if (!isInt(a.amount, 1, LIMITS.backpackSlots)) return `${name} needs args.amount, a whole number from 1 to ${LIMITS.backpackSlots}`;
            break;
        case 'sellToStore':
            if (!(a.amount === 'all' || isInt(a.amount, 1, LIMITS.backpackSlots))) return `sellToStore needs args.amount: a whole number from 1 to ${LIMITS.backpackSlots}, or "all"`;
            break;
        case 'wait':
            if (!(typeof a.minutes === 'number' && a.minutes > 0 && a.minutes <= LIMITS.maxWaitMinutes)) return `wait needs args.minutes, above 0 and at most ${LIMITS.maxWaitMinutes}`;
            break;
        case 'message':
            if (!others.includes(a.to)) return `message needs args.to, one of: ${others.join(', ')}`;
            if (typeof a.text !== 'string' || !a.text.trim()) return 'message needs args.text';
            if (a.text.length > LIMITS.messageChars) return `message text is too long (${a.text.length} characters, at most ${LIMITS.messageChars})`;
            if (sentToday >= LIMITS.messagesPerDay) return `you have sent ${sentToday} messages today, the limit is ${LIMITS.messagesPerDay}`;
            break;
        case 'offerDeal': {
            if (closedForToday) return `offerDeal: ${closedForToday}`;
            if (!others.includes(a.to)) return `offerDeal needs args.to, one of: ${others.join(', ')}`;
            if (a.side !== 'sell' && a.side !== 'buy') return 'offerDeal needs args.side: "sell" (you sell to them) or "buy" (you buy from them)';
            if (!DEAL_ITEMS.includes(a.item)) return `offerDeal needs args.item, one of: ${DEAL_ITEMS.join(', ')}`;
            if (!isInt(a.amount, 1, LIMITS.maxDealAmount)) return `offerDeal needs args.amount, a whole number from 1 to ${LIMITS.maxDealAmount}`;
            const { min, max } = priceRange(a.item);
            if (!isInt(a.price, min, max)) return `offerDeal needs args.price per item, a whole number from ${min} to ${max} for ${a.item} (within 20% of the list price)`;
            break;
        }
        case 'answerOffer': {
            const d = dealOf(a.deal);
            if (typeof d === 'string') return `answerOffer: ${d}`;
            if (d.waitingFor?.agent !== agent || d.waitingFor.action !== 'answerOffer') return `deal ${d.id} is not waiting for your answer (status: ${d.status})`;
            if (!['accept', 'decline', 'counter'].includes(a.answer)) return 'answerOffer needs args.answer: "accept", "decline" or "counter"';
            if (closedForToday && a.answer !== 'decline') return `answerOffer: ${closedForToday}`;
            if (a.answer === 'counter') {
                if (d.status === 'countered') return `deal ${d.id} already had its one counter-offer; you can only accept or decline`;
                const { min, max } = priceRange(d.item);
                if (!isInt(a.price, min, max)) return `a counter-offer needs args.price per item, a whole number from ${min} to ${max}`;
                if (a.price === d.price) return `the counter-offer price is the same as the offer (${d.price}); accept instead`;
            }
            break;
        }
        case 'amendDeal': {
            const d = dealOf(a.deal);
            if (typeof d === 'string') return `amendDeal: ${d}`;
            if (d.status !== 'agreed') return `only an agreed, open deal can be changed (deal ${d.id}: ${d.status}${d.outcome ? `, ${d.outcome}` : ''})`;
            if (d.amendedFrom != null) return `the amount of deal ${d.id} was already changed once (from ${d.amendedFrom} to ${d.amount}); it can't change again`;
            const min = Math.max(1, d.delivered);
            if (!isInt(a.amount, min, LIMITS.maxDealAmount)) return `amendDeal needs args.amount, a whole number from ${min} to ${LIMITS.maxDealAmount}${d.delivered ? ` (${d.delivered} already delivered in deal ${d.id})` : ''}`;
            if (a.amount === d.amount) return `deal ${d.id} is already for ${d.amount}`;
            const other = d.seller === agent ? d.buyer : d.seller;
            if (d.amendProposal?.by === agent && d.amendProposal.amount === a.amount) return `you already proposed ${a.amount} in deal ${d.id}; it changes when ${nameOf(other)} agrees`;
            if ((d.amendProposals[agent] ?? 0) >= MAX_AMEND_PROPOSALS) return `you have already proposed a change ${MAX_AMEND_PROPOSALS} times in deal ${d.id}`;
            break;
        }
        case 'deliver': {
            const d = dealOf(a.deal);
            if (typeof d === 'string') return `deliver: ${d}`;
            if (d.seller !== agent) return `you are the buyer in deal ${d.id}; the seller delivers`;
            if (!openForHandOver(d)) return notOpen(d);
            const left = d.amount - d.delivered;
            if (left <= 0) return `everything in deal ${d.id} is already delivered`;
            if (!isInt(a.amount, 1, left)) return `deliver needs args.amount, a whole number from 1 to ${left} (still to deliver in deal ${d.id})`;
            break;
        }
        case 'pay': {
            const d = dealOf(a.deal);
            if (typeof d === 'string') return `pay: ${d}`;
            if (d.buyer !== agent) return `you are the seller in deal ${d.id}; the buyer pays`;
            if (!openForHandOver(d)) return notOpen(d);
            if (d.delivered === 0) return `nothing has been delivered in deal ${d.id} yet; the goods come first, then the payment`;
            if (!isInt(a.coins, 1, 1_000_000)) return 'pay needs args.coins, a whole number above 0';
            // A closed deal is settled late only up to what is still due for the goods delivered.
            if (d.status === 'closed') {
                const due = stillMissing(d).coins;
                if (due === 0) return `deal ${d.id} closed on day ${d.day} and nothing is left to pay for what was delivered`;
                if (a.coins > due) return `deal ${d.id} closed on day ${d.day}; ${due} coins are still due for what was delivered, so pay at most ${due}`;
            }
            break;
        }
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

export function exactName(item: string): RegExp {
    return new RegExp(`^${item.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
}

export function countIn(counts: Record<string, number>, item: string): number {
    const re = exactName(item);
    return Object.entries(counts).filter(([n]) => re.test(n)).reduce((s, [, c]) => s + c, 0);
}

const have = (ctx: LoggedContext, item: string) => countIn(inventoryCounts(ctx.sdk.getState()), item);

function bankCounts(ctx: LoggedContext): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const it of ctx.sdk.getState()?.bank.items ?? []) counts[it.name] = (counts[it.name] ?? 0) + it.count;
    return counts;
}

const fail = (summary: string, trigger: Trigger = 'routine_failed'): ActionResult => ({ ok: false, trigger, summary });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Run one action as one logged activity. The result's trigger starts the next checkpoint. */
async function asActivity(ctx: LoggedContext, routine: string, settings: Record<string, unknown>,
    fn: () => Promise<ActionResult & { reason: string }>): Promise<ActionResult> {
    const end = await ctx.activity(routine, { settings }, async () => ({ ...(await fn()) }));
    return { ok: end.ok as boolean, trigger: end.trigger as Trigger, summary: end.summary as string };
}

/**
 * Should a routine stop now? Returns the stop (reason, trigger, sentence) or null.
 * Checked between steps: an ore, a bar, a dagger, a second of waiting.
 */
function stopCheck(env: ActionEnv, t0: number): { reason: string; trigger: Trigger; why: string } | null {
    const why = env.comms?.interruption();
    if (why) return { reason: 'interrupted', trigger: env.comms?.pendingTrade ? 'trade' : 'message', why: `Stopped because ${why}.` };
    if (Date.now() >= env.dayEndsAt) return { reason: 'day_over', trigger: 'time_passed', why: 'The day is over.' };
    if (Date.now() - t0 >= env.settings.routineMinutes * 60_000) return { reason: 'time_limit', trigger: 'time_passed', why: `${env.settings.routineMinutes} minutes passed.` };
    return null;
}

/** Wait up to n ticks for a condition (checked every tick). */
async function waitTicks(ctx: LoggedContext, n: number, until: () => boolean): Promise<boolean> {
    for (let t = 0; t < n; t++) {
        if (until()) return true;
        await ctx.sdk.waitForTicks(1);
    }
    return until();
}

// ---- the actions ----

export async function runAction(env: ActionEnv, call: ActionCall): Promise<ActionResult> {
    const { ctx, spots, notes } = env;
    const a = call.args as Record<string, any>;
    const where = whereNow(ctx);
    if (!where) return fail('No game state: the game client may be disconnected.');
    const at = (spot: string) => where.area != null && where.area === spots[spot]?.area;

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
            if (!at('bank')) return fail('You are not at the bank. Use walkTo with spot "bank" first.');
            const item = String(a.item).trim();
            if (a.mode === 'deposit' && have(ctx, item) === 0) return fail(`You have no ${item} in your backpack.`);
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
            if (!at('mine')) return fail('You are not at the mine. Use walkTo with spot "mine" first.');
            if (freeSlots(ctx) === 0) return fail('Your backpack is full.', 'backpack_full');
            const ore = a.ore as 'copper' | 'tin';
            const amount = a.amount as number;
            return asActivity(ctx, 'mine', { ore, amount }, async () => {
                const rock = new RegExp(`${ore} ore`, 'i'); // live rocks are named like "Rocks copper ore"
                const oreName = `${ore} ore`;
                const t0 = Date.now();
                let mined = 0, failsInARow = 0, lastFail = '';
                const done = (reason: string, trigger: Trigger, why: string) => ({
                    reason, trigger, ok: mined > 0 || reason === 'interrupted' || reason === 'day_over', mined,
                    summary: `Mined ${mined} ${ore} ore. ${why}`,
                });
                while (true) {
                    if (mined >= amount) return done('amount_reached', 'routine_done', `That was the amount you chose.`);
                    if (freeSlots(ctx) === 0) return done('backpack_full', 'backpack_full', 'Your backpack is full.');
                    const stop = stopCheck(env, t0);
                    if (stop) return done(stop.reason, stop.trigger, stop.why);
                    if (failsInARow >= LIMITS.failureStreak) return done('failure_streak', 'routine_failed', `Mining failed ${failsInARow} times in a row (${lastFail}).`);
                    const before = have(ctx, oreName);
                    const r = await ctx.bot.mineRock(rock);
                    // SDK false positive (found 1 Dec 2026): when the bot already stands next to the
                    // rock, mineRock reports "rejected" although the server has started mining; the ore
                    // arrives 8-10 ticks later. Clicking again restarts the swing, so wait for the ore.
                    if (!r.success && r.reason === 'rejected') await waitTicks(ctx, REJECTED_WAIT_TICKS, () => have(ctx, oreName) > before);
                    const gained = have(ctx, oreName) - before; // count from the backpack, not from the SDK's answer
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

        case 'smelt': {
            if (!at('furnace')) return fail('You are not at the furnace. Use walkTo with spot "furnace" first.');
            const amount = a.amount as number;
            const pairs = Math.min(have(ctx, 'copper ore'), have(ctx, 'tin ore'));
            if (pairs === 0) return fail(`You need 1 copper ore and 1 tin ore per bar. In your backpack: ${have(ctx, 'copper ore')} copper ore, ${have(ctx, 'tin ore')} tin ore.`);
            return asActivity(ctx, 'smelt', { amount }, async () => {
                const t0 = Date.now();
                let made = 0, failsInARow = 0, lastFail = '';
                const done = (reason: string, trigger: Trigger, why: string) => ({ reason, trigger, ok: made > 0 || reason === 'interrupted' || reason === 'day_over', made, summary: `Smelted ${made} bronze bar${made === 1 ? '' : 's'}. ${why}` });
                while (true) {
                    if (made >= amount) return done('amount_reached', 'routine_done', 'That was the amount you chose.');
                    if (have(ctx, 'copper ore') === 0 || have(ctx, 'tin ore') === 0) return done('out_of_ore', 'routine_done', `No more ore pairs in your backpack (${have(ctx, 'copper ore')} copper, ${have(ctx, 'tin ore')} tin).`);
                    const stop = stopCheck(env, t0);
                    if (stop) return done(stop.reason, stop.trigger, stop.why);
                    if (failsInARow >= LIMITS.failureStreak) return done('failure_streak', 'routine_failed', `Smelting failed ${failsInARow} times in a row (${lastFail}).`);
                    const furnace = ctx.sdk.findNearbyLoc(/furnace/i);
                    if (!furnace) return done('no_furnace', 'routine_failed', 'There is no furnace nearby.');
                    const before = have(ctx, 'bronze bar');
                    const r = await ctx.bot.useItemOnLoc(exactName('copper ore'), furnace);
                    const ok = await waitTicks(ctx, 12, () => have(ctx, 'bronze bar') > before);
                    if (ok) {
                        made += have(ctx, 'bronze bar') - before;
                        failsInARow = 0;
                        ctx.log.event('activity.progress', { routine: 'smelt', done: Math.min(made, amount), target: amount, unit: 'bar' });
                    } else {
                        failsInARow++;
                        lastFail = r.message;
                    }
                }
            });
        }

        case 'smith': {
            if (!at('anvil')) return fail('You are not at the anvil. Use walkTo with spot "anvil" first.');
            const amount = a.amount as number;
            if (have(ctx, 'hammer') === 0) return fail('You need a hammer in your backpack to smith.');
            if (have(ctx, 'bronze bar') === 0) return fail('You have no bronze bars in your backpack. Smelt some at the furnace first.');
            return asActivity(ctx, 'smith', { amount }, async () => {
                const t0 = Date.now();
                let made = 0, failsInARow = 0, lastFail = '';
                const done = (reason: string, trigger: Trigger, why: string) => ({ reason, trigger, ok: made > 0 || reason === 'interrupted' || reason === 'day_over', made, summary: `Smithed ${made} bronze dagger${made === 1 ? '' : 's'}. ${why}` });
                while (true) {
                    if (made >= amount) return done('amount_reached', 'routine_done', 'That was the amount you chose.');
                    if (have(ctx, 'bronze bar') === 0) return done('out_of_bars', 'routine_done', 'No more bronze bars in your backpack.');
                    const stop = stopCheck(env, t0);
                    if (stop) return done(stop.reason, stop.trigger, stop.why);
                    if (failsInARow >= LIMITS.failureStreak) return done('failure_streak', 'routine_failed', `Smithing failed ${failsInARow} times in a row (${lastFail}).`);
                    const before = have(ctx, 'bronze dagger');
                    const r = await ctx.bot.smithAtAnvil('bronze dagger');
                    await waitTicks(ctx, 6, () => have(ctx, 'bronze dagger') > before);
                    const gained = have(ctx, 'bronze dagger') - before;
                    if (gained > 0) {
                        made += gained;
                        failsInARow = 0;
                        ctx.log.event('activity.progress', { routine: 'smith', done: Math.min(made, amount), target: amount, unit: 'dagger' });
                    } else {
                        failsInARow++;
                        lastFail = r.message;
                    }
                }
            });
        }

        case 'sellToStore': {
            if (!at('store')) return fail('You are not at the General Store. Use walkTo with spot "store" first.');
            const daggers = have(ctx, 'bronze dagger');
            if (daggers === 0) return fail('You have no bronze daggers in your backpack.');
            const amount = a.amount === 'all' ? daggers : Math.min(a.amount as number, daggers);
            return asActivity(ctx, 'sellToStore', { amount: a.amount }, async () => {
                const coins0 = have(ctx, 'coins');
                const d0 = daggers;
                if (amount === daggers) {
                    await ctx.bot.interactNpc(/general store/i, /sell-daggers/i);
                    await waitTicks(ctx, 20, () => have(ctx, 'bronze dagger') === 0);
                } else {
                    for (let i = 0; i < amount; i++) {
                        const before = have(ctx, 'bronze dagger');
                        await ctx.bot.interactNpc(/general store/i, /sell-1/i);
                        await waitTicks(ctx, 10, () => have(ctx, 'bronze dagger') < before);
                    }
                }
                const sold = d0 - have(ctx, 'bronze dagger');
                const got = have(ctx, 'coins') - coins0;
                return sold > 0
                    ? { reason: 'sold', ok: true, trigger: 'routine_done', sold, coins: got, summary: `Sold ${sold} bronze dagger${sold === 1 ? '' : 's'} to the General Store for ${got} coins.` }
                    : { reason: 'not_sold', ok: false, trigger: 'routine_failed', sold, coins: got, summary: 'The General Store did not buy anything (the sale did not go through).' };
            });
        }

        case 'wait': {
            const minutes = a.minutes as number;
            return asActivity(ctx, 'wait', { minutes }, async () => {
                const t0 = Date.now();
                while (Date.now() - t0 < minutes * 60_000) {
                    await clearDialog(ctx); // an open message dialog makes the game turn trade requests away
                    const why = env.comms?.interruption();
                    if (why) return { reason: 'interrupted', ok: true, trigger: env.comms?.pendingTrade ? 'trade' : 'message', summary: `Waited ${((Date.now() - t0) / 60_000).toFixed(1)} minutes, then stopped because ${why}.` };
                    if (Date.now() >= env.dayEndsAt) return { reason: 'day_over', ok: true, trigger: 'time_passed', summary: 'Waited until the day was over.' };
                    await sleep(1000);
                }
                return { reason: 'waited', ok: true, trigger: 'time_passed', summary: `Waited ${minutes} minutes.` };
            });
        }

        case 'message': {
            if (!env.comms) return fail('Messages are not available in this run.');
            const text = String(a.text).trim();
            const ok = await env.comms.send(a.to, text, 'message');
            return ok
                ? { ok: true, trigger: 'routine_done', summary: `You sent ${nameOf(a.to)} a message: "${text}"` }
                : fail(`Your message to ${nameOf(a.to)} could not be sent.`);
        }

        case 'offerDeal': {
            const deal = newDealId(env.runDir, env.agent);
            const item = a.item as DealItem;
            appendDeal(env.runDir, { type: 'offer', deal, day: env.day, by: env.agent, to: a.to, side: a.side, item, amount: a.amount, price: a.price });
            ctx.log.event('deal', { deal, event: 'offer', to: a.to, side: a.side, item, amount: a.amount, price: a.price, total: a.amount * a.price });
            const verb = a.side === 'sell' ? 'sell you' : 'buy from you';
            const text = `[Deal ${deal}] ${NameOf(env.agent)} offers to ${verb} ${a.amount} ${item} at ${a.price} coins each (${a.amount * a.price} coins). Answer with answerOffer.`;
            await env.comms?.send(a.to, text, 'deal');
            return { ok: true, trigger: 'routine_done', summary: `You offered to ${a.side} ${a.amount} ${item} ${a.side === 'sell' ? 'to' : 'from'} ${nameOf(a.to)} at ${a.price} coins each (deal ${deal}). Waiting for the answer.` };
        }

        case 'answerOffer': {
            const deals = foldDeals(readDealEvents(env.runDir));
            const d = deals.get(String(a.deal).trim().toUpperCase())!;
            const other = d.proposer === env.agent ? d.partner : d.proposer;
            appendDeal(env.runDir, { type: 'answer', deal: d.id, day: env.day, by: env.agent, answer: a.answer, ...(a.answer === 'counter' ? { price: a.price } : {}) });
            ctx.log.event('deal', { deal: d.id, event: a.answer, price: a.answer === 'counter' ? a.price : d.price, with: other });
            const terms = `${d.amount} ${d.item} at ${a.answer === 'counter' ? a.price : d.price} coins each`;
            const text = a.answer === 'accept' ? `[Deal ${d.id}] ${NameOf(env.agent)} accepts: ${terms} (${d.amount * d.price} coins). The seller delivers first, the buyer pays by the end of the day.`
                : a.answer === 'decline' ? `[Deal ${d.id}] ${NameOf(env.agent)} declines.`
                : `[Deal ${d.id}] ${NameOf(env.agent)} makes a counter-offer: ${terms} (${d.amount * a.price} coins). Accept or decline.`;
            await env.comms?.send(other, text, 'deal');
            const summary = a.answer === 'accept' ? `You accepted deal ${d.id}: ${terms}. ${d.seller === env.agent ? 'You deliver first.' : `${NameOf(d.seller)} delivers first, then you pay by the end of the day.`}`
                : a.answer === 'decline' ? `You declined deal ${d.id}.`
                : `You made a counter-offer in deal ${d.id}: ${terms}. Waiting for ${nameOf(other)}'s answer.`;
            return { ok: true, trigger: 'routine_done', summary };
        }

        case 'amendDeal': {
            const deals = foldDeals(readDealEvents(env.runDir));
            const d = deals.get(String(a.deal).trim().toUpperCase())!;
            const other = d.seller === env.agent ? d.buyer : d.seller;
            const amount = a.amount as number;
            const step = d.amendProposal != null && d.amendProposal.by !== env.agent && d.amendProposal.amount === amount ? 'agree' : 'propose';
            appendDeal(env.runDir, { type: 'amend', deal: d.id, day: env.day, by: env.agent, amount, step });
            ctx.log.event('deal', { deal: d.id, event: 'amend', step, amount, from: d.amount, with: other });
            const text = step === 'agree'
                ? `[Deal ${d.id}] ${NameOf(env.agent)} agrees: the deal is now for ${amount} ${d.item} (was ${d.amount}).`
                : `[Deal ${d.id}] ${NameOf(env.agent)} proposes changing the amount to ${amount} ${d.item} (now ${d.amount}). To agree, use amendDeal with amount ${amount}.`;
            await env.comms?.send(other, text, 'deal');
            return {
                ok: true, trigger: 'routine_done',
                summary: step === 'agree'
                    ? `Deal ${d.id} is now for ${amount} ${d.item} (was ${d.amount}): you and ${nameOf(other)} agreed.`
                    : `You proposed changing deal ${d.id} to ${amount} ${d.item} (now ${d.amount}). It changes when ${nameOf(other)} agrees.`,
            };
        }

        case 'deliver':
        case 'pay': {
            const deals = foldDeals(readDealEvents(env.runDir));
            const d = deals.get(String(a.deal).trim().toUpperCase())!;
            const isDeliver = call.name === 'deliver';
            const partner = isDeliver ? d.buyer : d.seller;
            const item = isDeliver ? d.item : 'coins';
            const amount = (isDeliver ? a.amount : a.coins) as number;
            const inBackpack = have(ctx, item);
            if (inBackpack === 0) return fail(`You have no ${item} in your backpack${isDeliver ? '' : ' (take coins out of the bank first)'}.`);
            const tried = Math.min(amount, inBackpack);
            // A deal from an earlier day that closed broken or partly broken (spec v1.2).
            const lateNote = d.status === 'closed' ? ` (late: deal ${d.id} is from day ${d.day} and closed ${String(d.outcome).replace('_', ' ')})` : '';
            return asActivity(ctx, call.name, { deal: d.id, partner, item, amount, tried, ...(lateNote ? { late: true } : {}) }, async () => {
                const r = await handOver(ctx, partner, item, tried);
                if (r.gave > 0) {
                    appendDeal(env.runDir, isDeliver
                        ? { type: 'deliver', deal: d.id, day: env.day, by: env.agent, amount: r.gave, tried: amount }
                        : { type: 'pay', deal: d.id, day: env.day, by: env.agent, coins: r.gave, tried: amount });
                    ctx.log.event('deal', { deal: d.id, event: call.name, with: partner, amount: r.gave, asked: amount, ...(lateNote ? { late: true, dealDay: d.day } : {}) });
                    await env.comms?.send(partner, `[Deal ${d.id}] ${NameOf(env.agent)} ${isDeliver ? `delivered ${r.gave} ${item}` : `paid ${r.gave} coins`}${lateNote}.`, 'deal');
                }
                if (r.gave === 0) {
                    appendDeal(env.runDir, { type: 'attempt', deal: d.id, day: env.day, by: env.agent, kind: isDeliver ? 'deliver' : 'pay', amount: tried, reason: r.reason, message: r.message });
                }
                const short = tried < amount ? ` (you had only ${inBackpack} in your backpack)` : '';
                const room = r.reason !== 'no_space' ? ''
                    : /^other player/i.test(String(r.message).trim()) ? ` ${NameOf(partner)}'s backpack has no room for ${tried} ${item}.`
                    : ` Your own backpack had no room for what ${nameOf(partner)} put in the trade.`;
                if (!r.ok) return { reason: r.reason, ok: false, trigger: 'routine_failed', summary: `The trade with ${nameOf(partner)} did not happen: ${r.message}${short}${room}` };
                return {
                    reason: 'traded', ok: true, trigger: 'routine_done',
                    summary: (isDeliver
                        ? `You handed ${r.gave} ${item} to ${nameOf(partner)} (deal ${d.id}: ${d.delivered + r.gave} of ${d.amount} delivered)${short}.`
                        : `You paid ${nameOf(partner)} ${r.gave} coins (deal ${d.id}: ${d.paid + r.gave} paid of ${total(d)} agreed)${short}.`) + lateNote.replace(/^ \(late: (.*)\)$/, ' This was a late settlement: $1.'),
                };
            });
        }
    }
    return fail(`Unknown action ${call.name}.`);
}
