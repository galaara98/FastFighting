/**
 * Opposed rolls (core API 43): where a system has both sides roll and the higher wins, rather than one roll against a
 * fixed DC.
 *
 *  - A check against another (rules.opposed(target, against, by, action): {mod, faces?, ties?}, or null for the usual
 *    DC, behavior/control.js and holds.js): the one acting rolls its check, the other its own (`mod`, on a d`faces`),
 *    and the higher wins. DCC's grapple (opposed attack rolls) and breaking free; 5e's (2014) Grapple and Shove,
 *    Athletics against the better of the target's Athletics and Acrobatics, and escaping a grapple.
 *  - A save against another's roll (save.opposed {mod, faces?, ties?}): the save's DC is the other's roll, made each
 *    time (saveDcNow). DCC's "an opposed Strength check against the ogre's Str 22 (+6)". `save.dc` stays its average
 *    (opposedMean), for the estimates that read it.
 *  - A tie (`ties`): to the defender (the default: the one acting has to beat the other, so things stay as they
 *    were, 5e's rule and DCC's "if the attacker wins"); "attacker" (it only has to match). For a save, the defender is
 *    the one saving: it holds on a tie, unless ties go to the roller ("attacker").
 * The other's roll is a table roll (rollCheck records it, shown in a live battle as any of the engine's are).
 * Pure: no Foundry globals.
 */
import { rollCheck, degreeDistribution } from "../probability.js";

/** An opposed roll as the rules or a save give it, made sure of: {mod, faces, ties}, or null. */
export function opposedSpec(raw) {
  if ( !raw || typeof raw !== "object" || !Number.isFinite(Number(raw.mod)) ) return null;
  return { mod: Number(raw.mod), faces: Math.max(1, Math.round(Number(raw.faces) || 20)), ties: raw.ties === "attacker" ? "attacker" : "defender" };
}

/**
 * The other side's roll against `by`'s check, where the rules have target roll too (rules.opposed: its grapple, its
 * escape): {mod, faces, ties}, or null (the usual DC).
 */
export function opposedOf(run, target, against, by = null, action = null) {
  if ( !target || typeof run.prep.rules.opposed !== "function" ) return null;
  return opposedSpec(run.prep.rules.opposed(target, against, by, action));
}

/** The DC to reach against the other's total: past it on a tie to the defender, level with it on a tie to the attacker. */
export const opposedDc = (o, total, { save = false } = {}) => total + (save ? (o.ties === "attacker" ? 1 : 0) : (o.ties === "attacker" ? 0 : 1));

/** The DC on average (for estimates and what's shown before the roll). */
export const opposedMean = (o, { save = false } = {}) => (o.faces + 1) / 2 + o.mod + opposedDc(o, 0, { save });

/** The other's roll, made now (a table roll, `roller`'s, against `other`): the DC its total makes. */
export function rollOpposed(run, o, roller, other, { label = "", save = false } = {}) {
  // (On the roller's own die where the system has one for it, as its checks are: DCC's action die.)
  const r = rollCheck(run.prep.rules, run.rng, o.mod, 0, { kind: "check", faces: o.faces, roller, by: roller, target: other, label, what: "oppose" });
  return opposedDc(o, r.total, { save });
}

/**
 * A save's DC as it is now (API 43): its own, or, a save against another's roll (save.opposed), that roll, made by
 * `by` against `target` (the one saving).
 */
export function saveDcNow(run, save, by = null, target = null, label = "") {
  const o = opposedSpec(save?.opposed);
  return o ? rollOpposed(run, o, by, target, { label, save: true }) : save?.dc;
}

/**
 * The chance of each degree of a roll (`mod`, its options as degreeDistribution takes them) against the other's
 * opposed roll: each face of the other's die alike.
 */
export function opposedDistribution(rules, mod, o, options = {}, { save = false } = {}) {
  const out = [0, 0, 0, 0];
  for ( let k = 1; k <= o.faces; k++ ) {
    const dist = degreeDistribution(rules, mod, opposedDc(o, k + o.mod, { save }), options);
    for ( let d = 0; d < 4; d++ ) out[d] += (dist[d] ?? 0) / o.faces;
  }
  return out;
}
