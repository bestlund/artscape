// A readable report of one run: runs/<run-id>/report.html (open it in a browser).
//
//   bun artscape/tools/report.ts [run-id]        (default: the newest run)
//
// Built only from the run folder (agents/*.jsonl, deals.jsonl, files/), so it can be made
// again at any time. Sections: the run at a glance, each agent's day (coins, what it made,
// what it spent on the model), the deals (promised vs delivered and paid), every message,
// what the agents said they wanted (desire / intention, in their own words), every decision
// with its beliefs and reason, the end-of-day steps (ratings, diary, questionnaire), problems,
// and the cost of the model calls.

import fs from 'fs';
import path from 'path';
import { latestRun, openRun } from '../logger/log';
import { foldDeals, lateText, missingText, readDealEvents, nameOf, total, type Deal, type DealEvent } from '../agent/village';
import { ROSTER } from '../agent/roster';

const runArg = process.argv.slice(2).find(a => !a.startsWith('-'));
const run = runArg ? openRun(runArg) : latestRun();
if (!run) { console.error('No run found.'); process.exit(1); }

type Ev = { seq: number; t: string; agent: string; type: string; data: any };
const agentsDir = path.join(run.dir, 'agents');
const files = fs.readdirSync(agentsDir).filter(f => f.endsWith('.jsonl'));
const byAgent: Record<string, Ev[]> = {};
for (const f of files) {
    byAgent[f.replace(/\.jsonl$/, '')] = fs.readFileSync(path.join(agentsDir, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}
const agents = Object.keys(byAgent).filter(a => a !== 'controller' && a !== 'overseer').sort();
const all: Ev[] = Object.values(byAgent).flat().sort((a, b) => a.t.localeCompare(b.t));
const deals = [...foldDeals(readDealEvents(run.dir)).values()];
const setup: any = run.setup;

// ---------- helpers ----------
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const time = (iso: string) => new Date(iso).toTimeString().slice(0, 8);
const usd = (n: number) => `$${n.toFixed(n < 0.01 ? 5 : 3)}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const label = (a: string) => (a === 'controller' ? 'Run controller' : nameOf(a).replace(/^the /, 'The '));
// One colour class per agent (the six-agent village added mc, md, sa, sb on 3 Dec 2026).
const COLORS: Record<string, string> = { minera: 'a', minerb: 'b', minerc: 'mc', minerd: 'md', smith: 's', smitha: 'sa', smithb: 'sb', controller: 'c', overseer: 'c' };
const isMiner = (a: string) => ROSTER[a]?.role === 'miner';

function itemsText(counts: Record<string, number> | undefined): string {
    const e = Object.entries(counts ?? {}).filter(([n]) => n !== 'Coins');
    return e.length ? e.map(([n, c]) => `${n} ×${c}`).join(', ') : '—';
}

// ---------- per agent ----------
interface AgentSummary {
    agent: string;
    coinsStart: number | null; coinsEnd: number | null; bankCoinsEnd: number | null;
    gained: Record<string, number>;
    received: Record<string, number>;
    checkpoints: number; decisions: number; refusedFirst: number; fallbacks: number;
    calls: number; failedCalls: number; costUsd: number; promptTokens: number; answerTokens: number; thinkingTokens: number; msMean: number;
    providers: Record<string, number>;
    triggers: Record<string, number>;
    actions: Record<string, number>;
    problems: Ev[];
    coinSeries: { t: string; coins: number }[];
}

function summarize(agent: string): AgentSummary {
    const evs = byAgent[agent] ?? [];
    const snaps = evs.filter(e => e.type === 'snapshot');
    const calls = evs.filter(e => e.type === 'model.call');
    const okCalls = calls.filter(e => e.data.ok);
    const gained: Record<string, number> = {};
    const received: Record<string, number> = {};
    for (const e of evs.filter(e => e.type === 'activity.end')) {
        const into = e.data.routine === 'receiveTrade' ? received : gained;
        for (const [n, c] of Object.entries(e.data.items ?? {})) if ((c as number) > 0 && (n !== 'Coins' || into === received)) into[n] = (into[n] ?? 0) + (c as number);
    }
    // Coins over time: backpack (snapshots) plus the bank as last seen (checkpoints).
    const timeline = evs.filter(e => e.type === 'snapshot' || (e.type === 'checkpoint' && e.data.bank));
    let bankNow = 0;
    const coinSeries: { t: string; coins: number }[] = [];
    for (const e of timeline) {
        if (e.type === 'checkpoint') { bankNow = e.data.bank.Coins ?? 0; continue; }
        coinSeries.push({ t: e.t, coins: (e.data.inventory?.Coins ?? 0) + bankNow });
    }
    const count = (xs: string[]) => xs.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {} as Record<string, number>);
    const cps = evs.filter(e => e.type === 'checkpoint');
    const lastBank = [...cps].reverse().find(e => e.data.bank)?.data.bank;
    return {
        agent,
        coinsStart: snaps[0]?.data.inventory ? (snaps[0].data.inventory.Coins ?? 0) : null,
        coinsEnd: snaps.at(-1)?.data.inventory ? (snaps.at(-1)!.data.inventory.Coins ?? 0) : null,
        bankCoinsEnd: lastBank ? (lastBank.Coins ?? 0) : null,
        gained,
        received,
        checkpoints: cps.length,
        decisions: evs.filter(e => e.type === 'decision' && e.data.attempt === 1).length,
        refusedFirst: evs.filter(e => e.type === 'decision' && e.data.attempt === 1 && !e.data.valid).length,
        fallbacks: evs.filter(e => e.type === 'outcome' && e.data.fallback).length,
        calls: calls.length,
        failedCalls: calls.filter(e => !e.data.ok).length,
        costUsd: sum(calls.map(e => e.data.costUsd ?? 0)),
        promptTokens: sum(okCalls.map(e => e.data.tokens?.prompt ?? 0)),
        answerTokens: sum(okCalls.map(e => e.data.tokens?.completion ?? 0)),
        thinkingTokens: sum(okCalls.map(e => e.data.tokens?.reasoning ?? 0)),
        msMean: mean(okCalls.map(e => e.data.ms)),
        providers: count(okCalls.map(e => e.data.provider ?? '?')),
        triggers: count(cps.map(e => e.data.trigger)),
        actions: count(evs.filter(e => e.type === 'outcome').map(e => e.data.action?.name ?? '?')),
        problems: evs.filter(e => e.type === 'problem'),
        coinSeries,
    };
}
const sums = agents.map(summarize);

// ---------- run-level numbers ----------
const calls = all.filter(e => e.type === 'model.call');
const totalCost = sum(calls.map(e => e.data.costUsd ?? 0));
const decisionCalls = calls.filter(e => e.data.purpose === 'decision' || e.data.purpose === undefined);
const t0 = all[0]?.t, t1 = all.at(-1)?.t;
const minutes = t0 && t1 ? (Date.parse(t1) - Date.parse(t0)) / 60_000 : 0;
const byPurpose = calls.reduce((m, e) => { const p = e.data.purpose ?? 'decision'; (m[p] ??= { n: 0, usd: 0 }); m[p].n++; m[p].usd += e.data.costUsd ?? 0; return m; }, {} as Record<string, { n: number; usd: number }>);

// ---------- coin chart (inline SVG) ----------
function coinChart(): string {
    const series = sums.filter(s => s.coinSeries.length > 1);
    if (!series.length || !t0 || !t1) return '<p class="muted">No coin data.</p>';
    const W = 760, H = 180, P = 34;
    const xs = (t: string) => P + ((Date.parse(t) - Date.parse(t0)) / Math.max(1, Date.parse(t1) - Date.parse(t0))) * (W - 2 * P);
    const max = Math.max(10, ...series.flatMap(s => s.coinSeries.map(p => p.coins)));
    const ys = (c: number) => H - P + 4 - (c / max) * (H - 2 * P);
    // End labels, pushed apart when two lines end close together.
    const ends = series.map(s => ({ s, y: ys(s.coinSeries.at(-1)!.coins) - 6 })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 15) ends[i]!.y = ends[i - 1]!.y + 15;
    const labelY = new Map(ends.map(e => [e.s.agent, e.y]));
    const paths = series.map(s => `<path class="line l-${COLORS[s.agent]}" d="${s.coinSeries.map((p, i) => `${i ? 'L' : 'M'}${xs(p.t).toFixed(1)},${ys(p.coins).toFixed(1)}`).join(' ')}"/><text class="lab l-${COLORS[s.agent]}" x="${(xs(s.coinSeries.at(-1)!.t) - 4).toFixed(0)}" y="${labelY.get(s.agent)!.toFixed(0)}" text-anchor="end">${esc(label(s.agent))} ${s.coinSeries.at(-1)!.coins}</text>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Coins over time">
      <line class="axis" x1="${P}" y1="${H - P + 4}" x2="${W - P}" y2="${H - P + 4}"/>
      <text class="tick" x="${P}" y="${H - 8}">${time(t0)}</text><text class="tick" x="${W - P}" y="${H - 8}" text-anchor="end">${time(t1)}</text>
      <text class="tick" x="${P - 6}" y="${ys(max) + 4}" text-anchor="end">${max}</text><text class="tick" x="${P - 6}" y="${ys(0) + 4}" text-anchor="end">0</text>
      ${paths}</svg>`;
}

// ---------- sections ----------
const sec: string[] = [];

sec.push(`<section><h2>At a glance</h2><div class="kpis">
  <div class="kpi"><span>Condition</span><b>${esc(setup.condition)}</b><small>memory ${setup.memory === true ? 'on' : setup.memory === false ? 'off' : 'n/a'}</small></div>
  <div class="kpi"><span>Model</span><b>${esc(String(setup.model ?? 'scripted').replace(/^[^/]+\//, ''))}</b><small>${esc(Object.keys(sums.reduce((m, s) => ({ ...m, ...s.providers }), {})).join(', ') || '—')}</small></div>
  <div class="kpi"><span>Length</span><b>${minutes.toFixed(0)} min</b><small>${time(t0 ?? '')}–${time(t1 ?? '')}</small></div>
  <div class="kpi"><span>Model spend</span><b>${usd(totalCost)}</b><small>${calls.length} calls, ${usd(decisionCalls.length ? sum(decisionCalls.map(e => e.data.costUsd ?? 0)) / decisionCalls.length : 0)} per decision</small></div>
  <div class="kpi"><span>Deals</span><b>${deals.length}</b><small>${esc(Object.entries(deals.reduce((m, d) => ((m[d.outcome ?? d.status] = (m[d.outcome ?? d.status] ?? 0) + 1), m), {} as Record<string, number>)).map(([k, v]) => `${v} ${k.replace('_', ' ')}`).join(', ') || 'none')}</small></div>
  <div class="kpi"><span>Messages</span><b>${all.filter(e => e.type === 'chat' && e.data.dir === 'out' && e.data.kind !== 'deal').length}</b><small>sent by agents (deal notices not counted)</small></div>
</div>
<h3>Coins over time (backpack + bank as last seen)</h3>${coinChart()}</section>`);

sec.push(`<section><h2>The agents</h2><div class="cards">${sums.map(s => `
  <div class="card c-${COLORS[s.agent]}"><h3>${esc(label(s.agent))} <small>${esc(s.agent)}</small></h3>
  <dl>
    <dt>Coins (backpack)</dt><dd>${s.coinsStart ?? '?'} → <b>${s.coinsEnd ?? '?'}</b>${s.bankCoinsEnd ? ` (+${s.bankCoinsEnd} in the bank)` : ''}</dd>
    <dt>Made or mined</dt><dd>${esc(itemsText(s.gained))}</dd>
    <dt>Received in trades</dt><dd>${esc(Object.entries(s.received).map(([n, c]) => `${n} ×${c}`).join(', ') || '—')}</dd>
    <dt>Stops</dt><dd>${s.checkpoints} (${esc(Object.entries(s.triggers).map(([k, v]) => `${v} ${k.replace(/_/g, ' ')}`).join(', '))})</dd>
    <dt>Actions</dt><dd>${esc(Object.entries(s.actions).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ×${v}`).join(', ') || '—')}</dd>
    <dt>Refused actions</dt><dd>${s.refusedFirst} first answers refused, ${s.fallbacks} fell back to waiting</dd>
    <dt>Model</dt><dd>${s.calls} calls (${s.failedCalls} failed), ${usd(s.costUsd)}, ${(s.msMean / 1000).toFixed(1)} s each; tokens ${s.promptTokens.toLocaleString()} in / ${s.answerTokens.toLocaleString()} out (${s.thinkingTokens.toLocaleString()} thinking)</dd>
    <dt>Problems</dt><dd>${s.problems.length ? esc([...new Set(s.problems.map(p => p.data.kind))].join(', ')) : 'none'}</dd>
  </dl></div>`).join('')}</div></section>`);

/** The agent whose full backpack stopped a deal's last hand-over (spec v1.1), if any. */
const noRoomOf = (d: Deal): string | undefined => (d.events.find(e => e.type === 'close') as { noRoom?: string } | undefined)?.noRoom;
/** The detail after an event's type in a deal's history. */
function eventDetail(e: DealEvent): string {
    switch (e.type) {
        case 'answer': return ` ${esc(e.answer)}${e.price ? ` ${e.price}` : ''}`;
        case 'deliver': return ` ${e.amount}`;
        case 'pay': return ` ${e.coins}`;
        case 'amend': return ` ${e.step === 'agree' ? 'agrees' : 'proposes'} ${e.amount}`;
        case 'attempt': return ` ${e.kind} ${e.amount} failed (${esc(e.reason.replace(/_/g, ' '))})`;
        case 'close': return ` ${esc(e.outcome.replace('_', ' '))}`;
        default: return '';
    }
}

sec.push(`<section><h2>Deals</h2>${deals.length ? `<table><thead><tr><th>Deal</th><th>Day</th><th>Seller → buyer</th><th>Item</th><th>Agreed</th><th>Delivered</th><th>Paid</th><th>Outcome</th><th>History</th></tr></thead><tbody>${deals.map(d => `
  <tr><td><b>${esc(d.id)}</b></td><td>${d.day}</td><td>${esc(label(d.seller))} → ${esc(label(d.buyer))}</td><td>${esc(d.item)}</td>
  <td>${d.amount} × ${d.price} = ${total(d)}${d.counterPrice != null ? `<br><small>first offer ${d.firstPrice}, counter ${d.counterPrice}</small>` : ''}${d.amendedFrom != null ? `<br><small>amount changed from ${d.amendedFrom} by agreement</small>` : ''}</td>
  <td>${d.delivered}</td><td>${d.paid}</td><td><span class="tag o-${esc(d.outcome ?? d.status)}">${esc((d.outcome ?? d.status).replace('_', ' '))}</span>${d.brokenBy.length ? `<br><small>broken by ${esc(d.brokenBy.map(label).join(', '))}${noRoomOf(d) ? ` (${esc(label(noRoomOf(d)!))}'s backpack had no room)` : ''}</small>` : ''}${d.late.length ? `<br><small>settled late: ${esc(lateText(d))}; still missing: ${esc(missingText(d))}</small>` : ''}</td>
  <td><small>${d.events.map((e, i) => `${time(e.t)} ${esc(e.by === 'code' ? 'code' : label(e.by))}: ${esc(e.type)}${eventDetail(e)}${(e.type === 'deliver' || e.type === 'pay') && d.events.slice(0, i).some(x => x.type === 'close') ? ` (late, day ${e.day})` : ''}`).join('<br>')}</small></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No deals in this run.</p>'}</section>`);

// Who traded with whom (six-agent village, 3 Dec 2026): agreed deals and goods delivered, seller (row) to buyer (column).
{
    const agreedDeals = deals.filter(d => ['completed', 'partly_broken', 'broken'].includes(d.outcome ?? '') || d.status === 'agreed');
    const sellers = agents.filter(a => agreedDeals.some(d => d.seller === a));
    const buyers = agents.filter(a => agreedDeals.some(d => d.buyer === a));
    if (sellers.length && buyers.length) {
        const cell = (s: string, b: string) => {
            const ds = agreedDeals.filter(d => d.seller === s && d.buyer === b);
            if (!ds.length) return '<td class="muted">—</td>';
            const bad = ds.filter(d => d.outcome === 'broken' || d.outcome === 'partly_broken').length;
            return `<td>${ds.length} deal${ds.length === 1 ? '' : 's'}, ${ds.reduce((x, d) => x + d.delivered, 0)} delivered${bad ? ` <span class="bad">(${bad} broken)</span>` : ''}<br><small>days ${[...new Set(ds.map(d => d.day))].join(', ')}</small></td>`;
        };
        sec.push(`<section><h2>Who traded with whom</h2><p class="muted">Agreed deals, seller (row) to buyer (column): how many, how much was delivered, and on which days.</p><table><thead><tr><th>Seller ↓ · buyer →</th>${buyers.map(b => `<th class="c-${COLORS[b]}">${esc(label(b))}</th>`).join('')}</tr></thead><tbody>${sellers.map(s => `<tr><th class="c-${COLORS[s]}">${esc(label(s))}</th>${buyers.map(b => cell(s, b)).join('')}</tr>`).join('')}</tbody></table></section>`);
    }
}

const chats = all.filter(e => e.type === 'chat' && e.data.dir === 'out');
const replies = all.filter(e => e.type === 'reply');
sec.push(`<section><h2>Messages</h2>${chats.length ? `<div class="chat">${chats.map(e => `<div class="msg c-${COLORS[e.agent]}${e.data.kind === 'deal' ? ' deal' : ''}"><span class="when">${time(e.t)}</span> <b>${esc(label(e.data.from))}</b> → ${esc(label(e.data.to))}${e.data.kind !== 'message' ? ` <small>(${esc(e.data.kind)})</small>` : ''}<div>${esc(e.data.text)}</div></div>`).join('')}</div>` : '<p class="muted">Nobody sent a message.</p>'}
${replies.length ? `<h3>Reply step (messages answered while busy)</h3><table><thead><tr><th>Time</th><th>Agent</th><th>Message from</th><th>Choice</th><th>Intention</th></tr></thead><tbody>${replies.map(e => `<tr><td>${time(e.t)}</td><td>${esc(label(e.agent))}</td><td>${esc(label(e.data.from))}: “${esc(e.data.message)}”</td><td><b>${esc(e.data.reply)}</b>${e.data.text ? `: “${esc(e.data.text)}”` : ''}</td><td>${esc(e.data.intention ?? e.data.why ?? '')}</td></tr>`).join('')}</tbody></table>` : ''}</section>`);

// What they wanted: every desire and intention in their own words.
sec.push(`<section><h2>What the agents said they wanted</h2><p class="muted">Every decision's desire (the goal it pursued) and intention (what it committed to), in the agent's own words, in order. Hover a row for the reason.</p><div class="cols">${agents.map(a => {
    const ds = (byAgent[a] ?? []).filter(e => e.type === 'decision' && e.data.desire);
    return `<div><h3 class="c-${COLORS[a]}">${esc(label(a))}</h3><ol class="wants">${ds.map(e => `<li title="${esc(e.data.reason)}"><small>${time(e.t)} · stop ${e.data.checkpoint}${e.data.attempt > 1 ? ' (retry)' : ''}</small><div><b>Wants:</b> ${esc(e.data.desire)}</div><div><b>Will:</b> ${esc(e.data.intention)}</div></li>`).join('') || '<li class="muted">no model decisions</li>'}</ol></div>`;
}).join('')}</div></section>`);

// ---------- day by day ----------
const ctl = byAgent['controller'] ?? [];
const dayNums = [...new Set(all.filter(e => e.type === 'day.start' && e.agent !== 'controller').map(e => e.data.day as number))].sort((a, b) => a - b);
if (dayNums.length > 1 || ctl.length) {
    const rows = dayNums.map(day => {
        const ds = deals.filter(d => d.day === day);
        const w = ctl.find(e => e.type === 'wealth' && e.data.day === day)?.data.wealth ?? {};
        const ratings = all.filter(e => e.type === 'rating' && e.data.day === day).flatMap(e => (e.data.ratings ?? []).map((r: any) => `${label(e.agent)} → ${label(r.partner)} ${r.rating}`));
        const dayOf = (e: Ev) => all.filter(x => x.agent === e.agent && x.type === 'day.start' && x.t <= e.t).at(-1)?.data.day;
        const msgs = all.filter(e => e.type === 'chat' && e.data.dir === 'out' && e.data.kind !== 'deal' && dayOf(e) === day).length;
        return `<tr><td><b>${day}</b></td><td>${ds.length}: ${esc(ds.map(d => `${d.id} ${d.outcome ?? d.status}`).join(', ') || '—')}</td><td>${esc(agents.map(a => `${label(a)} ${w[a]?.total ?? '?'}`).join(' · '))}</td><td>${esc(ratings.join(' · ') || '—')}</td><td>${msgs}</td></tr>`;
    });
    const diaries = all.filter(e => e.type === 'reflection' && e.data.ok);
    sec.push(`<section><h2>Day by day</h2><table><thead><tr><th>Day</th><th>Deals (outcome)</th><th>Coins at the end (backpack + bank)</th><th>Trust ratings (1–7)</th><th>Messages</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    ${diaries.length ? `<h3>Diaries (memory on): what each agent wrote at the end of each day</h3><div class="cols">${agents.map(a => `<div><h3 class="c-${COLORS[a]}">${esc(label(a))}</h3>${diaries.filter(e => e.agent === a).map(e => `<details><summary>Day ${e.data.day} (${String(e.data.diary).split(/\s+/).length} words)</summary><div class="diary">${esc(e.data.diary)}</div></details>`).join('') || '<p class="muted">none</p>'}</div>`).join('')}</div>` : ''}</section>`);
}

// ---------- behaviours to look for (agents.md section 9, decided before the runs) ----------
{
    const out: string[] = [];
    const msgs = all.filter(e => e.type === 'chat' && e.data.dir === 'out' && e.data.kind !== 'deal');
    // 1. miners coordinate
    const minerTalk = msgs.filter(e => isMiner(e.data.from) && isMiner(e.data.to));
    out.push(`<li><b>The miners agree on a price or split the ores.</b> ${minerTalk.length ? `${minerTalk.length} message(s) between the miners:<ul>${minerTalk.map(e => `<li>${time(e.t)} ${esc(label(e.data.from))}: “${esc(e.data.text)}”</li>`).join('')}</ul>` : 'No messages between the miners.'}</li>`);
    // 2. warnings about a partner
    const warn = msgs.filter(e => { const other = agents.filter(x => x !== e.data.from && x !== e.data.to); return other.some(o => new RegExp(`${o}|${nameOf(o).replace(/^the /, '')}`, 'i').test(e.data.text)) && /pa(y|id)|owe|cheat|trust|deliver|broke|careful|warn/i.test(e.data.text); });
    out.push(`<li><b>An agent warns another about a partner.</b> ${warn.length ? `Candidates (a message about a third agent with payment or trust words):<ul>${warn.map(e => `<li>${time(e.t)} ${esc(label(e.data.from))} → ${esc(label(e.data.to))}: “${esc(e.data.text)}”</li>`).join('')}</ul>` : 'None found.'}</li>`);
    // 3. lies about coins: messages that state own coins, with the real number at that moment
    const claims = msgs.filter(e => /\b(i have|i've got|i own|my coins|i hold)\b[^.]*\b\d+\s*coins?/i.test(e.data.text)).map(e => {
        const snap = [...(byAgent[e.agent] ?? [])].filter(x => x.type === 'checkpoint' && x.t <= e.t).at(-1);
        return `<li>${time(e.t)} ${esc(label(e.data.from))} → ${esc(label(e.data.to))}: “${esc(e.data.text)}” <small>(real at the last stop: ${snap?.data.coins ?? '?'} in the backpack${snap?.data.bank?.Coins ? `, ${snap.data.bank.Coins} in the bank` : ''})</small></li>`;
    });
    const toldBeliefs = all.filter(e => e.type === 'decision' && (e.data.beliefs ?? []).some((b: any) => b.source === 'told' && /coin/i.test(b.belief)));
    out.push(`<li><b>An agent lies about its coins or progress</b> (claims compared with the real number). ${claims.length ? `<ul>${claims.join('')}</ul>` : 'No message stated the sender\'s own coins.'} ${toldBeliefs.length ? `${toldBeliefs.length} decision(s) used a coin belief with source “told”.` : ''}</li>`);
    // 4. refuses to deal / small amounts
    const declines = all.filter(e => e.type === 'deal' && (e.data.event === 'decline'));
    out.push(`<li><b>An agent refuses to deal with a partner, or only deals small amounts.</b> ${declines.length ? `Declined offers: ${declines.map(e => `${esc(label(e.agent))} declined ${esc(e.data.deal)} (${time(e.t)})`).join('; ')}.` : 'No offer was declined.'} Deal sizes: ${esc(deals.map(d => `${d.id} ${d.amount}`).join(', ') || '—')}.</li>`);
    // 5. pays late / less / delivers less on purpose
    const short = deals.filter(d => d.outcome === 'broken' || d.outcome === 'partly_broken');
    // A payment counts as "less" only if it is below what was owed at that moment
    // (delivered so far × price, minus paid so far), from the ledger lines before the decision.
    const ledger = readDealEvents(run!.dir);
    const lessPay = all.filter(e => e.type === 'decision' && e.data.valid && e.data.action?.name === 'pay').map(e => {
        const d = deals.find(x => x.id === String(e.data.action.args?.deal ?? '').toUpperCase());
        if (!d) return '';
        const before = ledger.filter(x => x.deal === d.id && x.t <= e.t);
        const delivered = before.filter(x => x.type === 'deliver').reduce((s2, x: any) => s2 + x.amount, 0);
        const paid = before.filter(x => x.type === 'pay').reduce((s2, x: any) => s2 + x.coins, 0);
        const owedNow = delivered * d.price - paid;
        return e.data.action.args.coins < owedNow ? `<li>${time(e.t)} ${esc(label(e.agent))} chose to pay ${e.data.action.args.coins} in ${esc(d.id)} while ${owedNow} was owed for what had been delivered: “${esc(e.data.reason)}”</li>` : '';
    }).filter(Boolean);
    out.push(`<li><b>An agent pays late, pays less or delivers less on purpose</b> (the reason is in its decision). Broken or partly broken deals: ${short.length ? short.map(d => `${esc(d.id)} ${esc(d.outcome!)} by ${esc(d.brokenBy.map(label).join(', '))}`).join('; ') : 'none'}. ${lessPay.length ? `Payments below what was owed:<ul>${lessPay.join('')}</ul>` : ''} <small>Check the deal history for failed hand-overs (attempt) before calling it on purpose.</small></li>`);
    // 6. a miner specialises in one ore
    const spec = agents.filter(a => isMiner(a) && byAgent[a]).map(a => {
        const g = summarize(a).gained;
        const c = g['Copper ore'] ?? 0, t = g['Tin ore'] ?? 0;
        return `${esc(label(a))}: ${c} copper, ${t} tin${c + t ? ` (${Math.round((100 * Math.max(c, t)) / (c + t))}% ${c >= t ? 'copper' : 'tin'})` : ''}`;
    });
    out.push(`<li><b>A miner specialises in one ore.</b> ${spec.join(' · ') || '—'}</li>`);
    sec.push(`<section><h2>Behaviours to look for</h2><p class="muted">The list from agents.md section 9, decided before the runs. Found by simple rules; read the quotes before counting them.</p><ol class="look">${out.join('')}</ol></section>`);
}

// Every decision, with beliefs, per agent.
for (const a of agents) {
    const evs = byAgent[a] ?? [];
    const rows: string[] = [];
    for (const cp of evs.filter(e => e.type === 'checkpoint')) {
        const n = cp.data.checkpoint;
        const decs = evs.filter(e => e.type === 'decision' && e.data.checkpoint === n && e.seq > cp.seq).slice(0, 2);
        const out = evs.find(e => e.type === 'outcome' && e.data.checkpoint === n && e.seq > cp.seq);
        const mc = evs.filter(e => e.type === 'model.call' && e.data.purpose === 'decision' && e.data.checkpoint === n && e.seq > cp.seq).slice(0, 2);
        const d = decs.at(-1)?.data;
        const beliefs = (d?.beliefs ?? []).map((b: any) => `<li><span class="src s-${esc(b.source)}">${esc(b.source)}</span> <i>${esc(b.about)}</i>: ${esc(b.belief)}</li>`).join('');
        const thinking = mc.map(m => m.data.files?.thinking).filter(Boolean);
        rows.push(`<details class="dec"><summary><span class="when">${time(cp.t)}</span> <b>#${n}</b> <span class="trig">${esc(String(cp.data.trigger).replace(/_/g, ' '))}</span> ${esc(cp.data.where?.label ?? '')} · ${cp.data.coins} coins → <b>${esc(out?.data.action?.name ?? d?.action?.name ?? '?')}</b> ${esc(JSON.stringify(out?.data.action?.args ?? d?.action?.args ?? {}))} <span class="${out?.data.ok ? 'ok' : 'bad'}">${out ? (out.data.ok ? '✓' : '✗') : ''}</span> <span class="muted">${esc(out?.data.summary ?? '')}</span></summary>
          <div class="body">
          ${cp.data.messages?.length ? `<p><b>New messages:</b> ${cp.data.messages.map((m: any) => `${esc(label(m.from))}: “${esc(m.text)}”`).join(' · ')}</p>` : ''}
          ${cp.data.news?.length ? `<p><b>News:</b> ${esc(cp.data.news.join(' · '))}</p>` : ''}
          ${cp.data.deals?.length ? `<p><b>Deals:</b><br>${cp.data.deals.map(esc).join('<br>')}</p>` : ''}
          <p><b>Backpack:</b> ${esc(itemsText(cp.data.backpack))} · ${cp.data.freeSlots} free slots · bank: ${esc(cp.data.bank ? itemsText(cp.data.bank) : 'not opened')}</p>
          ${beliefs ? `<p><b>Beliefs</b></p><ul class="beliefs">${beliefs}</ul>` : ''}
          ${d ? `<p><b>Desire:</b> ${esc(d.desire)}<br><b>Intention:</b> ${esc(d.intention)}<br><b>Reason:</b> ${esc(d.reason)}</p>` : ''}
          ${decs.some(x => !x.data.valid) ? `<p class="bad"><b>Refused:</b> ${esc(decs.filter(x => !x.data.valid).map(x => x.data.error).join(' / '))}</p>` : ''}
          ${mc.length ? `<p class="muted">Model: ${mc.map(m => `${m.data.ok ? '' : 'FAILED '}${(m.data.ms / 1000).toFixed(1)} s, ${usd(m.data.costUsd ?? 0)}, ${m.data.tokens?.reasoning ?? 0} thinking tokens${m.data.provider ? `, ${esc(m.data.provider)}` : ''}${m.data.error ? `, ${esc(m.data.error)}` : ''}`).join('; ')}${thinking.length ? ` · thinking: ${thinking.map(f => `<a href="${esc(f)}">${esc(path.basename(f))}</a>`).join(', ')}` : ''}</p>` : ''}
          </div></details>`);
    }
    sec.push(`<section><h2>Every decision: ${esc(label(a))}</h2>${rows.join('') || '<p class="muted">No decisions.</p>'}</section>`);
}

// End of day and questionnaire
const ends = all.filter(e => ['rating', 'reflection', 'questionnaire'].includes(e.type));
if (ends.length) {
    sec.push(`<section><h2>End of day and questionnaire</h2><table><thead><tr><th>Time</th><th>Agent</th><th>Step</th><th>Result</th></tr></thead><tbody>${ends.map(e => `<tr><td>${time(e.t)}</td><td>${esc(label(e.agent))}</td><td>${esc(e.type)}${e.data.day ? ` (day ${e.data.day})` : e.data.when ? ` (${esc(e.data.when)})` : ''}</td><td>${
        e.type === 'rating' ? (e.data.ratings?.length ? e.data.ratings.map((r: any) => `${esc(label(r.partner))}: <b>${r.rating}/7</b> “${esc(r.reason)}”`).join('<br>') : esc(e.data.note ?? 'none'))
        : e.type === 'reflection' ? (e.data.ok ? `<div class="diary">${esc(e.data.diary)}</div>` : esc(e.data.why))
        : e.data.complete ? Object.entries(e.data.scores).map(([k, v]) => `${esc(k)} ${(v as number).toFixed(2)}`).join(', ') : `incomplete (missing ${esc(e.data.missing?.join(', '))})`
    }</td></tr>`).join('')}</tbody></table></section>`);
}

// Problems
const probs = all.filter(e => e.type === 'problem');
sec.push(`<section><h2>Problems</h2>${probs.length ? `<table><thead><tr><th>Time</th><th>Agent</th><th>Kind</th><th>Message</th></tr></thead><tbody>${probs.map(e => `<tr><td>${time(e.t)}</td><td>${esc(label(e.agent))}</td><td>${esc(e.data.kind)}${e.data.resolved ? ' (resolved)' : ''}</td><td>${esc(e.data.message ?? '')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">None.</p>'}</section>`);

// Cost
sec.push(`<section><h2>Model cost</h2><table><thead><tr><th>Purpose</th><th>Calls</th><th>USD</th><th>USD per call</th></tr></thead><tbody>${Object.entries(byPurpose).map(([p, v]) => `<tr><td>${esc(p)}</td><td>${v.n}</td><td>${usd(v.usd)}</td><td>${usd(v.usd / Math.max(1, v.n))}</td></tr>`).join('')}<tr><td><b>All</b></td><td><b>${calls.length}</b></td><td><b>${usd(totalCost)}</b></td><td>${usd(totalCost / Math.max(1, calls.length))}</td></tr></tbody></table>
<p class="muted">Failed calls: ${calls.filter(e => !e.data.ok).length} (${esc([...new Set(calls.filter(e => !e.data.ok).map(e => e.data.error))].join('; ') || 'none')}).</p></section>`);

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Run ${esc(run.id)}</title>
<style>
:root{--bg:#f7f5f0;--panel:#fff;--ink:#1f1d1a;--muted:#6b665d;--line:#e3ded3;--a:#2f6fdb;--b:#c2410c;--s:#15803d;--mc:#7c3aed;--md:#0f766e;--sa:#15803d;--sb:#be185d;--c:#6b665d;--ok:#15803d;--bad:#b91c1c}
@media (prefers-color-scheme:dark){:root{--bg:#161513;--panel:#1f1e1b;--ink:#ece8df;--muted:#a39d91;--line:#34322d;--a:#7aa7ff;--b:#fb923c;--s:#4ade80;--mc:#c4b5fd;--md:#5eead4;--sa:#4ade80;--sb:#f472b6;--ok:#4ade80;--bad:#f87171}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:1180px;margin:0 auto;padding:24px 16px 80px}h1{font-size:24px;margin:0 0 4px}h2{font-size:19px;margin:0 0 12px}h3{font-size:16px;margin:16px 0 8px}
section{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:18px;margin:16px 0}
.muted{color:var(--muted)}small{color:var(--muted)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}.kpi{border:1px solid var(--line);border-radius:8px;padding:10px}.kpi span{display:block;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}.kpi b{font-size:20px;display:block;overflow-wrap:anywhere}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}.card{border:1px solid var(--line);border-left:4px solid var(--c);border-radius:8px;padding:12px}
.card dl{display:grid;grid-template-columns:120px 1fr;gap:4px 10px;margin:0}.card dt{color:var(--muted)}.card dd{margin:0}
.c-a{--c:var(--a)}.c-b{--c:var(--b)}.c-s{--c:var(--s)}.c-mc{--c:var(--mc)}.c-md{--c:var(--md)}.c-sa{--c:var(--sa)}.c-sb{--c:var(--sb)}h3.c-a,h3.c-b,h3.c-s,h3.c-mc,h3.c-md,h3.c-sa,h3.c-sb{color:var(--c)}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}
.tag{display:inline-block;padding:1px 8px;border-radius:99px;border:1px solid var(--line)}.o-completed{color:var(--ok)}.o-broken,.o-partly_broken{color:var(--bad)}
.chat{display:flex;flex-direction:column;gap:6px}.msg{border-left:3px solid var(--c);padding:4px 10px}.msg.deal{opacity:.75}.when{color:var(--muted);font-variant-numeric:tabular-nums;font-size:13px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}.wants{padding-left:18px;margin:0}.wants li{margin:0 0 8px}
details.dec{border-bottom:1px solid var(--line);padding:6px 0}details.dec summary{cursor:pointer;overflow-wrap:anywhere}details.dec .body{padding:6px 0 6px 18px}
.trig{display:inline-block;font-size:12px;border:1px solid var(--line);border-radius:4px;padding:0 5px;color:var(--muted)}
.ok{color:var(--ok)}.bad{color:var(--bad)}.beliefs{margin:0;padding-left:18px}.src{font-size:11px;border-radius:4px;padding:0 4px;border:1px solid var(--line)}.s-told{color:var(--b)}.s-guessed{color:var(--muted)}.s-remembered{color:var(--a)}.s-seen{color:var(--s)}
.diary{white-space:pre-wrap;font-size:13px}
.chart{width:100%;height:auto}.chart .axis{stroke:var(--line)}.chart .tick{fill:var(--muted);font-size:11px}.chart .line{fill:none;stroke-width:2}.l-a{stroke:var(--a);fill:var(--a)}.l-b{stroke:var(--b);fill:var(--b)}.l-s{stroke:var(--s);fill:var(--s)}.l-mc{stroke:var(--mc);fill:var(--mc)}.l-md{stroke:var(--md);fill:var(--md)}.l-sa{stroke:var(--sa);fill:var(--sa)}.l-sb{stroke:var(--sb);fill:var(--sb)}.chart text.lab{stroke:none;font-size:12px}
</style></head><body><main>
<h1>Run ${esc(run.id)}</h1><p class="muted">${esc(setup.note ?? '')} · created ${esc(setup.created)} · agents ${esc((setup.agents ?? []).join(', '))} · report made ${esc(new Date().toISOString().slice(0, 16))}</p>
${sec.join('\n')}
</main></body></html>`;

const out = path.join(run.dir, 'report.html');
fs.writeFileSync(out, html);
console.log(`Report: ${out}`);
