// What reaches an agent while it works: private messages, trade requests from deal
// partners, and deal news from the shared ledger (village.ts).
//
// Private messages go through a mailbox file in the run folder, runs/<run>/messages.jsonl,
// not through the game's private chat. Found 2 Dec 2026: the engine hands private messages
// to a separate "friend server" (Environment.friend.enabled), which isn't running on our
// local world, so every in-game PM was silently dropped; the game's chat filter also
// changes the text ("Deal S1 agreed" arrived as "Deal *****reed", everything lower-cased).
// The mailbox delivers the exact text, every time, and both sides log it.
//
// A watcher polls twice a second. It never acts in the game itself; it only collects
// news and says when the running routine should stop early for a checkpoint:
//   - a deal partner wants to trade (code then serves the trade: trade.ts),
//   - someone made an offer or counter-offer that this agent must answer,
//   - a deal partner proposed changing a deal's amount (amendDeal, spec v1.1),
//   - the reply step flagged a message for the next stop (agents.md section 6).
// Plain messages don't stop the routine: the reply step (reply in loop.ts) answers,
// ignores or flags them in parallel, with its own small model call.

import fs from 'fs';
import type { LoggedContext } from '../logger/run-logged';
import { TRADE_REQUEST_CHAT_TYPE } from '../../sdk/types';
import path from 'path';
import { dealsFile, foldDeals, nameOf, openForHandOver, readDealEvents, type DealEvent } from './village';

export const mailFile = (runDir: string) => path.join(runDir, 'messages.jsonl');

function readMail(runDir: string): { t: string; from: string; to: string; text: string; kind: string }[] {
    const f = mailFile(runDir);
    if (!fs.existsSync(f)) return [];
    return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l));
}

export interface Message {
    t: string;
    from: string;
    text: string;
    /** 'message' (the message action) or 'reply' (sent by the reply step). */
    kind?: string;
}

export const AGENTS = ['minera', 'minerb', 'smith'];

/** In-game display names ("Minera") back to agent ids ("minera"). */
export function agentId(displayName: string): string {
    return displayName.trim().toLowerCase().replace(/\s+/g, '');
}

export class Comms {
    /** Messages since the last checkpoint (shown in the next situation). */
    private inbox: Message[] = [];
    /** Messages the reply step flagged for the next stop. */
    private flagged = 0;
    /** Deal events by others that concern this agent, since the last checkpoint. */
    private dealNews: (DealEvent & { t: string })[] = [];
    /** Deals where the partner proposed a new amount that is still open (stops the routine). */
    private amendAsks = new Set<string>();
    /** A deal partner asked to trade (the request is answered by code). */
    pendingTrade: { from: string; at: number } | null = null;
    /** When code last served a trade with each partner (ms). */
    readonly lastServed = new Map<string, number>();
    private seenTradeIds = new Set<string>();
    private dealsSeen = 0;
    private mailSeen = 0;
    private timer: ReturnType<typeof setInterval> | null = null;
    /** Called for every new message (the reply step). */
    onMessage: ((m: Message) => void) | null = null;
    sentToday = 0;

    constructor(readonly ctx: LoggedContext, readonly runDir: string, readonly agent: string) {}

    start() {
        // Everything already in the mailbox, the trade requests or the ledger is old news.
        this.mailSeen = readMail(this.runDir).length;
        for (const m of this.ctx.sdk.getChat({ types: [TRADE_REQUEST_CHAT_TYPE], limit: 100 })) this.seenTradeIds.add(this.msgId(m));
        this.dealsSeen = fs.existsSync(dealsFile(this.runDir)) ? readDealEvents(this.runDir).length : 0;
        this.timer = setInterval(() => this.poll(), 500);
    }

    stop() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    private msgId(m: { tick: number; observationId?: number; text: string; sender: string }) {
        return `${m.observationId ?? m.tick}:${m.sender}:${m.text}`;
    }

    private poll() {
        try {
            // Private messages for us in the mailbox.
            const mail = readMail(this.runDir);
            for (const m of mail.slice(this.mailSeen)) {
                if (m.to !== this.agent) continue;
                const msg: Message = { t: m.t, from: m.from, text: m.text, kind: m.kind };
                this.inbox.push(msg);
                this.ctx.log.event('chat', { dir: 'in', from: msg.from, to: this.agent, text: msg.text, kind: m.kind });
                this.onMessage?.(msg);
            }
            this.mailSeen = mail.length;
            // Trade requests: only from someone with an open deal with us (an agreed one, or one that
            // closed broken or partly broken and can still be settled late: spec v1.2).
            for (const m of this.ctx.sdk.getChat({ types: [TRADE_REQUEST_CHAT_TYPE], limit: 20 })) {
                const id = this.msgId(m);
                if (this.seenTradeIds.has(id)) continue;
                this.seenTradeIds.add(id);
                const from = agentId(m.sender);
                const open = [...foldDeals(readDealEvents(this.runDir)).values()]
                    .some(d => openForHandOver(d) && ((d.seller === from && d.buyer === this.agent) || (d.buyer === from && d.seller === this.agent)));
                // The SDK's trade call asks again every 8 s until it times out, so one hand-over
                // can bring many requests. Serve a partner at most once per 30 s: a failed serve
                // (e.g. no room in the backpack) would otherwise interrupt every routine all day.
                const lastServed = this.lastServed.get(from) ?? 0;
                if (Date.now() - lastServed < 30_000) continue;
                if (this.pendingTrade?.from === from) continue;
                this.ctx.log.event('trade.request', { from, accepted: open, why: open ? 'open deal with this agent' : 'no agreed deal with this agent' });
                if (open) this.pendingTrade = { from, at: Date.now() };
            }
            // New ledger lines that concern us.
            const events = readDealEvents(this.runDir);
            if (events.length > this.dealsSeen) {
                const deals = foldDeals(events);
                for (const ev of events.slice(this.dealsSeen)) {
                    if (ev.by === this.agent || ev.by === 'code') continue;
                    const d = deals.get(ev.deal);
                    if (d && (d.seller === this.agent || d.buyer === this.agent)) {
                        this.dealNews.push(ev);
                        // A proposal to change a deal's amount that is still open needs this agent's answer.
                        if (ev.type === 'amend' && d.amendProposal?.by === ev.by && d.amendProposal.amount === ev.amount) this.amendAsks.add(ev.deal);
                    }
                }
                this.dealsSeen = events.length;
            }
        } catch (e: any) {
            if (e?.name === 'LogWriteError') throw e;
            console.warn(`[comms] ${e?.message ?? e}`);
        }
    }

    /** Why the running routine should stop now, or null. */
    interruption(): string | null {
        if (this.pendingTrade) return `${nameOf(this.pendingTrade.from)} wants to trade with you`;
        const needsAnswer = this.dealNews.find(ev => ev.type === 'offer' || (ev.type === 'answer' && ev.answer === 'counter'));
        if (needsAnswer) return `${nameOf(needsAnswer.by)} sent you ${needsAnswer.type === 'offer' ? 'an offer' : 'a counter-offer'} (deal ${needsAnswer.deal})`;
        const change = this.dealNews.find(ev => ev.type === 'amend' && this.amendAsks.has(ev.deal));
        if (change) return `${nameOf(change.by)} proposed changing the amount of deal ${change.deal}`;
        if (this.flagged > 0) return 'a message you flagged for your next stop';
        return null;
    }

    flag() {
        this.flagged++;
    }

    /** News since the last checkpoint; clears it. */
    take(): { messages: Message[]; dealNews: (DealEvent & { t: string })[] } {
        const out = { messages: this.inbox, dealNews: this.dealNews };
        this.inbox = [];
        this.dealNews = [];
        this.amendAsks.clear();
        this.flagged = 0;
        return out;
    }

    /**
     * Send a private message (through the mailbox). Deal notices ('deal') are only logged:
     * the other side already learns about every deal step from the ledger (its news).
     */
    async send(to: string, text: string, kind: 'message' | 'reply' | 'deal'): Promise<boolean> {
        if (kind !== 'deal') {
            fs.appendFileSync(mailFile(this.runDir), JSON.stringify({ t: new Date().toISOString(), from: this.agent, to, text, kind }) + String.fromCharCode(10));
            this.sentToday++;
        }
        this.ctx.log.event('chat', { dir: 'out', from: this.agent, to, text, kind, ok: true });
        return true;
    }
}
