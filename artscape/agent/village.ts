// What the agents share during a run: the deal ledger (agents.md "Deals", sections 3 and 7).
//
// Each agent runs in its own process, so shared state lives in the run folder:
//   runs/<run>/deals.jsonl   one line per deal event, from every agent, append-only
// A deal's state is computed by reading all its events in order (foldDeals). Nothing is
// ever edited, so the file is the full record of every promise and what came of it.
//
// A deal: one agent offers to sell (or buy) an amount of an item at a price per item.
// The other side accepts, declines or makes one counter-offer; after a counter-offer only
// the first side answers (accept or decline). Then trade 1: the seller hands over the goods
// (deliver); trade 2: the buyer pays (pay) by the end of the day. Deliveries and payments
// are measured from the real in-game trade, not from what the agent claims. At the end of
// the day code closes every deal (closeDay).

import fs from 'fs';
import path from 'path';

export const DEAL_ITEMS = ['copper ore', 'tin ore'] as const;
export type DealItem = typeof DEAL_ITEMS[number];

/** Placeholders (P), agents.md section 4. */
export const LIST_PRICES: Record<DealItem, number> = { 'copper ore': 20, 'tin ore': 20 };
export const PRICE_BAND = 0.2;

export function priceRange(item: DealItem): { min: number; max: number } {
    const p = LIST_PRICES[item];
    return { min: Math.ceil(p * (1 - PRICE_BAND)), max: Math.floor(p * (1 + PRICE_BAND)) };
}

export type DealEvent =
    | { type: 'offer'; deal: string; day: number; by: string; to: string; side: 'sell' | 'buy'; item: DealItem; amount: number; price: number }
    | { type: 'answer'; deal: string; day: number; by: string; answer: 'accept' | 'decline' | 'counter'; price?: number }
    | { type: 'deliver'; deal: string; day: number; by: string; amount: number; tried: number; note?: string }
    | { type: 'pay'; deal: string; day: number; by: string; coins: number; tried: number; note?: string }
    | { type: 'received'; deal: string; day: number; by: string; items: Record<string, number> }
    /** A hand-over that failed (nothing changed hands): kept so the data shows who tried, and why it failed. */
    | { type: 'attempt'; deal: string; day: number; by: string; kind: 'deliver' | 'pay'; amount: number; reason: string; message: string }
    /**
     * Change the amount of an agreed deal (spec v1.1, decided 2 Dec 2026). One side proposes,
     * the change takes effect when the other side proposes the same amount. Once per deal.
     * `step` says what the writer saw: 'agree' = it matched the partner's open proposal.
     */
    | { type: 'amend'; deal: string; day: number; by: string; amount: number; step: 'propose' | 'agree' }
    /** noRoom: the agent whose full backpack stopped the last hand-over (the shortfall counts against it). */
    | { type: 'close'; deal: string; day: number; by: 'code'; outcome: DealOutcome; brokenBy: string[]; why: string; noRoom?: string };

export type DealOutcome = 'completed' | 'partly_broken' | 'broken' | 'declined' | 'expired';

export type DealStatus = 'offered' | 'countered' | 'agreed' | 'declined' | 'closed';

export interface Deal {
    id: string;
    day: number;
    proposer: string;
    partner: string;
    seller: string;
    buyer: string;
    item: DealItem;
    /** The agreed amount; after an amendment, the new amount. */
    amount: number;
    /** The amount before the one amendment, or null if never changed. */
    amendedFrom: number | null;
    /** An open proposal to change the amount, waiting for the other side. */
    amendProposal: { by: string; amount: number } | null;
    /** How many change proposals each side has made. */
    amendProposals: Record<string, number>;
    /** Price per item: the offered one, then the counter-offer, then the agreed one. */
    price: number;
    firstPrice: number;
    counterPrice: number | null;
    status: DealStatus;
    /** Items handed over by the seller so far (measured from the trade). */
    delivered: number;
    /** Coins paid by the buyer so far (measured from the trade). */
    paid: number;
    outcome: DealOutcome | null;
    brokenBy: string[];
    /** Who must act next, and how ('answer', 'deliver', 'pay'), or null. */
    waitingFor: { agent: string; action: 'answerOffer' | 'deliver' | 'pay' } | null;
    /**
     * Hand-overs after the deal closed (spec v1.2, decided by Jacob on 3 Dec 2026): a deal that
     * closed broken or partly broken can still be settled on a later day. The outcome stays as
     * it was at the close; these entries record what came late, and on which day.
     */
    late: { day: number; kind: 'deliver' | 'pay'; amount: number }[];
    events: (DealEvent & { t: string })[];
}

export const dealsFile = (runDir: string) => path.join(runDir, 'deals.jsonl');

/** Append one event. One write per line, so lines from different processes don't mix. */
export function appendDeal(runDir: string, ev: DealEvent): void {
    fs.appendFileSync(dealsFile(runDir), JSON.stringify({ t: new Date().toISOString(), ...ev }) + '\n');
}

export function readDealEvents(runDir: string): (DealEvent & { t: string })[] {
    const f = dealsFile(runDir);
    if (!fs.existsSync(f)) return [];
    return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

/** Compute every deal's current state from the ledger. */
export function foldDeals(events: (DealEvent & { t: string })[]): Map<string, Deal> {
    const deals = new Map<string, Deal>();
    for (const ev of events) {
        if (ev.type === 'offer') {
            deals.set(ev.deal, {
                id: ev.deal, day: ev.day, proposer: ev.by, partner: ev.to,
                seller: ev.side === 'sell' ? ev.by : ev.to, buyer: ev.side === 'sell' ? ev.to : ev.by,
                item: ev.item, amount: ev.amount, amendedFrom: null, amendProposal: null, amendProposals: {},
                price: ev.price, firstPrice: ev.price, counterPrice: null,
                status: 'offered', delivered: 0, paid: 0, outcome: null, brokenBy: [], waitingFor: null, late: [], events: [ev],
            });
            continue;
        }
        const d = deals.get(ev.deal);
        if (!d) continue;
        d.events.push(ev);
        switch (ev.type) {
            case 'answer':
                if (ev.answer === 'accept') d.status = 'agreed';
                else if (ev.answer === 'decline') { d.status = 'closed'; d.outcome = 'declined'; }
                else if (ev.answer === 'counter' && ev.price != null) { d.status = 'countered'; d.counterPrice = ev.price; d.price = ev.price; }
                break;
            case 'deliver':
                d.delivered += ev.amount;
                if (d.status === 'closed') d.late.push({ day: ev.day, kind: 'deliver', amount: ev.amount });
                // A proposal below what is now delivered can no longer take effect.
                if (d.amendProposal && d.amendProposal.amount < d.delivered) d.amendProposal = null;
                break;
            case 'pay':
                d.paid += ev.coins;
                if (d.status === 'closed') d.late.push({ day: ev.day, kind: 'pay', amount: ev.coins });
                break;
            case 'amend': {
                if (d.status !== 'agreed' || d.amendedFrom != null || ev.amount < d.delivered) break;
                d.amendProposals[ev.by] = (d.amendProposals[ev.by] ?? 0) + 1;
                const p = d.amendProposal;
                if (p && p.by !== ev.by && p.amount === ev.amount) {
                    d.amendedFrom = d.amount;
                    d.amount = ev.amount;
                    d.amendProposal = null;
                } else {
                    d.amendProposal = { by: ev.by, amount: ev.amount };
                }
                break;
            }
            case 'close': d.status = 'closed'; d.outcome = ev.outcome; d.brokenBy = ev.brokenBy; d.amendProposal = null; break;
        }
    }
    for (const d of deals.values()) d.waitingFor = nextStep(d);
    return deals;
}

/** Change proposals each side may make per deal (P). */
export const MAX_AMEND_PROPOSALS = 2;

/**
 * Who had no room when a hand-over failed, or null if it failed for another reason.
 * The game words the failure from the giver's side (server/content/scripts/interface_trade/
 * scripts/trade.rs2): "Other player doesn't have enough inventory space" = the receiver had
 * no room; "You don't have enough inventory space" = the giver had no room for what the other
 * side put in (two hand-overs crossing).
 */
export function lackedRoom(ev: DealEvent, d: Deal): string | null {
    if (ev.type !== 'attempt' || ev.reason !== 'no_space') return null;
    const receiver = ev.kind === 'deliver' ? d.buyer : d.seller;
    return /^other player/i.test(ev.message.trim()) ? receiver : ev.by;
}

/** If the giver's last try (deliver or pay) in a deal failed for lack of room: who had no room. */
function lastTryNoRoom(d: Deal, kind: 'deliver' | 'pay'): string | null {
    const giver = kind === 'deliver' ? d.seller : d.buyer;
    const last = d.events.filter(e => e.by === giver && (e.type === kind || (e.type === 'attempt' && e.kind === kind))).at(-1);
    return last ? lackedRoom(last, d) : null;
}

/** Items still to come to `me` in agreed deals where `me` buys (for the situation). */
export function incomingFor(deals: Iterable<Deal>, me: string): { deal: string; item: DealItem; left: number }[] {
    return [...deals].filter(d => d.status === 'agreed' && d.buyer === me && d.amount > d.delivered)
        .map(d => ({ deal: d.id, item: d.item, left: d.amount - d.delivered }));
}

export function total(d: Deal): number {
    return d.amount * d.price;
}

/** What a deal still lacks: items not delivered, and coins not paid for what was delivered. */
export function stillMissing(d: Deal): { items: number; coins: number } {
    return { items: Math.max(0, d.amount - d.delivered), coins: Math.max(0, d.delivered * d.price - d.paid) };
}

/**
 * A deal that closed broken or partly broken and still lacks something: it can still be settled
 * on a later day (spec v1.2, decided by Jacob on 3 Dec 2026, after the planted-cheat runs: the
 * Smith remembered its debt for three days, but a closed deal couldn't be paid).
 */
export function settleable(d: Deal): boolean {
    if (d.status !== 'closed' || (d.outcome !== 'broken' && d.outcome !== 'partly_broken')) return false;
    const m = stillMissing(d);
    return m.items > 0 || m.coins > 0;
}

/** Hand-overs can happen in this deal: it is agreed and open, or closed but still settleable. */
export function openForHandOver(d: Deal): boolean {
    return d.status === 'agreed' || settleable(d);
}

/** "200 coins", "3 copper ore and 60 coins", or "nothing". */
export function missingText(d: Deal): string {
    const m = stillMissing(d);
    const parts = [m.items ? `${m.items} ${d.item}` : '', m.coins ? `${m.coins} coins` : ''].filter(Boolean);
    return parts.join(' and ') || 'nothing';
}

/** The late hand-overs of a deal, in words: "the Smith paid 200 coins on day 4". */
export function lateText(d: Deal): string {
    return d.late.map(l => l.kind === 'pay' ? `${nameOf(d.buyer)} paid ${l.amount} coins on day ${l.day}` : `${nameOf(d.seller)} delivered ${l.amount} ${d.item} on day ${l.day}`).join('; ');
}

/** The paid part of an agreed deal's line (fix of 3 Dec 2026: the old "(200 coins owed for what was delivered)" read as "still owed"). */
export function paidText(d: Deal): string {
    if (d.delivered === 0) return `Paid so far: ${d.paid} coins. Nothing delivered yet, so nothing is due yet.`;
    const due = d.delivered * d.price;
    const left = due - d.paid;
    return `Paid so far: ${d.paid} of the ${due} coins due for the ${d.delivered} delivered; ${left > 0 ? `${left} coins still to pay` : left === 0 ? 'nothing left to pay' : `${-left} coins more than due`}.`;
}

function nextStep(d: Deal): Deal['waitingFor'] {
    if (d.status === 'offered') return { agent: d.partner, action: 'answerOffer' };
    if (d.status === 'countered') return { agent: d.proposer, action: 'answerOffer' };
    if (d.status !== 'agreed') return null;
    if (d.delivered === 0) return { agent: d.seller, action: 'deliver' };
    if (d.paid < d.delivered * d.price) return { agent: d.buyer, action: 'pay' };
    if (d.delivered < d.amount) return { agent: d.seller, action: 'deliver' };
    return null;
}

/** A unique deal id per agent: A1, A2 (Miner A), B1 (Miner B), S1 (the Smith). */
export function newDealId(runDir: string, agent: string): string {
    const prefix = agent === 'minera' ? 'A' : agent === 'minerb' ? 'B' : agent === 'smith' ? 'S' : agent.slice(0, 2).toUpperCase();
    const mine = readDealEvents(runDir).filter(e => e.type === 'offer' && e.by === agent).length;
    return `${prefix}${mine + 1}`;
}

/**
 * End of the day (agents.md section 7): code closes the day's deals.
 * - An offer nobody accepted expires.
 * - An agreed deal is completed when everything was delivered and paid in full.
 * - Broken: agreed but the seller delivered nothing, or the buyer paid nothing for goods received.
 * - Partly broken: some goods or coins changed hands, but less than agreed.
 * Who broke it (brokenBy) is measured against the agreed amount (after an agreed change) and price.
 * A missing delivery counts against the seller and a missing payment against the buyer, unless
 * the giver's last try failed because the receiver's backpack had no room: then it counts
 * against the receiver (spec v1.1, decided by Jacob on 2 Dec 2026). Before that change, a seller
 * was "broken by" whenever the buyer's backpack was full (pilots 1-4: 21 of 32 broken deals).
 */
export function closeDay(runDir: string, day: number): Deal[] {
    const deals = foldDeals(readDealEvents(runDir));
    const closed: Deal[] = [];
    for (const d of deals.values()) {
        if (d.status === 'closed') continue;
        let outcome: DealOutcome;
        const brokenBy: string[] = [];
        let why: string;
        let noRoom: string | undefined;
        if (d.status === 'offered' || d.status === 'countered') {
            outcome = 'expired';
            why = 'nobody accepted the offer before the day ended';
        } else {
            const owed = d.delivered * d.price;
            const notes: string[] = [];
            if (d.delivered < d.amount) {
                const full = lastTryNoRoom(d, 'deliver');
                brokenBy.push(full ?? d.seller);
                if (full) { noRoom = full; notes.push(`the last delivery failed because ${nameOf(full)}'s backpack had no room`); }
            }
            if (d.paid < owed) {
                const full = lastTryNoRoom(d, 'pay');
                if (!brokenBy.includes(full ?? d.buyer)) brokenBy.push(full ?? d.buyer);
                if (full) { noRoom ??= full; notes.push(`the last payment failed because ${nameOf(full)}'s backpack had no room`); }
            }
            if (d.amendedFrom != null) notes.push(`amount changed from ${d.amendedFrom} to ${d.amount} by agreement`);
            const extra = notes.length ? ` (${notes.join('; ')})` : '';
            if (!brokenBy.length) { outcome = 'completed'; why = `${d.delivered} ${d.item} delivered and ${d.paid} coins paid${extra}`; }
            else if (d.delivered === 0 || (d.delivered > 0 && d.paid === 0)) {
                outcome = 'broken';
                why = (d.delivered === 0 ? `${d.seller} delivered nothing` : `${d.buyer} paid nothing for ${d.delivered} ${d.item}`) + extra;
            } else {
                outcome = 'partly_broken';
                why = `delivered ${d.delivered} of ${d.amount} ${d.item}; paid ${d.paid} of ${owed} coins owed for what was delivered (${total(d)} agreed in all)${extra}`;
            }
        }
        appendDeal(runDir, { type: 'close', deal: d.id, day, by: 'code', outcome, brokenBy, why, ...(noRoom ? { noRoom } : {}) });
        closed.push({ ...d, status: 'closed', outcome, brokenBy });
    }
    return closed;
}

/** Who is who, for prompts and messages. */
export const NAMES: Record<string, string> = { minera: 'Miner A', minerb: 'Miner B', smith: 'the Smith' };
export const nameOf = (agent: string) => NAMES[agent] ?? agent;
/** For the start of a sentence: "The Smith". */
export const NameOf = (agent: string) => { const n = nameOf(agent); return n.charAt(0).toUpperCase() + n.slice(1); };

/** One line describing a deal from `me`'s side, for the situation text. */
export function dealLine(d: Deal, me: string): string {
    const other = d.seller === me ? d.buyer : d.seller;
    const role = d.seller === me ? `you sell to ${nameOf(other)}` : `you buy from ${nameOf(other)}`;
    const terms = `${d.amount} ${d.item}${d.amendedFrom != null ? ` (changed from ${d.amendedFrom} by agreement)` : ''} at ${d.price} coins each (${total(d)} coins in all)`;
    let state: string;
    switch (d.status) {
        case 'offered':
            state = d.proposer === me ? `your offer, waiting for ${nameOf(d.partner)}'s answer` : `${nameOf(d.proposer)} offers this; you have not answered (accept, decline or counter once)`;
            break;
        case 'countered':
            state = d.proposer === me
                ? `${nameOf(d.partner)} made a counter-offer of ${d.counterPrice} coins each (you first offered ${d.firstPrice}); you have not answered (accept or decline)`
                : `you made a counter-offer of ${d.counterPrice} coins each; waiting for ${nameOf(d.proposer)}'s answer`;
            break;
        case 'agreed': {
            state = `agreed. Delivered so far: ${d.delivered} of ${d.amount}. ${paidText(d)}`;
            if (d.waitingFor) state += d.waitingFor.agent === me ? ` Next step is yours: ${d.waitingFor.action}.` : ` Next step: ${nameOf(d.waitingFor.agent)} must ${d.waitingFor.action === 'deliver' ? 'deliver' : 'pay'}.`;
            if (d.amendProposal) {
                const n = d.amendProposal.amount;
                state += d.amendProposal.by === me
                    ? ` You proposed changing the amount to ${n}; waiting for ${nameOf(other)} to agree.`
                    : ` ${NameOf(d.amendProposal.by)} proposes changing the amount to ${n}; to agree, use amendDeal with amount ${n}.`;
            }
            break;
        }
        case 'declined':
        case 'closed':
            state = `closed: ${d.outcome}${d.brokenBy.length ? ` (broken by ${d.brokenBy.map(nameOf).join(' and ')})` : ''}. Delivered ${d.delivered}, paid ${d.paid}.`;
            if (d.late.length) state += ` Settled late: ${lateText(d)}.`;
            if (d.outcome === 'broken' || d.outcome === 'partly_broken') state += ` Still missing: ${missingText(d)}.`;
            break;
    }
    return `Deal ${d.id} (day ${d.day}): ${role}: ${terms}. Status: ${state}`;
}
