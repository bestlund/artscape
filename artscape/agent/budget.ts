// Spending limit for model calls, shared by every process (agents, benchmarks).
//
// The limit lives in runs/budget.json (gitignored), e.g.
//   { "limitUsd": 5, "baselineUsd": 0.0027, "since": "2026-12-02T01:35", "note": "overnight 2 Dec" }
// "Spent" = OpenRouter's own total_usage for the account minus baselineUsd, so
// every process sees the same number, including spend by processes that have
// already exited. OpenRouter's counter can lag a few seconds behind, so calls
// made by this process since the last check are added on top.
//
// Before every model call, checkBudget() throws BudgetError when the limit is
// reached. The agent loop lets BudgetError through (like LogWriteError), so the
// run stops cleanly instead of carrying on without a brain. No budget file = no
// limit (a warning is printed once).

import fs from 'fs';
import path from 'path';
import { REPO_ROOT } from '../logger/log';

export class BudgetError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BudgetError';
    }
}

export interface Budget {
    limitUsd: number;
    baselineUsd: number;
    since: string;
    note?: string;
}

export const BUDGET_FILE = path.join(REPO_ROOT, 'runs', 'budget.json');
const CHECK_EVERY_MS = 20_000;

let warned = false;
let lastCheck = 0;
let lastUsage = 0;
let localSinceCheck = 0;

export function readBudget(): Budget | null {
    if (!fs.existsSync(BUDGET_FILE)) return null;
    const b = JSON.parse(fs.readFileSync(BUDGET_FILE, 'utf8'));
    if (typeof b.limitUsd !== 'number' || typeof b.baselineUsd !== 'number') throw new Error(`${BUDGET_FILE}: needs limitUsd and baselineUsd (numbers)`);
    return b;
}

/** The account's total spend on OpenRouter (USD), from /api/v1/credits. */
export async function accountUsage(key: string): Promise<number> {
    const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    const j: any = await r.json();
    const u = j?.data?.total_usage;
    if (typeof u !== 'number') throw new Error(`OpenRouter /credits gave no total_usage (HTTP ${r.status})`);
    return u;
}

/** Spent so far against the budget, in USD (null = no budget file). */
export async function spent(key: string, force = false): Promise<{ spentUsd: number; limitUsd: number } | null> {
    const b = readBudget();
    if (!b) return null;
    if (force || Date.now() - lastCheck > CHECK_EVERY_MS) {
        lastUsage = await accountUsage(key);
        lastCheck = Date.now();
        localSinceCheck = 0;
    }
    return { spentUsd: lastUsage - b.baselineUsd + localSinceCheck, limitUsd: b.limitUsd };
}

/** Throws BudgetError if the limit is reached. Call before every model call. */
export async function checkBudget(key: string): Promise<void> {
    let s;
    try {
        s = await spent(key);
    } catch (e: any) {
        // OpenRouter's counter is unreachable: go on, but only while our own count is clearly below the limit.
        console.warn(`[budget] could not read OpenRouter usage: ${e?.message ?? e}`);
        const b = readBudget();
        if (b && lastCheck && lastUsage - b.baselineUsd + localSinceCheck >= b.limitUsd) throw new BudgetError(`Spending limit reached (${b.limitUsd} USD)`);
        return;
    }
    if (!s) {
        if (!warned) console.warn(`[budget] no ${path.relative(REPO_ROOT, BUDGET_FILE)}: model calls have no spending limit`);
        warned = true;
        return;
    }
    if (s.spentUsd >= s.limitUsd) {
        throw new BudgetError(`Spending limit reached: ${s.spentUsd.toFixed(4)} of ${s.limitUsd} USD spent (runs/budget.json)`);
    }
}

/** Count a call's cost until the next OpenRouter check. */
export function addLocalSpend(usd: number | null): void {
    if (usd) localSinceCheck += usd;
}
