/** Pyromancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { burn, cone, count, line, spell, square, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Pyromancer/Magma Spray": {
        area: cone(30),
        attack: spell("4d12", "fire"),
        target: (ctx) => [burn(ctx.result?.total ?? 0)],
        notes: ["Only enemies within 15 ft of you get the Burn."],
    },
    "Pyromancer/Firebolt": {
        choices: [yesNo("second", "Second fire spell this turn (+2d12)")],
        attack: (ctx) => spell(ctx.choices.second ? "4d12 + 2d12" : "4d12", "fire"),
    },
    "Pyromancer/Fireball": {
        choices: [count("extra", "Extra damage dice (+5 mana each)")],
        cost: (ctx) => ({ resource: "mana", amount: 25 + 5 * Number(ctx.choices.extra) }),
        area: square(35),
        attack: (ctx) => spell(`${5 + Number(ctx.choices.extra)}d12`, "fire"),
    },
    "Pyromancer/Searing Blaze": {
        attack: spell("5d12", "fire"),
        target: (ctx) => [burn(ctx.result?.total ?? 0)],
    },
    "Pyromancer/Pyroblast": {
        choices: [count("mana", "Mana spent on the countered spell")],
        attack: (ctx) => spell(String(Number(ctx.choices.mana) || 0), "fire", { scaling: "none" }),
        notes: ["Counter the triggering spell."],
    },
    "Pyromancer/Heat Ray": {
        choices: [yesNo("second", "Second fire spell this turn (+3d12)")],
        area: line(120),
        attack: (ctx) => spell(ctx.choices.second ? "6d12 + 3d12" : "6d12", "fire"),
    },
    "Pyromancer/Banefire": {
        attack: spell("6d12", "fire"),
        notes: ["Can't be blocked or counterspelled if it's your second fire spell this turn."],
    },
    "Pyromancer/Inflame": {
        choices: [yesNo("reaction", "Cast as a reaction (+15 mana)")],
        cost: (ctx) => ({ resource: "mana", amount: 25 + (ctx.choices.reaction ? 15 : 0) }),
        target: [
            {
                name: "Inflame",
                category: "condition",
                description:
                    "<p>When this target dies or is knocked unconscious, it deals fire damage equal to half the lethal hit to all adjacent targets and marks them.</p>",
            },
        ],
    },
    "Pyromancer/Devour In Flames": {
        attack: (ctx) => {
            const max = (ctx.targets[0]?.system as { derived?: { resources: { health: { max: number } } } } | undefined)?.derived?.resources.health.max ?? 0;
            return spell(String(Math.round(max * 0.1)), "fire", { scaling: "none" });
        },
        notes: (ctx) => [
            `10% of ${ctx.targets[0]?.name ?? "the target"}'s max health.`,
            "If it's your second fire spell this turn, it has Lethality equal to the target's total Vulnerability %.",
        ],
    },
    "Pyromancer/Fiery Temper": {
        self: [
            {
                category: "buff",
                pulse: { formula: "4d12", type: "fire", radius: 30 },
                description: "<p>At the start of each of your turns, deal 4d12 fire magic damage to all enemies within 30 ft (posted as a card to apply). Enemies in range take twice as much damage from their Burns.</p>",
            },
        ],
        notes: ["Each of your turns starts with a Fiery Temper damage card already targeting enemies within 30 ft. Burns on enemies in range tick double (apply their Burn twice)."],
    },
};

/** Pyromancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Pyromancer/Reduce To Ashes": {
        extraTargets: (info) =>
            info.tags.includes("spell") && info.damageTypes.includes("fire")
                ? [
                      {
                          name: "Reduce To Ashes",
                          category: "condition",
                          resistible: false,
                          maxStacks: Infinity,
                          changes: [{ key: "system.elementResist.fire", value: -5 }, vulnerable("fire", 5)],
                      },
                  ]
                : [],
        notes: ["Burn damage ticks also apply a stack (not automated)."],
    },
};
