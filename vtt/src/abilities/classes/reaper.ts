/** Reaper abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { action, around, count, pick, remind, status, strike, weaken } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Reaper/Soul Rend": {
        choices: [pick("mode", "Choose", { pierce: "Ignore all AC, can't be blocked", lifesteal: "20% lifesteal" })],
        attack: (ctx) =>
            strike("5d10", {
                ignoreAC: ctx.choices.mode === "pierce",
                unblockable: ctx.choices.mode === "pierce" ? 100 : 0,
                lifesteal: ctx.choices.mode === "lifesteal" ? 20 : 0,
            }),
    },
    "Reaper/The End Is Coming": {
        target: [
            { name: "The End Is Coming", category: "condition", description: "<p>Gains a Curse at the start of each turn (every 10 seconds out of combat).</p>" },
        ],
    },
    "Reaper/Call of the Void": {
        attack: { rollType: "magic", damage: [{ formula: "4d10", type: "dark" }] },
        target: [
            {
                name: "Call of the Void",
                category: "condition",
                description: "<p>Movement not toward the caster is difficult terrain; can't dash or teleport except toward them.</p>",
            },
        ],
    },
    "Reaper/Tornado of Souls": {
        area: around(5, "all"),
        attack: strike("5d10"),
        notes: ["If it kills a target, you may repeat it immediately for free."],
    },
    "Reaper/Death Throes": {
        target: [
            {
                name: "Death Throes",
                category: "condition",
                description: "<p>Rerolls all dice, taking the lower (death saves take the higher). Healing on them is half as effective.</p>",
            },
        ],
    },
    "Reaper/Deathstroke": {
        choices: [{ ...count("souls", "Souls sacrificed"), resource: "souls" }],
        attack: (ctx) => strike("6d10", { increase: 100 * Number(ctx.choices.souls), lethality: 20 * Number(ctx.choices.souls) }),
    },
    "Reaper/Frailty of Man": {
        target: [
            weaken(50, {
                name: "Frailty of Man",
                description:
                    "<p>Can't gain buffs, concentrate, benefit from potions or fields, or use reactions and minor actions. 50% Weaken.</p>",
            }),
        ],
        notes: ["Strip all the target's buffs and break their concentration first."],
    },
    "Reaper/Drag To Hell": {
        attack: { rollType: "magic", damage: [{ formula: "6d10", type: "dark" }] },
        target: [
            {
                name: "Drag To Hell",
                category: "condition",
                dot: { formula: "3d10", type: "dark" },
                description: "<p>Pulled 30 ft in a direction of the caster's choice and takes 3d10 dark at the start of each turn.</p>",
            },
        ],
        // "While this condition persists, you may use your reaction to pull the afflicted target 20 ft." The button
        // lives on the caster for the same duration; delete it if the condition ends early.
        self: [
            {
                key: "chain",
                name: "Drag To Hell (chained)",
                category: "",
                description: "<p>Your soul chain on the target. Delete this if their Drag To Hell ends early.</p>",
                triggers: action("Pull", "reaction", [remind("Pull the afflicted target 20 ft in a direction of your choice.")]),
            },
        ],
    },
    "Reaper/Inevitable End": {
        area: around(30),
        attack: strike("8d10"),
        notes: [
            "Per target, by unique conditions from you this combat: 2+ can't be blocked or dodged; 4+ ignores AC; 6+ double damage and 100% Lethality.",
        ],
    },
    "Reaper/Harvester of Life": {
        summon: {
            name: "Harvester",
            img: "icons/magic/death/undead-ghost-scream-teal.webp",
            stats: { health: 50, evasion: 100, speed: 40 },
            copyWeapon: true,
            description:
                "Flies, passes through mundane walls. Telepathically shares what it sees and hears. Its scythe kills count for Ferryman of the Dead.",
            actions: [{ name: "Terrify", action: "Minor Action", description: "Inflict Fear on a random target within 30 ft." }],
        },
        summonActions: { Terrify: { target: [status("fear")] } },
        notes: ["It attacks with a copy of your scythe (in its inventory)."],
    },
};

/** Reaper's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Reaper/Ferryman of the Dead": {
        resources: [{ key: "souls", label: "Souls" }],
        notes: ["Souls are left where enemies die from your scythe or condition spells; picking one up heals 20% max health. Track the ones you hold here."],
    },
};
