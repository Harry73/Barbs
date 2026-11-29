/** Aquamancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { action, around, count, damageIncrease, line, onHit, pick, remind, spell, square, stat, status, strike, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { immune } from "./shared.ts";

/* -------------------------------------------- */
/*  Draught of Vigor                            */
/* -------------------------------------------- */

function DRAUGHT_OPTIONS(): Record<string, string> {
    return {
        onHit: "Physical attacks: on hit 4d6 water",
        spell: "Spell attacks +30% magic damage",
        heal: "Heal 10 each turn",
        speed: "+20 movement speed",
        crit: "+10% crit chance",
        critDamage: "+100% crit damage modifier",
        skills: "+20 to all skill checks",
        skill: "Roll one of the caster's skills",
        language: "Speak one of the caster's languages",
    };
}

function draughtEffect(key: string, scale: (n: number) => number, dice: (f: string) => string) {
    const label = DRAUGHT_OPTIONS()[key] ?? key;
    const base = { name: `Draught of Vigor: ${label}`, category: "buff" as const };
    switch (key) {
        case "onHit":
            return { ...base, modifiers: [onHit(dice("4d6"), "water")] };
        case "spell":
            return { ...base, modifiers: [damageIncrease(scale(30), { rollType: "magic", damageType: "allMagic" })] };
        case "speed":
            return { ...base, changes: [stat("speed", scale(20))] };
        case "crit":
            return { ...base, modifiers: [{ type: "critChance" as const, rollType: "all" as const, value: scale(10) }] };
        case "critDamage":
            return { ...base, modifiers: [{ type: "critDamage" as const, rollType: "all" as const, value: scale(100) }] };
        case "heal":
            return {
                ...base,
                triggers: [{ event: "turnStart" as const, action: "restore" as const, type: "health", value: scale(10) }],
                description: "<p>Heal 10 health at the beginning of each turn.</p>",
            };
        case "skills":
            return { ...base, changes: [{ key: "system.skillBonus", value: scale(20) }] };
        default:
            return { ...base, description: `<p>${label}.</p>` };
    }
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Aquamancer/Baptize": {
        heal: { formula: "6d6" },
        summarize: (result) => {
            const sixes = result.parts
                .flatMap((p) => p.roll.dice.flatMap((d) => d.results))
                .filter((r) => r.active && r.result === 6).length;
            return sixes ? [`Rolled ${sixes} six${sixes > 1 ? "es" : ""}: cleanse ${sixes} random condition(s).`] : [];
        },
    },
    "Aquamancer/Hydro Pump": {
        area: line(60),
        attack: spell("6d6", "water"),
        notes: ["The last enemy in the line is pushed 10 ft away from you."],
    },
    "Aquamancer/Rain of Wellness": {
        area: square(30, "allies"),
        target: (ctx) => [
            { category: "buff", duration: "start of your next turn", changes: [stat("conditionResist", ctx.scale(20))] },
        ],
        notes: [
            "Allies in the rain cleanse a condition of their choice now, and again when it ends at the start of your next turn.",
        ],
    },
    "Aquamancer/Tidal Wave": {
        // The shallow water it leaves behind is difficult terrain for an hour.
        area: { ...square(30), zone: { events: [], difficultTerrain: true, duration: "1 hour" } },
        attack: spell("8d6", "water"),
    },
    "Aquamancer/Washout": {
        choices: [count("mana", "Mana spent on the countered spell")],
        heal: (ctx) => ({ formula: String(Number(ctx.choices.mana) || 0), self: true }),
        notes: ["Counter the triggering spell."],
    },
    "Aquamancer/Draught of Vigor": {
        choices: [
            pick("first", "First effect", DRAUGHT_OPTIONS()),
            pick("second", "Second effect", DRAUGHT_OPTIONS(), "Must differ from the first."),
            yesNo("bottle", "Bottle it into a potion (+20 mana)"),
        ],
        cost: (ctx) => ({ resource: "mana", amount: 40 + (ctx.choices.bottle ? 20 : 0) }),
        target: (ctx) => {
            const picks = [...new Set([String(ctx.choices.first), String(ctx.choices.second)])];
            return picks.map((key) => draughtEffect(key, ctx.scale, ctx.dice));
        },
        notes: (ctx) => [
            ...(ctx.choices.first === ctx.choices.second ? ["You picked the same effect twice; it only applies once."] : []),
            ...(ctx.choices.bottle ? ["Bottled: the potion expires in 1 hour."] : []),
        ],
    },
    "Aquamancer/Water Whip": {
        attack: spell("9d6", "water", { canCrit: true, unblockable: 100, cannotMiss: true }),
        notes: ["If it doesn't fail, you may pull the target 10 ft toward you."],
    },
    "Aquamancer/Bubble Barrier": {
        target: (ctx) => [
            { name: "Bubble: AC", category: "buff", changes: [stat("ac", ctx.scale(20))] },
            { name: "Bubble: MR", category: "buff", changes: [stat("magicResist", ctx.scale(30))] },
            { name: "Bubble: Evasion", category: "buff", changes: [stat("evasion", ctx.scale(25))] },
        ],
        notes: ["Divide the three orbs among targets. Each orb blocks one attack on its bearer, then dissipates (remove it)."],
    },
    "Aquamancer/Whirlpool": {
        // Stays on the map: each enemy starting their turn in it is Immobilized and takes 10d6 water.
        area: {
            ...square(35),
            zone: {
                events: ["tokenTurnStart"],
                damage: { formula: "10d6", type: "water" },
                effect: status("immobilized", { duration: "end of target's next turn" }),
                note: "Pulled to the center. In the center 15 ft square instead: 15d6 water (add 5d6 by hand) and drowning (25% chance to die at the end of their turn).",
                actions: action("Move the whirlpool", "major", [remind("Move the whirlpool up to 20 ft in any direction, at no mana cost (drag its region).")]),
            },
        },
    },
    "Aquamancer/Fountain of Purity": {
        choices: [count("extra", "Extra fountains (30 mana each)", 4)],
        cost: (ctx) => ({ resource: "mana", amount: 60 + 30 * (Number(ctx.choices.extra) || 0) }),
        heal: { formula: "30" },
        summon: (ctx) => ({
            name: "Fountain of Purity",
            img: "icons/environment/settlement/well.webp",
            count: 2 + (Number(ctx.choices.extra) || 0),
            size: 2,
            stats: { health: 1 },
            effects: [
                { name: "Fountain", category: "", changes: [vulnerable("all", -100)], description: "<p>Allies standing next to a fountain gain +30% CR and +30% evasion.</p>" },
            ],
            actions: [{ name: "Drink", action: "1 Minor Action", description: "An adjacent ally drinks: heal 30 health and cleanse 1 condition of their choice." }],
            description: "Allies next to it gain +30% CR and +30% evasion. Allies may drink from it as a minor action.",
        }),
        summonActions: { Drink: { heal: { formula: "30" }, notes: ["Target the ally drinking. They also cleanse 1 condition of their choice."] } },
        notes: ["Allies within 10 ft of a fountain heal 30 (apply to them) and cleanse 1 condition of their choice."],
    },
    "Aquamancer/Summon Water Weird": {
        summon: {
            name: "Water Weird",
            img: "icons/creatures/slimes/slime-movement-pseudopods-green.webp",
            size: 2,
            stats: { health: 100, evasion: 50, magicResist: 50, conditionResist: 100 },
            effects: [immune(["physical"], "Immune to physical damage")],
            description: "Large, water element affinity. Obeys your Commands; otherwise approaches nearby enemies.",
            actions: [
                { name: "Swipe", action: "Major Action", description: "10d6 physical damage to all adjacent enemies, pushing them back 20 ft." },
                { name: "Water Blast", action: "Major Action", description: "12d6 water magic damage in a 15 ft square within 60 ft, inflicting stacking 20% water vulnerability." },
                { name: "Protect", action: "Reaction", description: "Block an attack targeting an adjacent ally." },
            ],
        },
        summonActions: {
            Swipe: { area: around(5), attack: strike("10d6", { scaling: "none" }), notes: ["Push targets back 20 ft."] },
            "Water Blast": {
                area: square(15),
                attack: spell("12d6", "water", { scaling: "none" }),
                target: [{ name: "Water vulnerability (20%)", category: "condition", maxStacks: Infinity, changes: [vulnerable("water", 20)] }],
            },
            Protect: { notes: ["Block an attack targeting an adjacent ally."] },
        },
    },
};

/** Aquamancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Aquamancer/Turning Tides": {
        states: [{ key: "tide", label: "Tide", options: { flood: "Flood Tide", ebb: "Ebb Tide" }, default: "flood" }],
        rollHook: (builder, info, p) => {
            if (!info.tags.includes("water")) return;
            const tide = p.state("tide");
            if (tide === "flood" && info.rollType === "magic") builder.addMultiplier("all", 50);
            if (tide === "ebb" && info.rollType === "healing") builder.addMultiplier("healing", 50);
        },
        onTurnStart: async (p) => {
            await p.item.update({ "system.state.tide": p.state("tide") === "flood" ? "ebb" : "flood" } as never);
        },
        notes: [
            "Flood Tide: water damage spells +50%, forced movement +20 ft. Ebb Tide: water healing +50%, your buffs grant +20% MR.",
            "Swaps automatically at the start of each of your turns.",
        ],
    },
};
