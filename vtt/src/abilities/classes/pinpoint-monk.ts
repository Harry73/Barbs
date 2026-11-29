/** Pinpoint Monk abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import type { AttackResult } from "../../rolls/attack.ts";
import { around, pick, status, weaken } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

/** Count damage dice that rolled 11 or higher (Pinpoint Monk combo bonuses). */
function highDice(result: AttackResult): number {
    return result.parts.flatMap((p) => p.roll.dice.flatMap((d) => d.results)).filter((r) => r.active && r.result >= 11).length;
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Pinpoint Monk/Atrophic Blow": {
        choices: [pick("mode", "Choose", { strong: "40% Weaken", combo: "20% Weaken, +10% next combo roll" })],
        target: (ctx) => [weaken(ctx.choices.mode === "combo" ? 20 : 40, { duration: "end of target's next turn" })],
    },
    "Pinpoint Monk/Jolt Jab": {
        attack: {
            rollType: "physical",
            damage: [
                { formula: "3dU", type: "physical" },
                { formula: "2d12", type: "lightning" },
            ],
        },
        summarize: (result) => [`${highDice(result)} damage dice rolled 11+: your next combo roll has +${5 * highDice(result)}%.`],
        notes: ["Dash up to 15 ft first."],
    },
    "Pinpoint Monk/Rising Energy": {
        self: [{ category: "buff", description: "<p>Unarmed attacks have +5% crit chance per combo roll succeeded within the current action.</p>" }],
    },
    "Pinpoint Monk/Paralyzing Blow": {
        rolls: { crit1: "1d100", crit2: "1d100", crit3: "1d100" },
        target: (ctx) => {
            const chance = ctx.stat("critChance");
            const stacks = [ctx.rolls.crit1, ctx.rolls.crit2, ctx.rolls.crit3].reduce((n, r) => n + (r >= 101 - chance ? 2 : 1), 0);
            return Array.from({ length: stacks }, () => status("paralyzed"));
        },
        notes: (ctx) => {
            const chance = ctx.stat("critChance");
            const crits = [ctx.rolls.crit1, ctx.rolls.crit2, ctx.rolls.crit3].filter((r) => r >= 101 - chance).length;
            return [`Three hits, ${crits} crit(s) at ${chance}%: ${3 + crits} stacks of Paralysis.`];
        },
    },
    "Pinpoint Monk/Static Flurry": {
        area: around(5, "all"),
        attack: {
            rollType: "physical",
            damage: [
                { formula: "4dU", type: "physical" },
                { formula: "3d12", type: "lightning" },
            ],
        },
        summarize: (result) => [`${highDice(result)} damage dice rolled 11+: your next combo roll has +${5 * highDice(result)}%.`],
        notes: ["You may push all targets back 15 ft, and dash to follow one of them."],
    },
    "Pinpoint Monk/Move Like Lightning": {
        notes: ["Dash 25 ft (40 ft if you crit or completed a 3-ability combo this round, and you can cast it as a reaction until the round ends)."],
    },
};

/** Pinpoint Monk's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Pinpoint Monk/Precision Pummeling": {
        monkMastery: true,
        notes: ["Before an unarmed attack, you may convert up to half your crit chance to combo chance, or vice versa."],
    },
};
