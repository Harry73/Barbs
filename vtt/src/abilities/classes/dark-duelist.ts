/** Dark Duelist abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, cone, onHit, onHitStatus, spell, stacksOf, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { immune } from "./shared.ts";
import { weaponCategory } from "../../passives/helpers.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Dark Duelist/Accursed Blade": {
        self: [{ category: "buff", modifiers: [onHitStatus("cursed", { weapon: "longblade" })] }],
    },
    "Dark Duelist/Dark Pulse": {
        area: cone(20),
        attack: spell("3d10", "dark"),
        target: [status("cursed")],
    },
    "Dark Duelist/Shadow Strike": {
        attack: (ctx) => {
            const curses = stacksOf(ctx.targets[0], "cursed");
            return strike(curses ? `3d12 + ${curses}d12` : "3d12");
        },
        notes: (ctx) => [`Counted ${stacksOf(ctx.targets[0], "cursed")} Curse(s) on ${ctx.targets[0]?.name ?? "the target (none targeted)"}.`],
    },
    "Dark Duelist/Sword of Darkness": {
        self: (ctx) => [{ category: "buff", modifiers: [onHit(ctx.dice("2d10"), "dark", { weapon: "longblade" })] }],
    },
    "Dark Duelist/Shadow Missiles": {
        attack: spell("3d10", "dark", { cannotMissAgainst: "cursed" }),
        target: [status("cursed")],
        notes: ["Up to 3 targets. Already-Cursed targets can't dodge it (handled on Apply) and it ignores their MR (not automated per target)."],
    },
    "Dark Duelist/Void Slash": {
        attack: (ctx) => strike("4d12", { ignoreAC: stacksOf(ctx.targets[0], "cursed") > 0 }),
        notes: (ctx) =>
            stacksOf(ctx.targets[0], "cursed") > 0
                ? ["Target is Cursed: hits through barriers and walls, ignores shields and blocks, and bypasses AC."]
                : [],
    },
    "Dark Duelist/Blade of Shadows": {
        self: [{ category: "buff", modifiers: [{ type: "convert", rollType: "physical", weapon: "longblade", damageType: "dark", value: 1 }] }],
        notes: ["Dark damage from melee sword attacks creates Scars; consuming Scars also refreshes your Minor Action and restores 10 stamina."],
    },
    "Dark Duelist/Shadow Grasp": {
        attack: spell("3d10", "dark"),
        target: [
            status("immobilized", {
                name: "Shadow Grasp",
                dot: { formula: "1d10", type: "dark" },
                description: "<p>Immobilized. Takes 1d10 dark magic damage and gains a Curse at the start of each turn; Curses can't be expunged.</p>",
                triggers: [{ event: "turnStart", action: "grant", effect: status("cursed", { duration: "Endless" }) }],
            }),
        ],
    },
    "Dark Duelist/Vampiric Slash": {
        attack: strike("5d12"),
        notes: (ctx) => {
            const curses = stacksOf(ctx.targets[0], "cursed");
            return [`Expunge the target's ${curses} Curse(s); for each, either heal 2d12 or empower your next greatsword attack or dark spell by +50%.`];
        },
    },
    "Dark Duelist/Lifereaper": {
        area: around(20, "all"),
        attack: strike("8d12"),
        notes: ["This turn, consumed Scars grant a bonus Major Action instead of refreshing it."],
    },
    "Dark Duelist/Accursed Armor": {
        self: [
            {
                category: "buff",
                triggers: [
                    // Spell damage, so it adds your Magic Damage like any other dark spell.
                    {
                        event: "attacked",
                        conditions: "attacker:status:cursed",
                        action: "damage",
                        type: "dark",
                        value: "2d10 * @attacker.statuses.cursed + @stats.magicDamage.value",
                    },
                    { event: "attacked", conditions: "attacker:status:cursed", action: "note", value: "25% miss chance and a 10 ft drag towards you, per curse on the attacker." },
                ],
                description:
                    "<p>Cursed enemies attacking you take 2d10 dark magic damage per curse, get a 25% miss chance per curse, and are dragged 10 ft towards you per curse. Gain a Darkness stack (+25% physical and dark damage, max 20) whenever a curse you inflicted is expunged.</p>",
            },
        ],
        notes: ["Retaliation against Cursed attackers happens automatically when their attack is applied to you. Darkness stacks are tracked by hand."],
    },
    "Dark Duelist/Shadow Puppet": {
        summon: {
            name: "Shadow",
            img: "icons/magic/unholy/silhouette-evil-horned-giant.webp",
            stats: { health: 1 },
            effects: [immune(["all"], "Immune to damage and conditions")],
            copyWeapon: true,
            description:
                "At the start of your turn it teleports to and attacks an enemy within 80 ft as if you autoattacked, inflicting on-hits and a Scar. It can use your greatsword abilities or dark spells instead (you pay their costs). Concentration.",
        },
    },
};

/** Dark Duelist's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Dark Duelist/Scars of Darkness": {
        rollHook: (builder, info) => {
            if (info.rollType === "physical" && weaponCategory(info.weapon) === "longblade") builder.addStatus("scarred", "Scars of Darkness");
            if (info.rollType === "magic" && builder.damageTypes.includes("dark") && info.targets.some((t) => t.statuses.has("scarred"))) {
                builder.addNote("Scars of Darkness: dark spell on a Scarred target consumes the Scar and refreshes your Major Action.");
            }
        },
    },
};
