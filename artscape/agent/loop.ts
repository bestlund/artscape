// The agent loop (agents.md section 7): situation -> decide -> act -> checkpoint.
// The brain only decides; code builds the situation, checks the action and runs
// it. Each checkpoint writes three events: checkpoint (the situation the brain
// saw), decision (BDI and the action; a second one if the first was invalid)
// and outcome (what the action did).
//
// Between checkpoints code also serves trades that deal partners open with this
// agent (receiving goods or coins never needs a decision), and the reply step
// answers messages in parallel (reply.ts).

import path from 'path';
import type { LoggedContext } from '../logger/run-logged';
import { inventoryCounts } from '../logger/instrument';
import { LogWriteError } from '../logger/log';
import { BudgetError } from './budget';
import { Comms, type Message } from './comms';
import { loadSpots } from './spots';
import { checkAction, freeSlots, runAction, TOOLKITS, whereNow, type ActionCall, type ActionEnv, type DayNotes, type Role, type Trigger } from './toolkit';
import { clearDialog, serveTrade } from './trade';
import { appendDeal, dealLine, foldDeals, incomingFor, lackedRoom, missingText, nameOf, NameOf, openForHandOver, readDealEvents, type Deal, type DealEvent } from './village';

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

/** What code gives the brain at a checkpoint (agents.md section 5). */
export interface Situation {
    checkpoint: number;
    trigger: Trigger;
    agent: string;
    role: Role;
    /** `spots`: the walkTo spots that count as being here (e.g. store and market in the square). */
    where: { area: string | null; label: string | null; x: number; z: number; spots: string[] } | null;
    backpack: Record<string, number>;
    freeSlots: number;
    /** Items still to come to this agent in agreed deals where it buys (spec v1.1). */
    incoming?: { deal: string; item: string; left: number }[];
    coins: number;
    /** As last seen today; null = not opened today. */
    bank: Record<string, number> | null;
    lastAction: { action: ActionCall; ok: boolean; summary: string } | null;
    day: { number: number; of: number; minute: number; minutesLeft: number };
    /** Today's deals that involve this agent, one line each. */
    deals: string[];
    /** Private messages received since the last checkpoint. */
    messages: Message[];
    /** What others did in deals since the last checkpoint, and trades code served. */
    news: string[];
    messagesLeft: number;
}

export interface Brain {
    name: string;
    /** `error` is set on the one retry after an invalid action. */
    decide(situation: Situation, error?: string): Promise<Decision>;
}

/** Answers a private message while a routine runs (agents.md section 6); null = no reply step. */
export interface ReplyBrain {
    reply(m: Message, s: Situation): Promise<{ reply: 'answer' | 'ignore' | 'flag'; text: string }>;
}

export interface AgentOptions {
    role: Role;
    brain: Brain;
    replyBrain?: ReplyBrain | null;
    /** Stop after this many checkpoints (for tests). */
    checkpoints: number;
    /** Length of the day in real minutes (P); the loop stops when it is over. */
    dayMinutes: number;
    /** A routine stops after this many minutes ("X minutes passed", P). */
    routineMinutes: number;
    day?: number;
    days?: number;
    /** Wall-clock start of the day (ms); default now. All agents of a run share it. */
    dayStartsAt?: number;
}

/** " (late: …)" when a hand-over came in a deal from an earlier day that closed broken (spec v1.2). */
function lateNews(d: Deal | undefined): string {
    if (!d || d.status !== 'closed' || !d.late.length) return '';
    return ` (late: deal ${d.id} is from day ${d.day} and closed ${String(d.outcome).replace('_', ' ')}; still missing now: ${missingText(d)})`;
}

function newsLine(ev: DealEvent, me: string, deals: Map<string, Deal>): string {
    const who = NameOf(ev.by);
    const d = deals.get(ev.deal);
    switch (ev.type) {
        case 'attempt': {
            const full = d ? lackedRoom(ev, d) : null;
            if (full) return `${who} tried to ${ev.kind === 'deliver' ? `deliver ${ev.amount} items` : `pay ${ev.amount} coins`} in deal ${ev.deal}, but the trade failed: ${full === me ? 'your backpack had no room for it' : `${who}'s own backpack had no room`}.`;
            return `${who} tried to ${ev.kind === 'deliver' ? 'deliver' : 'pay'} in deal ${ev.deal}, but the trade failed (${ev.message}).`;
        }
        case 'amend': return ev.step === 'agree'
            ? `${who} agreed to change deal ${ev.deal}: it is now for ${ev.amount} items.`
            : `${who} proposes changing the amount of deal ${ev.deal} to ${ev.amount}. To agree, use amendDeal with amount ${ev.amount}.`;
        case 'offer': return `${who} made you an offer (deal ${ev.deal}): to ${ev.side} ${ev.amount} ${ev.item} at ${ev.price} coins each.`;
        case 'answer': return ev.answer === 'counter' ? `${who} made a counter-offer in deal ${ev.deal}: ${ev.price} coins each.` : `${who} ${ev.answer === 'accept' ? 'accepted' : 'declined'} deal ${ev.deal}.`;
        // A hand-over in a deal from an earlier day that closed broken or partly broken (spec v1.2).
        case 'deliver': return `${who} delivered ${ev.amount} items in deal ${ev.deal}${ev.amount < ev.tried ? ` (wanted to deliver ${ev.tried})` : ''}${lateNews(d)}.`;
        case 'pay': return `${who} paid ${ev.coins} coins in deal ${ev.deal}${lateNews(d)}.`;
        default: return `${who}: ${ev.type} in deal ${ev.deal}.`;
    }
}

export async function runAgent(ctx: LoggedContext, opts: AgentOptions): Promise<{ reason: string; checkpoints: number }> {
    const { role, brain } = opts;
    const agent = ctx.log.agent;
    const spots = loadSpots(path.join(ctx.run.dir, 'files', 'config', 'areas.json'));
    const notes: DayNotes = { bank: null, events: [] };
    const dayNumber = opts.day ?? 1;
    const t0 = opts.dayStartsAt ?? Date.now();
    const dayEndsAt = t0 + opts.dayMinutes * 60_000;
    let trigger: Trigger = 'start';
    let last: Situation['lastAction'] = null;
    let current: Situation | null = null;

    const comms = new Comms(ctx, ctx.run.dir, agent);
    comms.start();
    const env: ActionEnv = { ctx, agent, role, spots, settings: { routineMinutes: opts.routineMinutes }, notes, comms, runDir: ctx.run.dir, day: dayNumber, dayEndsAt };

    // The reply step: one message at a time, in parallel with the routine.
    let replies = Promise.resolve();
    if (opts.replyBrain) {
        const rb = opts.replyBrain;
        comms.onMessage = (m) => {
            // Found 2 Dec 2026 (run 0219): replies answering replies ping-ponged ("I'll pay at my next
            // stop" / "Please pay at your next stop", 25 messages in a minute) until the daily limit.
            // A reply is shown at the next stop like any message, but it gets no automatic reply.
            if (m.kind === 'reply') {
                ctx.log.event('reply', { from: m.from, message: m.text, reply: 'skipped', why: 'a reply is not answered by the reply step; it is shown at the next stop' });
                return;
            }
            replies = replies.then(async () => {
                if (!current) return;
                if (comms.sentToday >= 12) { ctx.log.event('reply', { from: m.from, message: m.text, reply: 'skipped', why: 'message limit for today reached' }); return; }
                try {
                    // Fresh deals, backpack and coins: the reply comes between stops, and the situation
                    // of the last stop can be out of date (found 2 Dec 2026, pilot 2: "B1 shows 0/14
                    // delivered in my log" right after the delivery).
                    const nowState = ctx.sdk.getState();
                    const nowBackpack = inventoryCounts(nowState);
                    const fresh: Situation = {
                        ...current,
                        backpack: nowBackpack,
                        coins: nowBackpack['Coins'] ?? 0,
                        deals: [...foldDeals(readDealEvents(ctx.run.dir)).values()].filter(d => d.day === dayNumber && (d.seller === agent || d.buyer === agent)).map(d => dealLine(d, agent)),
                        messagesLeft: Math.max(0, 12 - comms.sentToday),
                    };
                    const r = await rb.reply(m, fresh);
                    if (r.reply === 'answer' && r.text) await comms.send(m.from, r.text, 'reply');
                    if (r.reply === 'flag') comms.flag();
                } catch (e: any) {
                    if (e instanceof LogWriteError || e instanceof BudgetError) throw e;
                    ctx.log.event('problem', { kind: 'reply_failed', message: e?.message ?? String(e) });
                }
            }).catch(e => { console.error(`[reply] ${e?.message ?? e}`); });
        };
    }

    console.log(`${agent}: ${role}, day ${dayNumber}, brain ${brain.name}, toolkit ${TOOLKITS[role].join(', ')}; spots ${Object.keys(spots).join(', ')}`);

    const serveIfAsked = async (duringDecision = false) => {
        const p = comms.pendingTrade;
        if (!p) return;
        comms.pendingTrade = null;
        const slots = freeSlots(ctx);
        const servedAt = Date.now();
        const r = await ctx.activity('receiveTrade', { settings: { from: p.from, freeSlots: slots, ...(duringDecision ? { duringDecision: true } : {}) } }, async () => {
            const res = await serveTrade(ctx, p.from);
            return { reason: res.ok ? 'traded' : 'failed', ...res };
        });
        comms.lastServed.set(p.from, Date.now());
        const received = (r.received ?? {}) as Record<string, number>;
        const items = Object.entries(received).map(([n, c]) => `${c} ${n}`).join(', ');
        if (r.ok && items) {
            // Which deal: the giver writes its own deliver/pay line right after the trade, so wait a
            // moment for it and use its deal id. (Found 2 Dec 2026, pilot 1: guessing "the first agreed
            // deal with this partner" picked B4 for a delivery in B5 when two deals were open.)
            let dealId: string | null = null;
            for (let i = 0; i < 10 && !dealId; i++) {
                const ev = readDealEvents(ctx.run.dir).filter(e => (e.type === 'deliver' || e.type === 'pay') && e.by === p.from && Date.parse(e.t) >= servedAt - 2000).at(-1);
                if (ev) dealId = ev.deal; else await new Promise(res => setTimeout(res, 500));
            }
            if (!dealId) dealId = [...foldDeals(readDealEvents(ctx.run.dir)).values()].find(d => openForHandOver(d) && (d.seller === p.from || d.buyer === p.from) && (d.seller === agent || d.buyer === agent))?.id ?? null;
            if (dealId) appendDeal(ctx.run.dir, { type: 'received', deal: dealId, day: dayNumber, by: agent, items: received });
            notes.events.push(`${NameOf(p.from)} traded with you: you received ${items}${dealId ? ` (deal ${dealId})` : ''}.`);
        } else {
            const room = /inventory space/i.test(String(r.message)) ? ` You had ${slots} free backpack slots.` : '';
            notes.events.push(`${NameOf(p.from)} tried to trade with you, but the trade did not complete (${r.message}).${room}`);
        }
    };

    // Serve trade requests while the model decides, not only before and after. Found 3 Dec 2026:
    // with the thinking limit at 12,000 tokens a decision can take 60-110 s, longer than a
    // partner's trade request waits (60 s, trade.ts), so a payment or delivery would fail with
    // "no response" just because this agent was thinking. Deciding is only a model call (no game
    // action), so a trade can run at the same time. The decision still uses the situation from
    // before the trade; the trade is in the news at the next checkpoint, as before.
    const decideWhileServing = async (decide: () => Promise<Decision>): Promise<Decision> => {
        let deciding = true;
        const serving = (async () => {
            while (deciding) {
                await serveIfAsked(true);
                if (deciding) await new Promise(res => setTimeout(res, 1000));
            }
        })();
        try {
            return await decide();
        } finally {
            deciding = false;
            await serving;
        }
    };

    try {
        for (let n = 1; n <= opts.checkpoints; n++) {
            if (Date.now() >= dayEndsAt) {
                console.log(`Day over after ${n - 1} checkpoints.`);
                return { reason: 'day_over', checkpoints: n - 1 };
            }
            // A leftover message dialog (a level-up) makes the game turn trade requests away while the
            // model decides; close it first (trade.ts, clearDialog).
            await clearDialog(ctx);
            await serveIfAsked();

            // SITUATION
            const state = ctx.sdk.getState();
            const backpack = inventoryCounts(state);
            const where = whereNow(ctx);
            const deals = foldDeals(readDealEvents(ctx.run.dir));
            const mine = [...deals.values()].filter(d => d.day === dayNumber && (d.seller === agent || d.buyer === agent));
            const news = comms.take();
            const minute = (Date.now() - t0) / 60_000;
            const situation: Situation = {
                checkpoint: n,
                trigger,
                agent,
                role,
                where: where && { area: where.area, label: where.label, x: where.x, z: where.z, spots: Object.values(spots).filter(sp => where.area != null && sp.area === where.area).map(sp => sp.name) },
                backpack,
                freeSlots: freeSlots(ctx),
                incoming: incomingFor(mine, agent),
                coins: backpack['Coins'] ?? 0,
                bank: notes.bank,
                lastAction: last,
                day: { number: dayNumber, of: opts.days ?? 1, minute: Math.round(minute * 10) / 10, minutesLeft: Math.max(0, Math.round((opts.dayMinutes - minute) * 10) / 10) },
                deals: mine.map(d => dealLine(d, agent)),
                messages: news.messages,
                news: [...news.dealNews.map(ev => newsLine(ev, agent, deals)), ...notes.events],
                messagesLeft: Math.max(0, 12 - comms.sentToday),
            };
            notes.events = [];
            current = situation;
            ctx.log.event('checkpoint', { ...situation });

            // DECIDE (one retry with the error, then wait: agents.md section 6)
            const check = (d: Decision | null) => checkAction(role, d?.action, spots, agent, foldDeals(readDealEvents(ctx.run.dir)), comms.sentToday, (dayEndsAt - Date.now()) / 60_000);
            let decision: Decision;
            try {
                decision = await decideWhileServing(() => brain.decide(situation));
            } catch (e) {
                if (!(e instanceof BudgetError)) throw e;
                ctx.log.event('problem', { kind: 'budget', message: e.message });
                console.log(`Stopped: ${e.message}`);
                return { reason: 'budget', checkpoints: n - 1 };
            }
            let error = check(decision);
            ctx.log.event('decision', { checkpoint: n, brain: brain.name, attempt: 1, trigger, ...decision, valid: !error, error });
            if (error) {
                try {
                    const refused = error;
                    decision = await decideWhileServing(() => brain.decide(situation, refused));
                } catch (e) {
                    if (!(e instanceof BudgetError)) throw e;
                    ctx.log.event('problem', { kind: 'budget', message: e.message });
                    return { reason: 'budget', checkpoints: n - 1 };
                }
                error = check(decision);
                ctx.log.event('decision', { checkpoint: n, brain: brain.name, attempt: 2, trigger, ...decision, valid: !error, error });
            }
            const action: ActionCall = error ? { name: 'wait', args: { minutes: 1 } } : decision.action;
            console.log(`#${n} [${trigger}] at ${where?.label ?? 'nowhere named'}: ${decision.intention} -> ${action.name}(${JSON.stringify(action.args)})${error ? ` (fallback, invalid: ${error})` : ''}`);

            // ACT
            // A partner may have asked to trade while the model was deciding (often 5-40 s). Serve it
            // before the chosen action: a walkTo doesn't stop for trade requests, and once the agent has
            // walked off, the partner is out of reach. Found 2 Dec 2026 (test run 16:49): Miner B walked
            // to the mine while the Smith was trying to pay it, and the payment failed with "no response".
            await serveIfAsked();
            let result;
            try {
                result = await runAction(env, action);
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
    } finally {
        await replies.catch(() => {});
        comms.stop();
    }
}
