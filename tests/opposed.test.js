/**
 * Opposed rolls (core API 43, behavior/opposed.js): both sides roll and the higher wins.
 *  - the other's roll as a DC, a tie to the defender (the one acting has to beat it) or to the attacker;
 *  - the chance of each degree against it: each face of its die alike;
 *  - a maneuver's check the rules have its target oppose (rules.opposed: DCC's grapple), and its roll;
 *  - a save against another's roll (save.opposed: DCC's "opposed Strength check against the ogre's Str 22");
 *  - breaking free of a holder who opposes it with a roll of its own (rules.opposed "escape"), and the system's own
 *    try told it may leave it to the core.
 */
import { describe, expect, test } from "vitest";
import { beginRun, beginRound, takeTurn, prepareBattle } from "../scripts/engine/simulator.js";
import { tryHold } from "../scripts/engine/behavior/holds.js";
import { controlRoll, controlDistribution } from "../scripts/engine/behavior/control.js";
import { opposedSpec, opposedDc, opposedMean, opposedDistribution, saveDcNow } from "../scripts/engine/behavior/opposed.js";
import { pf2eRules } from "./fixtures/three-action-rules.js";
import { creature, strike, battle } from "./helpers.js";
import { parseFormula } from "../scripts/engine/dice.js";

const at = (x, y = 0) => ({ position: { x, y, size: 5 } });
const fighter = (id, side, x, extra = {}) => creature({ id, name: id, side, diesAtZero: false, hp: { value: 300, max: 300 }, flags: { fearless: true },
  actions: [strike({ id: "blade", bonus: 5, damage: [parseFormula("1d6", "slashing")] })], ...at(x), ...extra });
/** A grapple, a check against the target's grapple (DCC's, as a DC: rules.defenseDc). */
const held = { grab: true, conditions: { grabbed: 1 }, rounds: 1, until: "source", label: "grabbed" };
const grapple = mod => ({ id: "grapple", name: "Grapple", kind: "control", maneuver: "grapple", cost: 1, melee: true, reach: 5, hands: 0, traits: [], check: { mod, against: "grapple" }, onHit: [null, null, held, held] });
/** PF2e's rules, with an opposed roll of the system's for `against`. */
const opposing = (against, mod, extra = {}) => Object.assign(Object.create(Object.getPrototypeOf(pf2eRules)), pf2eRules, { opposed: (t, kind) => (kind === against ? { mod, ...extra } : null) });

function fight(list, rules, seed = 3) {
  const run = beginRun(prepareBattle(battle(list, { maxRounds: 6, positioning: true }), rules), seed, { log: true });
  beginRound(run, 1);
  return run;
}
const won = dist => dist[2] + dist[3];

describe("the other's roll as a DC", () => {
  test("a tie to the defender: past its total; to the attacker: level with it; a save holds on a tie", () => {
    const o = opposedSpec({ mod: 3 });
    expect(o).toEqual({ mod: 3, faces: 20, ties: "defender" });
    expect(opposedDc(o, 14)).toBe(15);
    expect(opposedDc({ ...o, ties: "attacker" }, 14)).toBe(14);
    expect(opposedDc(o, 14, { save: true })).toBe(14);
    expect(opposedDc({ ...o, ties: "attacker" }, 14, { save: true })).toBe(15);
    expect(opposedMean(o)).toBeCloseTo(14.5, 9);
    expect(opposedSpec({ mod: "x" })).toBeNull();
  });

  test("the chance against it: even sides, the defender's tie tips it; far ahead or behind, it settles", () => {
    const even = opposedDistribution(pf2eRules, 0, opposedSpec({ mod: 0 }), { kind: "check" });
    const evenToAttacker = opposedDistribution(pf2eRules, 0, opposedSpec({ mod: 0, ties: "attacker" }), { kind: "check" });
    expect(even.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(won(even)).toBeLessThan(won(evenToAttacker));
    expect(won(opposedDistribution(pf2eRules, 0, opposedSpec({ mod: 99 }), { kind: "check" }))).toBe(0);
    expect(won(opposedDistribution(pf2eRules, 0, opposedSpec({ mod: -99 }), { kind: "check" }))).toBe(1);
  });

  test("a save against another's roll: made each time, by that one, on its die; none, its own DC", () => {
    const run = fight([fighter("ogre", "hostile", 0), fighter("hero", "friendly", 5)], pf2eRules);
    const [ogre, hero] = ["ogre", "hero"].map(id => run.byId.get(id));
    const dcs = new Set(Array.from({ length: 200 }, () => saveDcNow(run, { type: "fortitude", dc: 16, opposed: { mod: 6 } }, ogre, hero)));
    expect(Math.min(...dcs)).toBeGreaterThanOrEqual(7);
    expect(Math.max(...dcs)).toBeLessThanOrEqual(26);
    expect(dcs.size).toBeGreaterThan(10);
    expect(saveDcNow(run, { type: "fortitude", dc: 16 }, ogre, hero)).toBe(16);
  });
});

describe("a maneuver the target opposes", () => {
  test("the rules have it oppose: its roll on average as the DC, and the chance against it", () => {
    for ( const [mod, chance] of [[99, 0], [-99, 1]] ) {
      const run = fight([fighter("hero", "friendly", 0), fighter("orc", "hostile", 5)], opposing("grapple", mod));
      const [hero, orc] = ["hero", "orc"].map(id => run.byId.get(id));
      const r = controlRoll(run, hero, orc, grapple(0));
      expect(r.opposed).toMatchObject({ mod, faces: 20 });
      expect(r.dc).toBeCloseTo(10.5 + mod + 1, 9);
      expect(won(controlDistribution(run, hero, orc, grapple(0)))).toBe(chance);
    }
  });

  test("no opposing roll from the rules: the defense's DC, as before", () => {
    const run = fight([fighter("hero", "friendly", 0), fighter("orc", "hostile", 5)], pf2eRules);
    expect(controlRoll(run, run.byId.get("hero"), run.byId.get("orc"), grapple(0)).opposed).toBeUndefined();
  });

  test("in a fight: the target's roll, made each time, decides it", () => {
    const grabs = mod => {
      const run = fight([fighter("hero", "friendly", 0, { actions: [grapple(0)] }), fighter("orc", "hostile", 5)], opposing("grapple", mod));
      takeTurn(run, run.byId.get("hero"));
      return run.byId.get("orc").grabbedBy === "hero";
    };
    expect(grabs(-99)).toBe(true);
    expect(grabs(99)).toBe(false);
  });
});

describe("breaking free of a holder who opposes it", () => {
  const held = (rules, extraHolder = {}) => {
    const run = fight([fighter("hero", "friendly", 0, extraHolder), fighter("orc", "hostile", 5, { escapeWork: { mod: 0 } })], rules);
    const orc = run.byId.get("orc");
    orc.grabbedBy = "hero";
    return { run, orc, hold: { key: "grabbed", byId: "hero", dc: 10, others: null } };
  };

  test("the holder's own roll against it, made each time; none, the hold's DC", () => {
    const strong = held(opposing("escape", 99));
    expect(tryHold(strong.run, strong.orc, strong.hold).success).toBe(false);
    const weak = held(opposing("escape", -99));
    expect(tryHold(weak.run, weak.orc, weak.hold)).toMatchObject({ success: true });
  });

  test("the system's own try is told the holder opposes it, and may leave it to the core", () => {
    const seen = [];
    const rules = opposing("escape", 99);
    rules.breakFree = (run, who, hold, options) => { seen.push(options.opposed); return null; };
    const h = held(rules);
    expect(tryHold(h.run, h.orc, h.hold).success).toBe(false);
    expect(seen).toEqual([true]);
  });
});
