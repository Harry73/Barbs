/**
 * What can go in an effect's Conditions and Value fields, as suggestions for the effect editor's autocomplete.
 *
 * The lists mirror the code that produces the facts and formula data, so keep them in step:
 *   - facts: rollOptions, actorOptions, and defenderOptions in src/rules/roll-options.ts, plus targetDomain (card.ts)
 *     and the trigger domains (src/triggers/index.ts)
 *   - `@` values: getRollData (src/data/actor/creature.ts), actorData (roll-options.ts), and the extra data cards and
 *     triggers pass (`@distance`, `@hit`, `@incoming`, `@effect`)
 *
 * Suggestions are full paths (`target:status:prone`, `@self.health.percent`); `complete()` collapses a long list to
 * the next segment, so an empty field offers `self:`, `target:`, `weapon:`... and drills down from there.
 */

import {
    ATTRIBUTE_KEYS,
    ATTRIBUTES,
    COMBAT_STATS,
    RANGED_WEAPONS,
    RESOURCE_KEYS,
    ROLL_TYPES,
    STAT_KEYS,
    STATS,
    STATUSES,
    SYSTEM_ID,
    WEAPON_CATEGORIES,
} from "../config.ts";
import { slug } from "../rules/predicate.ts";

export interface Suggestion {
    /** What's inserted. Ending in the separator (`target:status:`) means "keep going". */
    text: string;
    /** Shown next to it. */
    hint: string;
}

/** Names from the world and the abilities compendium (ability names, classes, tags, creature types, effect names). */
export interface Vocabulary {
    abilities: string[];
    classes: string[];
    tags: string[];
    creatureTypes: string[];
    effects: string[];
}

const NUMERIC = "a number: compare it, e.g. < 30";

const WHO = {
    self: "you (whoever has the effect)",
    target: "the target (on Apply, or the other side of a trigger)",
    attacker: "whoever is attacking you",
} as const;

/** The facts about the roll itself, as rollOptions produces them. Also used under `attack:` on the defending side. */
function rollFacts(v: Vocabulary): Suggestion[] {
    const out: Suggestion[] = [];
    for (const t of ROLL_TYPES) out.push({ text: `roll:${t}`, hint: `a ${t} roll` });
    for (const [key, label] of Object.entries(WEAPON_CATEGORIES)) {
        out.push({ text: `weapon:${key}`, hint: `with a ${String(label).toLowerCase()} (${RANGED_WEAPONS.includes(key) ? "ranged" : "melee"})` });
    }
    out.push(
        { text: "weapon:ranged", hint: "with any ranged weapon" },
        { text: "weapon:melee", hint: "with any melee weapon" },
        { text: "weapon:none", hint: "with no weapon (spells, unarmed)" },
        { text: "ranged", hint: "a ranged attack: ranged weapons, spells, psionics" },
        { text: "melee", hint: "a melee attack: melee weapons, unarmed" },
        { text: "hand:main", hint: "a main-hand attack" },
        { text: "hand:off", hint: "an offhand attack" },
        { text: "hand:dual", hint: "a dual-wield attack" },
        { text: "area", hint: "an area attack" },
    );
    for (const shape of ["line", "cone", "circle", "square", "battlefield"]) out.push({ text: `area:${shape}`, hint: `a ${shape} area attack` });
    for (const a of v.abilities) out.push({ text: `ability:${slug(a)}`, hint: `the ability ${a}` });
    for (const c of v.classes) out.push({ text: `ability:class:${slug(c)}`, hint: `a ${c} ability` });
    for (const t of v.tags) out.push({ text: `ability:tag:${slug(t)}`, hint: `an ability tagged ${t}` });
    return out;
}

/** Facts about a creature, as actorOptions produces them. */
function creatureFacts(prefix: keyof typeof WHO, v: Vocabulary): Suggestion[] {
    const who = prefix === "self" ? "you" : `the ${prefix}`;
    const out: Suggestion[] = [];
    for (const t of v.creatureTypes) out.push({ text: `${prefix}:type:${t}`, hint: `${who}: a ${t} (Creature types)` });
    for (const s of STATUSES) out.push({ text: `${prefix}:status:${s.id}`, hint: `${who}: ${s.name}` });
    for (const e of v.effects) out.push({ text: `${prefix}:effect:${slug(e)}`, hint: `${who}: has the effect ${e}` });
    for (const e of v.effects) out.push({ text: `${prefix}:stacks:${slug(e)}`, hint: `${who}: stacks of ${e}, ${NUMERIC}` });
    out.push(
        { text: `${prefix}:buffs`, hint: `${who}: how many buffs, ${NUMERIC}` },
        { text: `${prefix}:health:percent`, hint: `${who}: health %, ${NUMERIC}` },
        { text: `${prefix}:health:missing-percent`, hint: `${who}: missing health %, ${NUMERIC}` },
        { text: `${prefix}:level`, hint: `${who}: level, ${NUMERIC}` },
    );
    if (prefix === "target") {
        for (const s of STATUSES) out.push({ text: `target:mark:${s.id}`, hint: `the target has ${s.name} from you` });
        for (const e of v.effects) out.push({ text: `target:mark:${slug(e)}`, hint: `the target has ${e} from you` });
        out.push({ text: "target:distance", hint: `feet from you to the target (on Apply), ${NUMERIC}` });
    }
    if (prefix === "attacker") out.push({ text: "attacker:distance", hint: `feet from the attacker to you, ${NUMERIC}` });
    return out;
}

export function conditionSuggestions(v: Vocabulary): Suggestion[] {
    return [
        ...rollFacts(v),
        { text: "in-combat", hint: "you're in a combat that has started" },
        ...creatureFacts("self", v),
        // What you've attacked with this turn (src/rules/turn-memory.ts).
        ...rollFacts(v).map((s) => ({ text: `self:this-turn:${s.text}`, hint: `this turn you made an attack that was: ${s.hint}` })),
        ...creatureFacts("target", v),
        ...creatureFacts("attacker", v),
        ...rollFacts(v).map((s) => ({ text: `attack:${s.text}`, hint: `the attack on you: ${s.hint}` })),
        { text: "attacked", hint: "you're being attacked" },
        { text: "origin:attacker", hint: "the attacker is whoever gave you this effect" },
        { text: "incoming:lethal", hint: "(would take damage) this hit would down you" },
    ];
}

/** A creature summary's fields, as actorData produces them. */
function creatureData(prefix: string, who: string, v: Vocabulary): Suggestion[] {
    const out: Suggestion[] = [
        { text: `${prefix}.buffs`, hint: `${who}: how many buffs` },
        { text: `${prefix}.conditions`, hint: `${who}: how many conditions` },
        { text: `${prefix}.level`, hint: `${who}: level` },
        { text: `${prefix}.health.value`, hint: `${who}: health` },
        { text: `${prefix}.health.max`, hint: `${who}: max health` },
        { text: `${prefix}.health.percent`, hint: `${who}: health %` },
        { text: `${prefix}.health.missingPercent`, hint: `${who}: missing health %` },
    ];
    for (const s of STATUSES) out.push({ text: `${prefix}.statuses.${s.id}`, hint: `${who}: 1 with ${s.name}, else 0` });
    for (const e of v.effects) out.push({ text: `${prefix}.stacks.${slug(e)}`, hint: `${who}: stacks of ${e}` });
    if (prefix === "@target") {
        for (const e of v.effects) out.push({ text: `@target.marks.${slug(e)}`, hint: `the target's ${e} from you` });
    }
    for (const t of v.creatureTypes) out.push({ text: `${prefix}.types.${t}`, hint: `${who}: 1 if a ${t}, else 0` });
    for (const k of STAT_KEYS) {
        out.push(
            { text: `${prefix}.armorPenalties.${k}`, hint: `${who}: armor's flat penalty to ${STATS[k].label}` },
            { text: `${prefix}.armorPenalties.${k}Percent`, hint: `${who}: armor's % penalty to ${STATS[k].label}` },
        );
    }
    return out;
}

export function formulaSuggestions(v: Vocabulary): Suggestion[] {
    const out: Suggestion[] = [];
    for (const k of ATTRIBUTE_KEYS) out.push({ text: `@${k}`, hint: `your ${ATTRIBUTES[k].label}` });
    out.push({ text: "@level", hint: "your level" });
    for (const k of STAT_KEYS) out.push({ text: `@stats.${k}.value`, hint: `your ${STATS[k].label}` });
    for (const r of RESOURCE_KEYS) {
        out.push({ text: `@resources.${r}.value`, hint: `your ${r}` }, { text: `@resources.${r}.max`, hint: `your max ${r}` });
    }
    out.push(
        { text: "@initiativeBonus", hint: "your initiative bonus" },
        { text: "@buffEffectiveness", hint: "your buff effectiveness, %" },
        { text: "@skillBonus", hint: "your bonus to every skill" },
    );
    for (const [k, c] of Object.entries(COMBAT_STATS)) out.push({ text: `@combat.${k}`, hint: `your ${c.label}` });
    out.push(...creatureData("@self", "you", v));
    out.push(...creatureData("@target", "the target (attacks: on Apply; triggers: the other side)", v));
    out.push(...creatureData("@attacker", "whoever is attacking you", v));
    out.push(...creatureData("@other", "a trigger's other side", v));
    out.push(
        { text: "@effect.stacks", hint: "this effect's own stack count" },
        { text: "@distance", hint: "feet to the target (on Apply)" },
        { text: "@hit.damage", hint: "(hit triggers) the damage the hit dealt" },
        { text: "@incoming.damage", hint: "(would take damage) the damage about to land" },
    );
    return out;
}

/**
 * The suggestions for what's been typed so far. Long lists collapse to the next segment (`target:` offers
 * `target:status:`, `target:health:`...); nothing starting with it falls back to anything containing it, so `prone`
 * finds `target:status:prone`.
 */
export function complete(all: Suggestion[], typed: string, separator: string, limit = 40): Suggestion[] {
    const t = typed.toLowerCase();
    const starts = all.filter((s) => s.text.toLowerCase().startsWith(t));
    if (starts.length > limit) {
        const groups = new Map<string, Suggestion>();
        const counts = new Map<string, number>();
        for (const s of starts) {
            const next = s.text.indexOf(separator, t.length);
            const head = next === -1 ? s.text : s.text.slice(0, next + 1);
            counts.set(head, (counts.get(head) ?? 0) + 1);
            if (!groups.has(head)) groups.set(head, head === s.text ? s : { text: head, hint: "" });
        }
        for (const [head, group] of groups) {
            if (group.text !== head || group.hint) continue;
            group.hint = GROUP_HINTS[head] ?? `${counts.get(head)} options`;
        }
        return [...groups.values()].slice(0, limit);
    }
    if (starts.length || t.length < 3) return starts;
    return all.filter((s) => s.text.toLowerCase().includes(t)).slice(0, limit);
}

const GROUP_HINTS: Record<string, string> = {
    "roll:": "the roll's type",
    "weapon:": "the weapon used",
    "hand:": "which hand attacked",
    "ability:": "the ability used: by name, class:, or tag:",
    "ability:class:": "the ability's class",
    "ability:tag:": "the ability's tags",
    "self:": WHO.self,
    "target:": WHO.target,
    "attacker:": WHO.attacker,
    "attack:": "the attack on you (defense bonuses and triggers)",
    "origin:": "who gave you this effect",
    "incoming:": "(would take damage) the incoming hit",
    "self:status:": "you have a status",
    "target:status:": "the target has a status",
    "attacker:status:": "the attacker has a status",
    "self:effect:": "you have an effect, by name",
    "self:stacks:": "how many stacks of an effect you have",
    "target:stacks:": "how many stacks of an effect the target has",
    "attacker:stacks:": "how many stacks of an effect the attacker has",
    "self:this-turn:": "what you've attacked with this turn (cleared when your turn starts); join facts with & for one attack that was all of them",
    "area:": "the area's shape",
    "target:effect:": "the target has an effect, by name",
    "attacker:effect:": "the attacker has an effect, by name",
    "target:mark:": "the target has an effect or status you put on them",
    "self:type:": "you're a creature type",
    "target:type:": "the target is a creature type",
    "attacker:type:": "the attacker is a creature type",
    "@self.": "you (whoever has the effect)",
    "@target.": WHO.target,
    "@attacker.": WHO.attacker,
    "@other.": "a trigger's other side",
    "@stats.": "your stats",
    "@resources.": "your health, stamina, mana",
    "@combat.": "your combat stats",
};

const RULEBOOK_CREATURE_TYPES = ["demon", "dragon", "construct", "golem", "organism", "spirit", "totem", "humanoid", "beast", "elemental", "plant", "undead"];

/** Ability names, classes, and tags from the abilities compendium: read once, since it doesn't change in play. */
let compendium: Promise<Pick<Vocabulary, "abilities" | "classes" | "tags">> | null = null;

const sorted = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b));

/** The compendium's names plus the world's creature types and effect names (read fresh: they change in play). */
export async function loadVocabulary(): Promise<Vocabulary> {
    compendium ??= (async () => {
        const abilities = new Set<string>();
        const classes = new Set<string>();
        const tags = new Set<string>();
        const pack = game.packs?.get(`${SYSTEM_ID}.abilities`);
        if (pack) {
            const index = (await pack.getIndex({ fields: ["system.className", "system.tags"] as never })) as unknown as Iterable<{
                name: string;
                system?: { className?: string; tags?: string[] };
            }>;
            for (const entry of index) {
                abilities.add(entry.name);
                if (entry.system?.className) classes.add(entry.system.className);
                for (const tag of entry.system?.tags ?? []) tags.add(tag);
            }
        }
        return { abilities: sorted(abilities), classes: sorted(classes), tags: sorted(tags) };
    })();
    // The kinds of creature the rulebook talks about, so `target:type:` has suggestions before anyone has filled in an
    // actor's Creature types field; plus whatever has been filled in.
    const creatureTypes = new Set<string>(RULEBOOK_CREATURE_TYPES);
    const effects = new Set<string>();
    for (const actor of game.actors ?? []) {
        const text = (actor.system as unknown as { details?: { creatureTypes?: string } }).details?.creatureTypes ?? "";
        for (const t of text.split(",")) if (slug(t)) creatureTypes.add(slug(t));
        for (const effect of actor.allApplicableEffects()) if (effect.name) effects.add(effect.name);
    }
    for (const item of game.items ?? []) for (const effect of item.effects) if (effect.name) effects.add(effect.name);
    return { ...(await compendium), creatureTypes: sorted(creatureTypes), effects: sorted(effects) };
}
