/** Mirror Mage abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { chanceCameUp, chanceThreshold } from "../../rules/damage-math.ts";
import { count, line, pick, spell, stat, status, vulnerable } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Mirror Mage/Glass Shot": {
        choices: [pick("parity", "Spaces traveled", { odd: "Odd: ice, Slows", even: "Even: light, -10% EV" })],
        attack: (ctx) => spell("7d8", ctx.choices.parity === "even" ? "light" : "ice"),
        target: (ctx) =>
            ctx.choices.parity === "even"
                ? [{ name: "Glass Shot (-10% EV)", category: "condition", changes: [stat("evasion", -10)] }]
                : [status("slowed")],
    },
    "Mirror Mage/Helix Beam": {
        choices: [pick("element", "Element", { ice: "Ice (20% Frozen)", light: "Light (20% Stun)" })],
        area: line(60),
        attack: (ctx) => spell("9d8", ctx.choices.element === "light" ? "light" : "ice", { redirectSwap: ["ice", "light"] }),
        target: [
            {
                name: "Helix Beam",
                category: "condition",
                // The element flips with each redirect, and the chance grows 20% per redirect. Rolled per target.
                resolve: (target, _spec, ctx, info) => {
                    const redirects = info?.redirects ?? 0;
                    const startIce = ctx.choices.element !== "light";
                    const ice = redirects % 2 === 0 ? startIce : !startIce;
                    const chance = 20 + 20 * redirects;
                    const uniform = (globalThis as { CONFIG?: { Dice?: { randomUniform?: () => number } } }).CONFIG?.Dice?.randomUniform;
                    const roll = Math.ceil((uniform?.() ?? Math.random()) * 100);
                    if (!chanceCameUp(roll, chance)) {
                        globalThis.ui?.notifications?.info(`${target.name}: rolled ${roll}, needed ${chanceThreshold(chance)}+ (${chance}%), no ${ice ? "Frozen" : "Stun"}.`);
                        return null;
                    }
                    return ice ? status("frozen") : status("stunned", { duration: "end of target's next turn" });
                },
            },
        ],
        notes: ["Each target rolls its condition chance (20%, +20% per redirect) when you click Apply."],
    },
    "Mirror Mage/Scatter Shards": {
        // Three shards, each aimed separately: it hits the first creature in its path, and if that's an enemy, you aim
        // its one bounce off them (with the range it has left). Each shard rolls its own 5d8.
        choices: [pick("element", "Element", { ice: "Ice", light: "Light" })],
        shots: { count: 3, range: 60, bounces: 1 },
        attack: (ctx) => spell("5d8", ctx.choices.element === "light" ? "light" : "ice"),
    },
    "Mirror Mage/Mirror's Curse": {
        target: [
            {
                name: "Mirror's Curse",
                category: "condition",
                description: "<p>When they cast spells, 50% chance the spell's target is redirected to the caster (AOEs center on them).</p>",
            },
        ],
    },
    "Mirror Mage/Glass Armor": {
        target: (ctx) => [
            {
                category: "buff",
                changes: [
                    stat("magicResist", ctx.scale(50)),
                    { key: "system.elementResist.light", value: ctx.scale(50) },
                    { key: "system.elementResist.ice", value: ctx.scale(50) },
                ],
            },
        ],
        notes: ["Projectiles and line AOEs hitting the target are redirected; melee attackers are pushed back 30 ft. 50% chance to resist being stripped."],
    },
    "Mirror Mage/Beam of Brilliance": {
        choices: [pick("element", "Center line element", { ice: "Ice center, light edges", light: "Light center, ice edges" })],
        area: { shape: "line", size: 60, width: 15, widthPerRedirect: 10 },
        attack: (ctx) => spell("15d8", ctx.choices.element === "light" ? "light" : "ice"),
        notes: [
            "Targets on the edge lines take the other element. Ice inflicts Slow and Frozen; light inflicts -20% EV and Stun until the end of their turn.",
            "Each redirect adds 10 ft of width (traced automatically off your mirrors).",
        ],
    },
    "Mirror Mage/Reflective Barrier": {
        notes: [
            "Create a 15 ft barrier in empty spaces within 30 ft until the end of the turn: it blocks line of sight and sends projectile attacks and line AOEs back at the attacker.",
            "On the attacker's damage card, use the ↩ (redirect to attacker) button instead of Apply.",
        ],
    },
    "Mirror Mage/Remand": {
        choices: [count("mana", "Mana spent on the countered spell")],
        notes: (ctx) => [
            `Counter the spell. Its ${Number(ctx.choices.mana) || 0} mana becomes yours: release it, or cast a Refraction spell (a mirror) as a free reaction with it.`,
        ],
    },
    "Mirror Mage/Plane Mirror": {
        summon: {
            name: "Plane Mirror",
            img: "systems/barbs/assets/mirrors/plane.svg",
            stats: { health: 1 },
            mirror: "plane",
            effects: [{ name: "Mirror", category: "", changes: [vulnerable("all", -100)], description: "<p>Immune to damage and conditions; can't be moved or teleported, but can be dispelled.</p>" }],
            description:
                "Reflects your line AOEs and straight projectile spells by angle, resetting their range (+20% accuracy). Opaque from behind. Rotate the token to aim it: at rotation 0 it faces right.",
        },
    },
    "Mirror Mage/Convex Mirror": {
        summon: {
            name: "Convex Mirror",
            img: "systems/barbs/assets/mirrors/convex.svg",
            stats: { health: 1 },
            mirror: "convex",
            effects: [{ name: "Mirror", category: "", changes: [vulnerable("all", -100)], description: "<p>Immune to damage and conditions; can't be moved or teleported, but can be dispelled.</p>" }],
            description:
                "Hit from behind, it splits the beam into two out the front at 45° angles, resetting range (+20% accuracy). Its front reflects like a plane mirror. Rotate the token to aim it: at rotation 0 it faces right.",
        },
    },
    "Mirror Mage/Concave Mirror": {
        summon: {
            name: "Concave Mirror",
            img: "systems/barbs/assets/mirrors/concave.svg",
            stats: { health: 1 },
            mirror: "concave",
            effects: [{ name: "Mirror", category: "", changes: [vulnerable("all", -100)], description: "<p>Immune to damage and conditions; can't be moved or teleported, but can be dispelled.</p>" }],
            description:
                "Spells hitting its back are stored until the end of the turn, then fired combined out the front orthogonally: maximized dice, +50% accuracy, +50% magic penetration. Dispelled if it combines more than 2 spells in a turn. Its front reflects like a plane mirror.",
        },
        notes: ["Stored spells aren't automated: at the end of the turn, cast the combined attack by hand (max dice, +50% magic penetration)."],
    },
    "Mirror Mage/Move Mirrors": {
        notes: ["Move any of your mirror tokens up to 30 ft and re-rotate them. Their durations refresh (edit their Summoned effect, or note it)."],
    },
};

/** Mirror Mage's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Mirror Mage/Alter Course": {
        notes: [
            "Attacks you redirect deal +50% damage per redirect. Line spells bounce off your mirror tokens automatically; for other redirects use the ↪ (redirected) and ↩ (back at the attacker) buttons on damage cards.",
        ],
    },
};
