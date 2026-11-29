/** Soldier abilities. See ../catalog.ts for conventions. */
import { around, blockSpec, count, stat, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { BLOCK_NOTE } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Soldier/Fleetfoot Blade": {
        attack: strike("4d10"),
        notes: ["If you cast a dash reaction, you may cast this as a free reaction at the start or end of the dash."],
    },
    "Soldier/Shield Bash": {
        attack: strike("4d6"),
        target: (ctx) => {
            const dice = ctx.result?.dice.filter((d) => d.faces === 6).reduce((a, d) => a + d.result, 0) ?? 0;
            return dice >= 18 ? [status("stunned", { duration: "start of target's next turn" })] : [];
        },
        summarize: (result) => {
            const dice = result.parts.flatMap((p) => p.roll.dice.filter((d) => d.faces === 6).flatMap((d) => d.results)).reduce((a, r) => a + r.result, 0);
            return [dice >= 18 ? `Dice total ${dice} (18+): the target is Stunned.` : `Dice total ${dice}: no stun (needs 18).`];
        },
    },
    "Soldier/Steadfast Strikes": {
        choices: [count("hits", "Hits since you began concentrating (0 for the first cast)")],
        cost: (ctx) => (Number(ctx.choices.hits) > 0 ? null : { resource: "stamina", amount: 20 }),
        attack: (ctx) => strike(Number(ctx.choices.hits) ? `2d10 + ${Number(ctx.choices.hits)}d10` : "2d10"),
        notes: ["Concentration ends when you take damage or gain a condition."],
    },
    "Soldier/Double Time": {
        self: (ctx) => [{ category: "buff", changes: [stat("speed", ctx.scale(20))] }],
        notes: ["Movement during Move Actions counts as dashing."],
    },
    "Soldier/Biding Blade": {
        choices: [count("blocked", "Damage blocked (if cast after a block)")],
        attack: (ctx) => {
            const bonus = Math.floor((Number(ctx.choices.blocked) || 0) / 2);
            return strike(bonus ? `5d10 + ${bonus}` : "5d10");
        },
    },
    "Soldier/Sever The Head": {
        attack: strike("6d10"),
        target: [
            {
                name: "Sever The Head",
                category: "condition",
                duration: "start of your next turn",
                resistible: false,
                // Only the Soldier who marked them gets the bonus.
                modifiers: [{ type: "incomingDamage", value: 50, conditions: "origin:attacker" }],
                description: "<p>Loses its reaction and takes 50% increased damage from the Soldier's attacks.</p>",
            },
        ],
        notes: [
            "Dash adjacent to the target first. The mark ends early if you take damage or gain a condition, or you can end it to dash 30 ft.",
        ],
    },
    "Soldier/Intercept": {
        self: [blockSpec("Intercept", 100)],
        notes: ["Single-target attacks only. If the attacker is in melee range, you may dash to another space still in melee range.", BLOCK_NOTE],
    },
    "Soldier/Protective Sweep": {
        area: around(5, "allies"),
        self: [blockSpec("Protective Sweep", 100)],
        target: [blockSpec("Protective Sweep", 100)],
        notes: ["Blocks all effects of the incoming AOE for everyone within 5 ft.", BLOCK_NOTE],
    },
    "Soldier/Long Live The King": {
        target: [
            {
                name: "Long Live The King",
                category: "",
                duration: "start of your next turn",
                // Attacks on the ally go to the Soldier who protected them, half blocked.
                triggers: [{ event: "wouldTakeDamage", conditions: "attacked", action: "redirect", value: 50 }],
                description: "<p>Attacks that would hit this ally are redirected to their protector, who blocks 50% of them.</p>",
            },
        ],
        notes: [
            "Until the start of your next turn, attacks on the targeted ally are redirected to you automatically, half blocked (your own defenses then apply).",
            "If they're not adjacent, you may dash to them as a free reaction (5 stamina per 5 ft, max 50 ft).",
        ],
    },
};
