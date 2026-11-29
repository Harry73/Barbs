/** "Class/Ability", how ability automation is keyed. Its own module: effects and the catalog both need it, without each other. */
export function abilityKey(className: string, abilityName: string): string {
    return `${className}/${abilityName}`;
}
