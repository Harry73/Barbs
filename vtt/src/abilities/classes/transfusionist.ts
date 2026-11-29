/** Transfusionist abilities. See ../catalog.ts for conventions. */
import { bleed, count, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Transfusionist/Corrupting Parasite": {
        choices: [count("current", "Organism's current health"), count("max", "Organism's max health")],
        attack: (ctx) => strike(String(Math.floor(Number(ctx.choices.current) / 2)), { scaling: "none" }),
        target: (ctx) => [bleed(String(Math.floor(Number(ctx.choices.max) / 5)))],
    },
    "Transfusionist/Restoring Parasite": {
        choices: [count("max", "Organism's max health")],
        heal: (ctx) => ({ formula: String(Number(ctx.choices.max) || 0) }),
        notes: ["For the duration (concentration, held by the ally), the ally can cast the organism's abilities using their own stats, buffs, and gear."],
    },
};
