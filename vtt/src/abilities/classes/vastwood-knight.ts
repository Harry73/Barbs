/** Vastwood Knight abilities. See ../catalog.ts for conventions. */
import { hasSovereignty } from "../../passives/sovereignty.ts";
import type { UseContext } from "../context.ts";
import { around, count, pick, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

const PAY_WITH = pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" });

/** "This ability costs half stamina/mana when Vastwood Sovereignty is active": whichever you pay with, halved while it's on. */
const sovereignCost = (amount: number) => (ctx: UseContext) => ({
    resource: (ctx.choices.resource === "mana" ? "mana" : "stamina") as "mana" | "stamina",
    amount: hasSovereignty(ctx.actor) ? Math.round(amount / 2) : amount,
});

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Vastwood Knight/Blessing of the Vastwoods": {
        choices: [PAY_WITH],
        cost: sovereignCost(35),
        area: around(50, "allies"),
        target: [
            {
                category: "buff",
                description:
                    "<p>Gains shielding equal to 10% of maximum health when rolling initiative. Can't be surprised. Can block magic that scries them, and learns the caster's magical signature.</p>",
            },
        ],
        notes: ["The shielding when initiative is rolled isn't automated: grant it when combat starts."],
    },
    "Vastwood Knight/Natural Precognition": {
        choices: [pick("stat", "Defense", { ac: "AC (+30)", evasion: "Evasion (+30%)", magicResist: "MR (+30%)" }), PAY_WITH],
        cost: sovereignCost(30),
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
        choices: [PAY_WITH],
        cost: sovereignCost(30),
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
        choices: [PAY_WITH, count("repeats", "Attacks so far while concentrating (free, +5% crit each)")],
        cost: (ctx) => (Number(ctx.choices.repeats) > 0 ? null : sovereignCost(40)(ctx)),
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
