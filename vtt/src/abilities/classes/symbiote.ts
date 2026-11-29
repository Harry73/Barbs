/** Symbiote abilities. See ../catalog.ts for conventions. */
import { count, damageIncrease, elementChoice, pick, stat, statPercent, yesNo } from "../helpers.ts";
import { powerSpike, powerSpikeChoices } from "../power-spike.ts";
import type { AbilityAutomation } from "../types.ts";
import { CONDITION_CHOICES } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Symbiote/Strengthen Soul": {
        target: (ctx) => [{ category: "buff", modifiers: [damageIncrease(ctx.scale(50))] }],
        notes: ["The target may use their reaction to make an autoattack."],
    },
    "Symbiote/Strengthen Mind": {
        target: (ctx) => [{ category: "buff", changes: [{ key: "system.skillBonus", value: ctx.scale(30) }] }],
        notes: ["The target may consume 10 minutes of the duration to reroll a skill check."],
    },
    "Symbiote/Strengthen Body": {
        choices: [yesNo("reaction", "Cast as a reaction (+10 mana)")],
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.reaction ? 20 : 10 }),
        target: (ctx) => [{ category: "buff", changes: [statPercent("ac", ctx.scale(40)), statPercent("evasion", ctx.scale(40))] }],
    },
    "Symbiote/Empower Soul": {
        choices: [count("extra", "Extra mana (+2% per mana)")],
        cost: (ctx) => ({ resource: "mana", amount: 20 + Number(ctx.choices.extra) }),
        target: (ctx) => {
            const percent = ctx.scale(20 + 2 * Number(ctx.choices.extra));
            return [
                {
                    category: "buff",
                    modifiers: [{ type: "penetration", rollType: "all", damageType: "allMagic", value: percent }],
                    description: `<p>Attacks ignore ${percent}% MR and evasion (evasion isn't automated).</p>`,
                },
            ];
        },
    },
    "Symbiote/Empower Body": {
        choices: [elementChoice(), yesNo("reaction", "Cast as a reaction (+10 mana)")],
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.reaction ? 30 : 20 }),
        target: (ctx) => [
            {
                category: "buff",
                changes: [stat("magicResist", ctx.scale(20)), { key: `system.elementResist.${String(ctx.choices.element)}`, value: ctx.scale(20) }],
            },
        ],
    },
    "Symbiote/Bolster Soul": {
        target: (ctx) => [
            {
                category: "buff",
                modifiers: [
                    { type: "critChance", rollType: "all", value: ctx.scale(20) },
                    { type: "critDamage", rollType: "all", value: ctx.scale(100) },
                ],
            },
        ],
        notes: ["The ally may end it early as a free reaction to make the triggering attack a crit that can't be reacted to."],
    },
    "Symbiote/Bolster Speed": {
        target: (ctx) => [{ category: "buff", changes: [stat("speed", ctx.scale(30))] }],
        notes: ["The target may consume 10 seconds of the duration to dash 30 ft as a minor action or reaction."],
    },
    "Symbiote/Bolster Body": {
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.reaction ? 40 : 30 }),
        choices: [yesNo("reaction", "Cast as a reaction (+10 mana)"), pick("condition", "Extra CR against", CONDITION_CHOICES)],
        // +20% CR, and another +20% against one condition of your choice.
        target: (ctx) => [
            {
                category: "buff",
                changes: [stat("conditionResist", ctx.scale(20)), { key: `system.conditionResistBonus.${String(ctx.choices.condition)}`, value: ctx.scale(20) }],
            },
        ],
    },
    "Symbiote/Power Spike": {
        // Pick one of your buffs on the target; it's rebuilt at 150% effectiveness with half its time left.
        targetChoices: (caster, targets) => powerSpikeChoices(caster, targets),
        run: (ctx) => powerSpike(ctx),
    },
    "Symbiote/Embolden Soul": {
        target: [{ category: "buff", description: "<p>Loses its Minor Action but gains an extra Major Action each turn. Makes a free attack when this ends.</p>" }],
        notes: ["Concentration."],
    },
    "Symbiote/Embolden Body": {
        target: [{ category: "buff", description: "<p>Loses its Minor Action but gains an extra Reaction each turn. Invulnerable until the end of the turn when this ends.</p>" }],
        notes: ["Concentration."],
    },
};
