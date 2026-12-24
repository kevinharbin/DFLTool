/**
 * Where each scene of a level can lead: the scene after it when it does not end itself, and every scene an
 * end_scene, trigger, choice target or timer sends play to. Used to build a world level's ways between
 * stations and to check them.
 */
type SceneLike = {
  id: string;
  events: readonly { type: string; goto?: string; targets?: readonly { goto?: string }[] }[];
  timer?: { goto?: string } | undefined;
};

/** For each scene, the indices of the scenes it can lead to (no repeats, not itself). */
export function sceneLinks(scenes: readonly SceneLike[]): number[][] {
  const ids = new Map(scenes.map((s, i) => [s.id, i]));
  return scenes.map((s, i) => {
    const out = new Set<number>();
    const to = (g: string | undefined) => {
      if (g === undefined || g === 'end') return;
      const j = g === 'next' ? i + 1 : ids.get(g);
      if (j !== undefined && j < scenes.length && j !== i) out.add(j);
    };
    let ends = false;
    for (const e of s.events) {
      if (e.type === 'end_scene') ends = true;
      // An end_scene without goto (as written, before defaults) goes to the next scene.
      if (e.type === 'end_scene') to(e.goto ?? 'next');
      if (e.type === 'trigger') to(e.goto);
      if (e.type === 'choice') for (const t of e.targets ?? []) to(t.goto);
    }
    to(s.timer?.goto);
    if (!ends && i + 1 < scenes.length) out.add(i + 1);
    return [...out];
  });
}
