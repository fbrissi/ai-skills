// Assigns to each slot of a batch one pain of the profile, the strength that answers it, and one story structure.
// Pure and deterministic: the same slots, profile, previous batches, and learnings always give the same plan.

const DAY = 24 * 3600 * 1000;
const daysApart = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY;
const count = (map, key) => map.get(key) ?? 0;
const bump = (map, key) => map.set(key, count(map, key) + 1);

/** The candidate with the lowest keys, compared one by one (numbers); earlier in the list wins a full tie. */
function best(candidates, keysOf) {
  return candidates.map((entry) => ({ entry, keys: keysOf(entry) })).reduce((top, next) => {
    const at = next.keys.findIndex((key, index) => key !== top.keys[index]);
    return at >= 0 && next.keys[at] < top.keys[at] ? next : top;
  }).entry;
}

/** What earlier batches of any platform used: [{date, pain, strength, structure}]. Rejected batches never went out. */
export function storyHistory(manifests) {
  return manifests.filter((manifest) => manifest.approval?.status !== "rejected").flatMap((manifest) => manifest.items ?? []).filter((item) => item.date && (item.pain || item.structure)).map(({ date, pain, strength, structure }) => ({ date, pain, strength, structure }));
}

/** Strengths and allowed claims no pain leads to. A claim is reached when it shares a source with a pain or with a strength some pain names. */
export function coverage(pains, facts) {
  const named = new Set(pains.flatMap((pain) => pain.strengths));
  const strengths = facts?.strengths ?? [];
  const sources = new Set([...pains.map((pain) => pain.source.trim()), ...strengths.filter((strength) => named.has(strength.id)).flatMap((strength) => String(strength.source ?? "").split(/[,;]\s+/))]);
  return {
    strengths_without_pain: strengths.filter((strength) => !named.has(strength.id)).map((strength) => strength.id),
    claims_without_pain: (facts?.claims ?? []).filter((claim) => !claim.sources.some((source) => sources.has(source))).map((claim) => claim.text),
  };
}

/**
 * Whether the next slot tries a new idea, so that `share` of the slots do. What earlier batches marked carries over, so
 * a one-item batch gets its turn too, but only from the latest items and never more than one slot: an old backlog is not
 * repaid.
 */
function exploreTurns(previous, share) {
  const marked = previous.filter((manifest) => manifest.approval?.status !== "rejected").flatMap((manifest) => manifest.items ?? []).filter((item) => item.selection).sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? ""))).slice(0, Math.max(10, Math.ceil(1 / share)));
  const owed = marked.length * share - marked.filter((item) => item.selection === "explore").length;
  let credit = 0.5 + Math.max(-1, Math.min(1, owed));
  return () => {
    credit += share;
    if (credit < 1 - 1e-9) return false;
    credit -= 1;
    return true;
  };
}

/** `learnings` is {pain: Map, structure: Map} of the active learnings by id; only the performance order uses it. */
export function planStory(slots, story, { audiences = null, previous = [], facts = null, learnings = null, exploreShare = 0 } = {}) {
  const { selection, structures, pains } = story;
  const warnings = [...story.notices];
  const performance = selection.order === "performance";
  const learned = performance ? learnings : null;
  if (performance && !learned) warnings.push('story.selection.order is "performance" and there are no recorded learnings to read yet: using "priority"');
  const history = storyHistory(previous);
  const inBatch = new Map();
  const strengthUses = new Map();
  const structureUses = new Map();
  for (const use of history) {
    if (use.strength) bump(strengthUses, use.strength);
    if (use.structure) bump(structureUses, use.structure);
  }
  const uses = history.filter((use) => use.pain);
  const eligible = pains.filter((pain) => !audiences || !pain.audiences || pain.audiences.some((name) => audiences.includes(name)));
  if (!pains.length) warnings.push("the profile lists no pains: slots get a structure only");
  else if (!eligible.length) warnings.push(`no pain of the profile is for the audiences of this platform (${audiences.join(", ")}): slots get no pain`);
  const cap = Math.max(1, Math.floor(selection.max_share_per_pain * slots.length + 1e-9));
  const rank = (pain) => pain.priority ?? Number.MAX_SAFE_INTEGER;
  const lastUse = (pain) => Math.max(-Infinity, ...uses.filter((use) => use.pain === pain.id).map((use) => Date.parse(`${use.date}T00:00:00Z`)));
  const nearest = (pain, date) => Math.min(Infinity, ...uses.filter((use) => use.pain === pain.id).map((use) => daysApart(use.date, date)));
  const confirmed = (type, id) => learned?.[type].get(id)?.status === "confirmed";
  const lift = (type, id) => Math.max(1, learned?.[type].get(id)?.lift ?? 1);
  const turn = learned ? exploreTurns(previous, exploreShare) : () => false;
  let exploring = false;
  const learnedOrder = (pain) => (exploring ? [confirmed("pain", pain.id) ? 1 : 0, -lift("pain", pain.id), lastUse(pain), rank(pain)] : [confirmed("pain", pain.id) ? -lift("pain", pain.id) : -1, rank(pain)]);
  const order = (pain) => (learned ? learnedOrder(pain) : selection.order === "least-recent" ? [lastUse(pain), rank(pain)] : [rank(pain)]);

  const pickPain = (slot) => {
    const roomy = eligible.filter((pain) => count(inBatch, pain.id) < cap);
    const rested = roomy.filter((pain) => nearest(pain, slot.date) >= selection.repeat_after_days);
    if (rested.length) return best(rested, order);
    const small = `pain catalog too small for the slot of ${slot.date}${slot.time ? ` ${slot.time}` : ""}`;
    if (roomy.length) {
      const pain = best(roomy, (entry) => [-nearest(entry, slot.date), ...order(entry)]);
      warnings.push(`${small}: every pain left ran within repeat_after_days (${selection.repeat_after_days}); reused ${pain.id}, ${nearest(pain, slot.date)} day(s) from its nearest use`);
      return pain;
    }
    const pain = best(eligible, (entry) => [count(inBatch, entry.id), -nearest(entry, slot.date), ...order(entry)]);
    warnings.push(`${small}: every pain already has its share of the batch (max_share_per_pain ${selection.max_share_per_pain}: ${cap} of ${slots.length}); reused ${pain.id}`);
    return pain;
  };

  const pickStructure = (slot) => {
    const fitting = Object.entries(structures).filter(([, structure]) => !structure.formats || structure.formats.includes(slot.type));
    if (!fitting.length) {
      warnings.push(`no story structure is for type ${slot.type}: the slot of ${slot.date} gets none`);
      return null;
    }
    return best(fitting, ([name, { weight = 1 }]) => {
      const pull = weight * (confirmed("structure", name) ? lift("structure", name) : 1);
      return [...(exploring ? [confirmed("structure", name) ? 1 : 0, -lift("structure", name)] : []), (count(structureUses, name) + 1) / pull, -pull];
    })[0];
  };

  /** How a slot was chosen, and the ids of the learnings behind it. */
  const choice = (pain, structure) => {
    const picks = [["pain", pain?.id], ["structure", structure]].filter(([, id]) => id);
    const known = picks.filter(([type, id]) => confirmed(type, id));
    if (exploring && known.length === picks.length) warnings.push("no new idea left to try: every pain and structure that fits is already a confirmed learning");
    return { selection: exploring && known.length < picks.length ? "explore" : known.length ? "learned" : "priority", learnings: picks.map(([type, id]) => learned[type].get(id)?.id).filter(Boolean) };
  };

  const planned = slots.map((slot) => {
    exploring = turn();
    const pain = eligible.length ? pickPain(slot) : null;
    const strength = pain ? best(pain.strengths, (id) => [count(strengthUses, id)]) : null;
    const structure = pickStructure(slot);
    if (pain) {
      bump(inBatch, pain.id);
      bump(strengthUses, strength);
      uses.push({ date: slot.date, pain: pain.id });
    }
    if (structure) bump(structureUses, structure);
    return { ...slot, ...(pain ? { pain: pain.id, strength } : {}), ...(structure ? { structure } : {}), ...(learned ? choice(pain, structure) : {}) };
  });
  const usedPains = pains.filter((pain) => inBatch.has(pain.id));
  const usedStructures = Object.fromEntries(Object.entries(structures).filter(([name]) => planned.some((slot) => slot.structure === name)).map(([name, { beats }]) => [name, { beats, scenes: Object.fromEntries(beats.map((beat) => [beat, story.beats[beat]])) }]));
  return {
    slots: planned,
    warnings,
    summary: { selection: { ...selection, order: performance && !learned ? "priority" : selection.order, ...(learned ? { explore_share: exploreShare } : {}) }, pains: usedPains, structures: usedStructures, illustration_label: story.label, coverage: coverage(pains, facts), ...(learned ? { learnings: [...learned.pain.values(), ...learned.structure.values()] } : {}) },
  };
}
