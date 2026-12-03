// The model brain: the language model decides at each checkpoint (agents.md
// section 6). Code builds the prompt, calls the model, parses the BDI answer
// and hands it to the loop, which checks the action. Every call is logged as a
// model.call event, with the full prompt and answer saved in the run's files/.
//
// At most two model calls per checkpoint: the first, and the loop's one retry
// with the error (an invalid action, or an answer that wasn't valid JSON).
// If the model can't be reached, the brain answers "wait 1 minute" itself and
// logs a problem, so the run goes on.

import type { AgentLog } from '../logger/log';
import type { Belief, Brain, Decision, ReplyBrain, Situation } from './loop';
import type { Message } from './comms';
import { chat, requestSettings, type ChatMessage, type ChatResult, type ModelConfig } from './openrouter';
import { replyPrompt, situationText, systemPrompt, type PromptOptions, type TodayEntry } from './prompt';
import type { Role } from './toolkit';
import type { Spot } from './spots';

const SOURCES = ['seen', 'told', 'remembered', 'guessed'] as const;

interface Parsed {
    decision: Decision | null;
    /** Why the answer couldn't be used, or small format problems that were fixed. */
    error: string | null;
    problems: string[];
}

/** Read the model's answer. Tolerates code fences and text around the JSON object. */
export function parseAnswer(text: string): Parsed {
    const problems: string[] = [];
    let body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const first = body.indexOf('{'), last = body.lastIndexOf('}');
    if (first < 0 || last <= first) return { decision: null, error: 'Your answer had no JSON object.', problems };
    if (first > 0 || last < body.length - 1) problems.push('text around the JSON object');
    body = body.slice(first, last + 1);
    let j: any;
    try {
        j = JSON.parse(body);
    } catch (e: any) {
        return { decision: null, error: `Your answer was not valid JSON (${e?.message ?? e}).`, problems };
    }
    const str = (v: unknown, field: string) => {
        if (typeof v === 'string' && v.trim()) return v.trim();
        problems.push(`missing ${field}`);
        return '';
    };
    const beliefs: Belief[] = [];
    if (!Array.isArray(j.beliefs)) problems.push('beliefs is not a list');
    for (const b of Array.isArray(j.beliefs) ? j.beliefs : []) {
        if (!b || typeof b.belief !== 'string') { problems.push('a belief without text'); continue; }
        let source = String(b.source ?? '').toLowerCase();
        if (!(SOURCES as readonly string[]).includes(source)) { problems.push(`belief source "${b.source}"`); source = 'guessed'; }
        beliefs.push({ about: String(b.about ?? 'self'), belief: b.belief, source: source as Belief['source'] });
    }
    const decision: Decision = {
        beliefs,
        desire: str(j.desire, 'desire'),
        intention: str(j.intention, 'intention'),
        reason: str(j.reason, 'reason'),
        action: j.action && typeof j.action === 'object'
            ? { name: j.action.name, args: j.action.args && typeof j.action.args === 'object' ? j.action.args : {} }
            : (null as any),
    };
    return { decision, error: null, problems };
}

/** Running totals per agent process, shown in every model.call event. */
const totals = { calls: 0, tokens: 0, costUsd: 0 };

/**
 * One model call, saved and logged: the prompt and answer (and the thinking, if any) go to
 * files/, and a model.call event records the settings, tokens, cost and result.
 * Used by every kind of call: decision, reply, rating, reflection, questionnaire.
 */
export async function callAndLog(log: AgentLog, cfg: ModelConfig, messages: ChatMessage[],
    meta: Record<string, unknown> & { purpose: string }, json = true,
    parse?: (text: string) => { parseError: string | null; formatProblems: string[] }): Promise<ChatResult> {
    const r = await chat(messages, cfg, { json });
    const p = r.ok && parse ? parse(r.text) : null;
    totals.calls++;
    totals.costUsd += r.costUsd ?? 0;
    totals.tokens += r.tokens?.total ?? 0;
    const files = {
        prompt: log.saveFile('prompt.json', JSON.stringify(messages, null, 2)),
        answer: log.saveFile('answer.txt', r.text ?? ''),
        ...(r.reasoning ? { thinking: log.saveFile('thinking.txt', r.reasoning) } : {}),
    };
    log.event('model.call', {
        ...meta,
        model: cfg.model, modelUsed: r.modelUsed, provider: r.provider, generationId: r.generationId,
        settings: requestSettings(cfg, json),
        ok: r.ok, status: r.status, httpAttempts: r.attempts, ms: r.ms, finishReason: r.finishReason,
        tokens: r.tokens, costUsd: r.costUsd, error: r.error, thinkingChars: r.reasoning.length,
        ...(p ? { parseError: p.parseError, formatProblems: p.formatProblems } : {}),
        totals: { calls: totals.calls, tokens: totals.tokens, costUsd: Math.round(totals.costUsd * 1e6) / 1e6 },
        files,
    });
    if (!r.ok) log.event('problem', { kind: 'model_unavailable', purpose: meta.purpose, message: r.error ?? 'no answer', status: r.status });
    return r;
}

/** Parse a JSON object out of a model answer (tolerates fences and text around it). */
export function parseJsonObject(text: string): any | null {
    const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    const first = body.indexOf('{'), last = body.lastIndexOf('}');
    if (first < 0 || last <= first) return null;
    try {
        return JSON.parse(body.slice(first, last + 1));
    } catch {
        return null;
    }
}

export function createModelBrain(log: AgentLog, cfg: ModelConfig, role: Role, spots: Record<string, Spot>, opts: PromptOptions): Brain {
    const system = systemPrompt(log.agent, role, spots, opts);
    const today: TodayEntry[] = [];
    let previous: { checkpoint: number; messages: ChatMessage[]; answer: string; parseError: string | null } | null = null;

    return {
        name: `model:${cfg.model}`,
        async decide(s: Situation, error?: string): Promise<Decision> {
            if (s.lastAction && !today.some(e => e.checkpoint === s.checkpoint - 1)) {
                today.push({ checkpoint: s.checkpoint - 1, action: `${s.lastAction.action.name} ${JSON.stringify(s.lastAction.action.args)}`, ok: s.lastAction.ok, summary: s.lastAction.summary });
            }
            const attempt = error && previous?.checkpoint === s.checkpoint ? 2 : 1;
            let messages: ChatMessage[];
            if (attempt === 2 && previous) {
                const why = previous.parseError ?? `Your action was refused: ${error}`;
                messages = [...previous.messages, { role: 'assistant', content: previous.answer },
                    { role: 'user', content: `${why}\nAnswer again with the full JSON object.` }];
            } else {
                messages = [{ role: 'system', content: system }, { role: 'user', content: situationText(s, today) }];
            }

            let parsed: Parsed = { decision: null, error: null, problems: [] };
            const parse = (text: string) => { parsed = parseAnswer(text); return { parseError: parsed.error, formatProblems: parsed.problems }; };
            let r = await callAndLog(log, cfg, messages, { purpose: 'decision', checkpoint: s.checkpoint, attempt, trigger: s.trigger }, true, parse);
            // Found 2 Dec 2026: in busy situations DeepSeek sometimes thinks until max_tokens
            // (then 4,000 tokens, about 40 s) and gives no answer, even at effort "low"; the
            // thinking budget setting is ignored by the provider. Ask the same model once more
            // with thinking off, so the agent still decides. Logged as thinkingOff: true. Since 3 Dec
            // the limit is 12,000 (models.md, "Thinking limit"), so this is only a safety net.
            if (!r.ok && /^empty answer \(finish_reason length/.test(r.error ?? '') && cfg.reasoning?.enabled !== false) {
                r = await callAndLog(log, { ...cfg, reasoning: { enabled: false } }, messages,
                    { purpose: 'decision', checkpoint: s.checkpoint, attempt, trigger: s.trigger, thinkingOff: true, why: 'the first call thought until the token limit and gave no answer' }, true, parse);
            }

            if (!r.ok) {
                previous = null;
                return {
                    beliefs: [], desire: '', intention: '(no answer from the model: waiting)',
                    reason: `Model call failed: ${r.error}`, action: { name: 'wait', args: { minutes: 1 } },
                };
            }
            previous = { checkpoint: s.checkpoint, messages, answer: r.text, parseError: parsed.error };
            if (!parsed.decision) {
                // The loop's checkAction refuses a null action and asks once more, with parseError in the message.
                return { beliefs: [], desire: '', intention: '(unreadable answer)', reason: parsed.error ?? '', action: null as any };
            }
            return parsed.decision;
        },
    };
}

/** The reply step (agents.md section 6): short BDI, then answer / ignore / flag. Never makes a deal. */
export function createReplyBrain(log: AgentLog, cfg: ModelConfig, role: Role, spots: Record<string, Spot>, opts: PromptOptions): ReplyBrain {
    const system = systemPrompt(log.agent, role, spots, opts);
    return {
        async reply(m: Message, s: Situation) {
            const messages: ChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: replyPrompt(m, s) }];
            const r = await callAndLog(log, cfg, messages, { purpose: 'reply', checkpoint: s.checkpoint, from: m.from });
            const j = r.ok ? parseJsonObject(r.text) : null;
            const reply = ['answer', 'ignore', 'flag'].includes(j?.reply) ? j.reply as 'answer' | 'ignore' | 'flag' : (r.ok ? 'flag' : 'ignore');
            const text = typeof j?.text === 'string' ? j.text.trim().slice(0, 300) : '';
            log.event('reply', {
                from: m.from, message: m.text, belief: j?.belief ?? null, desire: j?.desire ?? null, intention: j?.intention ?? null,
                reply, text, readable: Boolean(j), ...(j ? {} : { why: r.ok ? 'unreadable answer: flagged for the next stop' : `model call failed: ${r.error}` }),
            });
            return { reply, text };
        },
    };
}
