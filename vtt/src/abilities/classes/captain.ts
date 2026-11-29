/** Captain abilities. See ../catalog.ts for conventions. */
import { around, damageIncrease, strike, vulnerable } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Captain/Inspirational Speech": {
        area: around(50, "allies"),
        target: (ctx) => [{ category: "buff", duration: "start of your next turn", modifiers: [damageIncrease(ctx.scale(100))] }],
        notes: ["Standing Orders (Follow The Leader): allies cast a buff ability."],
    },
    "Captain/Blitzkrieg": {
        attack: strike("5d10"),
        notes: [
            "An ally within 50 ft may dash adjacent to you as a free reaction, then use their reaction for a physical melee attack ability.",
            "Standing Orders: allies cast a physical, melee, attack ability.",
        ],
    },
    "Captain/Fire At Will": {
        attack: strike("6d10"),
        notes: [
            "You may dash up to 25 ft before or after. An ally may Weapon Swap as a free reaction, then use their reaction for a ranged attack ability.",
            "Standing Orders: allies cast a physical, ranged, attack ability.",
        ],
    },
    "Captain/Bunker Down": {
        area: around(50, "allies"),
        target: [{ name: "Bunker Down", category: "buff", duration: "end of target's next turn", changes: [vulnerable("all", -100)], description: "<p>Invulnerable to damage until the end of your turn (or until the Captain's concentration breaks). Your next Move Action becomes a Major Action.</p>" }],
        notes: ["Each cast gains +25% chance to fail. Standing Orders: allies quaff a potion or apply poison to their weapons."],
    },
};
