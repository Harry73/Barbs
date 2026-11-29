/** Ki Monk abilities and passive. See ../catalog.ts for conventions. */
import type { PassiveAutomation } from "../../passives/types.ts";
import { cone, count, line, pick, psychic, square, status, vulnerable, yesNo } from "../helpers.ts";
import type { AbilityAutomation, AttackSpec } from "../types.ts";

/** "15 stamina or ki": pick which to pay with. */
const PAY_WITH = pick("pay", "Pay with", { stamina: "Stamina", ki: "Ki" });

const costIn = (amount: number) => (ctx: { choices: Record<string, unknown> }) => ({
    resource: ctx.choices.pay === "ki" ? "ki" : "stamina",
    amount,
});

/** Strike plus an optional psychic follow-up paid for in ki ("you may spend 15 Ki to additionally inflict 4dU psychic"). */
function kiStrike(dice: string, extra: Partial<AttackSpec> = {}): AbilityAutomation["attack"] {
    return (ctx) => ({
        rollType: "physical",
        damage: [{ formula: dice, type: "physical" }, ...(ctx.choices.ki ? [{ formula: dice, type: "psychic" as const }] : [])],
        ...extra,
    });
}

export const AUTOMATION: Record<string, AbilityAutomation> = {
    "Ki Monk/Spirit Punch": {
        choices: [{ key: "ki", label: "Spend 15 Ki for +4dU psychic", type: "checkbox", default: false, resource: "ki", amount: 15 }],
        attack: kiStrike("4dU"),
        gain: (ctx) => [{ resource: "ki", formula: String(ctx.result?.rolled?.physical ?? 0) }],
    },
    "Ki Monk/Find Center": {
        gain: [{ resource: "ki", formula: "3dU" }],
        notes: ["Can't be reacted to by enemies."],
    },
    "Ki Monk/Spirit Gun": {
        choices: [PAY_WITH],
        cost: costIn(15),
        attack: (ctx) => psychic("4dU", { increase: ctx.choices.pay === "ki" ? 50 : 0 }),
        notes: (ctx) => (ctx.choices.pay === "ki" ? ["Paid with ki: +50% damage, and the target's Psionics: Defense roll has -20."] : []),
    },
    "Ki Monk/Drain Punch": {
        choices: [{ key: "ki", label: "Spend 25 Ki for +5dU psychic (heal for it)", type: "checkbox", default: false, resource: "ki", amount: 25 }],
        attack: kiStrike("5dU"),
        healFrom: "psychic",
        gain: (ctx) => [{ resource: "ki", formula: String(Math.floor((ctx.result?.rolled?.physical ?? 0) / 2)) }],
    },
    "Ki Monk/Find Stability": {
        choices: [count("percent", "Percent of max health lost to the hit"), yesNo("low", "Below 40% health (double ki)")],
        gain: (ctx) => [{ resource: "ki", formula: String(Math.floor(Number(ctx.choices.percent) / 2) * (ctx.choices.low ? 2 : 1)) }],
    },
    "Ki Monk/Spirit Shotgun": {
        choices: [PAY_WITH],
        cost: costIn(25),
        area: cone(60),
        attack: (ctx) => psychic("5dU", { increase: ctx.choices.pay === "ki" ? 50 : 0 }),
        notes: (ctx) => (ctx.choices.pay === "ki" ? ["Paid with ki: +50% damage, and every target hit is knocked back 20 ft."] : []),
    },
    "Ki Monk/Stunning Strike": {
        choices: [{ key: "ki", label: "Spend 40 Ki for +6dU psychic and a Stun", type: "checkbox", default: false, resource: "ki", amount: 40 }],
        attack: kiStrike("6dU"),
        target: (ctx) => (ctx.choices.ki ? [status("stunned", { duration: "end of target's next turn" })] : []),
        gain: [{ resource: "ki", formula: "1dU" }],
    },
    "Ki Monk/Find Solace": {
        self: (ctx) => {
            const { value, max } = (ctx.actor.system as unknown as { derived: { resources: { health: { value: number; max: number } } } }).derived.resources.health;
            return [{ name: "Find Solace", category: "buff", description: `<p>Cleanse up to ${value / max < 0.4 ? 4 : 2} conditions.</p>` }];
        },
        notes: ["Cleanse the conditions of your choice yourself (right-click them in the effects panel), then remove this marker."],
    },
    "Ki Monk/Spirit Wave": {
        choices: [PAY_WITH],
        cost: costIn(35),
        area: line(120),
        attack: (ctx) => psychic("6dU", { increase: ctx.choices.pay === "ki" ? 50 : 0 }),
        target: (ctx) =>
            ctx.choices.pay === "ki" ? [{ name: "Spirit Wave (30% psychic vulnerability)", category: "condition", changes: [vulnerable("psychic", 30)] }] : [],
    },
    "Ki Monk/Soul Stealing Strike": {
        choices: [{ key: "ki", label: "Spend 60 Ki for +8dU psychic (Lethality)", type: "checkbox", default: false, resource: "ki", amount: 60 }],
        attack: kiStrike("8dU"),
        notes: (ctx) => [
            ...(ctx.choices.ki ? ["Lethality equal to the target's percentage missing health."] : []),
            `If it kills, gain ${ctx.choices.ki ? 100 : 50} ki (use + on the Kijong passive).`,
        ],
    },
    "Ki Monk/Find Strength": {
        choices: [
            { key: "ki", label: "Ki to spend (X)", type: "number", default: 0, min: 0, resource: "ki" },
            pick("into", "Recover", { health: "Health", stamina: "Stamina" }),
        ],
        restore: (ctx) =>
            ctx.choices.into === "stamina" ? [{ resource: "stamina", formula: String(Number(ctx.choices.ki) || 0) }] : [],
        heal: (ctx) => (ctx.choices.into === "health" ? { formula: String(Number(ctx.choices.ki) || 0), self: true } : null),
    },
    "Ki Monk/Spirit Bomb": {
        choices: [PAY_WITH],
        cost: costIn(45),
        area: square(25),
        attack: (ctx) => psychic("8dU", { increase: ctx.choices.pay === "ki" ? 50 : 0 }),
        notes: (ctx) => (ctx.choices.pay === "ki" ? ["Paid with ki: +50% damage, and you may recast it as a free action."] : []),
    },
};

/** Ki Monk's class passive. */
export const PASSIVES: Record<string, PassiveAutomation> = {
    "Ki Monk/Kijong": {
        monkMastery: true,
        resources: [{ key: "ki", label: "Ki" }],
        notes: [
            "When you roll initiative, you may subtract from the roll to gain that much ki.",
            "After failing a combo roll, spend ki for +1 per ki to turn it into a success.",
        ],
    },
};
