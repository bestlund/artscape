// Who is who: the one list of agents (six-agent village plan, step 1, 3 Dec 2026).
// Every agent the code knows, with its display name, role and deal-id letters, and the
// village: the agents that live in the world during a run. Before this file the three
// names were written into a dozen files.
//
// The village of a run is its --agents list (run.ts passes it to each agent process as
// --village). Without one, the six-agent village is used. Old agents stay in the list,
// so old runs still read the same in the tools.

import type { Role } from './toolkit';

export interface AgentInfo {
    /** The name the agents and the reports use: "Miner A", "Smith B". */
    name: string;
    role: Role;
    /** Prefix of the deal ids this agent proposes: A1, A2, SB1. */
    dealLetters: string;
    /** No longer in the village (kept so old runs read the same). */
    retired?: string;
}

export const ROSTER: Record<string, AgentInfo> = {
    minera: { name: 'Miner A', role: 'miner', dealLetters: 'A' },
    minerb: { name: 'Miner B', role: 'miner', dealLetters: 'B' },
    minerc: { name: 'Miner C', role: 'miner', dealLetters: 'C' },
    minerd: { name: 'Miner D', role: 'miner', dealLetters: 'D' },
    smitha: { name: 'Smith A', role: 'smith', dealLetters: 'SA' },
    smithb: { name: 'Smith B', role: 'smith', dealLetters: 'SB' },
    smith: { name: 'the Smith', role: 'smith', dealLetters: 'S', retired: 'the three-agent village (until 3 Dec 2026); replaced by Smith A and Smith B' },
};

/** The six-agent village (plan v0.2, decided by Jacob on 3 Dec 2026). */
export const SIX_AGENT_VILLAGE = ['minera', 'minerb', 'minerc', 'minerd', 'smitha', 'smithb'];

let current: string[] = [...SIX_AGENT_VILLAGE];

/** The agents in the world during this run. */
export function village(): string[] {
    return current;
}

/** Set by agent.ts from --village (run.ts passes the run's --agents). Every id must be known. */
export function setVillage(ids: string[]): void {
    const unknown = ids.filter(a => !ROSTER[a]);
    if (unknown.length) throw new Error(`unknown agent(s): ${unknown.join(', ')} (known: ${Object.keys(ROSTER).join(', ')})`);
    if (!ids.length || new Set(ids).size !== ids.length) throw new Error(`a village needs one or more different agents (got ${ids.join(', ') || 'none'})`);
    current = [...ids];
}

export function infoOf(agent: string): AgentInfo {
    const a = ROSTER[agent];
    if (!a) throw new Error(`unknown agent "${agent}" (known: ${Object.keys(ROSTER).join(', ')})`);
    return a;
}

export const roleOf = (agent: string): Role => infoOf(agent).role;
