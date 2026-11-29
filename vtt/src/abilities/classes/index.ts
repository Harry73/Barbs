/**
 * Every class's ability and passive automation, one file per class, combined into tables keyed "Class/Ability" and
 * "Class/Passive". A key in two files is a mistake (the later one would quietly win), so combining them throws.
 */
import type { PassiveAutomation } from "../../passives/types.ts";
import type { AbilityAutomation } from "../types.ts";
import { AUTOMATION as abjurer } from "./abjurer.ts";
import { AUTOMATION as aeromancer, PASSIVES as aeromancerPassive } from "./aeromancer.ts";
import { AUTOMATION as airDuelist, PASSIVES as airDuelistPassive } from "./air-duelist.ts";
import { AUTOMATION as amplifier } from "./amplifier.ts";
import { AUTOMATION as aquamancer, PASSIVES as aquamancerPassive } from "./aquamancer.ts";
import { AUTOMATION as arcaneArcher } from "./arcane-archer.ts";
import { AUTOMATION as arcanist } from "./arcanist.ts";
import { AUTOMATION as archaeomancer } from "./archaeomancer.ts";
import { AUTOMATION as assassin, PASSIVES as assassinPassive } from "./assassin.ts";
import { AUTOMATION as bioengineer } from "./bioengineer.ts";
import { AUTOMATION as captain } from "./captain.ts";
import { AUTOMATION as champion } from "./champion.ts";
import { AUTOMATION as conjurer } from "./conjurer.ts";
import { AUTOMATION as controller, PASSIVES as controllerPassive } from "./controller.ts";
import { AUTOMATION as cryomancer, PASSIVES as cryomancerPassive } from "./cryomancer.ts";
import { AUTOMATION as daggerspell, PASSIVES as daggerspellPassive } from "./daggerspell.ts";
import { AUTOMATION as dancer } from "./dancer.ts";
import { AUTOMATION as darkDuelist, PASSIVES as darkDuelistPassive } from "./dark-duelist.ts";
import { AUTOMATION as demonHunter, PASSIVES as demonHunterPassive } from "./demon-hunter.ts";
import { AUTOMATION as destroyer, PASSIVES as destroyerPassive } from "./destroyer.ts";
import { AUTOMATION as dragoncaller, PASSIVES as dragoncallerPassive } from "./dragoncaller.ts";
import { AUTOMATION as dynamancer, PASSIVES as dynamancerPassive } from "./dynamancer.ts";
import { AUTOMATION as enchanter } from "./enchanter.ts";
import { AUTOMATION as evangelist } from "./evangelist.ts";
import { AUTOMATION as golemMaster } from "./golem-master.ts";
import { AUTOMATION as inventor } from "./inventor.ts";
import { AUTOMATION as juggernaut, PASSIVES as juggernautPassive } from "./juggernaut.ts";
import { AUTOMATION as kiMonk, PASSIVES as kiMonkPassive } from "./ki-monk.ts";
import { AUTOMATION as lightningDuelist, PASSIVES as lightningDuelistPassive } from "./lightning-duelist.ts";
import { AUTOMATION as luxomancer, PASSIVES as luxomancerPassive } from "./luxomancer.ts";
import { AUTOMATION as martialArtist, PASSIVES as martialArtistPassive } from "./martial-artist.ts";
import { AUTOMATION as mirrorMage, PASSIVES as mirrorMagePassive } from "./mirror-mage.ts";
import { AUTOMATION as mistguard, PASSIVES as mistguardPassive } from "./mistguard.ts";
import { AUTOMATION as modifier } from "./modifier.ts";
import { AUTOMATION as nightLord } from "./night-lord.ts";
import { AUTOMATION as noxomancer, PASSIVES as noxomancerPassive } from "./noxomancer.ts";
import { AUTOMATION as pinpointMonk, PASSIVES as pinpointMonkPassive } from "./pinpoint-monk.ts";
import { AUTOMATION as psion, PASSIVES as psionPassive } from "./psion.ts";
import { AUTOMATION as pyromancer, PASSIVES as pyromancerPassive } from "./pyromancer.ts";
import { AUTOMATION as reaper, PASSIVES as reaperPassive } from "./reaper.ts";
import { AUTOMATION as rifleman, PASSIVES as riflemanPassive } from "./rifleman.ts";
import { AUTOMATION as sentinel, PASSIVES as sentinelPassive } from "./sentinel.ts";
import { AUTOMATION as sniper, PASSIVES as sniperPassive } from "./sniper.ts";
import { AUTOMATION as soldier } from "./soldier.ts";
import { AUTOMATION as summoner } from "./summoner.ts";
import { AUTOMATION as symbiote } from "./symbiote.ts";
import { AUTOMATION as thief, PASSIVES as thiefPassive } from "./thief.ts";
import { AUTOMATION as transfusionist } from "./transfusionist.ts";
import { AUTOMATION as vastwoodKnight, PASSIVES as vastwoodKnightPassive } from "./vastwood-knight.ts";
import { AUTOMATION as voidwalker } from "./voidwalker.ts";
import { AUTOMATION as warlord, PASSIVES as warlordPassive } from "./warlord.ts";
import { AUTOMATION as warper, PASSIVES as warperPassive } from "./warper.ts";
import { AUTOMATION as warrior, PASSIVES as warriorPassive } from "./warrior.ts";

const CLASSES: Record<string, AbilityAutomation>[] = [
    abjurer,
    aeromancer,
    airDuelist,
    amplifier,
    aquamancer,
    arcaneArcher,
    arcanist,
    archaeomancer,
    assassin,
    bioengineer,
    captain,
    champion,
    conjurer,
    controller,
    cryomancer,
    daggerspell,
    dancer,
    darkDuelist,
    demonHunter,
    destroyer,
    dragoncaller,
    dynamancer,
    enchanter,
    evangelist,
    golemMaster,
    inventor,
    juggernaut,
    kiMonk,
    lightningDuelist,
    luxomancer,
    martialArtist,
    mirrorMage,
    mistguard,
    modifier,
    nightLord,
    noxomancer,
    pinpointMonk,
    psion,
    pyromancer,
    reaper,
    rifleman,
    sentinel,
    sniper,
    soldier,
    summoner,
    symbiote,
    thief,
    transfusionist,
    vastwoodKnight,
    voidwalker,
    warlord,
    warper,
    warrior,
];

const PASSIVES: Record<string, PassiveAutomation>[] = [
    aeromancerPassive,
    airDuelistPassive,
    aquamancerPassive,
    assassinPassive,
    controllerPassive,
    cryomancerPassive,
    daggerspellPassive,
    darkDuelistPassive,
    demonHunterPassive,
    destroyerPassive,
    dragoncallerPassive,
    dynamancerPassive,
    juggernautPassive,
    kiMonkPassive,
    lightningDuelistPassive,
    luxomancerPassive,
    martialArtistPassive,
    mirrorMagePassive,
    mistguardPassive,
    noxomancerPassive,
    pinpointMonkPassive,
    psionPassive,
    pyromancerPassive,
    reaperPassive,
    riflemanPassive,
    sentinelPassive,
    sniperPassive,
    thiefPassive,
    vastwoodKnightPassive,
    warlordPassive,
    warperPassive,
    warriorPassive,
];

export function combine<T>(tables: Record<string, T>[]): Record<string, T> {
    const out: Record<string, T> = {};
    for (const table of tables) {
        for (const [key, automation] of Object.entries(table)) {
            if (key in out) throw new Error(`Automation for ${key} is defined twice`);
            out[key] = automation;
        }
    }
    return out;
}

export const CLASS_AUTOMATION = combine(CLASSES);

/** Class passives, keyed "Class/Passive" as in rulebook/classes.json, from the same files. */
export const CLASS_PASSIVES = combine(PASSIVES);
