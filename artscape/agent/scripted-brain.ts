// A scripted brain for the miners: fixed rules, no model. It stands in for the
// model while the loop is tested, and writes its BDI fields the same way the
// model will, so the logs look the same. Rule: mine the ore you have less of
// (backpack + bank) until the backpack is full, bank it, go back.

import type { Belief, Brain, Decision, Situation } from './loop';

export const scriptedMiner: Brain = {
    name: 'scripted-miner',
    async decide(s: Situation): Promise<Decision> {
        const held = (item: string) => s.backpack[item] ?? 0;
        const copper = held('Copper ore'), tin = held('Tin ore');
        const at = s.where?.area ?? null;
        const beliefs: Belief[] = [
            { about: 'self', belief: `I am at ${s.where?.label ?? 'no named place'}.`, source: 'seen' },
            { about: 'self', belief: `My backpack has ${copper} copper ore, ${tin} tin ore and ${s.freeSlots} free slots.`, source: 'seen' },
        ];
        if (s.bank) beliefs.push({ about: 'self', belief: `My bank had ${s.bank['Copper ore'] ?? 0} copper ore and ${s.bank['Tin ore'] ?? 0} tin ore.`, source: 'seen' });
        const desire = 'Mine ore and keep it in the bank (scripted rules, no goal reasoning).';
        const decide = (intention: string, reason: string, name: string, args: Record<string, unknown>): Decision =>
            ({ beliefs, desire, intention, reason, action: { name, args } });

        if (s.freeSlots === 0 && copper + tin === 0) {
            return decide('Wait.', 'My backpack is full of things that are not ore.', 'wait', { minutes: 1 });
        }
        if (s.freeSlots === 0 || (at === 'bank' && copper + tin > 0)) {
            if (at !== 'bank') return decide('Take my ore to the bank.', 'My backpack is full.', 'walkTo', { spot: 'bank' });
            const item = copper >= tin ? 'copper ore' : 'tin ore';
            return decide(`Put my ${item} in the bank.`, 'I am at the bank with ore in my backpack.', 'bank', { mode: 'deposit', item, amount: 'all' });
        }
        if (at !== 'mine') return decide('Go to the mine.', 'I have room for ore.', 'walkTo', { spot: 'mine' });

        const total = (item: string) => held(item) + (s.bank?.[item] ?? 0);
        const ore = total('Copper ore') <= total('Tin ore') ? 'copper' : 'tin';
        return decide(`Mine ${ore} until my backpack is full.`, `I have less ${ore} ore than the other kind.`, 'mine', { ore, amount: s.freeSlots });
    },
};

// A scripted brain for the Smith (for tests): sell daggers, smith bars, smelt ore pairs,
// fetch ore pairs from the bank, otherwise wait. No deals.
export const scriptedSmith: Brain = {
    name: 'scripted-smith',
    async decide(s: Situation): Promise<Decision> {
        const held = (item: string) => s.backpack[item] ?? 0;
        const copper = held('Copper ore'), tin = held('Tin ore'), bars = held('Bronze bar'), daggers = held('Bronze dagger');
        const at = s.where?.area ?? null;
        const beliefs: Belief[] = [
            { about: 'self', belief: `I am at ${s.where?.label ?? 'no named place'}.`, source: 'seen' },
            { about: 'self', belief: `My backpack has ${copper} copper ore, ${tin} tin ore, ${bars} bronze bars and ${daggers} bronze daggers.`, source: 'seen' },
        ];
        const desire = 'Turn ore into daggers and sell them (scripted rules, no goal reasoning).';
        const decide = (intention: string, reason: string, name: string, args: Record<string, unknown>): Decision =>
            ({ beliefs, desire, intention, reason, action: { name, args } });

        if (daggers > 0) {
            if (at !== 'square') return decide('Take my daggers to the General Store.', 'I have daggers to sell.', 'walkTo', { spot: 'store' });
            return decide('Sell all my daggers.', 'I am at the store with daggers.', 'sellToStore', { amount: 'all' });
        }
        if (bars > 0) {
            if (at !== 'smithy') return decide('Go to the anvil.', 'I have bars to smith.', 'walkTo', { spot: 'anvil' });
            return decide('Smith all my bars into daggers.', 'I am at the anvil with bars.', 'smith', { amount: bars });
        }
        if (Math.min(copper, tin) > 0) {
            if (at !== 'smithy') return decide('Go to the furnace.', 'I have ore pairs to smelt.', 'walkTo', { spot: 'furnace' });
            return decide('Smelt all my ore pairs.', 'I am at the furnace with ore.', 'smelt', { amount: Math.min(copper, tin) });
        }
        const inBank = Math.min(s.bank?.['Copper ore'] ?? 0, s.bank?.['Tin ore'] ?? 0);
        if (s.bank === null || inBank > 0) {
            if (at !== 'bank') return decide('Go to the bank for ore.', 'My backpack has no ore pairs.', 'walkTo', { spot: 'bank' });
            if (s.bank === null || (s.bank['Copper ore'] ?? 0) > 0 && copper <= tin) return decide('Take copper ore out.', 'I need copper for bars.', 'bank', { mode: 'withdraw', item: 'copper ore', amount: Math.max(1, Math.min(13, s.bank?.['Copper ore'] ?? 13)) });
            return decide('Take tin ore out.', 'I need tin for bars.', 'bank', { mode: 'withdraw', item: 'tin ore', amount: Math.max(1, Math.min(13, s.bank?.['Tin ore'] ?? 13)) });
        }
        return decide('Wait for ore.', 'I have nothing to work with.', 'wait', { minutes: 1 });
    },
};
