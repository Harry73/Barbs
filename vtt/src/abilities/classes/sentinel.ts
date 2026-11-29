/** Sentinel abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { action, around, blockSpec, count, pick, strike, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { BLOCK_NOTE, blockFor } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Sentinel/Crossguard Guillotine": {
        choices: [{ ...count("stacks", "Shield stacks spent"), resource: "shield", requires: "dualShields" as const }],
        attack: (ctx) => strike(Number(ctx.choices.stacks) ? `4d10 + ${Number(ctx.choices.stacks)}d10` : "4d10"),
        notes: (ctx) => [
            "Blocks the attacks it reacts to.",
            ...(Number(ctx.choices.stacks) ? ["Shield stacks spent: also hits enemies diagonal to the target."] : []),
        ],
    },
    "Sentinel/Bladeshield Arc": {
        choices: [{ ...count("stacks", "Shield stacks spent (range becomes 10 ft)"), resource: "shield", requires: "dualShields" as const }],
        area: (ctx) => around(Number(ctx.choices.stacks) ? 10 : 5, "all"),
        attack: (ctx) => strike(Number(ctx.choices.stacks) ? `5d10 + ${Number(ctx.choices.stacks)}d10` : "5d10"),
        notes: ["As a reaction, it's an AOE block for the spaces it hits and your space."],
    },
    "Sentinel/Dual Shield Strike": {
        choices: [{ ...count("stacks", "Shield stacks spent"), resource: "shield", requires: "dualShields" as const }],
        // Target the enemy first, then the one behind it, which takes half.
        attack: (ctx) => ({ ...strike(Number(ctx.choices.stacks) ? `6d10 + ${Number(ctx.choices.stacks)}d10` : "6d10"), targetScale: (index: number) => (index === 0 ? 1 : 0.5) }),
        notes: ["Dash up to 20 ft first. Target the enemy, then the one behind it (it takes half). As a reaction, it interrupts the attack or spell."],
    },
    "Sentinel/Giga Drill Break": {
        choices: [count("stacks", "Shield stacks (while concentrating)"), yesNo("free", "Recast while concentrating (no stamina)")],
        cost: (ctx) => (ctx.choices.free ? null : { resource: "stamina", amount: 65 }),
        attack: (ctx) =>
            strike(Number(ctx.choices.stacks) ? `10d10 + ${Number(ctx.choices.stacks)}d10` : "10d10", { ignoreAC: !!ctx.choices.free }),
        target: (ctx) => {
            const tens = ctx.result?.dice.filter((d) => d.faces === 10 && d.result === 10).length ?? 0;
            return [{ name: `Giga Drill Break (+${30 + 10 * tens}% vulnerable)`, category: "condition", changes: [vulnerable("physical", 30 + 10 * tens)] }];
        },
        notes: ["Dash up to 40 ft first. Enemies adjacent to the target take the same damage."],
    },
    "Sentinel/Parallel Shields": {
        choices: [
            {
                ...pick("mode", "Mode", { split: "One block per shield (you or adjacent allies)", layer: "Layer shields (1 Shield stack)" }),
                optionRequires: { layer: "dualShields" as const },
            },
        ],
        self: (ctx) => (ctx.choices.mode === "layer" ? [blockSpec("Parallel Shields", 100)] : []),
        target: (ctx) => (ctx.choices.mode === "layer" ? [] : [blockSpec("Parallel Shields", 100)]),
        notes: (ctx) =>
            ctx.choices.mode === "layer"
                ? ["Blocks even unblockable attacks, and the attack can't penetrate AC. Expend a Shield stack.", BLOCK_NOTE]
                : ["Target one creature per equipped shield (yourself or adjacent allies), then apply.", BLOCK_NOTE],
    },
    "Sentinel/Rapid Shields": {
        ...blockFor("Rapid Shields", () => 100),
        notes: (ctx) => [
            `Blocks every hit of a multi-hit attack. For each hit blocked, you may autoattack the attacker as a free reaction${
                ctx.dualShields ? " (with each shield per hit if you expend a Shield stack)" : ""
            }.`,
            BLOCK_NOTE,
        ],
    },
    "Sentinel/Absorption Barrier": {
        self: [blockSpec("Absorption Barrier", 100)],
        target: [blockSpec("Absorption Barrier", 100)],
        restore: (ctx) => (ctx.targets.length ? [{ resource: "stamina", formula: String(Math.min(30, 10 * ctx.targets.length)) }] : []),
        notes: (ctx) => [
            "Blocks all damage and effects of the AOE for you and the targeted adjacent allies; recover 10 stamina per ally protected (max 30).",
            ...(ctx.dualShields ? ["You may expend a Shield stack to dash to any empty space you protected."] : []),
            BLOCK_NOTE,
        ],
    },
    "Sentinel/Grand Guardian": {
        self: (ctx) => [
            {
                category: "buff",
                description: "<p>Gain a Shield stack at the end of each of your turns instead of from Perfect Shield.</p>",
                // "Freely block an attack on yourself or an adjacent ally up to once per round as a free reaction,
                // increased to up to twice per round if you are dual wielding shields" (checked when you cast it).
                triggers: [
                    ...action("Block", "freeReaction", [{ action: "grantTarget", effect: blockSpec("Grand Guardian", 100) }], { oncePer: "round" }),
                    ...(ctx.dualShields
                        ? action("Block again (dual shields)", "freeReaction", [{ action: "grantTarget", effect: blockSpec("Grand Guardian", 100) }], { oncePer: "round" })
                        : []),
                ],
            },
        ],
    },
};

/** Sentinel's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Sentinel/Perfect Shield": {
        resources: [{ key: "shield", label: "Shield stacks" }],
        notes: [
            "Gain a stack when you block outside Shield stance (use +). At the end of your turn, expend all for that many special reactions and enter Shield stance.",
        ],
    },
};
