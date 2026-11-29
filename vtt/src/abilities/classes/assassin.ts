/** Assassin abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { note, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { resources, weaponCategory } from "../../passives/helpers.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Assassin/Backstab": {
        attack: (ctx) => strike("3d4", { maximize: ctx.actor.statuses.has("hidden") }),
        notes: (ctx) => (ctx.actor.statuses.has("hidden") ? ["Hidden: max damage on all damage dice."] : []),
    },
    "Assassin/Focus": {
        // "Your next attack". Spells can't crit, so only physical attacks consume it.
        self: (ctx) => [
            { category: "buff", singleUse: true, modifiers: [{ type: "critChance", rollType: "physical", value: ctx.scale(30) }] },
        ],
    },
    "Assassin/Vanish": {
        choices: [yesNo("reaction", "Cast as a reaction (30 stamina)")],
        cost: (ctx) => ({ resource: "stamina", amount: ctx.choices.reaction ? 30 : 10 }),
        self: [status("hidden")],
        notes: ["You may dash up to 10 ft in any direction."],
    },
    "Assassin/Pounce": {
        attack: strike("4d4"),
        notes: ["Dash up to 15 ft toward the target first."],
    },
    "Assassin/Sharpen": {
        self: [{ category: "buff", modifiers: [note("d4 damage dice are d6 instead (not automated)")] }],
    },
    "Assassin/Skyfall": {
        attack: strike("8d4", { critDamage: 100 }),
        notes: ["Only while falling on the target from at least 10 ft above."],
    },
    "Assassin/Massacre": {
        attack: strike("16d4"),
        notes: [
            "Divide the dice among adjacent targets as you choose; each die on a target adds 5% Lethality. Crit is rolled once for all dice.",
        ],
    },
    "Assassin/Stalk": {
        self: [status("hidden")],
        notes: ["While hidden, dash up to 60 ft. If you then succeed on a Sneak check, repeat for free."],
    },
    "Assassin/Bloodlust": {
        self: [
            {
                category: "buff",
                triggers: [{ event: "kill", action: "note", value: "Killing blow: your Move, Major, and Minor actions reset." }],
                description: "<p>Dealing a killing blow on an enemy resets your Move, Major, and Minor actions.</p>",
            },
        ],
    },
    "Assassin/Pursue": {
        target: [
            {
                name: "Pursued",
                category: "",
                duration: "Endless",
                maxStacks: Infinity,
                resistible: false,
                description: "<p>Marked by an Assassin: +50% critical damage modifier on their attacks against this target, per mark.</p>",
            },
        ],
        // The Assassin's side: +50% crit damage per mark they put on whoever they're attacking.
        self: [
            {
                name: "Pursuer",
                category: "",
                duration: "Endless",
                modifiers: [{ type: "critDamage", rollType: "physical", value: "50 * @target.marks.pursued", conditions: "target:mark:pursued" }],
                description: "<p>+50% critical damage modifier against each target, per Pursued mark you've put on them.</p>",
            },
        ],
        notes: ["Move an equal distance towards the target. Attack one marked target at a time for the crit bonus to count."],
    },
};

/** Assassin's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Assassin/Assassinate": {
        rollHook: (builder, info) => {
            if (weaponCategory(info.weapon) !== "shortblade") return;
            const target = info.targets[0];
            if (!target) return;
            const { value, max } = resources(target).health;
            if (value >= max) builder.addMultiplier("all", 100).addNote("Assassinate: uninjured target, double damage.");
        },
    },
};
