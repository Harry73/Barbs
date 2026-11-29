/** Warper abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { CROWD_CONTROL, cone, pick, square, statPercent, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Warper/Stunbolt": { target: [status("stunned", { duration: "start of target's next turn" })] },
    "Warper/Quicksilver Dagger": {
        attack: (ctx) => {
            const cc = [...(ctx.targets[0]?.statuses ?? [])].filter((s) => CROWD_CONTROL.includes(s)).length;
            return strike(cc ? `5d4 + ${cc}d4` : "5d4");
        },
        notes: (ctx) => [`${[...(ctx.targets[0]?.statuses ?? [])].filter((s) => CROWD_CONTROL.includes(s)).length} crowd control condition(s) on the target.`],
    },
    "Warper/Ensorcelled Hibernation": {
        area: square(20, "all"),
        target: [status("sleeping", { duration: "1 minute" })],
        notes: ["Anyone who resists the Sleep is Stunned instead (apply Stunned to them by hand)."],
    },
    "Warper/Sever Tendons": {
        attack: strike("6d4"),
        target: [status("crippled")],
        notes: ["You may then dash 20 ft in any direction."],
    },
    "Warper/Dazzling Spray": {
        area: cone(60, "all"),
        target: [status("confused", { duration: "1 minute" })],
        notes: ["You're Hidden from anyone Confused this way."],
    },
    "Warper/Hunter's Knife": {
        choices: [pick("mode", "Mark effect", { cr: "Target loses 20% of its CR", teleport: "Your teleports next to it cost half mana" })],
        attack: strike("6d4"),
        target: (ctx) =>
            ctx.choices.mode === "cr"
                ? [{ name: "Hunter's Knife", category: "condition", resistible: false, changes: [statPercent("conditionResist", -20)] }]
                : [{ name: "Hunter's Knife", category: "condition", resistible: false, description: "<p>Teleports next to this target cost the Warper half mana.</p>" }],
    },
    "Warper/Fulminant Prism": {
        target: [status("immobilized", { name: "Fulminant Prism", description: "<p>Can't move, dash, teleport, planeswalk, or be displaced.</p>" })],
    },
};

/** Warper's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Warper/Opportunistic Predator": {
        rollHook: (builder, info) => {
            if (info.targets.some((t) => [...t.statuses].some((s) => CROWD_CONTROL.includes(s)))) {
                builder.addCritChance(50).addNote("Opportunistic Predator: +50% crit chance (once per round).");
            }
        },
    },
};
