# TODO

What the system doesn't do yet, roughly in order of how often it comes up at the table. `npm run todo` lists the
unautomated abilities and passives with their rulebook text.

## Not automated

- **106 of 498 abilities and 21 passives.** By class, the biggest gaps are Transfusionist (11), Evangelist (11),
  Enchanter (10), Voidwalker (9), and Night Lord (8). By kind, roughly:
  - ~31 movement and repositioning (dashes, teleports, "push the target 10 ft")
  - ~27 utility and out of combat (rituals, locks, scrying, divination)
  - ~13 summons and minions (Bioengineer organisms, Golem Master, Inventor)
  - ~6 reactions and counters
  - ~46 one-offs

## Mechanics that are reminders, not automation

- **Movement.** Dashes, pushes and pulls, and forced movement are notes. Reactions triggered by movement (Pursue,
  Dodge the Law) aren't triggered by anything.
- **Recasting.** "Repeat this ability for free / at half damage / at half cost": Aurora Beam, Giga Drill Break, Cold
  Snap, Keen Eyed Inquisition, Witchbolt, Steadfast Strikes, Draining Blow, Hack and Slash, Tornado of Souls, Arsenal of
  Power / Finesse. These change how an ability is cast (cost, damage, which action), so they'd need a recast path in
  `abilities/use.ts`, probably as an action button on the concentration effect.
- **Counterspells** and "cast any X spell as a reaction". Not tracked, since action usage isn't tracked (on purpose).
- **Lethality** is rolled and the card says LETHAL, but the target isn't killed.
- **Buff strip** ("strip 2 buffs") and **"cleanse a condition of your choice"** are reminders.
- **Effects that act when they end**, like Critical Condition downing you at the end of your next turn. There's also
  no way to shorten an effect, only to extend one ("extend" action).
- **Moving zones and trails**: Burn Trail, Groundbreaker. The Concave Mirror's stored beam is fired by hand.

## Rough edges

- **Stacks**: the "Add stacks" and "Remove stacks" actions have no undo (re-applying a stacking effect does), and the
  effect config has no field to set an effect's stack count by hand (it's `flags.barbs.stacks`).
- **Shrapnel Shot rulings to confirm**: a kill splashes the full damage taken whether or not the target was Spotted
  (the text's "instead" could also mean only when Spotted); "damage taken" is the whole hit after defenses, not capped
  at the health the target had left; half rounds down.
- **Vastwood Sovereignty rerolls**: crit, Evasion, Condition Resist, and chance rolls aren't offered (rerolling them
  would change whether something happens, not just how much); a death save wants to roll low, so it isn't either. A
  card rerolled after it was applied doesn't change the damage already dealt (undo and apply again). Serrated Arrow's
  Bleed conversion isn't redone when its card is rerolled.
- **Two clients as the same GM** (two tabs, or two machines logged in as Gamemaster) both run core's turn events, so
  start/end-of-turn triggers, DoTs, and auras happen twice. Core has the same problem; worth a warning on login.
- **Rulings to confirm on stacking**: re-applying a stacking effect from the same source restarts the whole stack's
  duration (before, each copy kept its own, and the oldest dropped off first); the same buff from two casters is two
  separate effects that both apply (before, the second replaced the first unless they stacked).
- **Drag To Hell**: the caster's "chained" effect (which holds the Pull button) isn't tied to the target's condition;
  delete it by hand if the condition ends early.
- **Analytical Shooter**: concentration links every effect from the cast, so a melee attack while aiming ends the
  concentration and also takes the unused ranged bonus. Arguably that should wait for the next ranged attack.
- **Actions tab**: an effect button's conditions are checked against your target when the sheet renders, and the sheet
  doesn't re-render when you change targets.
- **Stats tab**: sums your own always-on bonuses; it doesn't model other characters' multiplier pools.
- **NPCs** share the character data model. Monster stat blocks haven't been designed.
- **Ice Spear** rolls Evasion (everyone it hits can dodge it), but still counts as an area attack for anything keyed
  on areas (`area` / `attack:area` in conditions, "blocks AOE effects"). Is a pass-through spear an AOE?

## Rules to check with the rulebook author

These are marked `TODO:` in the code where they're decided.

- Do multi-hit attacks roll Evasion once per hit (what we do) or once per attack? (`chat/card.ts`)
- Do conditions still apply when the attack is evaded? We skip them. If they do apply, Condition Resist is what
  defends against them. (`chat/card.ts`, applyAll)
- Do conditions still apply through a full block? We apply them: a block only reduces damage. (`effects/apply.ts`)
- Do drains and "loses health" ignore AC and MR? We assume so. (`abilities/types.ts`, `effects/apply.ts`, a couple of
  catalog entries)
- Which weapon category is a scythe? Reaper's weapon-tag check waits on it.

## Testing

- The live tests (`npm run live`) don't cover mirror reflections, or areas aimed at allies or only reaching 5 ft around
  the caster (the sweep's aiming stub can't target those: Rain of Wellness, Flash of Swords).
- They need a running Barbs world with a passwordless GM user (or `FOUNDRY_USER` / `FOUNDRY_PASSWORD`).
