/** Amplifier abilities. See ../catalog.ts for conventions. */
import { damageIncrease, stat, statPercent } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Amplifier/Improved Aggression": {
        target: (ctx) => [{ category: "buff", modifiers: [damageIncrease(ctx.scale(25), { rollType: "physical", damageType: "physical" })] }],
        notes: ["The target may spend 30 HP as a free action to give its next attack another +25% physical damage."],
    },
    "Amplifier/Enhanced Vigor": {
        target: (ctx) => [{ category: "buff", changes: [statPercent("health", ctx.scale(25))] }],
        notes: [
            "Current HP rises by the same amount (and falls when it ends): adjust by hand. The target may convert stamina/mana into HP as a free action.",
        ],
    },
    "Amplifier/Refined Agility": {
        target: (ctx) => [{ category: "buff", changes: [stat("speed", ctx.scale(20))] }],
        notes: ["The target may use a second Reaction in a round, losing its next turn's Minor action."],
    },
};
