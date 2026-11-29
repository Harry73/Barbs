/** Cryomancer abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { action, around, blockSpec, cone, count, line, spell, stacksOf, stat, status } from "../helpers.ts";
import type { AbilityAutomation } from "../types.ts";

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Cryomancer/Ice Spear": {
        // Aimed at a target, passing through enemies along the way: everyone it hits can dodge it.
        area: { ...line(30), evadable: true },
        // Full damage to the aimed target, half to enemies along the path. Target the intended token before casting;
        // otherwise the farthest enemy in the line is treated as the target.
        attack: spell("6d8", "ice", {
            targetScale: (index, { count, wasTargeted, anyTargeted }) => (anyTargeted ? (wasTargeted ? 1 : 0.5) : index === count - 1 ? 1 : 0.5),
        }),
        notes: ["Full damage to the target (the one you had targeted, or the farthest in the line); half to enemies along the path."],
    },
    "Cryomancer/Glacial Crash": {
        area: around(15),
        attack: {
            rollType: "magic",
            damage: [],
            tiers: [
                { within: 5, damage: [{ formula: "8d8", type: "ice" }] },
                { within: 10, damage: [{ formula: "6d8", type: "ice" }] },
                { within: 15, damage: [{ formula: "4d8", type: "ice" }] },
            ],
        },
        target: [status("frozen", { within: 5 }), status("slowed", { beyond: 5, within: 10 })],
        notes: ["The rulebook says the 15 ft ring takes \"4d8 damage\" with no type; it's rolled as ice here."],
    },
    "Cryomancer/Flash Freeze": {
        // "Apply Frozen to a target in range, and apply Slow to any enemies adjacent to the target": Frozen on the first
        // target, Slowed on the rest (target the main enemy first, then the ones next to it). Keyed apart, so neither
        // replaces the other.
        target: [
            status("frozen", { key: "frozen", resolve: (target, spec, ctx) => (target.id === ctx.targets[0]?.id ? spec : null) }),
            status("slowed", { key: "slowed", resolve: (target, spec, ctx) => (target.id !== ctx.targets[0]?.id ? spec : null) }),
        ],
        notes: ["Target the enemy to Freeze first, then any adjacent enemies to Slow. Applies a Frostbite stack even if resisted."],
    },
    "Cryomancer/Freezing Wind": {
        area: cone(60),
        target: [
            status("slowed", {
                // Already slowed (or frostbitten) enemies are Frozen instead.
                resolve: (target, spec) =>
                    target.statuses.has("slowed") || target.statuses.has("frostbite") ? status("frozen", { cleanse: ["slowed"] }) : spec,
            }),
        ],
        notes: ["Enemies already Slowed or with a Frostbite stack are Frozen instead."],
    },
    "Cryomancer/Extinguish": {
        target: [status("silenced", { duration: "end of target's next turn" })],
        notes: ["Counter the triggering spell."],
    },
    "Cryomancer/Shatter": {
        attack: spell("10d8", "ice"),
        target: [status("slowed", { cleanse: ["frozen"], resistible: false })],
        notes: ["Only targets that are Frozen. Repeats on an adjacent Frozen target; each target can only be hit once per cast."],
    },
    "Cryomancer/Hypothermia": {
        target: [
            status("slowed", {
                name: "Hypothermia",
                changes: [{ key: "system.stats.evasion.multiplier", value: -100 }],
                description: "<p>Slowed, loses its Major action, Minor action, and reaction, and loses all Evasion.</p>",
            }),
        ],
        notes: ["Concentration: remove the effect if concentration breaks."],
    },
    "Cryomancer/Ice Block": {
        self: (ctx) => [
            {
                category: "buff",
                duration: "start of your next turn",
                changes: [stat("ac", ctx.scale(20)), stat("magicResist", ctx.scale(30))],
                // "Block one attack on you or an ally within 30 ft": target the ally first, or no one for yourself.
                triggers: action("Block", "reaction", [{ action: "grantTarget", effect: blockSpec("Ice Block", 100) }], { oncePer: "once" }),
            },
        ],
    },
    "Cryomancer/Aurora Beam": {
        choices: [count("mana", "Mana to spend (X)", undefined, "Damage is (X / 5)d8.")],
        cost: (ctx) => ({ resource: "mana", amount: Number(ctx.choices.mana) || 0 }),
        area: line(60, "all"),
        attack: (ctx) => spell(`${Math.max(1, Math.floor((Number(ctx.choices.mana) || 0) / 5))}d8`, "ice"),
        notes: [
            "You may concentrate and repeat it as a Major Action for no mana at half its previous damage.",
            "Refund half the mana if it consumes 5+ Frostbite stacks, all of it at 10+.",
        ],
    },
    "Cryomancer/Heart of Ice": {
        self: [
            {
                category: "buff",
                modifiers: [{ type: "incomingEvasion", value: 40, conditions: "attacker:distance > 30" }],
                triggers: [{ event: "attacked", conditions: "attacker:distance <= 5", action: "inflict", effect: status("frozen") }],
                description:
                    "<p>Enemies moving within 30 ft become Slowed; adjacent enemies attacking you become Frozen; attacks from enemies more than 30 ft away grant you +40% evasion. Adjacent allies deal ice magic damage and inflict Frostbite on hit (once per turn). You may cast ice spells as a reaction.</p>",
            },
        ],
        notes: ["The +40% Evasion against distant attackers and Frozen on adjacent attackers are automatic. Slow on approach is applied by hand for now."],
    },
};

/** Cryomancer's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Cryomancer/Frostbite": {
        abilityChoices: (info) =>
            info.tags.includes("ice") ? [{ key: "passive.frostbite", label: "Consume Frostbite on your target (+50% ice each)", type: "checkbox", default: false }] : [],
        rollHook: (builder, info) => {
            if (!info.choices["passive.frostbite"] || !info.targets[0]) return;
            const stacks = stacksOf(info.targets[0], "frostbite");
            if (stacks) builder.addMultiplier("ice", 50 * stacks).addNote(`Frostbite: consumed ${stacks} stack(s).`);
        },
        afterUse: async (info) => {
            if (!info.choices["passive.frostbite"] || !info.targets[0]) return;
            const { requestOnActor } = await import("../../socket.ts");
            await requestOnActor(info.targets[0], "cleanse", { statuses: ["frostbite"] });
        },
        notes: ["Enemies gain a Frostbite stack each round they're under a condition from your spells (automatic at their turn start)."],
    },
};
