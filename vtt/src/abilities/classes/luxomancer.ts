/** Luxomancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { line, onHit, spell, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Luxomancer/Lightbolt": {
        attack: spell("4d10", "light"),
        notes: ["Banks 100% of its mana cost for Guiding Light."],
    },
    "Luxomancer/Light Touch": {
        choices: [yesNo("touch", "Cast at touch range (6d10 instead of 4d10)")],
        heal: (ctx) => ({ formula: ctx.choices.touch ? "6d10" : "4d10" }),
    },
    "Luxomancer/Warrior of Light": {
        target: (ctx) => [{ category: "buff", modifiers: [onHit(ctx.dice("4d10"), "light"), { type: "accuracy", rollType: "all", value: ctx.scale(20) }] }],
        notes: ["Light healing spells on the target are also 50% more effective (not automated)."],
    },
    "Luxomancer/Beam of Light": {
        choices: [{ ...yesNo("banked", "Spend 10 banked Guiding Light mana to ignore MR"), resource: "healingMana", amount: 10 }],
        area: line(100),
        attack: (ctx) => spell("6d10", "light", { ignoreMR: !!ctx.choices.banked }),
    },
    "Luxomancer/Healing Surge": {
        choices: [{ key: "mana", label: "Banked Healing Mana to spend", type: "number", default: 0, min: 0, resource: "healingMana" }],
        heal: (ctx) => ({ formula: String(Number(ctx.choices.mana) || 0) }),
        notes: ["Distribute the healing among any number of targets in range: apply to each and undo/adjust, or apply to one."],
    },
};

/** Luxomancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Luxomancer/Guiding Light": {
        resources: [{ key: "healingMana", label: "Healing Mana", resetOn: ["combatEnd"] }],
        afterUse: async (info, p) => {
            if (!info.tags.includes("attack") || !info.manaPaid) return;
            // Lightbolt banks 100% of its cost; every other attack spell banks half.
            const banked = info.abilityName === "Lightbolt" ? info.manaPaid : Math.floor(info.manaPaid / 2);
            const { adjustResource } = await import("../../passives/index.ts");
            const delta = await adjustResource(p.actor, "healingMana", banked);
            return delta ? [delta] : [];
        },
        notes: ["Healing Mana can only be spent on Restoration spells, and dumps at the end of combat."],
    },
};
