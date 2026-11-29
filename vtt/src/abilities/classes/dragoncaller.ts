/** Dragoncaller abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, battlefield, cone, count, line, pick, spell, square, stat, status, strike, vulnerable, weaken } from "../helpers.ts";
import type { AbilityAutomation, EffectSpec, SummonSpec } from "../types.ts";

/** Minor-action buff/debuff pair the juvenile dragons share. */
function dragonMinor(buff: EffectSpec, debuff: EffectSpec): Record<string, AbilityAutomation> {
    return {
        "Rally allies": { area: { shape: "battlefield", affects: "allies" }, target: [{ ...buff, duration: "1 minute", maxStacks: Infinity }] },
        "Menace enemies": { area: { shape: "battlefield" }, target: [{ ...debuff, duration: "1 minute", maxStacks: Infinity }] },
    };
}

const DRAGON_MINOR_ACTIONS = [
    { name: "Rally allies", action: "Minor Action", description: "Buff all other allies for 1 minute, stacking and refreshing." },
    { name: "Menace enemies", action: "Minor Action", description: "Debuff all enemies for 1 minute, stacking and refreshing." },
];

function bronzeDragon(): SummonSpec {
    return {
        name: "Bronze Dragon",
        img: "icons/creatures/reptiles/dragon-horned-blue.webp",
        size: 2,
        stats: { health: 200, ac: 20, evasion: 80, magicResist: 20, conditionResist: 30, speed: 80 },
        description: "Juvenile bronze dragon, flying. A superior hunter: given a magical signature, it can track anyone on a plane.",
        actions: [
            { name: "Claws", action: "Major Action", description: "10d10 physical damage to a single target in melee range." },
            { name: "Breath", action: "Major Action", description: "10d12 lightning magic damage in a 200 ft line." },
            ...DRAGON_MINOR_ACTIONS,
        ],
    };
}

function silverDragon(): SummonSpec {
    return {
        name: "Silver Dragon",
        img: "icons/creatures/reptiles/dragon-horned-blue.webp",
        size: 2,
        stats: { health: 250, ac: 30, evasion: 30, magicResist: 70, conditionResist: 40, speed: 70 },
        description: "Juvenile silver dragon, flying. A master of arcane practice that can study, tamper with, or destroy magic.",
        actions: [
            { name: "Tail", action: "Major Action", description: "8d10 physical damage to all enemies in melee range." },
            { name: "Breath", action: "Major Action", description: "12d8 ice magic damage in an 80 ft cone." },
            ...DRAGON_MINOR_ACTIONS,
        ],
    };
}

function goldDragon(): SummonSpec {
    return {
        name: "Gold Dragon",
        img: "icons/creatures/reptiles/dragon-winged-blue.webp",
        size: 2,
        stats: { health: 300, ac: 80, evasion: 30, magicResist: 50, conditionResist: 50, speed: 75 },
        description:
            "Juvenile gold dragon, flying. Its fire ignores 100% MR. With it, you and your allies can't fail Beast Mastery or Interaction checks, and you get 5 Commands per Command Action.",
        actions: [
            { name: "Breath", action: "Major Action", description: "10d12 fire magic damage in a 45 ft square within 120 ft, leaving a field of fire for 1 minute." },
            ...DRAGON_MINOR_ACTIONS,
        ],
    };
}

const BRONZE_ACTIONS = {
    Claws: { attack: strike("10d10", { scaling: "none" }) },
    Breath: { area: line(200), attack: spell("10d12", "lightning", { scaling: "none" }) },
    ...dragonMinor(
        {
            name: "Bronze Dragon's rally",
            category: "buff",
            changes: [stat("speed", 10)],
            modifiers: [{ type: "penetration", rollType: "physical", damageType: "physical", value: 10 }],
        },
        { name: "Bronze Dragon's menace", category: "condition", changes: [stat("speed", -10), vulnerable("physical", 10)] },
    ),
} satisfies Record<string, AbilityAutomation>;

const SILVER_ACTIONS = {
    Tail: { area: around(5), attack: strike("8d10", { scaling: "none" }) },
    Breath: { area: cone(80), attack: spell("12d8", "ice", { scaling: "none" }) },
    ...dragonMinor(
        {
            name: "Silver Dragon's rally",
            category: "buff",
            changes: [stat("conditionResist", 10)],
            modifiers: [{ type: "penetration", rollType: "all", damageType: "allMagic", value: 10 }],
        },
        { name: "Silver Dragon's menace", category: "condition", changes: [stat("conditionResist", -10), vulnerable("magic", 10)] },
    ),
} satisfies Record<string, AbilityAutomation>;

const GOLD_ACTIONS = {
    Breath: {
        area: square(45),
        attack: spell("10d12", "fire", { scaling: "none", ignoreMR: true }),
        notes: ["Leaves a field of fire for 1 minute: 60 fire damage (ignoring MR) to entities that start/end their turn in it, or enter/leave it."],
    },
    ...dragonMinor(
        { name: "Gold Dragon's rally", category: "buff", modifiers: [{ type: "multiplier", rollType: "all", damageType: "all", value: 20 }] },
        { name: "Gold Dragon's menace", category: "condition", changes: [vulnerable("all", 20)] },
    ),
} satisfies Record<string, AbilityAutomation>;

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Dragoncaller/Bronze Dragon Breath": {
        area: line(200),
        attack: spell("6d12", "lightning"),
        notes: ["All Bronze Dragons you control use their reactions to breathe in directions of your choice."],
    },
    "Dragoncaller/Silver Dragon Breath": {
        area: cone(80),
        attack: spell("10d8", "ice"),
        notes: ["All Silver Dragons you control use their reactions to breathe in directions of your choice."],
    },
    "Dragoncaller/Gold Dragon Breath": {
        area: square(45),
        attack: spell("8d12", "fire"),
        notes: ["All Gold Dragons you control use their reactions to breathe on locations of your choice."],
    },
    "Dragoncaller/Dragonfear": {
        choices: [count("dragons", "Dragons you control (+20% Weaken each)")],
        area: battlefield(),
        target: (ctx) => [status("fear", { duration: "1 minute" }), weaken(20 + 20 * Number(ctx.choices.dragons), { duration: "1 minute" })],
    },
    "Dragoncaller/Dragonflight": {
        choices: [count("dragons", "Dragons you control (+1 target each)")],
        target: [{ category: "buff", description: "<p>All Move Speed becomes flying Move Speed.</p>" }],
        notes: (ctx) => [`Up to ${1 + Number(ctx.choices.dragons)} allies. Each cleanses a condition of their choice.`],
    },
    "Dragoncaller/Dragonsight": {
        choices: [
            pick("bonus", "Bonus", { accuracy: "+50% Accuracy", armor: "+50% Armor Penetration", magic: "+50% Magic Penetration" }),
            count("dragons", "Dragons you control (+1 target each)"),
        ],
        target: (ctx) => [
            {
                category: "buff",
                modifiers:
                    ctx.choices.bonus === "armor"
                        ? [{ type: "penetration", rollType: "physical", damageType: "physical", value: ctx.scale(50) }]
                        : ctx.choices.bonus === "magic"
                          ? [{ type: "penetration", rollType: "all", damageType: "allMagic", value: ctx.scale(50) }]
                          : [],
                description: `<p>True sight${ctx.choices.bonus === "accuracy" ? " and +50% Accuracy" : ""}.</p>`,
            },
        ],
        notes: (ctx) => [`Up to ${1 + Number(ctx.choices.dragons)} allies.`],
    },
    "Dragoncaller/Dragonform": {
        choices: [pick("color", "Dragon", { bronze: "Bronze", silver: "Silver", gold: "Gold" })],
        self: (ctx) => [
            {
                name: `Dragonform (${String(ctx.choices.color)})`,
                category: "",
                changes: [stat("health", 300), stat("ac", 30), stat("magicResist", 30), stat("evasion", 30), stat("conditionResist", 30)],
                description: "<p>Large size, 60 ft flying speed, and the chosen dragon's abilities. Can't cast weapon abilities.</p>",
            },
        ],
        notes: ["Your current health also rises by 300; the transformation ends when that extra health is gone (not automated)."],
    },
    "Dragoncaller/Dragonblood": {
        target: [
            {
                name: "Dragonblood",
                category: "buff",
                changes: [
                    ...["charmed", "confused", "fear", "taunted", "frozen", "petrified", "sleeping", "stunned", "paralyzed"].map((id) => ({
                        key: `system.conditionImmunity.${id}`,
                        value: 1,
                    })),
                    { key: "system.downedBonus", value: 100 },
                ],
                description:
                    "<p>Immune to Charm, Confusion, Fear, Taunt, and conditions that cause lost actions. Downed Health is 200. +30 to Interaction, Magic, and Observation checks. Protected from scrying. Can't be stripped and isn't lost when Downed.</p>",
            },
        ],
        notes: ["+30 to Interaction, Magic, and Observation checks isn't automated (add it to those rolls)."],
    },
    "Dragoncaller/Summon Bronze Dragon": { summon: bronzeDragon(), summonActions: BRONZE_ACTIONS },
    "Dragoncaller/Summon Silver Dragon": { summon: silverDragon(), summonActions: SILVER_ACTIONS },
    "Dragoncaller/Summon Gold Dragon": { summon: goldDragon(), summonActions: GOLD_ACTIONS },
    "Dragoncaller/Dragonstorm": {
        rolls: { dragon: "1d3" },
        summon: (ctx) => ({ ...[bronzeDragon(), silverDragon(), goldDragon()][Math.clamp(ctx.rolls.dragon, 1, 3) - 1], duration: "1 minute" }),
        summonActions: { ...BRONZE_ACTIONS, Tail: SILVER_ACTIONS.Tail },
        notes: [
            "Concentration on the portal. A random dragon emerges at the start of each of your turns; use the ability again then (no cost) for the next one.",
        ],
    },
};

/** Dragoncaller's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Dragoncaller/Draconic Pact": {
        resources: [{ key: "pacts", label: "Draconic Pacts" }],
        notes: ["Your summoned creatures permanently gain +100% increased damage per pact."],
    },
};
