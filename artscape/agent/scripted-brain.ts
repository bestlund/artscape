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
