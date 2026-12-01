// Named spots an agent can walk to (agents.md section 2), read from the
// "spots" part of artscape/areas.json (the run's own copy, so a run keeps the
// map it started with).

import fs from 'fs';

export interface Spot {
    name: string;
    label: string;
    x: number;
    z: number;
    level: number;
    /** The named area (areas.json) that counts as "being at" this spot. */
    area: string;
}

export function loadSpots(file: string): Record<string, Spot> {
    const json = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const spots: Record<string, Spot> = {};
    for (const [name, s] of Object.entries<any>(json.spots ?? {})) {
        if (!Number.isInteger(s.x) || !Number.isInteger(s.z) || typeof s.area !== 'string') {
            throw new Error(`Spot "${name}" in ${file} needs whole-number x and z and an area name`);
        }
        if (!json.areas?.[s.area]) throw new Error(`Spot "${name}" in ${file} names an unknown area "${s.area}"`);
        spots[name] = { name, label: s.label ?? name, x: s.x, z: s.z, level: s.level ?? 0, area: s.area };
    }
    return spots;
}
