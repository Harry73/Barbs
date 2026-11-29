/** Lightning Duelist abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { around, burst, line, onHit, onHitStatus, spell, square, status, strike } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";
import { immune } from "./shared.ts";
import { weaponCategory } from "../../passives/helpers.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Lightning Duelist/Taser Blade": {
        self: [{ category: "buff", modifiers: [onHitStatus("paralyzed", { weapon: "fine" })] }],
    },
    "Lightning Duelist/Shock Tendrils": {
        area: line(20),
        attack: spell("3d12", "lightning"),
        notes: ["At the end of your turn it deals 3d12 to all targets in a 20 ft line in a random direction."],
    },
    "Lightning Duelist/Lightning Lunge": {
        attack: strike("4d8"),
        notes: ["Dash up to 10 ft first."],
    },
    "Lightning Duelist/Sword of Lightning": {
        self: (ctx) => [{ category: "buff", modifiers: [onHit(ctx.dice("2d12"), "lightning", { weapon: "fine" })] }],
    },
    "Lightning Duelist/Blade Storm": {
        rolls: { hits: "1d5 + 1" },
        attack: (ctx) => strike("1d8", { hits: ctx.rolls.hits }),
    },
    "Lightning Duelist/Plasma Saber": {
        self: [{ category: "buff", modifiers: [{ type: "convert", rollType: "physical", weapon: "fine", damageType: "lightning", value: 1 }] }],
        notes: ["Battle Current empowered attacks recover 5, 10, or 15 stamina at random."],
    },
    "Lightning Duelist/Thunder Blast": {
        area: square(20, "all"),
        attack: spell("8d12", "lightning"),
        notes: ["Until the start of your next turn, random lightning strikes in the square deal 4d12 lightning to entities struck."],
    },
    "Lightning Duelist/Shocking Parry": {
        attack: strike("5d8"),
        notes: ["Fully block the triggering attack. On a hit, 50% chance to recover half the stamina cost."],
    },
    "Lightning Duelist/Arc Lightning": {
        attack: spell("6d12", "lightning"),
        target: [{ name: "Arc Lightning mark", category: "condition", duration: "end of your next turn", resistible: false }],
        notes: [
            "Rapier damage to the mark fires 6d12 lightning at it (clearing the mark) and 6d12 at another random enemy within 40 ft, which is marked.",
        ],
    },
    "Lightning Duelist/Lightning Coil Cuirass": {
        self: [
            {
                category: "buff",
                triggers: [
                    {
                        event: "attacked",
                        conditions: "attacker:distance <= 5",
                        action: "damage",
                        type: "lightning",
                        value: "2d12 + @stats.magicDamage.value",
                    },
                    { event: "attacked", conditions: "attacker:distance <= 5", action: "inflict", effect: status("paralyzed") },
                    { event: "damaged", action: "note", value: "You may dash up to your speed in any direction." },
                    // A Lightning stack per physical hit, spent by your next lightning spell for +10% each.
                    {
                        event: "hit",
                        conditions: "roll:physical",
                        action: "grant",
                        effect: {
                            name: "Lightning",
                            category: "",
                            singleUse: true,
                            maxStacks: 20,
                            duration: "Endless",
                            modifiers: [{ type: "multiplier", rollType: "magic", damageType: "lightning", value: 10, conditions: "ability:tag:lightning" }],
                            description: "<p>+10% lightning damage on your next lightning spell attack, per stack. All stacks are spent together.</p>",
                        },
                    },
                ],
                description:
                    "<p>Adjacent enemies attacking you gain a stack of Paralysis and take 2d12 lightning magic damage. Whenever you take damage, you may dash up to your speed. Gain a Lightning stack per physical hit; your next lightning spell attack expends them for +10% lightning damage each (max 20).</p>",
            },
        ],
        notes: ["Retaliation against adjacent attackers, and Lightning stacks from your physical hits, happen automatically."],
    },
    "Lightning Duelist/Flash of Swords": {
        area: around(5),
        attack: strike("8d8"),
        notes: [
            "Then dash up to 25 ft: 4d8 to enemies you pass through, and 8d8 to enemies adjacent to where you stop. Use the ability's 'Roll' again on those targets, halving dice for the pass-through.",
            "An enemy can't be hit more than once per cast.",
        ],
    },
    "Lightning Duelist/Ball Lightning": {
        area: burst(5),
        attack: spell("4d12", "lightning"),
        summon: {
            name: "Ball Lightning",
            img: "icons/magic/lightning/orb-ball-blue.webp",
            stats: { health: 1 },
            effects: [immune(["all"], "Object")],
            description: "At the start of each of your turns it travels 20 ft in a random direction, then discharges. Concentration.",
            actions: [{ name: "Discharge", description: "2d12 lightning magic damage to all adjacent targets." }],
        },
        summonActions: { Discharge: { area: around(5, "all"), attack: spell("2d12", "lightning", { scaling: "none" }) } },
        notes: ["Place the area where the ball appears: adjacent enemies take the initial 4d12."],
    },
};

/** Lightning Duelist's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Lightning Duelist/Battle Current": {
        resources: [{ key: "current", label: "Battle Current", max: 1 }],
        afterUse: async (info) => {
            if (!info.tags.includes("spell") || !info.result?.totals.lightning) return;
            const { setResource } = await import("../../passives/index.ts");
            const delta = await setResource(info.actor, "current", 1);
            return delta ? [delta] : [];
        },
        rollHook: (builder, info, p) => {
            if (!p.resource("current") || info.rollType !== "physical" || weaponCategory(info.weapon) !== "fine") return;
            builder.addNote("Battle Current: this rapier attack happens a second time at no cost (new targets allowed).");
            builder.queueResource("current", { set: 0 });
        },
    },
};
