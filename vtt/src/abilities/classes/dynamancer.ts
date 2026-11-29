/** Dynamancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { chanceCameUp } from "../../rules/damage-math.ts";
import { around, line, note, spell, square, status } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Dynamancer/Lightning Bolt": {
        rolls: { extraDie: "1d100", ignoreMR: "1d100", noCounter: "1d100" },
        area: line(150),
        attack: (ctx) =>
            spell(chanceCameUp(ctx.rolls.extraDie, 50) ? "4d12 + 1d12" : "4d12", "lightning", { ignoreMR: chanceCameUp(ctx.rolls.ignoreMR, 30) }),
        target: [status("paralyzed")],
        notes: (ctx) => [
            chanceCameUp(ctx.rolls.extraDie, 50) ? "Extra d12 lightning damage (50%)." : "No extra damage die.",
            chanceCameUp(ctx.rolls.ignoreMR, 30) ? "Ignores MR (30%)." : "Doesn't ignore MR.",
            chanceCameUp(ctx.rolls.noCounter, 20) ? "Can't be counterspelled (20%)." : "Can be counterspelled.",
        ],
    },
    "Dynamancer/Spark Bolt": {
        rolls: { effect: "1d100" },
        attack: (ctx) => spell(ctx.rolls.effect <= 50 ? "4d12 + 1d12" : "4d12", "lightning"),
        target: (ctx) =>
            ctx.rolls.effect <= 50
                ? []
                : ctx.rolls.effect <= 80
                  ? [status("paralyzed", { duration: "1 minute" })]
                  : [status("stunned", { duration: "start of your next turn" })],
        notes: (ctx) => [
            ctx.rolls.effect <= 50 ? "Extra d12 lightning damage." : ctx.rolls.effect <= 80 ? "Paralyzes for 1 minute." : "Stuns until the start of your next turn.",
        ],
    },
    "Dynamancer/Energize": {
        rolls: { effect: "1d100" },
        self: (ctx) => [
            {
                category: "buff",
                singleUse: true,
                modifiers: [
                    { type: "canCrit", rollType: "magic", value: 1 },
                    ...(ctx.rolls.effect <= 50 ? [{ type: "damage" as const, rollType: "magic" as const, damageType: "lightning", value: "1d12" }] : []),
                    ...(ctx.rolls.effect > 50 && ctx.rolls.effect <= 80 ? [note("range +20 ft or +20%, whichever is higher", { rollType: "magic" })] : []),
                    ...(ctx.rolls.effect > 80 ? [note("mana cost reduced by 20 or 20%, whichever is lower", { rollType: "magic" })] : []),
                ],
            },
        ],
        notes: ["Applies to your next damaging spell."],
    },
    "Dynamancer/Live Wire": {
        attack: spell("2d12", "lightning"),
        target: [
            {
                category: "condition",
                dot: { formula: "2d12", type: "lightning" },
                description:
                    "<p>Each turn, roll: 50% the target takes 2d12 lightning; 30% it and adjacent enemies do; 20% they also gain 20% lightning vulnerability.</p>",
            },
        ],
        notes: ["The start-of-turn damage only hits the target; spread it to adjacent enemies by hand on a 51+."],
    },
    "Dynamancer/Frazzle": {
        rolls: { effect: "1d100" },
        attack: (ctx) => (ctx.rolls.effect <= 50 ? spell("2d12", "lightning", { scaling: "none" }) : null),
        target: (ctx) =>
            ctx.rolls.effect <= 50 ? [] : ctx.rolls.effect <= 80 ? [status("paralyzed")] : [status("stunned", { duration: "end of turn" })],
        notes: ["Counter the triggering spell."],
    },
    "Dynamancer/Lightning Rod": {
        area: square(25),
        attack: spell("3d12", "lightning"),
        summon: {
            name: "Lightning Rod",
            img: "icons/magic/lightning/bolt-strike-blue.webp",
            stats: { health: 1 },
            description: "Totem. Whenever a lightning spell is cast within 100 ft, it discharges.",
            actions: [{ name: "Discharge", description: "d12 to 3d12 lightning magic damage to all enemies within 25 ft." }],
        },
        summonActions: { Discharge: { area: around(25), attack: spell("(1d3)d12", "lightning", { scaling: "none" }) } },
    },
};

/** Dynamancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Dynamancer/Volatile Energy": {
        resources: [{ key: "energy", label: "Energy" }],
        afterUse: async (info, p) => {
            if (!info.tags.includes("spell") || !info.result) return;
            let gain = info.result.totals.lightning ? 1 : 0;
            // Rolling under the spell's average damage also grants a stack.
            const dice = info.result.parts.flatMap((part) => part.roll.dice);
            const average = dice.reduce((sum, d) => sum + d.number! * ((d.faces ?? 0) + 1) / 2, 0);
            const rolled = dice.reduce((sum, d) => sum + d.total!, 0);
            if (dice.length && rolled < average) gain++;
            if (!gain) return;
            const { adjustResource } = await import("../../passives/index.ts");
            const delta = await adjustResource(p.actor, "energy", gain);
            return delta ? [delta] : [];
        },
        notes: ["Spend 1 Energy when casting a spell to reroll damage dice and/or random effects (once per spell)."],
    },
};
