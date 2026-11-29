/** Sniper abilities. See ../catalog.ts for conventions. */
import { action, count, line, note, onHit, stat, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

const SPOTTING = { ...count("spotting", "Spotting stacks to expend"), resource: "spotting" };

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Sniper/Distance Shooter": {
        // +2 damage per 5 ft between you and your target, on your next ranged attack. Target before attacking.
        self: (ctx) => [
            {
                category: "buff",
                singleUse: true,
                modifiers: [onHit(`${ctx.scale(2)} * floor(@distance / 5)`, "physical", { weapon: "ranged" })],
            },
        ],
        notes: ["Target the enemy before your next ranged attack so the distance can be measured."],
    },
    "Sniper/Swift Sprint": {
        choices: [{ ...yesNo("spotting", "Expend a Spotting stack (dash 25 ft)"), resource: "spotting", amount: 1 }],
        self: [{ name: "Swift Sprint", category: "buff", cleanse: ["slowed", "immobilized", "crippled", "prone"] }],
        notes: (ctx) => [`Dash ${ctx.choices.spotting ? 25 : 10} ft in any direction.`],
    },
    "Sniper/Piercing Shot": {
        area: line(200),
        attack: strike("5d8", { targetScale: (index, { spotted }) => (index === 0 || spotted ? 1 : 0.5) }),
        notes: ["Targets beyond the first take half damage unless they're Spotted."],
    },
    "Sniper/Precision Shooter": {
        self: [
            {
                category: "buff",
                singleUse: true,
                modifiers: [
                    { type: "penetration", rollType: "physical", damageType: "all", value: 100 },
                    { type: "cannotMiss", rollType: "physical", value: "" },
                    { type: "unblockable", rollType: "physical", value: 100 },
                    note("bypasses barriers and walls, can't be redirected or reacted to", { rollType: "physical" }),
                ],
            },
        ],
    },
    "Sniper/Swift Shot": {
        attack: strike("3d8"),
        target: [status("stunned", { duration: "end of turn" })],
    },
    "Sniper/Kill Shot": {
        choices: [SPOTTING],
        attack: (ctx) => strike("7d8", { lethality: 10 * Number(ctx.choices.spotting) }),
    },
    "Sniper/Analytical Shooter": {
        // One buff for the whole thing. While you concentrate on it (it's the Concentrating effect too), "Keep aiming"
        // adds a stack, worth another 10% crit chance and 25% crit damage each. The ability caps its own bonus at 100%
        // crit chance and 200% crit damage. It's used up by your next ranged attack, and attacking ends concentration.
        self: (ctx) => {
            const chance = ctx.scale(20);
            const damage = ctx.scale(50);
            const moreChance = ctx.scale(10);
            const moreDamage = ctx.scale(25);
            const maxStacks = Math.max(0, Math.ceil((100 - chance) / moreChance));
            return [
                {
                    category: "buff",
                    singleUse: true,
                    modifiers: [
                        { type: "critChance", rollType: "physical", weapon: "ranged", value: `min(100, ${chance} + ${moreChance} * @effect.stacks)` },
                        { type: "critDamage", rollType: "physical", weapon: "ranged", value: `min(200, ${damage} + ${moreDamage} * @effect.stacks)` },
                    ],
                    ...(ctx.choices.concentrate
                        ? {
                              description: `<p>Concentrating. "Keep aiming" (a Major Action) adds a stack: +${moreChance}% crit chance and +${moreDamage}% crit damage each, up to 100% / 200% in total. Making an attack ends concentration.</p>`,
                              triggers: [
                                  ...action("Keep aiming", "major", [{ action: "addStack", value: 1, type: String(maxStacks) }]),
                                  // "Concentration on this ability ends immediately upon making an attack."
                                  { event: "attack" as const, action: "endConcentration" as const },
                              ],
                          }
                        : {}),
                },
            ];
        },
    },
    "Sniper/Bola Shot": {
        choices: [{ ...yesNo("spotting", "Expend a Spotting stack (Immobilize instead of Slow)"), resource: "spotting", amount: 1 }],
        attack: strike("4d8"),
        target: (ctx) => [status(ctx.choices.spotting ? "immobilized" : "slowed")],
    },
    "Sniper/Shrapnel Shot": {
        attack: strike("6d8"),
        notes: [
            "If the target is Spotted, enemies within 20 ft of it take half the damage it took. If it died, they take the full damage it took.",
        ],
    },
    "Sniper/Evasive Maneuvers": {
        choices: [SPOTTING],
        self: (ctx) => [{ category: "buff", changes: [stat("evasion", ctx.scale(10 * Number(ctx.choices.spotting)))] }],
        notes: ["Concentration. While active, you can use your Reaction to cast any Sniper ability."],
    },
    "Sniper/Rapid Shot": {
        choices: [count("stamina", "Stamina to spend (2d8 per 10)")],
        cost: (ctx) => ({ resource: "stamina", amount: Number(ctx.choices.stamina) || 0 }),
        attack: (ctx) => strike("2d8", { hits: Math.max(1, Math.floor((Number(ctx.choices.stamina) || 0) / 10)) }),
    },
    "Sniper/Professional Shooter": {
        gain: [{ resource: "spotting", formula: "8" }],
        self: [{ name: "Spotter Exhausted", category: "", duration: "Endless", description: "<p>You lose the benefits of the Spotter passive until your next long rest.</p>" }],
        notes: ["Requires a Spotted enemy. You're at max Spotting; after expending it, Spotter does nothing until a long rest."],
    },
};
