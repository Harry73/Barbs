/**
 * Ability automation, keyed by "Class/Ability" exactly as in rulebook/abilities.json.
 *
 * Conventions:
 *   - Numbers come from the current rulebook text, not the old Roll20 handlers; where they differ, the rulebook wins.
 *   - Anything an entry doesn't automate goes in `notes`, since players read the card mid-fight, not the ability.
 *   - Buffs scale with the caster's buff effectiveness via ctx.scale() / ctx.dice(); each entry decides what scales.
 *   - Entries are looked up by name when the ability is used, so fixing one fixes every character who owns it.
 *   - One file per class in ./classes/ (`vastwood-knight.ts`), combined by ./classes/index.ts, which throws if a key
 *     is defined twice. Helpers more than one class uses are in ./classes/shared.ts.
 *   - Monk abilities write their die as "dU", the monk mastery die (d4, raised by each monk passive), and abilities
 *     tagged "combo" roll combo automatically.
 *   - A summoning ability's `summon` is the creature's stat block; `summonActions` automate what it can do (they become
 *     abilities on the summoned actor). Immunity to a damage type is modeled as -100% vulnerability to it.
 *
 * Abilities with no entry still work: using them pays their cost and posts their description.
 */
import { CLASS_AUTOMATION } from "./classes/index.ts";
import type { AbilityAutomation } from "./types.ts";

/** Every class's entries (one file per class in ./classes/), plus their summons' actions below. */
export const ABILITY_AUTOMATION: Record<string, AbilityAutomation> = { ...CLASS_AUTOMATION };

/** Summon actions get their own keys, "Summon/<Class/Ability>/<Action>", which summon ability items point at. */
export function summonActionKey(abilityKey: string, action: string): string {
    return `Summon/${abilityKey}/${action}`;
}
for (const [key, automation] of Object.entries({ ...ABILITY_AUTOMATION })) {
    for (const [action, actionAutomation] of Object.entries(automation.summonActions ?? {})) {
        ABILITY_AUTOMATION[summonActionKey(key, action)] = actionAutomation;
    }
}

export function abilityKey(className: string, abilityName: string): string {
    return `${className}/${abilityName}`;
}

/** Look up an ability's automation, by an explicit catalog key (summon attacks) or by class and name. */
export function getAutomation(className: string, abilityName: string, key?: string): AbilityAutomation | null {
    return ABILITY_AUTOMATION[key || abilityKey(className, abilityName)] ?? null;
}
