/**
 * The Bonuses list: everything a bonus row can be, and plain-English one-liners for bonuses and triggers ("AC +5",
 * "Damage multiplier 20% physical, physical rolls", "You hit: restore 5 stamina") for sheets that summarize effects.
 */
import { ELEMENTS, MODIFIER_TYPES, STATUSES, TRIGGER_EVENTS, WEAPON_CATEGORIES } from "../config.ts";
import type { RollModifierData, TriggerData } from "../data/effect.ts";
import { changeKeyGroups, damageBucketLabel } from "./change-keys.ts";

/** Attack bonuses by group, in the order the Bonuses picker lists them. */
export const ROLL_BONUS_GROUPS: [string, string[]][] = [
    [
        "Attack",
        ["damage", "multiplier", "penetration", "critChance", "critDamage", "canCrit", "cannotMiss", "comboChance", "convert", "accuracy", "lethality", "lifesteal", "unblockable"],
    ],
    ["On hit", ["status", "bleedConvert", "shred", "acReduction", "crShred", "evShred", "vulnerability", "buffStrip", "forcedMovement"]],
    ["Defense (when you're attacked)", ["incomingDamage", "incomingAC", "incomingACPercent", "incomingEvasion", "incomingCR"]],
    ["Effect", ["block", "dot"]],
    ["Other", ["note"]],
];

/**
 * Everything a bonus row can be: character stats (stored as "stat" rows, applied as changes) and attack, on-hit, and
 * defense bonuses (roll modifiers). Identifiers are "stat:<change key>" or "roll:<modifier type>".
 */
export function bonusCatalog(): { identifier: string; label: string; search: string }[] {
    const stats = changeKeyGroups().flatMap((g) =>
        g.keys.map((k) => ({ identifier: `stat:${k.key}`, label: `${k.label} (${g.label})`, search: `${k.label} ${g.label} stat ${k.key}`.toLowerCase() })),
    );
    const rolls = ROLL_BONUS_GROUPS.flatMap(([group, types]) =>
        types.map((t) => {
            const label = (MODIFIER_TYPES as Record<string, string>)[t] ?? t;
            return { identifier: `roll:${t}`, label: `${label} (${group})`, search: `${label} ${group} ${t}`.toLowerCase() };
        }),
    );
    return [...rolls, ...stats];
}

let statLabels: Map<string, string> | null = null;

/** "+5", "-5", or a formula as written; blank (a row not filled in yet) shows as 0. */
const signed = (value: string) => (!value ? "0" : /^[-+]/.test(value) ? value : `+${value}`);

/** A stat bonus as a line: "AC +5", "Evasion -5%", "AC reduced by 10%", "+30 Athletics: Pain Tolerance". */
function statLine(key: string, value: string): string {
    statLabels ??= new Map(changeKeyGroups().flatMap((g) => g.keys.map((k) => [k.key, k.label] as [string, string])));
    const label = statLabels.get(key) ?? key.replace(/^system\./, "");
    const negative = value.trim().startsWith("-");
    const magnitude = value.trim().replace(/^[-+]\s*/, "");
    if (label.includes("increased by X")) return label.replace("increased by X", negative ? `reduced by ${magnitude}` : `increased by ${magnitude}`);
    if (label.includes("+X")) return label.replace("+X", signed(value.trim()));
    if (label.startsWith("Immune to")) return label;
    if (label.startsWith("+ ")) return `${signed(value.trim())} ${label.slice(2)}`;
    // "Minion Damage %", "Reach ft", "Fire vulnerability % (-100 = immune)": the unit goes after the number.
    const match = /^(.*?)(?:\s+(%|ft))?(?:\s+\(.*\))?$/.exec(label)!;
    const unit = match[2] === "%" ? "%" : match[2] === "ft" ? " ft" : "";
    return `${match[1]} ${signed(value.trim())}${unit}`;
}

/** "burned:20 30" → "On hit: 30% chance to inflict Burned (20)". */
function statusLine(value: string, m: RollModifierData): string {
    const [spec, chance] = value.split(/\s+/);
    const [id, amount] = (spec ?? "").split(":");
    const name = STATUSES.find((s) => s.id === id)?.name ?? id;
    const what = `${name}${amount ? ` (${amount})` : ""}`;
    const limits = [m.onCrit ? "on crit" : "", m.conditions?.trim() ? `if ${m.conditions.trim()}` : ""].filter(Boolean);
    return `On hit: ${chance ? `${chance}% chance to inflict ${what}` : `inflict ${what}`}${limits.length ? `, ${limits.join(", ")}` : ""}`;
}

/** "air magic", "physical", "magic" (all magic), or nothing for every type. */
function typeWords(type: string | undefined): string {
    if (!type || type === "all") return "";
    if (type === "allMagic") return "magic";
    return (ELEMENTS as readonly string[]).includes(type) ? `${type} magic` : type;
}

/** Formula data to work values out with (the bearer's roll data, @self, @effect.stacks), when there is some. */
type FormulaData = Record<string, unknown> | undefined;

/**
 * "2d8", "20", or a formula in brackets. With formula data, `@` values are filled in and the arithmetic worked out
 * (Analytical Shooter's `min(100, 20 + 10 * @effect.stacks)` at 2 stacks is 40); plain arithmetic like a stacked
 * "(-10) * 2" is worked out either way. Dice stay dice, and a formula that needs what isn't known yet (`@target`,
 * only known on Apply) stays a formula.
 */
function amount(value: string, data?: FormulaData): string {
    const v = value.trim();
    if (/^-?[\d.]+$/.test(v) || /^\d*d\d+$/i.test(v)) return v;
    const filled = data && v.includes("@") ? Roll.replaceFormulaData(v, data) : v;
    if (!filled.includes("@") && !/\d*d\d/i.test(filled)) {
        try {
            return String(Math.round(Number(Roll.safeEval(filled)) * 10) / 10);
        } catch {
            // Not something to work out here.
        }
    }
    return `(${v})`;
}

/** Which attacks a row is for: "for bow attacks", "on spells". */
function forWhat(m: RollModifierData): string {
    if (m.weapon === "ranged" || m.weapon === "melee") return `for ${m.weapon} weapon attacks`;
    if (m.weapon) return `for ${((WEAPON_CATEGORIES as Record<string, string>)[m.weapon] ?? m.weapon).toLowerCase()} attacks`;
    return ({ physical: "on physical attacks", magic: "on spells", psychic: "on psionics", healing: "on healing" } as Record<string, string>)[m.rollType] ?? "";
}

/** A condition fact in words where there's an obvious way to say it ("against demons", "on spells"). */
function conditionWords(conditions: string | undefined): string[] {
    const statusName = (id: string) => STATUSES.find((s) => s.id === id)?.name ?? id;
    return (conditions ?? "")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean)
        .map((c) => {
            const [a, b, ...rest] = c.split(":");
            const x = rest.join(":");
            if (a === "target" && b === "type" && x) return `against ${x}s`;
            if (a === "target" && b === "status" && x) return `against ${statusName(x)} targets`;
            if (a === "ability" && b === "tag" && x) return x === "spell" ? "on spells" : x === "attack" ? "on attacks" : `on ${x} abilities`;
            if (a === "area" && b) return `on ${b} areas`;
            if (a === "area" && !b) return "on area attacks";
            if (a === "self" && b === "status" && x) return `while ${statusName(x)}`;
            if (a === "self" && b === "effect" && x) return `while you have ${x.replace(/-/g, " ")}`;
            return `if ${c}`;
        });
}

/**
 * One bonus row as a sentence, with its limits: "Additional 2d8 air magic damage for bow attacks", "20% more damage
 * against demons". `scope` is where the effect applies from outside the row ("attacks with Longbow", "next roll only").
 */
export function describeBonus(m: RollModifierData, scope: string[] = [], data?: FormulaData): string {
    const line = describeRow(m, data);
    return scope.length ? `${line}, ${scope.join(", ")}` : line;
}

function describeRow(m: RollModifierData, data?: FormulaData): string {
    const value = String(m.value ?? "").trim();
    if (m.type === "stat") return statLine(m.key ?? "", amount(value, data));
    if (m.type === "status") return statusLine(value, m);
    const v = amount(value, data);
    const n = Number(v);
    const abs = Number.isFinite(n) ? String(Math.abs(n)) : v;
    const type = typeWords(m.damageType);
    const t = type ? `${type} ` : "";
    const physical = m.damageType === "physical";
    const sentence = ((): string => {
        switch (m.type) {
            case "block": return `Blocks ${v}% of the next attack`;
            case "dot": return `Takes ${v} ${typeWords(m.damageType) || "physical"} damage at the start of each turn`;
            case "note": return value;
            case "damage": return `Additional ${v} ${t}damage`;
            case "multiplier": return n < 0 ? `${abs}% less ${t}damage` : `${v}% more ${t}damage`;
            case "penetration": return `Ignores ${v}% of the target's ${physical ? "AC" : type && type !== "magic" ? `MR against ${type}` : "MR"}`;
            case "critChance": return `+${v}% crit chance`;
            case "critDamage": return `+${v}% crit damage`;
            case "canCrit": return "Spells can crit";
            case "cannotMiss": return "Attacks can't miss";
            case "comboChance": return `+${v}% combo chance`;
            case "convert": return `Damage becomes ${type || "another type"}`;
            case "accuracy": return `+${v}% accuracy`;
            case "lethality": return `${v}% lethality`;
            case "lifesteal": return `${v}% lifesteal`;
            case "unblockable": return `${v}% chance attacks can't be blocked`;
            case "bleedConvert": return `${v}% of physical damage becomes Bleed`;
            case "shred": return `Hits shred ${v} AC while this lasts`;
            case "acReduction": return `Attacks ignore ${v} of the target's AC`;
            case "crShred": return `Targets have ${v}% less Condition Resist against these attacks`;
            case "evShred": return `Targets have ${v}% less Evasion against these attacks`;
            case "buffStrip": return `Hits strip ${v} buff(s)`;
            case "forcedMovement": return `Hits push the target ${v} ft`;
            case "vulnerability": return `Hits leave the target ${v}% more vulnerable to ${type || "all"} damage`;
            case "incomingDamage": return n < 0 ? `Takes ${abs}% less ${t}damage` : `Takes ${v}% more ${t}damage`;
            case "incomingAC": return `${n < 0 ? "" : "+"}${v} AC against attacks`;
            case "incomingACPercent": return `AC ${n < 0 ? `reduced by ${abs}` : `increased by ${v}`}% against attacks`;
            case "incomingEvasion": return `${n < 0 ? "" : "+"}${v}% Evasion against attacks`;
            case "incomingCR": return `${n < 0 ? "" : "+"}${v}% Condition Resist against attacks`;
            default: return `${(MODIFIER_TYPES as Record<string, string>)[m.type] ?? m.type} ${v}`;
        }
    })();
    const limits = [
        ["block", "dot", "note", "canCrit"].includes(m.type) || m.type.startsWith("incoming") ? "" : forWhat(m),
        m.onCrit ? "on crits" : "",
        ...conditionWords(m.conditions),
    ].filter(Boolean);
    // "Additional 2d8 air magic damage for bow attacks", "… on spells, on line areas", "…, if self:buffs >= 2".
    const line = limits.length ? `${sentence} ${limits.join(", ")}` : sentence;
    return line.replace(/(\S) (if|while) /, "$1, $2 ");
}

/** A core change as a line ("Water vulnerability +20%"); stat changes read like stat bonus rows. */
export function describeChange(change: { key: string; type?: string; value: unknown }, data?: FormulaData): string {
    const value = amount(String(change.value ?? ""), data);
    if ((change.type ?? "add") !== "add") return `${change.key.replace(/^system\./, "")} ${change.type} ${value}`;
    return statLine(change.key, value);
}

/**
 * What an effect does, a line per thing: its stats and bonuses, triggers, and aura. Bookkeeping that says nothing
 * about the effect itself is left out: action buttons (they're on the Actions tab) and "end the concentration".
 * With `data`, formulas are worked out for the bearer as things stand.
 */
export function describeEffect(effect: {
    changes?: { key: string; type?: string; value: unknown }[];
    system: { modifiers?: RollModifierData[]; triggers?: TriggerData[]; pulse?: { formula?: string; damageType?: string; radius?: number; affects?: string; when?: string; trueDamage?: boolean } };
}, data?: FormulaData): string[] {
    const lines: string[] = [];
    for (const c of effect.changes ?? []) lines.push(describeChange(c, data));
    for (const m of effect.system.modifiers ?? []) if (m.type !== "stat") lines.push(describeBonus(m, [], data));
    for (const t of effect.system.triggers ?? []) if (t.event !== "use" && t.action !== "endConcentration") lines.push(describeTrigger(t));
    const pulse = effect.system.pulse;
    if (pulse?.formula) {
        const when = pulse.when === "end" ? "at the end of your turn" : pulse.when === "everyEnd" ? "at the end of every turn" : "at the start of your turn";
        const who = pulse.affects === "allies" ? "allies" : pulse.affects === "all" ? "everyone" : "enemies";
        const where = `${who[0].toUpperCase()}${who.slice(1)} within ${pulse.radius ?? 0} ft`;
        lines.push(
            pulse.trueDamage
                ? `${where} lose ${amount(pulse.formula, data)} health ${when}`
                : `${where} take ${amount(pulse.formula, data)} ${typeWords(pulse.damageType) || "physical"} damage ${when}`,
        );
    }
    return lines;
}

/** One trigger as a line: "You hit: restore 5 stamina", "You hit: grant Fervor (25%, once per turn)". */
export function describeTrigger(t: TriggerData): string {
    const event = ((TRIGGER_EVENTS as Record<string, string>)[t.event] ?? t.event).replace(/\s*\(.*\)$/, "");
    const value = String(t.value ?? "").trim();
    const effect = t.effectData ? ((t.effectData as { name?: string }).name ?? "an effect") : t.effect || value;
    const actions: Record<string, string> = {
        restore: `restore ${value} ${t.type || "stamina"}`,
        grant: `grant ${effect}`,
        grantTarget: `grant ${effect} to your target (or yourself)`,
        inflict: `inflict ${effect}`,
        damage: `deal ${value} ${t.type || "physical"} damage`,
        note: value ? `remind: ${value}` : "post a reminder",
        reduceDamage: `reduce it by ${value}%`,
        survive: `survive at ${value} health`,
        redirect: `redirect ${value}% to whoever applied this`,
        reflect: `reflect ${value}% at the attacker`,
        spend: `spend ${value} ${t.type || "stamina"}`,
        extend: `extend this by ${value} round(s)`,
        addStack: `add ${value || 1} stack(s)${t.type ? ` (up to ${t.type})` : ""}`,
        removeStacks: `remove ${!value || value.toLowerCase() === "all" ? "all" : value} stack(s) of ${t.effect || "this"}`,
        endConcentration: "end the concentration",
    };
    const extra = [
        t.chance ? `${t.chance}%` : "",
        t.oncePer === "turn" ? "once per turn" : t.oncePer === "round" ? "once per round" : t.oncePer === "once" ? "only once" : "",
        t.check ? `needs ${t.check}` : "",
        t.conditions?.trim() ? `if ${t.conditions.trim()}` : "",
        t.consume ? "then used up" : "",
    ].filter(Boolean);
    return `${event}: ${actions[t.action] ?? t.action}${extra.length ? ` (${extra.join(", ")})` : ""}`;
}
