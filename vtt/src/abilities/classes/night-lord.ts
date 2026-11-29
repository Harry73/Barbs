/** Night Lord abilities. See ../catalog.ts for conventions. */
import { around, pick, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Night Lord/Flashbang": {
        area: around(40),
        target: [status("blind"), status("prone")],
        notes: ["Enemies not Blinded by this before have -30% CR against the Blind (shift-click to skip the CR roll if they fail anyway)."],
    },
    "Night Lord/Larceny": {
        // TODO: double-check with the rulebook author that drained health ignores AC/MR.
        attack: strike("6d6", { scaling: "none", trueDamage: true, healRolled: 100 }),
        target: [{ name: "Larceny mark", category: "condition", resistible: false, changes: [{ key: "system.skillBonus", value: -30 }], description: "<p>-30 to skill checks until their next long rest.</p>" }],
        summarize: (result) => {
            const sixes = result.parts.flatMap((p) => p.roll.dice.flatMap((d) => d.results)).filter((r) => r.active && r.result === 6).length;
            return [`Rolled ${sixes} six(es): strip ${sixes} buff(s) from the target and apply them to yourself.`];
        },
        notes: ["You heal for the health drained (the lifesteal heal assumes all of it lands)."],
    },
    "Night Lord/Robbery": {
        choices: [pick("resource", "Drain", { stamina: "Stamina", mana: "Mana" })],
        drain: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", formula: "6d6" }),
        target: [{ name: "Robbery mark", category: "condition", resistible: false, description: "<p>Forgets the last ability they cast until their next long rest. Can only be marked once.</p>" }],
    },
    "Night Lord/Nothing Sacred": {
        area: {
            ...around(20, "all"),
            zone: {
                events: ["tokenEnter", "tokenExit", "tokenTurnStart"],
                affects: "all",
                effect: status("silenced", { name: "Nothing Sacred", duration: "Endless", resistible: false }),
                whileInside: true,
            },
        },
        notes: ["Dispel all defensive spells within range. Inside the field you auto-succeed at unlocking things."],
    },
    "Night Lord/Decoy": {
        area: { shape: "battlefield" },
        target: [status("taunted", { duration: "1 minute" }), status("charmed", { duration: "1 minute" })],
        summon: {
            name: "Decoy",
            img: "icons/magic/control/silhouette-hold-change-blue.webp",
            stats: { health: 1 },
            description: "Charmed enemies must use their Move Action to approach it. When an enemy moves toward it, you may dash an equal distance as a free reaction.",
        },
        notes: ["Only enemies in line of sight of the Decoy. Enemies not Taunted/Charmed by it before have -30% CR."],
    },
};
