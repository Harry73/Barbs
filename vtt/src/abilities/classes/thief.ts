/** Thief abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { pick, square, stat, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

const STANCE = (options: Record<string, string>) => ({ ...pick("stance", "Stance", options), state: "stance" });

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Thief/Cloak and Dagger": {
        choices: [STANCE({ none: "Neither", hit: "Hit Stance (+100% crit damage)", run: "Run Stance (+20% crit chance)" })],
        attack: (ctx) => strike("5d4", { critDamage: ctx.choices.stance === "hit" ? 100 : 0, critChance: ctx.choices.stance === "run" ? 20 : 0 }),
    },
    "Thief/Blade in the Dark": {
        choices: [pick("stance", "Entered this turn", { none: "Neither", hit: "Hit Stance", run: "Run Stance" })],
        attack: strike("5d4"),
        self: (ctx) =>
            ctx.choices.stance === "hit"
                ? [{ category: "buff", duration: "end of your next turn", modifiers: [{ type: "critDamage", rollType: "physical", value: ctx.scale(50) }] }]
                : ctx.choices.stance === "run"
                  ? [{ category: "buff", duration: "end of your next turn", modifiers: [{ type: "critChance", rollType: "physical", value: ctx.scale(10) }] }]
                  : [],
        notes: (ctx) =>
            ctx.choices.stance === "hit"
                ? ["You may dash adjacent to the target after the attack."]
                : ctx.choices.stance === "run"
                  ? ["This attack doesn't break Hidden."]
                  : [],
    },
    "Thief/Frenetic Assault": {
        choices: [STANCE({ none: "Neither", hit: "Hit Stance (on hit: -10 AC/EV/MR)", run: "Run Stance (dash 10 ft before each hit)" })],
        attack: strike("1d4", { hits: 3 }),
        notes: (ctx) =>
            ctx.choices.stance === "hit"
                ? ["Each hit: the target loses your choice of 10 AC, 10% evasion, or 10% MR."]
                : ctx.choices.stance === "run"
                  ? ["Dash up to 10 ft before each hit; you may choose new targets for each."]
                  : [],
    },
    "Thief/Phantom Thief": {
        self: (ctx) => [{ category: "buff", changes: [stat("evasion", ctx.scale(100))] }],
        notes: ["Also +100% CR against crowd control, +1 Minor Action per turn, +1 reaction per round, and a Major Action if you enter Run Stance."],
    },
    "Thief/Unavoidable Casualties": {
        choices: [STANCE({ none: "Neither", hit: "Hit Stance (5% Lethality per max die)", run: "Run Stance (5 stamina per max die)" })],
        attack: strike("20d4"),
        summarize: (result, ctx) => {
            const maxed = result.parts.flatMap((p) => p.roll.dice.filter((d) => d.faces === 4).flatMap((d) => d.results)).filter((r) => r.result === 4).length;
            if (ctx.choices.stance === "hit") return [`${maxed} dice rolled max: ${5 * maxed}% Lethality.`];
            if (ctx.choices.stance === "run") return [`${maxed} dice rolled max: gain ${5 * maxed} stamina.`];
            return [`${maxed} dice rolled max.`];
        },
    },
    "Thief/Smokescreen": {
        choices: [STANCE({ none: "Neither", hit: "Hit Stance", run: "Run Stance (as a reaction: blocks AOEs until your next turn)" })],
        // Allies are Hidden while in the smoke; enemies inside are easier to hit and to hurt with magic.
        area: {
            ...square(35, "all"),
            zone: [
                {
                    events: ["tokenEnter", "tokenExit", "tokenTurnStart"],
                    affects: "allies",
                    effect: status("hidden", { name: "Smokescreen (hidden)", duration: "Endless" }),
                    whileInside: true,
                },
                {
                    events: ["tokenEnter", "tokenExit", "tokenTurnStart"],
                    affects: "enemies",
                    effect: {
                        name: "Smokescreen",
                        category: "condition",
                        duration: "Endless",
                        resistible: false,
                        changes: [stat("evasion", -50), stat("magicResist", -50)],
                        description: "<p>-50% Evasion and -50% MR inside the smoke.</p>",
                    },
                    whileInside: true,
                },
            ],
        },
        notes: (ctx) => [
            "Enemies can't see through the smoke; you and your allies can. It suppresses overlapping enemy fields and can be blown away by strong wind.",
            ...(ctx.choices.stance === "run" ? ["Cast as a reaction in Run Stance: the smoke blocks AOE attacks and effects in its spaces until the start of your next turn."] : []),
        ],
    },
    "Thief/Charm and Disarm": {
        choices: [yesNo("hit", "In Hit Stance and stealing armor (Confusion lasts longer)")],
        target: (ctx) => [status("confused", { duration: ctx.choices.hit ? "end of target's next turn" : "start of target's next turn" })],
        notes: ["Steal an equipped weapon or armor piece (move it to your inventory). In Hit Stance with a weapon, you may autoattack with it first."],
    },
    "Thief/Dodge the Law": {
        choices: [yesNo("run", "In Run Stance (40 ft dash, become Hidden)")],
        self: (ctx) => [
            { name: "Dodge the Law", category: "", cleanse: ["crippled", "immobilized", "prone", "slowed"] },
            ...(ctx.choices.run ? [status("hidden")] : []),
        ],
        notes: (ctx) => [`Break grapples and bindings, then dash up to ${ctx.choices.run ? 40 : 30} ft. Ignore movement-preventing effects until the end of your next turn.`],
    },
};

/** Thief's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Thief/Hit and Run": {
        states: [{ key: "stance", label: "Stance", options: { none: "None", hit: "Hit Stance", run: "Run Stance" }, default: "none" }],
        stateEffects: (state) =>
            state.stance === "run"
                ? [{ name: "Run Stance", category: "", changes: [stat("speed", 20)], description: "<p>+20 move speed; movement doesn't provoke or trigger traps.</p>" }]
                : state.stance === "hit"
                  ? [{ name: "Hit Stance", category: "", modifiers: [{ type: "note", rollType: "physical", value: "On Hit: drain 10 health" }] }]
                  : [],
        notes: ["Entering Hit Stance drains 20 stamina from a target in melee range. Entering Run Stance makes you Hidden and lets you dash 15 ft."],
    },
};
