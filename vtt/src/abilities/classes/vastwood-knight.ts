/**
 * Vastwood Knight abilities and passive. See ../catalog.ts for conventions.
 *
 * Vastwood Knight's Vastwood Sovereignty: "you may reroll any rolled dice once and take the better result; your skill
 * checks' modifiers are ignored if negative and 50% increased if positive; your abilities' damage dice upgrade by one
 * dice size, up to a limit of d20... you may activate this passive as a major action to gain its benefits for an
 * hour, and you may do this once per short rest."
 *
 * Activating it puts a "Vastwood Sovereignty" effect on the knight for an hour; the benefits follow that effect. (The
 * forest/court part, where it's simply on, is left to the table: activate it there too.)
 */
import type { PassiveAutomation } from "../../passives/types.ts";
import type { UseContext } from "../context.ts";
import { around, count, pick, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const SOVEREIGNTY = "Vastwood Sovereignty";

export function hasSovereignty(actor: Actor.Implementation | null | undefined): boolean {
    return !!actor?.effects.some((e) => e.active && e.name === SOVEREIGNTY);
}

/** A skill check's modifier under Sovereignty: 0 if negative, 50% more (rounded to the nearest) if positive. */
export function sovereignModifier(modifier: number): number {
    return modifier < 0 ? 0 : Math.round(modifier * 1.5);
}

const PAY_WITH = pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" });

/** "This ability costs half stamina/mana when Vastwood Sovereignty is active": whichever you pay with, halved while it's on. */
const sovereignCost = (amount: number) => (ctx: UseContext) => ({
    resource: (ctx.choices.resource === "mana" ? "mana" : "stamina") as "mana" | "stamina",
    amount: hasSovereignty(ctx.actor) ? Math.round(amount / 2) : amount,
});

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Vastwood Knight/Blessing of the Vastwoods": {
        choices: [PAY_WITH],
        cost: sovereignCost(35),
        area: around(50, "allies"),
        target: [
            {
                category: "buff",
                description:
                    "<p>Gains shielding equal to 10% of maximum health when rolling initiative. Can't be surprised. Can block magic that scries them, and learns the caster's magical signature.</p>",
            },
        ],
        notes: ["The shielding when initiative is rolled isn't automated: grant it when combat starts."],
    },
    "Vastwood Knight/Natural Precognition": {
        choices: [pick("stat", "Defense", { ac: "AC (+30)", evasion: "Evasion (+30%)", magicResist: "MR (+30%)" }), PAY_WITH],
        cost: sovereignCost(30),
        area: around(50, "allies"),
        // +30 of the chosen defense (scaled by buff effectiveness), and it cancels the negatives the bearer's armor puts
        // on that defense: formulas over each bearer's own equipped armor, so it's right for every ally it lands on.
        target: (ctx) => {
            const key = String(ctx.choices.stat);
            return [
                {
                    category: "buff",
                    changes: [
                        { key: `system.stats.${key}.bonus`, value: `${ctx.scale(30)} + @self.armorPenalties.${key}` },
                        { key: `system.stats.${key}.multiplier`, value: `@self.armorPenalties.${key}Percent` },
                    ],
                    description: `<p>+${ctx.scale(30)}${key === "ac" ? "" : "%"} ${key === "ac" ? "AC" : key === "evasion" ? "Evasion" : "MR"}, and armor's penalties to it are ignored.</p>`,
                },
            ];
        },
        notes: ["Out of combat it instead detects whether a statement you doubt is true."],
    },
    "Vastwood Knight/Swordpoint Diplomacy": {
        choices: [PAY_WITH],
        cost: sovereignCost(30),
        attack: strike("6d10"),
        notes: ["The target is marked for the encounter and chooses: attacks against it get +20% damage, or +10% crit chance (stacks)."],
    },
    "Vastwood Knight/Ambient Amelioration": {
        choices: [pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" })],
        cost: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: 50 }),
        area: around(50, "allies"),
        heal: (ctx) => ({ formula: `${Math.max(1, ctx.targets.length)}d20` }),
        notes: ["Each target is also cleansed of a condition of their choice."],
    },
    "Vastwood Knight/Keen Eyed Inquisition": {
        choices: [PAY_WITH, count("repeats", "Attacks so far while concentrating (free, +5% crit each)")],
        cost: (ctx) => (Number(ctx.choices.repeats) > 0 ? null : sovereignCost(40)(ctx)),
        attack: (ctx) => strike("8d10", { critChance: 5 * Number(ctx.choices.repeats) }),
    },
    "Vastwood Knight/Wallflower Espionage": {
        choices: [pick("resource", "Pay with", { stamina: "Stamina", mana: "Mana" })],
        cost: (ctx) => ({ resource: ctx.choices.resource === "mana" ? "mana" : "stamina", amount: 25 }),
        summon: {
            name: "Wallflower",
            img: "icons/magic/nature/plant-sprout-hand-flower-pink.webp",
            stats: { health: 1 },
            description: "Gives you and allies line of sight; enemies it sees lose Hidden, invisibility, and obfuscating illusions. Out of combat, transmits what it sees and hears.",
        },
    },
};

/** Vastwood Knight's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Vastwood Knight/Vastwood Sovereignty": {
        // Once per short rest (a long rest counts): a Major Action for an hour of its benefits (the helpers above).
        resources: [{ key: "used", label: "Used since resting", max: 1, resetOn: ["shortRest", "longRest"] }],
        actions: [
            {
                key: "activate",
                label: "Activate (Major Action, 1 hour)",
                icon: "fa-solid fa-tree",
                run: async (p) => {
                    if (p.resource("used") >= 1) return void ui.notifications?.warn("Vastwood Sovereignty was already used since your last rest.");
                    const { buildEffectData } = await import("../effects.ts");
                    const { applyEffectToActor } = await import("../../effects/apply.ts");
                    const data = buildEffectData(
                        {
                            name: SOVEREIGNTY,
                            category: "",
                            description:
                                "<p>Reroll any of your dice once and keep the better (right-click your card or skill check in chat). Skill check modifiers: ignored if negative, +50% if positive. Your abilities' damage dice are one size bigger, up to d20.</p>",
                        },
                        { className: "Vastwood Knight", abilityName: SOVEREIGNTY, img: p.item.img ?? "icons/svg/oak.svg", duration: "1 hour", casterUuid: p.actor.uuid ?? undefined },
                    );
                    if (await applyEffectToActor(p.actor, data)) await p.item.update({ "system.resources.used": 1 } as never);
                },
            },
        ],
        // "Your abilities' damage dice": not a basic weapon attack's.
        rollHook: (builder, info, p) => {
            if (hasSovereignty(p.actor) && info.abilityName) builder.upgradeDice().addNote("Vastwood Sovereignty: damage dice upgraded one size.");
        },
    },
};
