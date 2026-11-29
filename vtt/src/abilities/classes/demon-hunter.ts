/** Demon Hunter abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { creatureTypes } from "../../rules/roll-options.ts";
import { action, around, count, line, pick, remind, square, stat, status, strike, vulnerable, weaken, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { runCard, spend } from "../../passives/helpers.ts";

const HUNTER = (label: string) => ({ ...yesNo("stacks", label), resource: "hunter", amount: 2 });

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Demon Hunter/Banishing Bolt": {
        choices: [HUNTER("Expend 2 Hunter stacks (free action, ignores MR)")],
        cost: (ctx) => (ctx.choices.stacks ? null : { resource: "mana", amount: 40 }),
        // The blast leaves a field of banishment for 1 minute: enemies inside have -20% MR and CR, and the Demon Hunter
        // can expend it to cleanse a condition on every ally who was in it.
        area: {
            ...square(35),
            zone: {
                events: ["tokenEnter", "tokenExit", "tokenTurnStart"],
                affects: "enemies",
                whileInside: true,
                duration: "1 minute",
                effect: {
                    name: "Banishment field",
                    category: "condition",
                    resistible: false,
                    duration: "Endless",
                    changes: [stat("magicResist", -20), stat("conditionResist", -20)],
                    description: "<p>-20% MR and CR inside the field. Attacks against demons in it have 30% Lethality.</p>",
                },
                actions: action(
                    "Expend the field",
                    "free",
                    [remind("Every ally (yourself included) who was within the field cleanses 1 condition of their choice.")],
                    { sacrifice: true },
                ),
            },
        },
        attack: (ctx) => ({
            rollType: "magic",
            damage: [
                { formula: "6d8", type: "lightning" },
                { formula: "5d10", type: "light" },
            ],
            // Demons (by creature type) take double damage and face 30% Lethality, checked per target.
            conditional: [
                { conditions: "target:type:demon", kind: "multiplier", percent: 100 },
                { conditions: "target:type:demon", kind: "lethality", percent: 30 },
            ],
            ignoreMR: !!ctx.choices.stacks,
        }),
        notes: [
            "Allies caught in it gain the lightning damage rolled as on-hit damage for their next attack and heal for the light damage rolled.",
            "In the banishment field, attacks against demons have 30% Lethality.",
        ],
    },
    "Demon Hunter/Essence Scatter": {
        target: [
            {
                name: "Essence Scatter (marked)",
                category: "condition",
                resistible: false,
                duration: "end of your next turn",
                // Only against the Demon Hunter who marked them, and only their spells.
                modifiers: [
                    { type: "incomingDamage", value: 50, conditions: "origin:attacker, attack:ability:tag:spell" },
                    { type: "incomingCR", value: -20, conditions: "origin:attacker, attack:ability:tag:spell" },
                ],
                description: "<p>Takes 50% increased damage from the marking Demon Hunter's damaging spells, and has -20% CR against their condition spells.</p>",
            },
        ],
        notes: [
            "Counter the spell (undo its card), then apply the mark to the caster.",
            "Countering a demon summon refreshes your reaction; countering a demonic caster refunds half the mana.",
        ],
    },
    "Demon Hunter/Demonbane Blast": {
        choices: [HUNTER("Expend 2 Hunter stacks (free action, ignores AC)")],
        cost: (ctx) => (ctx.choices.stacks ? null : { resource: "stamina", amount: 30 }),
        attack: (ctx) => strike("10d8", { conditional: [{ conditions: "target:type:demon", kind: "multiplier" as const, percent: 100 }], ignoreAC: !!ctx.choices.stacks }),
        notes: ["The target loses 10% of its mana and stamina, then loses health equal to that (twice that if demonic)."],
    },
    "Demon Hunter/Lifesteal Elegy": {
        choices: [
            pick("mode", "Choose", { lightning: "10d8 lightning, empower next attack", light: "9d10 light, heal for half" }),
            HUNTER("Expend 2 Hunter stacks (free action, ignores MR)"),
        ],
        cost: (ctx) => (ctx.choices.stacks ? null : { resource: "mana", amount: 50 }),
        area: around(30),
        attack: (ctx) => ({
            rollType: "magic",
            damage: [ctx.choices.mode === "light" ? { formula: "9d10", type: "light" } : { formula: "10d8", type: "lightning" }],
            ignoreMR: !!ctx.choices.stacks,
            conditional: [{ conditions: "target:type:demon", kind: "multiplier" as const, percent: 100 }],
        }),
        notes: (ctx) => [
            ctx.choices.mode === "light"
                ? "Heal for half the damage dealt. If it hits 5+ enemies, cleanse 3 conditions on targets in range."
                : "Your next attack deals extra light damage equal to half this spell's damage. If it hits 5+ enemies, inflict 2 stacks of Paralysis.",
            "Demonic enemies take double damage (applied per target) and count as 3 enemies.",
        ],
    },
    "Demon Hunter/Consecrated Carnage": {
        choices: [HUNTER("Expend 2 Hunter stacks (free action, ignores AC)")],
        cost: (ctx) => (ctx.choices.stacks ? null : { resource: "stamina", amount: 40 }),
        area: around(30),
        attack: (ctx) => strike("8d8", { increase: 20 * ctx.targets.length, ignoreAC: !!ctx.choices.stacks }),
        target: [status("crippled"), weaken(30)],
        notes: [
            "Dash up to 40 ft first. +20% damage per enemy in range (+40% per demonic enemy, which get a 50% Weaken instead).",
            "Push targets until they're outside the range.",
        ],
    },
    "Demon Hunter/Soul Searing Light": {
        choices: [HUNTER("Expend 2 Hunter stacks (free action)")],
        cost: (ctx) => (ctx.choices.stacks ? null : { resource: "mana", amount: 50 }),
        // Demons (by creature type) take double the damage over time and 40% vulnerability instead of 20%.
        target: [
            {
                name: "Soul Searing Light",
                category: "condition",
                dot: { formula: "4d8", type: "light" },
                changes: [vulnerable("physical", 20)],
                resolve: (target, spec) =>
                    creatureTypes(target).includes("demon")
                        ? { ...spec, dot: { formula: "8d8", type: "light" }, changes: [vulnerable("physical", 40)] }
                        : spec,
            },
            {
                name: "Soul Searing Light (lightning)",
                category: "condition",
                dot: { formula: "4d8", type: "lightning" },
                resistible: false,
                resolve: (target, spec) => (creatureTypes(target).includes("demon") ? { ...spec, dot: { formula: "8d8", type: "lightning" } } : spec),
            },
        ],
        notes: ["Apply both: the second is the lightning half of the damage over time."],
    },
    "Demon Hunter/Sanctifying Skewer": {
        choices: [count("demons", "Demonic targets (+10 ft range, +50% damage each)"), HUNTER("Expend 2 Hunter stacks (free action, ignores AC)")],
        cost: (ctx) => (ctx.choices.stacks ? null : { resource: "stamina", amount: 60 }),
        area: (ctx) => line(30 + 10 * Number(ctx.choices.demons)),
        attack: (ctx) => strike("12d8", { increase: 50 * Number(ctx.choices.demons), ignoreAC: !!ctx.choices.stacks }),
        target: [{ name: "Sanctifying Skewer", category: "condition", changes: [vulnerable("light", 20), vulnerable("lightning", 20)] }],
        notes: ["Demonic targets get 40% light and lightning vulnerability instead."],
    },
};

/** Demon Hunter's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Demon Hunter/Evil's Bane": {
        resources: [{ key: "hunter", label: "Hunter stacks", gainOnTurnStart: 1, resetOn: ["combatEnd"] }],
        actions: [
            {
                key: "heal",
                label: "Heal 5d10 (1 stack)",
                icon: "fa-solid fa-heart",
                run: async (p) => {
                    if (await spend(p, "hunter", 1)) await runCard(p.actor, "Evil's Bane: Heal", { heal: { formula: "5d10", self: true } });
                },
            },
            {
                key: "other",
                label: "Spend 1 stack",
                icon: "fa-solid fa-bolt",
                run: async (p) => {
                    if (await spend(p, "hunter", 1)) {
                        await runCard(p.actor, "Evil's Bane", {
                            notes: ["Spent a Hunter stack: gain a reaction, cleanse a condition, or ignore enemy fields until your next turn."],
                        });
                    }
                },
            },
        ],
        notes: ["Also gain a stack once per round when you deal 100 damage in a round (use +)."],
    },
};
