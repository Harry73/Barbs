/** Warrior abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, battlefield, bleed, cone, count, damageIncrease, line, pick, stat, statPercent, status, strike, vulnerable } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { BLOCK_NOTE, blockFor } from "./shared.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Warrior/Spill Blood": {
        attack: strike("4d10"),
        target: [bleed("1d10")],
        notes: ["The Bleed is amplified by your passive (not automated)."],
    },
    "Warrior/\"Charge!\"": {
        area: battlefield("allies"),
        target: (ctx) => [{ category: "buff", duration: "end of your next turn", modifiers: [damageIncrease(ctx.scale(50))] }],
        notes: ["All other allies who can hear you may use their reaction to move up to their speed."],
    },
    "Warrior/Cut Down": {
        choices: [pick("mode", "Choose", { cone: "10 ft cone, knock prone", line: "25 ft horizontal line, knock back 10 ft", both: "Both (3+ buffs)" })],
        area: (ctx) => (ctx.choices.mode === "line" ? line(25) : cone(10)),
        attack: strike("3d10"),
        target: (ctx) => (ctx.choices.mode === "line" ? [] : [status("prone")]),
        notes: (ctx) => (ctx.choices.mode === "both" ? ["Both: use it again for the line (the area here is the cone)."] : []),
    },
    "Warrior/Reinforce Armor": {
        choices: [
            count("buffs", "Buffs sacrificed"),
            pick("stat", "Increase", { ac: "AC", evasion: "Evasion", magicResist: "MR" }),
        ],
        self: (ctx) => [
            { category: "buff", changes: [statPercent(String(ctx.choices.stat) as "ac" | "evasion" | "magicResist", ctx.scale(25 * Number(ctx.choices.buffs)))] },
        ],
        notes: ["Remove the sacrificed buffs yourself (right-click them in the effects panel). Recasting ends the previous buff."],
    },
    "Warrior/\"Fight Me!\"": {
        area: battlefield(),
        target: [status("taunted", { duration: "1 minute" })],
        notes: ["All enemies who can hear you break concentration. Enemies taunted by this before are immune."],
    },
    "Warrior/Hack and Slash": {
        attack: strike("4d10"),
        notes: ["You may sacrifice a buff to repeat it for free."],
    },
    "Warrior/\"Overcome!\"": {
        area: battlefield("allies"),
        target: [{ name: "Overcome!", category: "buff", cleanse: ["fear", "stunned", "paralyzed", "confused", "sleeping", "charmed"] }],
        notes: ["Downed allies within 1000 ft are stabilized. Allies may use their reaction to cleanse another condition."],
    },
    "Warrior/Summary Execution": {
        choices: [count("buffs", "Buffs sacrificed (+10% Lethality each)")],
        area: around(5, "all"),
        attack: strike("8d10"),
        notes: (ctx) => [`Lethality equal to each target's % missing health after damage, plus ${10 * Number(ctx.choices.buffs)}%.`],
    },
    "Warrior/Paragon of Victory": {
        choices: [pick("tier", "Buffs sacrificed", { five: "5: immune to physical damage", ten: "10: also immune to conditions", fifteen: "15: also +50 speed, +100% damage" })],
        self: (ctx) => [
            {
                category: "buff",
                changes: ctx.choices.tier === "fifteen" ? [stat("speed", ctx.scale(50))] : [],
                modifiers: ctx.choices.tier === "fifteen" ? [damageIncrease(ctx.scale(100))] : [],
                description: `<p>${{ five: "Immune to physical damage.", ten: "Immune to physical damage, conditions, and crowd control.", fifteen: "Immune to physical damage, conditions, and crowd control." }[String(ctx.choices.tier)]}</p>`,
            },
        ],
        notes: ["Concentration. Remove the sacrificed buffs yourself. Immunities aren't automated."],
    },
    "Warrior/\"Kill them all!\"": {
        area: battlefield(),
        target: [
            { name: "Kill them all!", category: "condition", changes: [vulnerable("physical", 50)], description: "<p>50% physical vulnerability; natural elemental resistances lost.</p>" },
            status("fear"),
        ],
        notes: ["Strip all buffs from enemies who can hear you and distribute them among you and your allies."],
    },
    "Warrior/Shields Up": {
        ...blockFor("Shields Up", (ctx) => 25 + 25 * ctx.buffs),
        notes: (ctx) => [`Blocks ${Math.min(100, 25 + 25 * ctx.buffs)}% (25% + 25% per buff on you).`, BLOCK_NOTE],
    },
    "Warrior/Take Cover": {
        choices: [pick("mode", "Choose one", { shield: "Body shield (+30 AC, attack hits both)", tackle: "Tackle (+30% evasion, both prone)", drag: "Drag to safety (dash 20 ft more)" })],
        self: (ctx) => (ctx.choices.mode === "tackle" ? [{ name: "Take Cover", category: "buff", duration: "end of turn", changes: [stat("evasion", 30)] }, status("prone", { key: "prone" })] : []),
        target: (ctx) =>
            ctx.choices.mode === "shield"
                ? [{ name: "Take Cover", category: "buff", duration: "end of turn", changes: [stat("ac", 30)] }]
                : ctx.choices.mode === "tackle"
                  ? [{ name: "Take Cover", category: "buff", duration: "end of turn", changes: [stat("evasion", 30)] }, status("prone", { resistible: false })]
                  : [],
        notes: (ctx) =>
            ctx.choices.mode === "shield"
                ? ["Dash to the targeted ally first. The attack is redirected to both of you: apply its damage to each."]
                : ctx.choices.mode === "drag"
                  ? ["Dash to the targeted ally, then dash 20 ft more dragging them; they lose their reaction if they still have one."]
                  : ["Dash to the targeted ally first; you're both knocked prone."],
    },
};

function countBuffs(actor: Actor.Implementation): number {
    return [...actor.allApplicableEffects()].filter((e) => e.active && (e.system as unknown as { category?: string }).category === "buff").length;
}

/** Warrior's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Warrior/Warleader": {
        rollHook: (builder, info) => {
            const buffs = countBuffs(info.actor);
            if (buffs && info.rollType === "physical") builder.addMultiplier("physical", 25 * buffs);
        },
        notes: ["End a buff as a free action on your turn to give an ally's next attack +25% damage."],
    },
};
