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
    const r = await ctx.bot.trade(exact(partner), {
        give: [{ item: exact(item), amount }],
        want: [],
        requestTimeout: 60_000,
        timeout: 60_000,
    });
    const gave = r.gave.filter(i => i.name.toLowerCase() === item.toLowerCase()).reduce((s, i) => s + i.count, 0);
    return { ok: r.success && gave > 0, gave, message: r.message, reason: r.reason ?? (r.success ? 'traded' : 'failed') };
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
