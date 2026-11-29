/** Vastwood Knight abilities. See ../catalog.ts for conventions. */
import { around, count, pick, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

const SOVEREIGNTY = { ...yesNo("sovereignty", "Vastwood Sovereignty active (half cost)"), whileEffect: "Vastwood Sovereignty" };

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Vastwood Knight/Natural Precognition": {
        choices: [
            pick("stat", "Defense", { ac: "AC (+30)", evasion: "Evasion (+30%)", magicResist: "MR (+30%)" }),
            pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" }),
            SOVEREIGNTY,
        ],
        cost: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: ctx.choices.sovereignty ? 15 : 30 }),
        area: around(50, "allies"),
        // +30 of the chosen defense (scaled by buff effectiveness), and it cancels the negatives the bearer's armor puts
        // on that defense: formulas over each bearer's own equipped armor, so it's right for every ally it lands on.
        target: (ctx) => {
            const key = String(ctx.choices.stat);
            return [
                {
                    category: "buff",
                    changes: [
                        { key: `system.stats.${key}.bonus`, value: `${ctx.scale(30)} + @self.armorPenalties.${key}` },
                        { key: `system.stats.${key}.multiplier`, value: `@self.armorPenalties.${key}Percent` },
                    ],
                    description: `<p>+${ctx.scale(30)}${key === "ac" ? "" : "%"} ${key === "ac" ? "AC" : key === "evasion" ? "Evasion" : "MR"}, and armor's penalties to it are ignored.</p>`,
                },
            ];
        },
        notes: ["Out of combat it instead detects whether a statement you doubt is true."],
    },
    "Vastwood Knight/Swordpoint Diplomacy": {
        choices: [pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" }), SOVEREIGNTY],
        cost: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: ctx.choices.sovereignty ? 15 : 30 }),
        attack: strike("6d10"),
        notes: ["The target is marked for the encounter and chooses: attacks against it get +20% damage, or +10% crit chance (stacks)."],
    },
    "Vastwood Knight/Ambient Amelioration": {
        choices: [pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" })],
        cost: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: 50 }),
        area: around(50, "allies"),
        heal: (ctx) => ({ formula: `${Math.max(1, ctx.targets.length)}d20` }),
        notes: ["Each target is also cleansed of a condition of their choice."],
    },
    "Vastwood Knight/Keen Eyed Inquisition": {
        choices: [
            pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" }),
            SOVEREIGNTY,
            count("repeats", "Attacks so far while concentrating (free, +5% crit each)"),
        ],
        cost: (ctx) =>
            Number(ctx.choices.repeats) > 0
                ? null
                : { resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: ctx.choices.sovereignty ? 20 : 40 },
        attack: (ctx) => strike("8d10", { critChance: 5 * Number(ctx.choices.repeats) }),
    },
    "Vastwood Knight/Wallflower Espionage": {
        choices: [pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" })],
        cost: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: 25 }),
        summon: {
            name: "Wallflower",
            img: "icons/magic/nature/plant-sprout-hand-flower-pink.webp",
            stats: { health: 1 },
            description: "Gives you and allies line of sight; enemies it sees lose Hidden, invisibility, and obfuscating illusions. Out of combat, transmits what it sees and hears.",
        },
    },
};
