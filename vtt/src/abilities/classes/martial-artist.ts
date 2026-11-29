/** Martial Artist abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, burst, cone, count, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Martial Artist/Focus Energy": {
        self: (ctx) => [{ category: "buff", singleUse: true, modifiers: [{ type: "comboChance", rollType: "physical", value: ctx.scale(30) }] }],
    },
    "Martial Artist/Straight Punch": {
        attack: strike("4dU"),
        notes: ["Your next combo roll has +20% if this is the first move in the combo."],
    },
    "Martial Artist/Roundhouse Kick": {
        area: around(5, "all"),
        attack: strike("4dU"),
        notes: (ctx) => [`Your next combo roll has +${5 * ctx.targets.length}% (+5% per enemy hit).`],
    },
    "Martial Artist/Backstep": {
        notes: ["Dash up to 20 ft. If it avoids damage, your next combo roll has +20%."],
    },
    "Martial Artist/Choke Hold": {
        attack: strike("5dU"),
        target: [status("immobilized", { name: "Choke Hold (grappled)", description: "<p>Grappled. Abilities targeting it have +15% combo chance.</p>" })],
        notes: ["At the end of your combo, you may throw the target 20 ft in any direction."],
    },
    "Martial Artist/Axe Kick": {
        area: cone(10, "all"),
        attack: strike("5dU"),
        target: [status("stunned", { duration: "start of target's next turn", within: 5 })],
        notes: ["Non-adjacent targets are pushed 15 ft. If you fail to damage, stun, or push anyone, your next combo roll has +20%."],
    },
    "Martial Artist/Arrow Catch": {
        notes: ["Block a ranged attack on you or an adjacent ally, then either give your next combo roll +15% or redirect the attack back."],
    },
    "Martial Artist/Flying Kick": {
        choices: [yesNo("full", "Your dash's displacement was 20 ft (+20% combo)")],
        attack: (ctx) => strike("6dU", { combo: ctx.choices.full ? 20 : 0 }),
        notes: ["Dash up to 20 ft first."],
    },
    "Martial Artist/Open Palm Strike": {
        attack: strike("6dU"),
        notes: ["Dash up to 20 ft, hitting every enemy you pass through. Through 3+ enemies or an ally: next combo roll +20%."],
    },
    "Martial Artist/Adaptive Brawling": {
        self: [{ category: "buff", description: "<p>Once per turn, reroll a failed combo roll at -10% combo chance. Resets when you kill an enemy.</p>" }],
    },
    "Martial Artist/Barrage of Blows": {
        choices: [count("combos", "Successful combo rolls this turn")],
        attack: (ctx) => strike("2dU", { hits: 1 + Number(ctx.choices.combos) }),
        notes: ["You stop rolling combo chance for the rest of the turn."],
    },
    "Martial Artist/Dragonfall Kick": {
        choices: [yesNo("noDash", "Didn't dash (+20% next combo roll)")],
        area: burst(20),
        attack: (ctx) => strike("8dU", { increase: 20 * ctx.targets.length }),
        target: [status("prone"), status("crippled")],
        notes: ["Dash to an empty space in range first and center the area on your landing. +20% damage per enemy hit."],
    },
};

/** Martial Artist's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Martial Artist/Flurry Of Blows": {
        monkMastery: true,
        notes: ["Make an unarmed autoattack as a Minor Action, or as a free action after any combo roll."],
    },
};
