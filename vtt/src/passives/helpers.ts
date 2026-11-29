/** Helpers more than one class's passive uses (see their entries in src/abilities/classes/). */
import type { PassiveHandle } from "./types.ts";

export type Health = { value: number; max: number };

export type Derived = { derived: { resources: Record<"health" | "stamina" | "mana", Health>; vulnerability: Record<string, number> } };

export function resources(actor: Actor.Implementation) {
    return (actor.system as unknown as Derived).derived.resources;
}

export function weaponCategory(weapon: Item.Implementation | null): string {
    return (weapon?.system as unknown as { weapon?: { category?: string } } | undefined)?.weapon?.category ?? "";
}

export async function runCard(actor: Actor.Implementation, title: string, automation: object) {
    const { useAutomation } = await import("../abilities/use.ts");
    await useAutomation(actor, title, automation);
}

export async function spend(p: PassiveHandle, key: string, amount: number): Promise<boolean> {
    if (p.resource(key) < amount) {
        ui.notifications?.warn(`Not enough ${key} (have ${p.resource(key)}, need ${amount}).`);
        return false;
    }
    await p.item.update({ [`system.resources.${key}`]: p.resource(key) - amount } as never);
    return true;
}
