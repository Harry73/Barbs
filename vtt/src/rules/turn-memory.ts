/**
 * What a creature has done this turn, for "if you haven't cast an attack spell this turn" conditions. Every attack it
 * makes adds the roll's facts (`ability:tag:spell`, `weapon:bow`, `area:line`...), read back as
 * `self:this-turn:<fact>`; the list is cleared when its turn starts, and when combat starts or ends. Only attacks
 * count (they're what fire the "You attack" trigger event), and only in a started combat, where turns mean something.
 *
 * Each attack is kept separately. `self:this-turn:<fact>` is any attack; joining facts with `&` asks for one attack
 * with all of them: `self:this-turn:ability:tag:spell&area:line` is a line spell, where
 * `self:this-turn:ability:tag:spell, self:this-turn:area:line` could be a spell and a separate line attack. The
 * per-attack facts are `self:this-turn-attack:<n>:<fact>`, which the predicate code reads for `&`.
 */
import { SYSTEM_ID } from "../config.ts";

const FLAG = "turnAttacks";

/** Facts about the creature or its targets, and item ids, aren't about what was done. */
const NOT_ACTIONS = /^(self|target|attacker|item|ammo):|^in-combat$/;

/** Each of this turn's attacks, as its list of facts. */
export function turnAttacks(actor: Actor.Implementation | null | undefined): string[][] {
    const stored = actor?.getFlag(SYSTEM_ID as never, FLAG as never) as unknown;
    return Array.isArray(stored) ? (stored as string[][]).filter(Array.isArray) : [];
}

/** Every fact from any of this turn's attacks. */
export function turnFacts(actor: Actor.Implementation | null | undefined): string[] {
    return [...new Set(turnAttacks(actor).flat())];
}

export async function recordTurnFacts(actor: Actor.Implementation, options: Iterable<string>): Promise<void> {
    if (!actor.isOwner) return;
    // Any started combat it's in, not just the one on the scene being viewed.
    const fighting = (game.combats?.contents ?? []).some((c) => c.started && c.combatants.some((x) => x.actor?.id === actor.id));
    if (!fighting) return;
    const facts = [...new Set([...options].filter((o) => !NOT_ACTIONS.test(o)))];
    if (facts.length) await actor.setFlag(SYSTEM_ID as never, FLAG as never, [...turnAttacks(actor), facts] as never);
}

export async function clearTurnFacts(actor: Actor.Implementation | null | undefined): Promise<void> {
    if (actor && turnAttacks(actor).length) await actor.unsetFlag(SYSTEM_ID as never, FLAG as never);
}
