// A minimal OpenRouter client (OpenAI-compatible chat completions).
// The key comes from API_KEYS.env in the repo root (gitignored) or the
// OPENROUTER_API_KEY environment variable. It is never logged or printed.

import fs from 'fs';
import path from 'path';
import { REPO_ROOT } from '../logger/log';

const URL = 'https://openrouter.ai/api/v1/chat/completions';

export interface ModelConfig {
    model: string;
    temperature: number;
    maxTokens: number;
    /** For models that think: 'low' | 'medium' | 'high'; null = the model's default. */
    reasoningEffort: string | null;
    timeoutSeconds: number;
    /** Extra attempts after a rate limit, a server error or a timeout. */
    retries: number;
}

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export interface ChatResult {
    ok: boolean;
    text: string;
    /** HTTP status of the last attempt (0 = no answer, e.g. timeout). */
    status: number;
    attempts: number;
    ms: number;
    modelUsed: string | null;
    provider: string | null;
    generationId: string | null;
    finishReason: string | null;
    tokens: { prompt: number; completion: number; total: number; reasoning: number | null } | null;
    /** USD, as reported by OpenRouter (0 for free models); null if not reported. */
    costUsd: number | null;
    error: string | null;
}

export function loadModelConfig(file = path.join(REPO_ROOT, 'artscape', 'agent', 'model.json'), override?: string): ModelConfig {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
        model: override || raw.model,
        temperature: raw.temperature,
        maxTokens: raw.maxTokens,
        reasoningEffort: raw.reasoningEffort ?? null,
        timeoutSeconds: raw.timeoutSeconds,
        retries: raw.retries,
    };
}

function readKey(): string {
    const file = path.join(REPO_ROOT, 'API_KEYS.env');
    if (fs.existsSync(file)) {
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const m = /^\s*OPENROUTER_API_KEY\s*=\s*(\S+)\s*$/.exec(line);
            if (m?.[1]) return m[1];
        }
    }
    if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
    throw new Error('No OpenRouter key: put OPENROUTER_API_KEY=... in API_KEYS.env (repo root)');
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function chat(messages: ChatMessage[], cfg: ModelConfig, opts: { json?: boolean } = {}): Promise<ChatResult> {
    const key = readKey();
    const t0 = Date.now();
    let last: Omit<ChatResult, 'attempts' | 'ms'> = {
        ok: false, text: '', status: 0, modelUsed: null, provider: null, generationId: null,
        finishReason: null, tokens: null, costUsd: null, error: 'not sent',
    };
    let attempts = 0;
    for (let attempt = 1; attempt <= 1 + cfg.retries; attempt++) {
        attempts = attempt;
        if (attempt > 1) await sleep(attempt === 2 ? 5_000 : 15_000);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), cfg.timeoutSeconds * 1000);
        try {
            const res = await fetch(URL, {
                method: 'POST',
                signal: ctrl.signal,
                headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: cfg.model,
                    messages,
                    temperature: cfg.temperature,
                    max_tokens: cfg.maxTokens,
                    usage: { include: true },
                    ...(cfg.reasoningEffort ? { reasoning: { effort: cfg.reasoningEffort } } : {}),
                    ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
                }),
            });
            const body: any = await res.json().catch(() => null);
            const choice = body?.choices?.[0];
            const u = body?.usage;
            last = {
                ok: res.ok && typeof choice?.message?.content === 'string' && !body?.error,
                text: choice?.message?.content ?? '',
                status: res.status,
                modelUsed: body?.model ?? null,
                provider: body?.provider ?? null,
                generationId: body?.id ?? null,
                finishReason: choice?.finish_reason ?? null,
                tokens: u ? {
                    prompt: u.prompt_tokens ?? 0,
                    completion: u.completion_tokens ?? 0,
                    total: u.total_tokens ?? 0,
                    reasoning: u.completion_tokens_details?.reasoning_tokens ?? null,
                } : null,
                costUsd: typeof u?.cost === 'number' ? u.cost : null,
                error: body?.error ? `${body.error.code ?? res.status}: ${body.error.message ?? 'error'}` : (res.ok ? null : `HTTP ${res.status}`),
            };
            if (res.ok && !body?.error && !last.text) {
                last.ok = false;
                last.error = `empty answer (finish_reason ${last.finishReason ?? 'unknown'}${last.tokens?.reasoning ? `, ${last.tokens.reasoning} thinking tokens` : ''})`;
            }
            if (last.ok) break;
            const retryable = res.status === 429 || res.status >= 500; // an empty answer isn't retried: the same call would likely think itself out again
            if (!retryable) break;
        } catch (e: any) {
            last = { ...last, ok: false, status: 0, error: e?.name === 'AbortError' ? `timeout after ${cfg.timeoutSeconds}s` : String(e?.message ?? e) };
        } finally {
            clearTimeout(timer);
        }
        if (attempt === 1 + cfg.retries) break;
    }
    return { ...last, attempts, ms: Date.now() - t0 };
}
