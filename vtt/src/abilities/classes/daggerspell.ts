/** Daggerspell abilities and passive. See ../catalog.ts for conventions. */
import type { DamageType } from "../../config.ts";
import type { PassiveAutomation } from "../../passives/types.ts";
import { count, elementChoice, note, pick, spell, square, stat, status, strike, yesNo } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Daggerspell/Fadeaway Slice": {
        attack: strike("4d4"),
        notes: ["Dash 10 ft after (20 ft with an empowered shortblade)."],
    },
    "Daggerspell/Hidden Blade": {
        self: (ctx) => [
            {
                category: "buff",
                modifiers: [
                    { type: "critChance", rollType: "all", value: ctx.scale(15) },
                    note("attacks with empowered shortblades grant you Hidden", { rollType: "physical", weapon: "shortblade" }),
                ],
            },
        ],
    },
    "Daggerspell/Rapid Jab": {
        attack: strike("1d4", { hits: 3 }),
        notes: ["If the first hit was empowered, the other two are too."],
    },
    "Daggerspell/Shieldbreaker": {
        choices: [yesNo("empowered", "Made with an empowered shortblade (-40% MR instead of -20%)")],
        attack: strike("6d4"),
        target: (ctx) => [
            { name: "Shieldbreaker", category: "condition", changes: [stat("magicResist", ctx.choices.empowered ? -40 : -20)] },
        ],
        notes: ["Can't be blocked by spells or magical effects."],
    },
    "Daggerspell/Heartpiercer": {
        choices: [count("empowerment", "Ritual Dagger empowerment damage inflicted")],
        attack: (ctx) => {
            const e = Number(ctx.choices.empowerment) || 0;
            return strike("8d4", {
                increase: e >= 20 ? 100 : 0,
                critDamage: e >= 40 ? 100 : 0,
                critChance: e >= 50 ? 1000 : 0,
            });
        },
        notes: ["20+ empowerment: +100% physical damage. 40+: +100% crit damage. 50+: guaranteed crit."],
    },
    "Daggerspell/Calling Card": {
        choices: [elementChoice()],
        attack: (ctx) => spell("5d8", ctx.choices.element as DamageType),
        notes: ["Dash up to 20 ft toward the target. Triggers Ritual Dagger for twice as much empowerment damage."],
    },
    "Daggerspell/Witchbolt": {
        choices: [elementChoice(), yesNo("free", "Recast while concentrating (no mana)")],
        cost: (ctx) => (ctx.choices.free ? null : { resource: "mana", amount: 30 }),
        attack: (ctx) => spell("6d8", ctx.choices.element as DamageType),
        notes: ["Concentration. Counts as 30 mana spent for Ritual Dagger either way."],
    },
    "Daggerspell/Invisibility": {
        choices: [pick("mode", "Choose", { minute: "Invisible for 1 minute", hour: "Invisible for 1 hour, until they attack or cast" }), count("extra", "Extra targets (+20 mana each)")],
        cost: (ctx) => ({ resource: "mana", amount: 40 + 20 * Number(ctx.choices.extra) }),
        target: (ctx) => [status("invisible", { duration: ctx.choices.mode === "hour" ? "1 hour" : "1 minute" })],
    },
    "Daggerspell/Exposing Tear": {
        choices: [elementChoice()],
        attack: (ctx) => spell("8d8", ctx.choices.element as DamageType),
        target: [
            {
                name: "Exposing Tear",
                category: "condition",
                description: "<p>Attacks against this target have +10% crit chance; attacks with an empowered weapon also have +100% crit damage.</p>",
            },
        ],
    },
    "Daggerspell/Absorption Well": {
        choices: [elementChoice()],
        area: square(25),
        attack: (ctx) => spell("12d8", ctx.choices.element as DamageType),
        notes: ["Leaves a field for 30 seconds where spells cast by others count toward Ritual Dagger."],
    },
};

/** Daggerspell's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Daggerspell/Ritual Dagger": {
        afterUse: async (info, p) => {
            if (!info.tags.includes("spell")) return;
            // Calling Card counts double; Witchbolt's free recasts count as 30 mana.
            let mana = info.abilityName === "Witchbolt" && !info.manaPaid ? 30 : info.manaPaid;
            if (info.abilityName === "Calling Card") mana *= 2;
            const damage = Math.floor(mana / 2);
            if (!damage) return;
            const { applyEffectToActor } = await import("../../effects/apply.ts");
            const { buildEffectData } = await import("../effects.ts");
            await applyEffectToActor(
                p.actor,
                buildEffectData(
                    {
                        name: `Ritual Dagger (+${damage})`,
                        category: "",
                        singleUse: true,
                        modifiers: [{ type: "damage", rollType: "physical", damageType: "physical", weapon: "shortblade", value: damage }],
                    },
                    { className: "Daggerspell", abilityName: "Ritual Dagger", img: "icons/svg/sword.svg", duration: "Endless" },
                ),
                { announce: false },
            );
        },
        notes: ["Spells empower your next shortblade attack with on-hit physical damage equal to half the mana spent."],
    },
};
