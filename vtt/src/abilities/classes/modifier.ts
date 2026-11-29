/** Modifier abilities. See ../catalog.ts for conventions. */
import { stat, statPercent, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Modifier/Basic Voltron Chassis": {
        summon: {
            name: "Voltron",
            img: "icons/creatures/magical/construct-iron-stomping-yellow.webp",
            stats: { health: 30, speed: 30 },
            description: "Deployed or recalled as a free action. If it would die, it returns to your inventory instead, losing 2 augmentations.",
            actions: [{ name: "Strike", action: "Major Action", description: "Melee attack for 2d10 physical damage." }],
        },
        summonActions: { Strike: { attack: strike("2d10", { scaling: "none" }) } },
    },
    "Modifier/Voltron Heart": {
        target: [
            {
                name: "Voltron Heart",
                category: "buff",
                changes: [statPercent("health", 200), stat("healthRegen", 100)],
                description: "<p>+200% Health and +100% Health Regeneration; maximum Health can't be decreased.</p>",
            },
        ],
    },
};
