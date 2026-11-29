/** Air Duelist abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { note, onHit, spell, square, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Air Duelist/Mistral Bow": {
        self: [{ category: "buff", modifiers: [note("push the target 5 ft away", { rollType: "physical", weapon: "bow" })] }],
    },
    "Air Duelist/Wind Strike": {
        attack: spell("5d8", "air"),
        notes: ["Push the target 10 ft away from you."],
    },
    "Air Duelist/Gale Shot": {
        attack: strike("4d8"),
        notes: ["Dash 10 ft in any direction after the shot."],
    },
    "Air Duelist/Arc of Air": {
        self: (ctx) => [{ category: "buff", modifiers: [onHit(ctx.dice("2d8"), "air", { weapon: "bow" })] }],
    },
    "Air Duelist/Cutting Winds": {
        area: square(25, "all"),
        attack: spell("6d8", "air"),
        target: [status("prone", { resistible: false })],
    },
    "Air Duelist/Zephyr Shot": {
        attack: strike("1d8", { hits: 5 }),
        notes: ["You may change targets between hits. Apply applies all 5 hits to each target, so split hits by hand."],
    },
    "Air Duelist/Bow of Hurricanes": {
        self: [
            {
                category: "buff",
                modifiers: [
                    { type: "convert", rollType: "physical", weapon: "bow", damageType: "air", value: 1 },
                    note("special ammunition has +50% range", { rollType: "physical", weapon: "bow" }),
                ],
            },
        ],
    },
    "Air Duelist/Harassing Whirlwind": {
        attack: spell("4d8", "air"),
        target: [
            {
                category: "condition",
                dot: { formula: "4d8", type: "air" },
                description: "<p>Takes 4d8 air magic damage and is pushed 20 ft at the beginning of each turn.</p>",
            },
        ],
        notes: ["Concentration: remove the effect if concentration breaks. Push the target 20 ft each turn."],
    },
    "Air Duelist/Storm Shot": {
        area: square(25),
        attack: strike("6d8"),
        target: [status("crippled", { duration: "1 minute" })],
        notes: ["Flying enemies take 100% increased damage (apply twice), can't evade this, and are also Knocked Prone."],
    },
};

/** Air Duelist's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Air Duelist/Whirlwind Quiver": {
        resources: [{ key: "arrows", label: "Whirlwind Arrows", max: 2, resetOn: ["combatEnd"] }],
        afterUse: async (info, p) => {
            if (!info.tags.includes("spell") || !info.result?.totals.air) return;
            const { adjustResource } = await import("../../passives/index.ts");
            const delta = await adjustResource(p.actor, "arrows", 1);
            return delta ? [delta] : [];
        },
        notes: ["Once per turn, air spell damage grants an arrow. Bow attacks with one are a free action."],
    },
};
