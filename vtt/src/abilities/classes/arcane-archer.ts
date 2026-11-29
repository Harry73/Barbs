/** Arcane Archer abilities. See ../catalog.ts for conventions. */
import { action, damageIncrease, note, remind, square, stat, statPercent, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Arcane Archer/Elusive Hunter": {
        self: (ctx) => [
            {
                category: "buff",
                changes: [stat("speed", ctx.scale(15)), statPercent("evasion", ctx.scale(50))],
                triggers: action("Sacrifice: dash", "freeReaction", [remind("Dash up to your Move Speed in any direction.")], { sacrifice: true }),
            },
        ],
        notes: ["Bonus speed is +30 for a turn you start adjacent to an enemy."],
    },
    "Arcane Archer/Surefire Shot": {
        choices: [yesNo("sacrificed", "Sacrificed a buff this turn (+50% damage, unblockable)")],
        attack: (ctx) => strike("7d8", { increase: ctx.choices.sacrificed ? 50 : 0, unblockable: ctx.choices.sacrificed ? 100 : 0, accuracy: 20 * ctx.buffs }),
        notes: (ctx) => [`+${40 * ctx.buffs} ft range from your ${ctx.buffs} buff(s).`],
    },
    "Arcane Archer/Broadhead Arrow": {
        self: (ctx) => [
            {
                category: "buff",
                modifiers: [
                    damageIncrease(ctx.scale(100), { rollType: "physical", damageType: "physical", weapon: "bow" }),
                    damageIncrease(ctx.scale(100), { rollType: "physical", damageType: "physical", weapon: "crossbow" }),
                    note("single-target attacks also hit adjacent targets", { rollType: "physical" }),
                ],
                // "Sacrifice this buff as a free action: your next bow/crossbow attack has +200% increased physical
                // damage and ignores 100% of the target's AC."
                triggers: action(
                    "Sacrifice",
                    "free",
                    [
                        {
                            action: "grant",
                            effect: {
                                key: "sacrificed",
                                name: "Broadhead Arrow (sacrificed)",
                                category: "",
                                singleUse: true,
                                modifiers: ["bow", "crossbow"].flatMap((weapon) => [
                                    damageIncrease(ctx.scale(200), { rollType: "physical", damageType: "physical", weapon }),
                                    { type: "penetration" as const, rollType: "physical" as const, damageType: "physical", weapon, value: 100 },
                                ]),
                            },
                        },
                    ],
                    { sacrifice: true },
                ),
            },
        ],
    },
    "Arcane Archer/Persistent Hunter": {
        self: (ctx) => [
            {
                category: "buff",
                changes: [stat("conditionResist", ctx.scale(30))],
                triggers: action("Sacrifice: cleanse", "freeReaction", [remind("Cleanse a condition of your choice on yourself.")], { sacrifice: true }),
            },
        ],
        notes: ["Cleanse a condition of your choice first. +30% more CR against crowd control."],
    },
    "Arcane Archer/Swelling Shot": {
        choices: [yesNo("sacrificed", "Sacrificed a buff this turn (+50% damage, Crippling)")],
        area: (ctx) => square(25 + 10 * ctx.buffs),
        attack: (ctx) => strike("9d8", { increase: ctx.choices.sacrificed ? 50 : 0 }),
        target: (ctx) => (ctx.choices.sacrificed ? [status("crippled")] : []),
    },
    "Arcane Archer/Stream Shot": {
        choices: [yesNo("sacrificed", "Sacrificed a buff this turn (+50% damage, push 20 ft)")],
        attack: (ctx) => strike("6d8", { hits: 1 + ctx.buffs, increase: ctx.choices.sacrificed ? 50 : 0 }),
        notes: (ctx) => [`${1 + ctx.buffs} hit(s): 1 plus one per buff. You may change targets between hits.`],
    },
    "Arcane Archer/Unyielding Hunter": {
        self: [
            {
                category: "buff",
                modifiers: [
                    { type: "incomingACPercent", value: 50, conditions: "attack:melee" },
                    { type: "incomingACPercent", value: 100, conditions: "attack:ranged" },
                ],
                description: "<p>+50% AC against melee attacks, +100% against ranged ones. Buffs on you have a 40% chance to ignore buff stripping.</p>",
                // "If you would have buffs stripped off of you, you may sacrifice this buff as a free reaction instead."
                triggers: action("Sacrifice: keep your buffs", "freeReaction", [remind("The buff strip is prevented.")], { sacrifice: true }),
            },
        ],
    },
    "Arcane Archer/Serrated Arrow": {
        self: [
            {
                category: "buff",
                modifiers: [
                    { type: "bleedConvert", rollType: "physical", weapon: "bow", value: 20 },
                    { type: "bleedConvert", rollType: "physical", weapon: "crossbow", value: 20 },
                    { type: "shred", rollType: "physical", weapon: "bow", value: 20 },
                    { type: "shred", rollType: "physical", weapon: "crossbow", value: 20 },
                ],
                // "Sacrifice this buff as a free action: your next bow/crossbow attack converts 50% of its physical
                // damage to Bleed, and this Bleed ignores the target's CR."
                triggers: action(
                    "Sacrifice",
                    "free",
                    [
                        {
                            action: "grant",
                            effect: {
                                key: "sacrificed",
                                name: "Serrated Arrow (sacrificed)",
                                category: "",
                                singleUse: true,
                                modifiers: [
                                    { type: "bleedConvert", rollType: "physical", weapon: "ranged", value: 50 },
                                    note("This Bleed ignores Condition Resist: shift-click Apply.", { weapon: "ranged" }),
                                ],
                            },
                        },
                    ],
                    { sacrifice: true },
                ),
            },
        ],
    },
    "Arcane Archer/Bruiser Arrow": {
        self: [
            {
                category: "buff",
                modifiers: [
                    { type: "vulnerability", rollType: "physical", weapon: "bow", damageType: "physical", value: 10 },
                    { type: "vulnerability", rollType: "physical", weapon: "crossbow", damageType: "physical", value: 10 },
                    note("25% chance the target loses their next Major Action.", { weapon: "bow" }),
                    note("25% chance the target loses their next Major Action.", { weapon: "crossbow" }),
                ],
                // "Sacrifice this buff as a free action: your next bow/crossbow attack inflicts 50% Physical
                // Vulnerability and causes the target to lose their next Major Action."
                triggers: action(
                    "Sacrifice",
                    "free",
                    [
                        {
                            action: "grant",
                            effect: {
                                key: "sacrificed",
                                name: "Bruiser Arrow (sacrificed)",
                                category: "",
                                singleUse: true,
                                modifiers: [
                                    { type: "vulnerability", rollType: "physical", weapon: "ranged", damageType: "physical", value: 50 },
                                    note("The target loses their next Major Action.", { weapon: "ranged" }),
                                ],
                            },
                        },
                    ],
                    { sacrifice: true },
                ),
            },
        ],
    },
};
