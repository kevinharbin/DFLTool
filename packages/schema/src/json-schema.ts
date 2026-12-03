/** JSON Schema files for editors, generated from the strict schemas (unknown fields are flagged). */
import { z } from 'zod';
import { strictSchemas, type FileKind } from './schemas.ts';

const FILES: Record<FileKind, { name: string; title: string; applies: string }> = {
  manifest: { name: 'manifest', title: 'Pack manifest', applies: 'manifest.json' },
  rules: { name: 'rules', title: 'Pack rules', applies: 'rules.json' },
  weapons: { name: 'weapons', title: 'Weapons and grenade', applies: 'weapons.json' },
  pickups: { name: 'pickups', title: 'Pickups', applies: 'pickups.json' },
  audio: { name: 'audio', title: 'Sound effects', applies: 'assets/audio.json' },
  particles: { name: 'particles', title: 'Particle effects', applies: 'assets/particles.json' },
  sheet: { name: 'sheet', title: 'Sprite sheet', applies: 'assets/sheets/*.json' },
  actor: { name: 'actor', title: 'Actor', applies: 'actors/*.json' },
  level: { name: 'level', title: 'Level', applies: 'levels/*.json' },
  string: { name: 'string', title: 'String (campaign)', applies: 'strings/*.json' },
};

/** File name to JSON text, for packages/schema/json. */
export function jsonSchemas(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [kind, f] of Object.entries(FILES) as [FileKind, (typeof FILES)[FileKind]][]) {
    const js = z.toJSONSchema(strictSchemas[kind], { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
    const { $schema, ...rest } = js;
    const doc = { $schema, $id: `${f.name}.schema.json`, title: f.title, description: `DFL Tool level pack, ${f.applies} (schema version 1, spec 6.11).`, ...rest };
    out.set(`${f.name}.schema.json`, JSON.stringify(doc, null, 2) + '\n');
  }
  return out;
}
