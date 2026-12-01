// Live game state of each agent, read through the gateway in "observe" mode:
// the dashboard sees what the bot sees, but never controls it, so the agent
// script (the one controller) is not disturbed. Reconnects by itself.

import fs from 'fs';
import path from 'path';
import { BotSDK } from '../../sdk/index';
import type { BotWorldState } from '../../sdk/types';
import { REPO_ROOT } from '../logger/log';

export function readBotEnv(name: string): Record<string, string> {
    const file = path.join(REPO_ROOT, 'bots', name, 'bot.env');
    const env: Record<string, string> = {};
    if (!fs.existsSync(file)) return env;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
        if (m?.[1]) env[m[1]] = m[2] ?? '';
    }
    return env;
}

export class LiveBot {
    sdk: BotSDK | null = null;
    connected = false;
    lastError: string | null = null;
    private stopped = false;

    constructor(readonly name: string, readonly mode: 'observe' | 'control' = 'observe') {}

    async start() {
        const env = readBotEnv(this.name);
        if (!env.PASSWORD) {
            this.lastError = `no bots/${this.name}/bot.env`;
            return;
        }
        while (!this.stopped) {
            try {
                this.sdk = new BotSDK({
                    botUsername: this.name,
                    password: env.PASSWORD,
                    gatewayUrl: env.GATEWAY_URL || 'ws://localhost:7780',
                    connectionMode: this.mode,
                    autoLaunchBrowser: false, // never open a browser from here
                    autoReconnect: true,
                    showChat: false,
                });
                await this.sdk.connect();
                this.connected = true;
                this.lastError = null;
                return; // the SDK reconnects by itself from here on
            } catch (e: any) {
                this.connected = false;
                this.lastError = String(e?.message ?? e);
                try { this.sdk?.disconnect(); } catch { /* ignore */ }
                await new Promise(r => setTimeout(r, 5000));
            }
        }
    }

    state(): BotWorldState | null {
        try {
            const s = this.sdk?.getState() ?? null;
            return s && s.inGame && s.player ? s : null;
        } catch {
            return null;
        }
    }

    /** Age of the last state the gateway sent, in ms (null = none). */
    stateAge(): number | null {
        try {
            const age = (this.sdk as any)?.getStateAge?.();
            return typeof age === 'number' ? age : null;
        } catch {
            return null;
        }
    }

    stop() {
        this.stopped = true;
        try { this.sdk?.disconnect(); } catch { /* ignore */ }
    }
}
