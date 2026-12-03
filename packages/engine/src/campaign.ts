/** Walking a string (campaign) from node to node by its link conditions (spec 6.11.8). */
import type { Campaign, Condition } from '@dfl/schema';

export interface Outcome {
  score: number;
  /** Remaining health as a percentage. */
  healthPct: number;
  flags: ReadonlySet<string>;
  /** Choice id to the target shot. */
  choices: ReadonlyMap<string, string>;
}

export function holds(c: Condition, o: Outcome): boolean {
  if ('score_at_least' in c) return o.score >= c.score_at_least;
  if ('health_at_least' in c) return o.healthPct >= c.health_at_least;
  if ('flag' in c) return o.flags.has(c.flag);
  if ('choice' in c) return o.choices.get(c.choice.id) === c.choice.target;
  if ('all' in c) return c.all.every((x) => holds(x, o));
  return c.any.some((x) => holds(x, o));
}

/** The node after nodeId given how the level went, or null when the campaign is over. */
export function nextNode(campaign: Campaign, nodeId: string, o: Outcome) {
  const n = campaign.nodes.find((x) => x.id === nodeId);
  if (!n || n.end) return null;
  const link = n.next.find((l) => !l.when || holds(l.when, o));
  return link ? (campaign.nodes.find((x) => x.id === link.to) ?? null) : null;
}
