/** Noxomancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, burst, count, pick, spell, status, weaken } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Noxomancer/Defile": {
        choices: [pick("mode", "Choose", { w30: "30% Weaken", w20: "20% Weaken + 1 curse", w10: "10% Weaken + 2 curses" })],
        target: (ctx) => {
            const weak = { w30: 30, w20: 20, w10: 10 }[String(ctx.choices.mode)] ?? 30;
            const curses = { w30: 0, w20: 1, w10: 2 }[String(ctx.choices.mode)] ?? 0;
            return [weaken(weak, { duration: "1 minute" }), ...Array.from({ length: curses }, () => status("cursed"))];
        },
    },
    "Noxomancer/Shadow Bolt": {
        attack: spell("4d10", "dark"),
        target: [status("cursed")],
        summarize: (result) => {
            const curses = Math.floor((result.totals.dark ?? 0) / 15);
            return [`${curses} curse(s): one per 15 dark damage dealt (apply Cursed that many times; use the damage after MR).`];
        },
    },
    "Noxomancer/Shriek": {
        area: around(40),
        target: [status("blind"), status("fear")],
        notes: ["Enemies within 20 ft are Feared; the rest (within 40 ft) are Blinded."],
    },
    "Noxomancer/Darkbomb": {
        choices: [pick("mode", "Detonation", { now: "Now: 4d10, 1 curse", later: "Start of your next turn: 8d10, 2 curses" })],
        area: burst(20, "all"),
        attack: (ctx) => spell(ctx.choices.mode === "later" ? "8d10" : "4d10", "dark"),
        target: (ctx) => (ctx.choices.mode === "later" ? [status("cursed"), status("cursed")] : [status("cursed")]),
        notes: (ctx) => (ctx.choices.mode === "later" ? ["Delayed: apply the damage at the start of your next turn."] : []),
    },
    "Noxomancer/Spreading Madness": {
        target: [
            {
                name: "Spreading Madness",
                category: "condition",
                description:
                    "<p>50% of their targeted attacks are redirected at one of their allies. Damaging another enemy spreads this condition.</p>",
            },
        ],
        notes: ["Concentration: all copies end when it breaks."],
    },
    "Noxomancer/Corruption": {
        attack: spell("5d10", "dark"),
        target: [
            {
                name: "Corruption",
                category: "condition",
                dot: { formula: "3d10", type: "dark" },
                description: "<p>Gains a Curse and takes 3d10 dark magic damage at the start of each turn. Curses can't expunge.</p>",
                triggers: [{ event: "turnStart", action: "grant", effect: status("cursed", { duration: "Endless" }) }],
            },
        ],
        notes: ["Concentration."],
    },
    "Noxomancer/Treachery": {
        attack: spell("3d10", "dark", { scaling: "none" }),
        target: [status("cursed")],
        notes: ["Counter the spell. The caster expends 20 mana; the damage and curse hit all of the caster's allies within 10 ft of them (target those)."],
    },
    "Noxomancer/Siphon Soul": {
        choices: [pick("mode", "Choose", { strip: "Strip a buff", cleanse: "Cleanse a condition", both: "Both (+10 mana)" })],
        cost: (ctx) => ({ resource: "mana", amount: ctx.choices.mode === "both" ? 25 : 15 }),
        notes: (ctx) => [
            ctx.choices.mode === "cleanse"
                ? "Remove a condition of your choice from the target (delete it in their effects panel)."
                : ctx.choices.mode === "both"
                  ? "Remove a buff of your choice from one target and a condition of your choice from a target."
                  : "Remove a buff of your choice from the target (delete it in their effects panel).",
        ],
    },
    "Noxomancer/Fiendish Circle": {
        choices: [count("extra", "Extra imps (+20 mana each, up to 3, concentration)", 3)],
        cost: (ctx) => ({ resource: "mana", amount: 40 + 20 * Math.min(3, Number(ctx.choices.extra)) }),
        summon: (ctx) => ({
            name: "Imp",
            img: "icons/creatures/magical/humanoid-horned-rider.webp",
            count: 1 + Math.min(3, Number(ctx.choices.extra)),
            stats: { health: 50, speed: 40 },
            description: "Follows your Command Actions; otherwise moves toward enemies.",
            actions: [
                { name: "Claw", action: "Major Action", description: "Melee attack for 4d10 dark magic damage." },
                { name: "Drink potion", action: "Minor Action", description: "Drink any potion it's carrying." },
            ],
        }),
        summonActions: { Claw: { attack: spell("4d10", "dark", { scaling: "none" }) }, "Drink potion": { notes: ["Drinks a carried potion."] } },
    },
};

/** Noxomancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Noxomancer/Neverending Nightmare": {
        notes: ["When a non-curse condition you inflicted ends on an enemy, they gain a curse (automatic)."],
    },
};
