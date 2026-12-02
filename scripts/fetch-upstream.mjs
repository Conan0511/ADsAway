#!/usr/bin/env node
/**
 * Fetches latest state-of-the-art upstream filter lists (AdGuard, EasyList,
 * uBlock Origin uAssets, HaGeZi) defined in filters/sources.json and recompiles
 * all ADsAway Safari Content Blocker shards.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'ADsAway-FilterBuilder/1.0 (+https://github.com/Conan0511/ADsAway)' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

async function main() {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, 'filters', 'sources.json'), 'utf8'));
  const upstreamDir = path.join(ROOT, 'filters', 'upstream');
  fs.mkdirSync(upstreamDir, { recursive: true });

  const byShard = { core: [], privacy: [] };

  for (const list of sources.lists) {
    if (!list.enabledByDefault) continue;
    process.stdout.write(`[ADsAway] Fetching ${list.name} ... `);
    try {
      const text = await fetchText(list.url);
      const lines = text.split(/\r?\n/);
      if (byShard[list.shard]) {
        byShard[list.shard].push(`! === Source: ${list.name} (${list.url}) ===`, ...lines);
      }
      console.log(`OK (${lines.length} lines)`);
    } catch (err) {
      console.log(`WARN (${err.message}) — falling back to bundled rules`);
    }
  }

  for (const [shard, lines] of Object.entries(byShard)) {
    if (lines.length > 0) {
      fs.writeFileSync(path.join(upstreamDir, `${shard}.txt`), lines.join('\n') + '\n', 'utf8');
    }
  }

  execFileSync(process.execPath, [path.join(__dirname, 'compile-rules.mjs')], {
    stdio: 'inherit',
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
