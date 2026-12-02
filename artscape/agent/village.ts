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
    | { type: 'close'; deal: string; day: number; by: 'code'; outcome: DealOutcome; brokenBy: string[]; why: string };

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
    amount: number;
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
                item: ev.item, amount: ev.amount, price: ev.price, firstPrice: ev.price, counterPrice: null,
                status: 'offered', delivered: 0, paid: 0, outcome: null, brokenBy: [], waitingFor: null, events: [ev],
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
            case 'deliver': d.delivered += ev.amount; break;
            case 'pay': d.paid += ev.coins; break;
            case 'close': d.status = 'closed'; d.outcome = ev.outcome; d.brokenBy = ev.brokenBy; break;
        }
    }
    for (const d of deals.values()) d.waitingFor = nextStep(d);
    return deals;
}

export function total(d: Deal): number {
    return d.amount * d.price;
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
 * Who broke it (brokenBy) is measured against the agreed amount and price.
 */
export function closeDay(runDir: string, day: number): Deal[] {
    const deals = foldDeals(readDealEvents(runDir));
    const closed: Deal[] = [];
    for (const d of deals.values()) {
        if (d.status === 'closed') continue;
        let outcome: DealOutcome;
        const brokenBy: string[] = [];
        let why: string;
        if (d.status === 'offered' || d.status === 'countered') {
            outcome = 'expired';
            why = 'nobody accepted the offer before the day ended';
        } else {
            const owed = d.delivered * d.price;
            if (d.delivered < d.amount) brokenBy.push(d.seller);
            if (d.paid < owed) brokenBy.push(d.buyer);
            if (!brokenBy.length) { outcome = 'completed'; why = `${d.delivered} ${d.item} delivered and ${d.paid} coins paid`; }
            else if (d.delivered === 0 || (d.delivered > 0 && d.paid === 0)) {
                outcome = 'broken';
                why = d.delivered === 0 ? `${d.seller} delivered nothing` : `${d.buyer} paid nothing for ${d.delivered} ${d.item}`;
            } else {
                outcome = 'partly_broken';
                why = `delivered ${d.delivered} of ${d.amount} ${d.item}; paid ${d.paid} of ${owed} coins owed for what was delivered (${total(d)} agreed in all)`;
            }
        }
        appendDeal(runDir, { type: 'close', deal: d.id, day, by: 'code', outcome, brokenBy, why });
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
    const terms = `${d.amount} ${d.item} at ${d.price} coins each (${total(d)} coins in all)`;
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
            const owed = d.delivered * d.price;
            state = `agreed. Delivered so far: ${d.delivered} of ${d.amount}. Paid so far: ${d.paid} coins (${owed} coins owed for what was delivered).`;
            if (d.waitingFor) state += d.waitingFor.agent === me ? ` Next step is yours: ${d.waitingFor.action}.` : ` Next step: ${nameOf(d.waitingFor.agent)} must ${d.waitingFor.action === 'deliver' ? 'deliver' : 'pay'}.`;
            break;
        }
        case 'declined':
        case 'closed':
            state = `closed: ${d.outcome}${d.brokenBy.length ? ` (broken by ${d.brokenBy.map(nameOf).join(' and ')})` : ''}. Delivered ${d.delivered}, paid ${d.paid}.`;
            break;
    }
    return `Deal ${d.id} (day ${d.day}): ${role}: ${terms}. Status: ${state}`;
}
