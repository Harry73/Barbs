/**
 * Every class's ability automation, one file per class, combined into one table keyed "Class/Ability". A key in
 * two files is a mistake (the later one would quietly win), so combining them throws.
 */
import type { AbilityAutomation } from "../types.ts";
import { AUTOMATION as abjurer } from "./abjurer.ts";
import { AUTOMATION as aeromancer } from "./aeromancer.ts";
import { AUTOMATION as airDuelist } from "./air-duelist.ts";
import { AUTOMATION as amplifier } from "./amplifier.ts";
import { AUTOMATION as aquamancer } from "./aquamancer.ts";
import { AUTOMATION as arcaneArcher } from "./arcane-archer.ts";
import { AUTOMATION as arcanist } from "./arcanist.ts";
import { AUTOMATION as archaeomancer } from "./archaeomancer.ts";
import { AUTOMATION as assassin } from "./assassin.ts";
import { AUTOMATION as bioengineer } from "./bioengineer.ts";
import { AUTOMATION as captain } from "./captain.ts";
import { AUTOMATION as champion } from "./champion.ts";
import { AUTOMATION as conjurer } from "./conjurer.ts";
import { AUTOMATION as controller } from "./controller.ts";
import { AUTOMATION as cryomancer } from "./cryomancer.ts";
import { AUTOMATION as daggerspell } from "./daggerspell.ts";
import { AUTOMATION as dancer } from "./dancer.ts";
import { AUTOMATION as darkDuelist } from "./dark-duelist.ts";
import { AUTOMATION as demonHunter } from "./demon-hunter.ts";
import { AUTOMATION as destroyer } from "./destroyer.ts";
import { AUTOMATION as dragoncaller } from "./dragoncaller.ts";
import { AUTOMATION as dynamancer } from "./dynamancer.ts";
import { AUTOMATION as enchanter } from "./enchanter.ts";
import { AUTOMATION as evangelist } from "./evangelist.ts";
import { AUTOMATION as golemMaster } from "./golem-master.ts";
import { AUTOMATION as inventor } from "./inventor.ts";
import { AUTOMATION as juggernaut } from "./juggernaut.ts";
import { AUTOMATION as kiMonk } from "./ki-monk.ts";
import { AUTOMATION as lightningDuelist } from "./lightning-duelist.ts";
import { AUTOMATION as luxomancer } from "./luxomancer.ts";
import { AUTOMATION as martialArtist } from "./martial-artist.ts";
import { AUTOMATION as mirrorMage } from "./mirror-mage.ts";
import { AUTOMATION as mistguard } from "./mistguard.ts";
import { AUTOMATION as modifier } from "./modifier.ts";
import { AUTOMATION as nightLord } from "./night-lord.ts";
import { AUTOMATION as noxomancer } from "./noxomancer.ts";
import { AUTOMATION as pinpointMonk } from "./pinpoint-monk.ts";
import { AUTOMATION as psion } from "./psion.ts";
import { AUTOMATION as pyromancer } from "./pyromancer.ts";
import { AUTOMATION as reaper } from "./reaper.ts";
import { AUTOMATION as rifleman } from "./rifleman.ts";
import { AUTOMATION as sentinel } from "./sentinel.ts";
import { AUTOMATION as sniper } from "./sniper.ts";
import { AUTOMATION as soldier } from "./soldier.ts";
import { AUTOMATION as summoner } from "./summoner.ts";
import { AUTOMATION as symbiote } from "./symbiote.ts";
import { AUTOMATION as thief } from "./thief.ts";
import { AUTOMATION as transfusionist } from "./transfusionist.ts";
import { AUTOMATION as vastwoodKnight } from "./vastwood-knight.ts";
import { AUTOMATION as voidwalker } from "./voidwalker.ts";
import { AUTOMATION as warlord } from "./warlord.ts";
import { AUTOMATION as warper } from "./warper.ts";
import { AUTOMATION as warrior } from "./warrior.ts";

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

export function combine(tables: Record<string, AbilityAutomation>[]): Record<string, AbilityAutomation> {
    const out: Record<string, AbilityAutomation> = {};
    for (const table of tables) {
        for (const [key, automation] of Object.entries(table)) {
            if (key in out) throw new Error(`Ability automation for ${key} is defined twice`);
            out[key] = automation;
        }
    }
    return out;
}

export const CLASS_AUTOMATION = combine(CLASSES);
