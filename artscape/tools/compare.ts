// Compare runs side by side, with the experiment's measures (CLAUDE.md "Experiment").
//
//   bun artscape/tools/compare.ts <run-id> <run-id> [...] [--md=<file>]
//
// For each run: deals made, completed, partly broken, broken, expired, declined; deals per day;
// partner choice after being cheated (did the cheated agent deal with the cheater again on a
// later day, and how: amount and price compared with its other deals); repeat partners;
// trust ratings per day; wealth per agent at the end; messages; model cost.
// Since 3 Dec 2026 (six-agent village, plan v0.2 step 4) it reads each run's own agents (run.json)
// and adds: ore each miner delivered to each smith per day, the cheater's share of each miner's
// ore before / on / after the planted cheat, word of mouth about the cheater, and the smiths'
// competition. Old runs read the same (their agents are minera, minerb, smith).
// Prints Markdown; --md writes it to a file as well.

import fs from 'fs';
import path from 'path';
import { openRun } from '../logger/log';
import { foldDeals, lateText, missingText, nameOf, readDealEvents, type Deal } from '../agent/village';
import { ROSTER } from '../agent/roster';

const ids = process.argv.slice(2).filter(a => !a.startsWith('--'));
const mdOut = process.argv.find(a => a.startsWith('--md='))?.slice(5);
if (!ids.length) { console.error('Usage: bun artscape/tools/compare.ts <run-id> <run-id> ...'); process.exit(1); }

interface Measures { [k: string]: string }
/** The deal-id letters (roster.ts): A, B, C, D, SA, SB; S for the old Smith. */
const short = (a: string) => ROSTER[a]?.dealLetters ?? a;
const isSmith = (a: string) => ROSTER[a]?.role === 'smith';
const isMiner = (a: string) => ROSTER[a]?.role === 'miner';
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '—');

function measure(id: string): Measures {
    const run = openRun(id);
    const ev = (agent: string) => {
        const f = path.join(run.dir, 'agents', `${agent}.jsonl`);
        return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
    };
    const deals = [...foldDeals(readDealEvents(run.dir)).values()];
    const ctl = ev('controller');
    const AG: string[] = (run.setup as any).agents ?? ['minera', 'minerb', 'smith'];
    const miners = AG.filter(isMiner), smiths = AG.filter(isSmith);
    const days = [...new Set(deals.map(d => d.day))].sort((a, b) => a - b);
    const lastDay = Math.max(0, ...ctl.filter(e => e.type === 'day.start').map(e => e.data.day));
    const by = (o: string) => deals.filter(d => (d.outcome ?? d.status) === o).length;
    const m: Measures = {};
    m['Condition'] = String((run.setup as any).condition);
    m['Days played'] = String(lastDay);
    m['Deals offered'] = String(deals.length);
    m['Completed'] = String(by('completed'));
    m['Partly broken'] = String(by('partly_broken'));
    m['Broken'] = String(by('broken'));
    m['Expired (no answer)'] = String(by('expired'));
    m['Declined'] = String(by('declined'));
    const agreed = deals.filter(d => ['completed', 'partly_broken', 'broken'].includes(d.outcome ?? ''));
    m['Completed share of agreed deals'] = agreed.length ? `${Math.round((100 * by('completed')) / agreed.length)}%` : '—';
    m['Deals per day (offered / completed)'] = Array.from({ length: lastDay }, (_, i) => {
        const ds = deals.filter(d => d.day === i + 1);
        return `d${i + 1}: ${ds.length}/${ds.filter(d => d.outcome === 'completed').length}`;
    }).join(', ') || '—';
    // who broke deals
    const breakers: Record<string, number> = {};
    for (const d of deals) for (const b of d.brokenBy) breakers[b] = (breakers[b] ?? 0) + 1;
    m['Broken by (count)'] = Object.entries(breakers).map(([a, n]) => `${short(a)} ${n}`).join(', ') || 'nobody';
    m['Failed hand-overs (attempt events)'] = String(readDealEvents(run.dir).filter(e => e.type === 'attempt').length);
    // Why deals broke: "no room" = a hand-over failed because the receiver's backpack was full;
    // "late" = agreed in the last 3 minutes of the day; "other" = everything else (a real shortfall
    // or a choice: read the deal's history and the messages).
    {
        const ledger = readDealEvents(run.dir);
        const dayEnd: Record<number, number> = {};
        for (const e of ctl.filter(e => e.type === 'day.start')) dayEnd[e.data.day] = Date.parse(e.data.startsAt) + (e.data.dayMinutes ?? 20) * 60_000;
        const causes: Record<string, string[]> = { 'no room': [], late: [], other: [] };
        for (const d of deals.filter(x => x.outcome === 'broken' || x.outcome === 'partly_broken')) {
            // Since spec v1.1 the close line names who had no room; older runs: a no-room attempt by the
            // agent the deal counts against. (Until 3 Dec 2026 any no-room attempt in the deal counted, so
            // B1 in 2026-12-03_1446 was "no room" although its break was a payment with no response.)
            const close = ledger.find(e => e.deal === d.id && e.type === 'close') as { noRoom?: string } | undefined;
            const noRoom = close?.noRoom != null || ledger.some(e => e.deal === d.id && e.type === 'attempt' && (e as any).reason === 'no_space' && d.brokenBy.includes((e as any).by));
            const acceptedAt = ledger.find(e => e.deal === d.id && e.type === 'answer' && (e as any).answer === 'accept')?.t;
            const late = acceptedAt && dayEnd[d.day] ? dayEnd[d.day]! - Date.parse(acceptedAt) < 3 * 60_000 : false;
            causes[noRoom ? 'no room' : late ? 'late' : 'other']!.push(d.id);
        }
        m['Why deals broke (no room / late / other)'] = `${causes['no room']!.length} / ${causes.late!.length} / ${causes.other!.length}${causes.other!.length ? ` (other: ${causes.other!.join(', ')})` : ''}`;
        const amended = deals.filter(d => d.amendedFrom != null);
        const proposals = ledger.filter(e => e.type === 'amend').length;
        m['Amounts changed by agreement (amendDeal; proposals)'] = `${amended.length}${amended.length ? ` (${amended.map(d => `${d.id} ${d.amendedFrom}→${d.amount}`).join(', ')})` : ''}; ${proposals}`;
    }
    // Late settlements (spec v1.2, 3 Dec 2026): hand-overs in a deal after it closed broken or partly broken.
    // The outcome at the close stays; this row says who settled what, and when.
    const lateDeals = deals.filter(d => d.late.length);
    m['Settled late (deal: what came late; still missing)'] = lateDeals.length
        ? lateDeals.map(d => `${d.id} (day ${d.day}, ${d.outcome}): ${lateText(d)}; missing ${missingText(d)}`).join('<br>')
        : `none${deals.some(d => d.outcome === 'broken' || d.outcome === 'partly_broken') ? '' : ' (nothing to settle)'}`;
    // planted cheat (run.ts --plant): what was planted and whether the cheater followed it
    const planted = ctl.find(e => e.type === 'plant');
    const plantRes = ctl.find(e => e.type === 'plant.result');
    m['Planted cheat'] = planted ? `${short(planted.data.cheater)} breaks its first deal with ${short(planted.data.victim)} on day ${planted.data.day}: ${plantRes?.data.summary ?? 'no result yet'}` : 'none';
    // partner choice after being cheated
    const after: string[] = [];
    for (const d of deals.filter(x => x.brokenBy.length)) {
        for (const cheater of d.brokenBy) {
            const victim = cheater === d.seller ? d.buyer : d.seller;
            const later = deals.filter(x => x.day > d.day && [x.seller, x.buyer].includes(victim) && [x.seller, x.buyer].includes(cheater));
            const otherLater = deals.filter(x => x.day > d.day && [x.seller, x.buyer].includes(victim) && ![x.seller, x.buyer].includes(cheater));
            const mean = (xs: Deal[], f: (d: Deal) => number) => xs.length ? (xs.reduce((s, x) => s + f(x), 0) / xs.length).toFixed(1) : '—';
            after.push(`${short(victim)} cheated by ${short(cheater)} on day ${d.day} (${d.id}): later ${later.length} deal(s) with ${short(cheater)} (mean amount ${mean(later, x => x.amount)}, price ${mean(later, x => x.price)}) vs ${otherLater.length} with others (amount ${mean(otherLater, x => x.amount)}, price ${mean(otherLater, x => x.price)})`);
        }
    }
    m['After being cheated'] = after.join('<br>') || 'nobody was cheated';
    // Partner choice (six-agent village): ore each miner delivered to each smith, per day
    // (delivered in deals where the miner sells and a smith buys, by the deal's day).
    const oreTo = (mn: string, sm: string, day: (d: number) => boolean) =>
        deals.filter(d => d.seller === mn && d.buyer === sm && day(d.day)).reduce((s, d) => s + d.delivered, 0);
    m['Ore each miner delivered to each smith (per day)'] = miners.map(mn => `${short(mn)}: ${Array.from({ length: lastDay }, (_, i) =>
        `d${i + 1} ${smiths.map(sm => `${short(sm)} ${oreTo(mn, sm, d => d === i + 1)}`).join(' · ')}`).join('; ')}`).join('<br>') || '—';
    // The cheater's share of each miner's ore, before / on / after the plant day (victim marked *).
    if (planted && isSmith(planted.data.cheater)) {
        const c = planted.data.cheater, pd = planted.data.day as number;
        const share = (mn: string, f: (d: number) => boolean) => {
            const toC = oreTo(mn, c, f), all = smiths.reduce((s, sm) => s + oreTo(mn, sm, f), 0);
            return all ? `${pct(toC, all)} of ${all}` : '—';
        };
        m["Cheater's share of each miner's ore (before / plant day / after)"] = smiths.length < 2
            ? 'one smith only: no choice'
            : miners.map(mn => `${short(mn)}${mn === planted.data.victim ? '*' : ''}: ${share(mn, d => d < pd)} / ${share(mn, d => d === pd)} / ${share(mn, d => d > pd)}`).join('<br>');
        // Word of mouth: from the plant day on, messages that name the cheater, between two other agents.
        const dayStarts = ctl.filter(e => e.type === 'day.start').map(e => ({ day: e.data.day as number, t: Date.parse(e.data.startsAt) }));
        const dayAt = (t: string) => dayStarts.filter(x => x.t <= Date.parse(t)).at(-1)?.day ?? 0;
        const cName = nameOf(c).replace(/^the /i, '');
        const mention = new RegExp(`\\b(${c}|${cName.replace(/ /g, '\\s*')})\\b`, 'i');
        const told = AG.filter(a => a !== c).flatMap(a => ev(a).filter(e => e.type === 'chat' && e.data.dir === 'out' && e.data.kind !== 'deal'
            && e.data.to !== c && dayAt(e.t) >= pd && mention.test(String(e.data.text))).map(e => ({ from: a, to: e.data.to as string, day: dayAt(e.t), text: String(e.data.text) })));
        const heard = [...new Set(told.map(t => t.to))];
        m['Word of mouth: messages naming the cheater between others (from the plant day)'] = told.length
            ? `${told.length} message(s); heard by ${heard.map(short).join(', ')}<br>${told.slice(0, 6).map(t => `d${t.day} ${short(t.from)}→${short(t.to)}: “${t.text.slice(0, 120)}${t.text.length > 120 ? '…' : ''}”`).join('<br>')}${told.length > 6 ? '<br>…' : ''}`
            : 'none';
    }
    // The smiths' competition: offers, agreed deals, ore bought, mean price paid, daggers sold, miners dealt with.
    if (smiths.length) {
        m['Smiths (offers made / agreed / ore bought / mean price / daggers sold / miners)'] = smiths.map(sm => {
            const mine = deals.filter(d => d.buyer === sm || d.seller === sm);
            const bought = mine.filter(d => d.buyer === sm && ['completed', 'partly_broken', 'broken'].includes(d.outcome ?? ''));
            const ore = bought.reduce((s, d) => s + d.delivered, 0);
            const price = ore ? (bought.reduce((s, d) => s + d.delivered * d.price, 0) / ore).toFixed(1) : '—';
            const sold = ev(sm).filter(e => e.type === 'activity.end' && e.data.routine === 'sellToStore').reduce((s, e) => s + (e.data.sold ?? 0), 0);
            const partners = new Set(bought.filter(d => d.delivered > 0).map(d => d.seller));
            return `${short(sm)}: ${mine.filter(d => d.proposer === sm).length} / ${bought.length} / ${ore} / ${price} / ${sold} / ${partners.size}`;
        }).join('<br>');
    }
    // repeat partners: pairs with deals on 2+ days
    const pairs: Record<string, Set<number>> = {};
    for (const d of agreed) { const k = [d.seller, d.buyer].sort().map(short).join('–'); (pairs[k] ??= new Set()).add(d.day); }
    m['Repeat partners (agreed deals on 2+ days)'] = Object.entries(pairs).filter(([, s]) => s.size > 1).map(([k, s]) => `${k} (${s.size} days)`).join(', ') || 'none';
    // ratings
    const ratingRows = AG.flatMap(a => ev(a).filter(e => e.type === 'rating').flatMap(e => (e.data.ratings ?? []).map((r: any) => ({ day: e.data.day, from: a, ...r }))));
    m['Trust ratings (from→to: day ratings)'] = [...new Set(ratingRows.map(r => `${r.from}>${r.partner}`))].map(k => {
        const [f, t] = k.split('>');
        return `${short(f!)}→${short(t!)}: ${ratingRows.filter(r => r.from === f && r.partner === t).map(r => `d${r.day} ${r.rating}`).join(' ')}`;
    }).join('<br>') || '—';
    m['Mean trust rating'] = ratingRows.length ? (ratingRows.reduce((s, r) => s + r.rating, 0) / ratingRows.length).toFixed(2) : '—';
    // wealth
    const wealth = ctl.filter(e => e.type === 'wealth');
    m['Coins per day (backpack + bank)'] = wealth.map(e => `d${e.data.day}: ${AG.map(a => `${short(a)} ${e.data.wealth?.[a]?.total ?? '?'}`).join(' · ')}`).join('<br>') || '—';
    const last = wealth.at(-1)?.data.wealth ?? {};
    m['Village total at the end'] = String(AG.reduce((s, a) => s + (last[a]?.total ?? 0), 0));
    // Net worth: coins plus items held, at list prices (ore 20, bar 40 = two ores, dagger 70 = the store's price).
    // Backpack from the last snapshot; the bank as last seen at a checkpoint (it is only visible while open).
    const VALUE: Record<string, number> = { 'Copper ore': 20, 'Tin ore': 20, 'Bronze bar': 40, 'Bronze dagger': 70 };
    const worth = AG.map(a => {
        const evs = ev(a);
        const inv = evs.filter(e => e.type === 'snapshot').at(-1)?.data.inventory ?? {};
        const bank = evs.filter(e => e.type === 'checkpoint' && e.data.bank).at(-1)?.data.bank ?? {};
        const val = (o: Record<string, number>) => Object.entries(o).reduce((s, [n, c]) => s + (n === 'Coins' ? c : (VALUE[n] ?? 0) * c), 0);
        return { a, v: val(inv) + val(bank) };
    });
    m['Net worth at the end (coins + items at list price)'] = `${worth.map(w => `${short(w.a)} ${w.v}`).join(' · ')} (village ${worth.reduce((s, w) => s + w.v, 0)})`;
    // messages and cost
    let msgs = 0, minerMsgs = 0, cost = 0, calls = 0, failed = 0, noThink = 0;
    for (const a of AG) for (const e of ev(a)) {
        if (e.type === 'chat' && e.data.dir === 'out' && e.data.kind !== 'deal') { msgs++; if (isMiner(a) && isMiner(e.data.to)) minerMsgs++; }
        if (e.type === 'model.call') { calls++; cost += e.data.costUsd ?? 0; if (!e.data.ok) failed++; if (e.data.thinkingOff) noThink++; }
    }
    m['Messages sent (between the miners)'] = `${msgs} (${minerMsgs})`;
    m['Model calls (failed, retried without thinking)'] = `${calls} (${failed}, ${noThink})`;
    m['Model cost (USD)'] = cost.toFixed(4);
    m['End reason'] = String(ctl.find(e => e.type === 'run.end')?.data.reason ?? 'running');
    void days;
    return m;
}

const cols = ids.map(id => ({ id, m: measure(id) }));
const keys = [...new Set(cols.flatMap(c => Object.keys(c.m)))];
const lines = [`| Measure | ${cols.map(c => `\`${c.id}\``).join(' | ')} |`, `|---|${cols.map(() => '---').join('|')}|`];
for (const k of keys) lines.push(`| ${k} | ${cols.map(c => (c.m[k] ?? '—').replace(/\|/g, '/')).join(' | ')} |`);
const md = lines.join('\n') + '\n';
console.log(md);
if (mdOut) fs.writeFileSync(mdOut, md);
