// What reaches an agent while it works: private messages (real in-game PMs), trade
// requests from deal partners, and deal news from the shared ledger (village.ts).
//
// A watcher polls twice a second. It never acts in the game itself; it only collects
// news and says when the running routine should stop early for a checkpoint:
//   - a deal partner wants to trade (code then serves the trade: trade.ts),
//   - someone made an offer or counter-offer that this agent must answer,
//   - the reply step flagged a message for the next stop (agents.md section 6).
// Plain messages don't stop the routine: the reply step (reply.ts) answers, ignores or
// flags them in parallel, with its own small model call.

import fs from 'fs';
import type { LoggedContext } from '../logger/run-logged';
import { TRADE_REQUEST_CHAT_TYPE } from '../../sdk/types';
import { dealsFile, foldDeals, nameOf, readDealEvents, type DealEvent } from './village';

export interface Message {
    t: string;
    from: string;
    text: string;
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
    /** A deal partner asked to trade (the request is answered by code). */
    pendingTrade: { from: string; at: number } | null = null;
    private seenTradeIds = new Set<string>();
    private dealsSeen = 0;
    private timer: ReturnType<typeof setInterval> | null = null;
    /** Called for every new message (the reply step). */
    onMessage: ((m: Message) => void) | null = null;
    sentToday = 0;

    constructor(readonly ctx: LoggedContext, readonly runDir: string, readonly agent: string) {}

    start() {
        // Everything already in the chat history or the ledger is old news.
        this.ctx.sdk.getNewChat();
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
            // Private messages received (type 3; 7 = from a staff account).
            for (const m of this.ctx.sdk.getNewChat({ types: [3, 7] })) {
                const msg: Message = { t: new Date().toISOString(), from: agentId(m.sender), text: m.text };
                this.inbox.push(msg);
                this.ctx.log.event('chat', { dir: 'in', from: msg.from, to: this.agent, text: msg.text, kind: 'private' });
                this.onMessage?.(msg);
            }
            // Trade requests: only from someone with an open deal with us.
            for (const m of this.ctx.sdk.getChat({ types: [TRADE_REQUEST_CHAT_TYPE], limit: 20 })) {
                const id = this.msgId(m);
                if (this.seenTradeIds.has(id)) continue;
                this.seenTradeIds.add(id);
                const from = agentId(m.sender);
                const open = [...foldDeals(readDealEvents(this.runDir)).values()]
                    .some(d => d.status === 'agreed' && ((d.seller === from && d.buyer === this.agent) || (d.buyer === from && d.seller === this.agent)));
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
                    if (d && (d.seller === this.agent || d.buyer === this.agent)) this.dealNews.push(ev);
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
        this.flagged = 0;
        return out;
    }

    /** Send a private message in the game. */
    async send(to: string, text: string, kind: 'message' | 'reply' | 'deal'): Promise<boolean> {
        const r = await this.ctx.sdk.dm(to, text);
        const ok = r.length > 0 && r.every(x => x.success);
        this.ctx.log.event('chat', { dir: 'out', from: this.agent, to, text, kind, ok });
        if (kind !== 'deal') this.sentToday++;
        return ok;
    }
}
