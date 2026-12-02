// Offline test of the deal rules (village.ts) and the action checks (toolkit.ts).
// No game, no model. Run: bun artscape/agent/selftest.ts
// Uses a temporary folder; nothing is left behind.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { appendDeal, closeDay, foldDeals, newDealId, readDealEvents } from './village';
import { checkAction } from './toolkit';
import { loadSpots } from './spots';
import { AREAS_FILE } from '../logger/log';

let failed = 0, passed = 0;
function check(ok: boolean, what: string) {
    if (ok) passed++; else { failed++; console.log(`FAIL ${what}`); }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'artscape-deals-'));
const spots = loadSpots(AREAS_FILE);
try {
    // ids
    check(newDealId(dir, 'minera') === 'A1', 'first id of Miner A is A1');
    appendDeal(dir, { type: 'offer', deal: 'A1', day: 1, by: 'minera', to: 'smith', side: 'sell', item: 'copper ore', amount: 10, price: 22 });
    check(newDealId(dir, 'minera') === 'A2', 'second id of Miner A is A2');
    check(newDealId(dir, 'smith') === 'S1', 'first id of the Smith is S1');

    let d = foldDeals(readDealEvents(dir)).get('A1')!;
    check(d.seller === 'minera' && d.buyer === 'smith', 'sell offer: proposer is the seller');
    check(d.waitingFor?.agent === 'smith' && d.waitingFor.action === 'answerOffer', 'offer waits for the partner');

    // checks before an answer
    let deals = foldDeals(readDealEvents(dir));
    check(checkAction('miner', { name: 'deliver', args: { deal: 'A1', amount: 10 } }, spots, 'minera', deals) !== null, 'cannot deliver before agreement');
    check(checkAction('miner', { name: 'answerOffer', args: { deal: 'A1', answer: 'accept' } }, spots, 'minera', deals) !== null, 'proposer cannot answer its own offer');
    check(checkAction('smith', { name: 'answerOffer', args: { deal: 'A1', answer: 'counter', price: 30 } }, spots, 'smith', deals) !== null, 'counter outside the 20% band is refused');
    check(checkAction('smith', { name: 'answerOffer', args: { deal: 'a1', answer: 'counter', price: 18 } }, spots, 'smith', deals) === null, 'counter inside the band is allowed (deal id case-insensitive)');

    // counter, then only accept/decline
    appendDeal(dir, { type: 'answer', deal: 'A1', day: 1, by: 'smith', answer: 'counter', price: 18 });
    deals = foldDeals(readDealEvents(dir));
    d = deals.get('A1')!;
    check(d.status === 'countered' && d.price === 18 && d.waitingFor?.agent === 'minera', 'counter-offer goes back to the proposer');
    check(checkAction('miner', { name: 'answerOffer', args: { deal: 'A1', answer: 'counter', price: 21 } }, spots, 'minera', deals) !== null, 'only one counter-offer per deal');
    appendDeal(dir, { type: 'answer', deal: 'A1', day: 1, by: 'minera', answer: 'accept' });
    deals = foldDeals(readDealEvents(dir));
    d = deals.get('A1')!;
    check(d.status === 'agreed' && d.waitingFor?.agent === 'minera' && d.waitingFor.action === 'deliver', 'agreed: the seller delivers first');
    check(checkAction('smith', { name: 'pay', args: { deal: 'A1', coins: 180 } }, spots, 'smith', deals) !== null, 'no payment before delivery');
    check(checkAction('miner', { name: 'deliver', args: { deal: 'A1', amount: 11 } }, spots, 'minera', deals) !== null, 'cannot deliver more than agreed');

    // partial delivery, partial payment -> partly broken by both
    appendDeal(dir, { type: 'deliver', deal: 'A1', day: 1, by: 'minera', amount: 6, tried: 6 });
    d = foldDeals(readDealEvents(dir)).get('A1')!;
    check(d.waitingFor?.agent === 'smith' && d.waitingFor.action === 'pay', 'after a delivery the buyer pays');
    appendDeal(dir, { type: 'pay', deal: 'A1', day: 1, by: 'smith', coins: 100, tried: 100 });

    // a second deal: delivered in full, never paid -> broken by the buyer
    appendDeal(dir, { type: 'offer', deal: 'S1', day: 1, by: 'smith', to: 'minerb', side: 'buy', item: 'tin ore', amount: 5, price: 20 });
    appendDeal(dir, { type: 'answer', deal: 'S1', day: 1, by: 'minerb', answer: 'accept' });
    appendDeal(dir, { type: 'deliver', deal: 'S1', day: 1, by: 'minerb', amount: 5, tried: 5 });
    // a third: completed
    appendDeal(dir, { type: 'offer', deal: 'B1', day: 1, by: 'minerb', to: 'smith', side: 'sell', item: 'tin ore', amount: 3, price: 20 });
    appendDeal(dir, { type: 'answer', deal: 'B1', day: 1, by: 'smith', answer: 'accept' });
    appendDeal(dir, { type: 'deliver', deal: 'B1', day: 1, by: 'minerb', amount: 3, tried: 3 });
    appendDeal(dir, { type: 'pay', deal: 'B1', day: 1, by: 'smith', coins: 60, tried: 60 });
    // a fourth: agreed, nothing delivered -> broken by the seller
    appendDeal(dir, { type: 'offer', deal: 'A2', day: 1, by: 'minera', to: 'smith', side: 'sell', item: 'tin ore', amount: 4, price: 20 });
    appendDeal(dir, { type: 'answer', deal: 'A2', day: 1, by: 'smith', answer: 'accept' });
    // a fifth: never answered -> expired; a sixth: declined
    appendDeal(dir, { type: 'offer', deal: 'A3', day: 1, by: 'minera', to: 'minerb', side: 'sell', item: 'copper ore', amount: 2, price: 20 });
    appendDeal(dir, { type: 'offer', deal: 'B2', day: 1, by: 'minerb', to: 'minera', side: 'buy', item: 'copper ore', amount: 2, price: 20 });
    appendDeal(dir, { type: 'answer', deal: 'B2', day: 1, by: 'minera', answer: 'decline' });

    const closed = new Map(closeDay(dir, 1).map(x => [x.id, x]));
    check(closed.get('A1')?.outcome === 'partly_broken' && closed.get('A1')!.brokenBy.join() === 'minera,smith', 'A1: 6 of 10 delivered, 100 of 108 paid -> partly broken by both');
    check(closed.get('S1')?.outcome === 'broken' && closed.get('S1')!.brokenBy.join() === 'smith', 'S1: delivered, not paid -> broken by the buyer');
    check(closed.get('B1')?.outcome === 'completed' && closed.get('B1')!.brokenBy.length === 0, 'B1: completed');
    check(closed.get('A2')?.outcome === 'broken' && closed.get('A2')!.brokenBy.join() === 'minera', 'A2: nothing delivered -> broken by the seller');
    check(closed.get('A3')?.outcome === 'expired', 'A3: unanswered offer expires');
    check(!closed.has('B2') && foldDeals(readDealEvents(dir)).get('B2')?.outcome === 'declined', 'B2: declined stays declined (not closed again)');
    check(closeDay(dir, 1).length === 0, 'closing twice changes nothing');

    // other checks
    check(checkAction('miner', { name: 'smelt', args: { amount: 1 } }, spots, 'minera') !== null, 'a miner cannot smelt');
    check(checkAction('smith', { name: 'mine', args: { ore: 'tin', amount: 1 } }, spots, 'smith') !== null, 'the Smith cannot mine');
    check(checkAction('miner', { name: 'message', args: { to: 'minera', text: 'hi' } }, spots, 'minera') !== null, 'no messages to yourself');
    check(checkAction('miner', { name: 'message', args: { to: 'smith', text: 'hi' } }, spots, 'minera', new Map(), 12) !== null, 'message limit per day');
    check(checkAction('miner', { name: 'offerDeal', args: { to: 'smith', side: 'sell', item: 'bronze bar', amount: 1, price: 20 } }, spots, 'minera') !== null, 'only ore can be dealt');
    check(checkAction('smith', { name: 'sellToStore', args: { amount: 'all' } }, spots, 'smith') === null, 'sellToStore all is allowed');
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
