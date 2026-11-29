/** Aeromancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { chanceCameUp } from "../../rules/damage-math.ts";
import { action, cone, count, remind, spell, spend, square, stat, status, strike, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Aeromancer/Tailwind": {
        target: (ctx) => [{ category: "buff", changes: [stat("speed", ctx.scale(20))] }],
        notes: ["The target can end the buff as a reaction to dash 20 ft in any direction."],
    },
    "Aeromancer/Wind Slash": {
        attack: spell("6d8", "air", { unblockable: 100, cannotMiss: true }),
        notes: ["Also hits up to 2 enemies adjacent to the target (target them too). Bypasses barriers."],
    },
    "Aeromancer/Aeroblast": {
        choices: [{ ...yesNo("windsOfWar", "Expend 4 Winds of War stacks to knock prone"), resource: "winds", amount: 4 }],
        target: (ctx) => (ctx.choices.windsOfWar ? [status("prone")] : []),
        notes: ["Push the target 20 ft in a direction of your choice."],
    },
    "Aeromancer/Blowback": {
        target: [{ name: "Blowback", category: "condition", duration: "end of target's next turn", description: "<p>Non-melee abilities have their range halved.</p>" }],
        notes: ["Counter the triggering spell."],
    },
    "Aeromancer/Sky Uppercut": {
        attack: spell("8d8", "air"),
        target: [status("airborne", { changes: [vulnerable("air", 50)], description: "<p>Knocked Up, with 50% air vulnerability until this ends.</p>" })],
    },
    "Aeromancer/Vicious Cyclone": {
        choices: [count("extra", "Extra 20-mana steps (+5 ft each)")],
        cost: (ctx) => ({ resource: "mana", amount: 40 + 20 * Number(ctx.choices.extra) }),
        // The cyclone stays: enemies starting their turn in it take 4d8 air.
        area: (ctx) => ({ ...square(15 + 5 * Number(ctx.choices.extra)), zone: { events: ["tokenTurnStart"], damage: { formula: "4d8", type: "air" } } }),
        attack: spell("6d8", "air"),
        notes: ["Concentration. Knocked Up enemies in the cyclone stay Airborne."],
    },
    "Aeromancer/Buffeting Storm": {
        target: (ctx) => [
            { name: "Buffeting Storm (ally)", category: "buff", affects: "allies", changes: [stat("speed", ctx.scale(20))] },
            { name: "Buffeting Storm (enemy)", category: "condition", affects: "enemies", resistible: false, changes: [stat("speed", -20)] },
        ],
        // While concentrating, a 5 mana push as a Minor Action.
        self: (ctx) =>
            ctx.choices.concentrate
                ? [
                      {
                          key: "storm",
                          name: "Buffeting Storm (concentrating)",
                          category: "",
                          triggers: action("Push", "minor", [spend(5, "mana"), remind("Push a target of your choice 10 ft in any direction.")]),
                      },
                  ]
                : [],
    },
    "Aeromancer/Vicious Hurricane": {
        self: [{ name: "Vicious Hurricane", category: "", modifiers: [{ type: "penetration", rollType: "magic", damageType: "air", value: 100 }] }],
        notes: [
            "Concentration. At the end of each of your turns, deal 10d8 air magic damage to all enemies in range and Knock them Up.",
            "While concentrating you can cast any air spell you know as a reaction.",
        ],
    },
    "Aeromancer/Take Flight": {
        target: (ctx) => [{ category: "buff", changes: [stat("evasion", ctx.scale(20))] }],
        notes: ["Concentration. All movement speed becomes flying speed, and attack range increases by 50%."],
    },
    "Aeromancer/Summon Wyvern": {
        summon: {
            name: "Wyvern",
            img: "icons/creatures/reptiles/dragon-winged-blue.webp",
            stats: { health: 100, ac: 20, evasion: 50, magicResist: 50, speed: 50 },
            description: "Flies. Innately 100% vulnerable to attacks from bows and crossbows. Obeys your Commands; otherwise flies at enemies.",
            actions: [
                { name: "Claw", action: "Major Action", description: "Melee claw attack for 5d10 physical damage." },
                { name: "Breath", action: "Major Action", description: "30 ft cone breath for 10d8 air magic damage (33% recharge)." },
            ],
        },
        summonActions: {
            Claw: { attack: strike("5d10", { scaling: "none" }) },
            Breath: {
                rolls: { recharge: "1d100" },
                area: cone(30),
                attack: spell("10d8", "air", { scaling: "none" }),
                notes: (ctx) => [chanceCameUp(ctx.rolls.recharge, 33) ? "Breath recharges (33%)." : "Breath does not recharge this time."],
            },
        },
    },
};

/** Aeromancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Aeromancer/Winds of War": {
        resources: [{ key: "winds", label: "Winds of War" }],
        abilityChoices: (info) =>
            info.tags.includes("air")
                ? [{ key: "passive.winds", label: "Consume Winds of War (+5% air damage each)", type: "number", default: 0, min: 0, resource: "winds" }]
                : [],
        rollHook: (builder, info) => {
            const n = Number(info.choices["passive.winds"]) || 0;
            if (n) builder.addMultiplier("air", 5 * n);
        },
        notes: ["Gain a stack per 5 ft moved with a Move Action or dash (use +)."],
    },
};
