/** Mistguard abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { action, around, blockSpec, cone, count, spell, spend, stat, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Mistguard/Morning Frost": {
        choices: [yesNo("initiative", "Cast when Initiative is rolled (+10 mana)")],
        cost: (ctx) => ({ resource: "mana", amount: 25 + (ctx.choices.initiative ? 10 : 0) }),
        area: around(20, "allies"),
        shielding: { amount: 30 },
    },
    "Mistguard/Annul": {
        choices: [count("mana", "Mana spent on the countered spell")],
        shielding: (ctx) => ({ amount: 2 * (Number(ctx.choices.mana) || 0), self: true }),
        notes: ["Counter the triggering spell."],
    },
    "Mistguard/Silver Armor": {
        self: (ctx) => [{ category: "buff", changes: [stat("ac", ctx.scale(40)), stat("magicResist", ctx.scale(40))] }],
        notes: ["This MR can't be penetrated, and you gain 60% crit resistance if you have none (neither is tracked yet)."],
    },
    "Mistguard/Deep Snow": {
        area: around(20),
        attack: spell("7d8", "ice"),
        notes: ["The affected spaces become deep snow: difficult terrain that can't be dashed through."],
    },
    "Mistguard/Glacial Gust": {
        area: cone(60),
        attack: spell("9d8", "ice"),
        notes: ["Push all targets back to the edge of the cone. Targets can't dash to avoid it."],
    },
    "Mistguard/Mist Screen": {
        choices: [count("conditions", "Conditions on the attacker", undefined, "-5 mana each.")],
        cost: (ctx) => ({ resource: "mana", amount: Math.max(0, 35 - 5 * Number(ctx.choices.conditions)) }),
        notes: ["Block the attack."],
    },
    "Mistguard/Impenetrable Mist": {
        self: (ctx) =>
            ctx.choices.concentrate
                ? [
                      {
                          key: "mist",
                          name: "Impenetrable Mist (concentrating)",
                          category: "",
                          description: "<p>Within the Mist field (20 ft around you when cast), AOE effects that at least partially hit it are completely blocked.</p>",
                          // "Spend 20 mana as a free reaction to block an attack on yourself or an ally."
                          triggers: action("Block", "freeReaction", [spend(20, "mana"), { action: "grantTarget", effect: blockSpec("Impenetrable Mist", 100) }]),
                      },
                  ]
                : [],
        notes: ["Mist field: AOE effects that at least partially hit the field (all spaces within 20 ft) are completely blocked."],
    },
    "Mistguard/Cold Snap": {
        choices: [yesNo("recast", "Recast while concentrating (25 mana, free action)")],
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.recast ? 25 : 50 }),
        area: { shape: "battlefield", affects: "enemies" },
        attack: spell("13d8", "ice"),
        target: [{ name: "Cold Snap (-5 speed)", category: "condition", maxStacks: Infinity, changes: [stat("speed", -5)] }],
        notes: ["Each stack counts as a distinct condition for Eerie Mists."],
    },
    "Mistguard/Cold Shoulder": {
        area: around(20, "allies"),
        target: [{ name: "Cold Shoulder", category: "buff", description: "<p>5 ft aura: enemies entering or leaving it have a 50% chance of becoming Frozen.</p>" }],
        notes: ["When an enemy enters or leaves an ally's aura, roll d100: 50 or less and they're Frozen."],
    },
};

/** Mistguard's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Mistguard/Eerie Mists": {
        notes: ["Conditions you apply also apply an irresistible, non-stacking Weaken of 10% per condition on the target (automatic)."],
    },
};
