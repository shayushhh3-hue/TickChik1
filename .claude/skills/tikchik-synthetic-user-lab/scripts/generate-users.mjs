#!/usr/bin/env node
// Write personas/population.json: the 200 synthetic users, from the seed in config/population-config.json.
// --check validates without writing. The lab itself never depends on the file: it generates the same users in memory.
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
process.exit(spawnSync(process.execPath,[path.join(path.dirname(fileURLToPath(import.meta.url)),'..','personas','persona-generator.mjs'),...process.argv.slice(2)],{stdio:'inherit'}).status);
