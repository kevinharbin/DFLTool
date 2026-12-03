/** Writes the JSON Schema files to packages/schema/json. Run after changing src/schemas.ts. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { jsonSchemas } from '../src/index.ts';

const dir = new URL('../json/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, text] of jsonSchemas()) writeFileSync(new URL(name, dir), text);
console.log(`wrote ${jsonSchemas().size} files to packages/schema/json`);
