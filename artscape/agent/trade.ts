// The two in-game trades of a deal (agents.md "Deals"): trade 1, the seller hands over the
// goods; trade 2, the buyer pays. Each is a one-sided trade: one side gives, the other gives
// nothing. The game's own trade screen can't be cheated (two-screen confirmation), so what
// changed hands is measured from the trade result, never taken from what an agent claims.
//
// handOver: the giving agent walks to its partner (code looks up where the partner is) and
// opens a trade. serveTrade: the receiving agent opens a trade back, accepts any offer and
// gives nothing. The SDK's trade call repeats its request every 8 s, so it doesn't matter
// which side asks first.

import type { LoggedContext } from '../logger/run-logged';
import { NameOf } from './village';

const ENGINE = 'http://localhost:8888';

/** Where a player is (the engine's own list). Code uses it to walk to a partner; the model never sees it. */
export async function positionOf(agent: string): Promise<{ x: number; z: number; level: number } | null> {
    try {
        const r = await fetch(`${ENGINE}/playerpositions`, { signal: AbortSignal.timeout(5000) });
        const list: { x: number; z: number; level: number; name: string }[] = await r.json();
        return list.find(p => p.name.toLowerCase() === agent.toLowerCase()) ?? null;
    } catch {
        return null;
    }
}

const exact = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

export interface HandOverResult {
    ok: boolean;
    /** How many of the item really left the backpack. */
    gave: number;
    message: string;
    reason: string;
}

export async function handOver(ctx: LoggedContext, partner: string, item: string, amount: number): Promise<HandOverResult> {
    const me = ctx.sdk.getState()?.player;
    const there = await positionOf(partner);
    if (!there) return { ok: false, gave: 0, message: `${NameOf(partner)} is not in the game right now.`, reason: 'partner_offline' };
    if (me && (me.level !== there.level || Math.max(Math.abs(me.worldX - there.x), Math.abs(me.worldZ - there.z)) > 3)) {
        await ctx.bot.walkTo(there.x, there.z, 2);
        // The partner may have moved while we walked: one more try.
        const again = await positionOf(partner);
        const now = ctx.sdk.getState()?.player;
        if (again && now && Math.max(Math.abs(now.worldX - again.x), Math.abs(now.worldZ - again.z)) > 6) await ctx.bot.walkTo(again.x, again.z, 2);
    }
    // "<partner> is busy at the moment": the game turns a trade request away while the partner has
    // a dialog or interface open (a level-up message, the bank, the smithing screen, another trade)
    // or is mid-animation (trade.rs2, Player.busy()). The SDK gives up at once, so try again every
    // few seconds for up to a minute. Found 2 Dec 2026: in pilots 1-4, 67 hand-overs failed this
    // way, mostly while the Smith was smithing, banking or in another trade.
    const t0 = Date.now();
    let tries = 0;
    let r: Awaited<ReturnType<typeof ctx.bot.trade>>;
    while (true) {
        tries++;
        r = await ctx.bot.trade(exact(partner), {
            give: [{ item: exact(item), amount }],
            want: [],
            requestTimeout: 60_000,
            timeout: 60_000,
        });
        if (r.reason !== 'busy' || Date.now() - t0 >= BUSY_RETRY_MS) break;
        await new Promise(res => setTimeout(res, BUSY_PAUSE_MS));
    }
    const gave = r.gave.filter(i => i.name.toLowerCase() === item.toLowerCase()).reduce((s, i) => s + i.count, 0);
    const message = r.reason === 'busy' && tries > 1 ? `${r.message} (tried ${tries} times in ${Math.round((Date.now() - t0) / 1000)} s)` : r.message;
    return { ok: r.success && gave > 0, gave, message, reason: r.reason ?? (r.success ? 'traded' : 'failed') };
}

/** How long a hand-over keeps asking a busy partner, and the pause between tries. */
const BUSY_RETRY_MS = 60_000;
const BUSY_PAUSE_MS = 5_000;

/**
 * Close a leftover message dialog (e.g. "Congratulations, you just advanced a mining level").
 * While one is open the game counts the player as busy and turns every trade request away.
 * bot.* actions close it before they start, but nothing did during a wait or while the model
 * was deciding. Found 2 Dec 2026 (test run 16:33): Miner A's level-up message stayed open for
 * three minutes and all six of the Smith's payments failed with "Minera is busy".
 * Multi-option dialogs are left alone (dismissBlockingUI does that itself).
 */
export async function clearDialog(ctx: LoggedContext): Promise<boolean> {
    const d = ctx.sdk.getState()?.dialog;
    if (!d?.isOpen || d.options.length > 1) return false;
    await ctx.bot.dismissBlockingUI();
    return true;
}

export interface ServeResult {
    ok: boolean;
    received: Record<string, number>;
    message: string;
}

export async function serveTrade(ctx: LoggedContext, from: string): Promise<ServeResult> {
    const r = await ctx.bot.trade(exact(from), { give: [], want: [], requestTimeout: 30_000, timeout: 60_000 });
    const received: Record<string, number> = {};
    for (const i of r.received) received[i.name] = (received[i.name] ?? 0) + i.count;
    return { ok: r.success, received, message: r.message };
}
