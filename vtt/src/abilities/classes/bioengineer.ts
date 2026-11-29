/** Bioengineer abilities. See ../catalog.ts for conventions. */
import type { DamageType } from "../../config.ts";
import { pick, spell, square, stat, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Bioengineer/Amalgam Hunter": {
        summon: {
            name: "Hunter organism",
            img: "icons/creatures/mammals/beast-horned-scaled-glowing-orange.webp",
            stats: { health: 30, speed: 30 },
            description: "Acts on your turn. Obeys Commands; otherwise attacks the closest enemy.",
            actions: [
                { name: "Maul", action: "Major Action", description: "3d12 physical damage to targets in melee range." },
                { name: "Regenerate", action: "Minor Action", description: "Heal itself for 20 HP." },
            ],
        },
        summonActions: { Maul: { attack: strike("3d12", { scaling: "none" }) }, Regenerate: { heal: { formula: "20", self: true } } },
    },
    "Bioengineer/Amalgam Artillery": {
        summon: {
            name: "Artillery organism",
            img: "icons/creatures/invertebrates/spider-mandibles-brown.webp",
            stats: { health: 20, speed: 10 },
            actions: [
                { name: "Spit", action: "Major Action", description: "3d12 physical damage to a target up to 60 ft away." },
                { name: "Mark", action: "Minor Action", description: "Mark a target within 60 ft, decreasing its evasion by 20%." },
            ],
        },
        summonActions: {
            Spit: { attack: strike("3d12", { scaling: "none" }) },
            Mark: { target: [{ name: "Artillery mark (-20% EV)", category: "condition", changes: [stat("evasion", -20)] }] },
        },
    },
    "Bioengineer/Amalgam Trapper": {
        summon: {
            name: "Trapper organism",
            img: "icons/creatures/invertebrates/spider-web-black.webp",
            stats: { health: 40, speed: 70 },
            actions: [
                { name: "Grapple", action: "Major Action", description: "Grapple an adjacent target, Immobilizing it." },
                { name: "Weaken defenses", action: "Minor Action", description: "Halve a grappled target's AC or MR (random if unspecified)." },
            ],
        },
        summonActions: {
            Grapple: { target: [status("immobilized", { name: "Grappled (Trapper)" })] },
            "Weaken defenses": {
                choices: [pick("stat", "Halve", { ac: "AC", magicResist: "MR" })],
                target: (ctx) => [
                    { name: `Trapper: ${ctx.choices.stat === "ac" ? "AC" : "MR"} halved`, category: "condition", changes: [{ key: `system.stats.${String(ctx.choices.stat)}.multiplier`, value: -50 }] },
                ],
            },
        },
    },
    "Bioengineer/Amalgam Bomber": {
        summon: {
            name: "Bomber organism",
            img: "icons/creatures/slimes/slime-movement-pseudopods-green.webp",
            stats: { health: 20, speed: 15 },
            actions: [
                { name: "Self destruct", action: "Major Action", description: "8d12 magic damage of its aspected element in a 25 ft cube (physical if non-aspected)." },
                { name: "Aspect", action: "Minor Action", description: "Change its aspected element." },
            ],
        },
        summonActions: {
            "Self destruct": {
                choices: [pick("element", "Aspect", { physical: "None (physical)", fire: "Fire", water: "Water", earth: "Earth", air: "Air", ice: "Ice", lightning: "Lightning", light: "Light", dark: "Dark" })],
                area: square(25, "all"),
                attack: (ctx) =>
                    ctx.choices.element === "physical" ? strike("8d12", { scaling: "none" }) : spell("8d12", ctx.choices.element as DamageType, { scaling: "none" }),
                notes: ["The bomber dies: delete its token."],
            },
            Aspect: { notes: ["Change the aspected element (pick it when it self-destructs)."] },
        },
    },
    "Bioengineer/Crafted Cleric": {
        summon: {
            name: "Healer organism",
            img: "icons/magic/life/heart-glowing-red.webp",
            stats: { health: 30, mana: 30, speed: 20 },
            actions: [{ name: "Mend", action: "Major Action", description: "Expend 10 mana to heal an adjacent target for 3d12." }],
        },
        summonActions: { Mend: { cost: { resource: "mana", amount: 10 }, heal: { formula: "3d12" } } },
    },
    "Bioengineer/Generate Guardian": {
        summon: {
            name: "Guardian organism",
            img: "icons/creatures/magical/construct-iron-stomping-yellow.webp",
            stats: { health: 50, ac: 20, magicResist: 50, speed: 30 },
            actions: [
                { name: "Transfer", action: "Major Action", description: "Transfer its AC or MR to a target within 30 ft." },
                { name: "Recover", action: "Minor Action", description: "Heal itself for 5 HP or cleanse a condition on itself." },
                { name: "Intercept", action: "Reaction", description: "Block an attack, redirecting it to itself." },
            ],
        },
        summonActions: {
            Transfer: {
                choices: [pick("stat", "Transfer", { ac: "AC (+20)", magicResist: "MR (+50%)" })],
                target: (ctx) => [{ name: "Guardian's protection", category: "buff", changes: [stat(ctx.choices.stat === "ac" ? "ac" : "magicResist", ctx.choices.stat === "ac" ? 20 : 50)] }],
                notes: ["The guardian loses the transferred stat while the target has it."],
            },
            Recover: { heal: { formula: "5", self: true } },
            Intercept: { notes: ["Redirect the attack to the guardian."] },
        },
    },
    "Bioengineer/Absorbing Angel": {
        summon: {
            name: "Angel organism",
            img: "icons/magic/holy/angel-wings-gray.webp",
            stats: { health: 10, speed: 30 },
            actions: [{ name: "Absorb", action: "Major Action", description: "Cleanse a condition on an adjacent target, taking 2 damage." }],
        },
        summonActions: { Absorb: { notes: ["Cleanse a condition on an adjacent target; the angel takes 2 damage."] } },
    },
    "Bioengineer/Child of Life": {
        summon: {
            name: "Homunculus",
            img: "icons/creatures/magical/humanoid-silhouette-glowing-pink.webp",
            stats: { health: 1, speed: 30 },
            description: "Attached to an entity, it's immune to all damage and conditions. Can stabilize a downed entity.",
            actions: [{ name: "Sacrifice", action: "Reaction", description: "Completely absorb an attack that would down or kill its host, dying in the process." }],
        },
        summonActions: { Sacrifice: { notes: ["Absorb the attack completely; the homunculus dies."] } },
    },
    "Bioengineer/Hibernate": {
        target: [status("helpless", { name: "Hibernating (Incapacitated)", resistible: false, description: "<p>Incapacitated; its duration doesn't deplete.</p>" })],
        notes: ["Casting it on an organism already hibernating this way ends it instead."],
    },
};
