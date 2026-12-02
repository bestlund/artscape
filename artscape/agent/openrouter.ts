// A minimal OpenRouter client (OpenAI-compatible chat completions).
// The key comes from API_KEYS.env in the repo root (gitignored) or the
// OPENROUTER_API_KEY environment variable. It is never logged or printed.
//
// Every call first checks the spending limit (budget.ts) and throws BudgetError
// when it is reached.

import fs from 'fs';
import path from 'path';
import { REPO_ROOT } from '../logger/log';
import { addLocalSpend, checkBudget } from './budget';

const URL = 'https://openrouter.ai/api/v1/chat/completions';

/** Which provider serves the model (OpenRouter provider routing). */
export interface ProviderPin {
    /** Endpoint tags or provider slugs, e.g. "deepinfra/fp8". Only these are used. */
    only: string[];
    /** false = fail instead of falling back to another provider (the run stays on one setup). */
    allowFallbacks: boolean;
}

/** Thinking settings for models that think. Unset fields use the model's default. */
export interface ReasoningConfig {
    /** false = ask the model not to think (hybrid models). */
    enabled?: boolean;
    /** 'minimal' | 'low' | 'medium' | 'high'. Ignored when maxTokens is set. */
    effort?: string;
    /** Thinking budget in tokens (where the provider supports it). */
    maxTokens?: number;
}

export interface ModelConfig {
    model: string;
    temperature: number;
    maxTokens: number;
    reasoning: ReasoningConfig | null;
    provider: ProviderPin | null;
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
    /** The model's thinking, when the provider returns it ('' if none). */
    reasoning: string;
    /** HTTP status of the last attempt (0 = no answer, e.g. timeout). */
    status: number;
    attempts: number;
    ms: number;
    modelUsed: string | null;
    provider: string | null;
    generationId: string | null;
    finishReason: string | null;
    tokens: { prompt: number; completion: number; total: number; reasoning: number | null; cached: number | null } | null;
    /** USD, as reported by OpenRouter (0 for free models); null if not reported. */
    costUsd: number | null;
    error: string | null;
}

/** Model settings from model.json; `overrides` replace single fields (from the command line or a benchmark). */
export function loadModelConfig(file = path.join(REPO_ROOT, 'artscape', 'agent', 'model.json'), overrides: Partial<ModelConfig> & { modelId?: string } = {}): ModelConfig {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const model = overrides.modelId || overrides.model || raw.model;
    // A provider pin belongs to one model: model.json keeps one per model id.
    const pin = raw.providers?.[model] ?? null;
    const reasoning = raw.reasoning?.[model] ?? raw.reasoning?.default ?? null;
    return {
        model,
        temperature: overrides.temperature ?? raw.temperature,
        maxTokens: overrides.maxTokens ?? raw.maxTokens,
        reasoning: overrides.reasoning !== undefined ? overrides.reasoning : reasoning,
        provider: overrides.provider !== undefined ? overrides.provider : pin,
        timeoutSeconds: overrides.timeoutSeconds ?? raw.timeoutSeconds,
        retries: overrides.retries ?? raw.retries,
    };
}

export function readKey(): string {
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

/** The request body (without messages) as sent, for the logs. */
export function requestSettings(cfg: ModelConfig, json: boolean): Record<string, unknown> {
    const reasoning: Record<string, unknown> = {};
    if (cfg.reasoning) {
        if (cfg.reasoning.enabled === false) reasoning.enabled = false;
        else if (cfg.reasoning.maxTokens) reasoning.max_tokens = cfg.reasoning.maxTokens;
        else if (cfg.reasoning.effort) reasoning.effort = cfg.reasoning.effort;
    }
    return {
        model: cfg.model,
        temperature: cfg.temperature,
        max_tokens: cfg.maxTokens,
        usage: { include: true },
        ...(Object.keys(reasoning).length ? { reasoning } : {}),
        ...(cfg.provider ? { provider: { only: cfg.provider.only, allow_fallbacks: cfg.provider.allowFallbacks, require_parameters: true } } : {}),
        ...(json ? { response_format: { type: 'json_object' } } : {}),
    };
}

export async function chat(messages: ChatMessage[], cfg: ModelConfig, opts: { json?: boolean } = {}): Promise<ChatResult> {
    const key = readKey();
    await checkBudget(key); // throws BudgetError at the limit
    const t0 = Date.now();
    let last: Omit<ChatResult, 'attempts' | 'ms'> = {
        ok: false, text: '', reasoning: '', status: 0, modelUsed: null, provider: null, generationId: null,
        finishReason: null, tokens: null, costUsd: null, error: 'not sent',
    };
    let attempts = 0;
    const settings = requestSettings(cfg, Boolean(opts.json));
    for (let attempt = 1; attempt <= 1 + cfg.retries; attempt++) {
        attempts = attempt;
        if (attempt > 1) await sleep(attempt === 2 ? 5_000 : 15_000);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), cfg.timeoutSeconds * 1000);
        try {
            const res = await fetch(URL, {
                method: 'POST',
                signal: ctrl.signal,
                headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'ArtScape (local research)' },
                body: JSON.stringify({ ...settings, messages }),
            });
            const body: any = await res.json().catch(() => null);
            const choice = body?.choices?.[0];
            const u = body?.usage;
            const msg = choice?.message ?? {};
            const reasoningText = typeof msg.reasoning === 'string' ? msg.reasoning
                : Array.isArray(msg.reasoning_details) ? msg.reasoning_details.map((d: any) => d?.text ?? d?.summary ?? '').join('\n') : '';
            last = {
                ok: res.ok && typeof msg.content === 'string' && !body?.error,
                text: msg.content ?? '',
                reasoning: reasoningText,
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
                    cached: u.prompt_tokens_details?.cached_tokens ?? null,
                } : null,
                costUsd: typeof u?.cost === 'number' ? u.cost : null,
                error: body?.error ? `${body.error.code ?? res.status}: ${body.error.message ?? 'error'}` : (res.ok ? null : `HTTP ${res.status}`),
            };
            addLocalSpend(last.costUsd);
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
