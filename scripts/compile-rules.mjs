#!/usr/bin/env node
/**
 * ADsAway State-of-the-Art Filter Compiler
 * Converts Adblock Plus / AdGuard / uBlock Origin filter lists into:
 *  1. WebKit-compliant Safari Content Blocker JSON shards (up to 150,000 rules each)
 *  2. Advanced Rules JSON (scriptlets + procedural cosmetic filters) for ADsAway Advanced MV3 Extension
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const MAX_RULES_PER_SHARD = 150_000;

const VALID_SAFARI_RESOURCE_TYPES = new Set([
  'document',
  'image',
  'style-sheet',
  'script',
  'font',
  'raw',
  'svg-document',
  'media',
  'popup',
]);

const RESOURCE_TYPE_MAP = {
  script: 'script',
  image: 'image',
  stylesheet: 'style-sheet',
  'style-sheet': 'style-sheet',
  xmlhttprequest: 'raw',
  xhr: 'raw',
  fetch: 'raw',
  websocket: 'raw',
  other: 'raw',
  ping: 'raw',
  subdocument: 'document',
  document: 'document',
  font: 'font',
  media: 'media',
  popup: 'popup',
};

const UNSUPPORTED_MODIFIERS = new Set([
  'redirect',
  'redirect-rule',
  'removeparam',
  'csp',
  'replace',
  'rewrite',
  'header',
  'permissions',
  'cookie',
  'webrtc',
  'generichide',
  'elemhide',
  'genericblock',
  'badfilter',
  'important',
  'mp4',
  'empty',
  'noop',
  '1p',
  '3p',
  'strict1p',
  'strict3p',
  'all',
  'inline-script',
  'inline-font',
]);

const PROCEDURAL_MARKERS = [
  ':has-text(',
  ':-abp-',
  ':xpath(',
  ':upward(',
  ':matches-css(',
  ':matches-attr(',
  ':matches-path(',
  ':style(',
  ':remove(',
  ':watch-attr(',
  ':min-text-length(',
  ':others(',
];

function isAscii(str) {
  return /^[\x20-\x7E]+$/.test(str);
}

function isValidDomain(domain) {
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain);
}

function escapeRegexLiteral(str) {
  return str.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Convert an Adblock URL pattern into a fast, WebKit-safe ASCII regex.
 */
function patternToSafariRegex(pattern) {
  let p = pattern.trim();
  if (!p || !isAscii(p)) return null;

  // Reject raw regex rules containing lookbehinds/lookaheads unsupported by WebKit
  if (p.startsWith('/') && p.endsWith('/') && p.length > 2) {
    const inner = p.slice(1, -1);
    if (/\(\?[<!=]/.test(inner) || /\\[1-9]/.test(inner)) return null;
    try {
      new RegExp(inner);
      return inner;
    } catch {
      return null;
    }
  }

  let prefix = '';
  let suffix = '';

  if (p.startsWith('||')) {
    prefix = '^https?://([a-z0-9-]+\\.)*';
    p = p.slice(2);
  } else if (p.startsWith('|')) {
    prefix = '^';
    p = p.slice(1);
  }

  if (p.endsWith('|')) {
    suffix = '$';
    p = p.slice(0, -1);
  }

  let out = prefix;
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '*') {
      out += '.*';
    } else if (ch === '^') {
      // Separator in Adblock syntax: end of string or non-domain character
      out += (i === p.length - 1) ? '([/:?&]|$)' : '[/:?&]';
    } else {
      out += escapeRegexLiteral(ch);
    }
  }
  out += suffix;

  // Guard against overly broad or invalid regexes
  if (!out || out === '.*' || out === '^' || out.length > 512) return null;

  try {
    new RegExp(out);
  } catch {
    return null;
  }

  return out;
}

/**
 * Parse a single Adblock / AdGuard / uBO line into either:
 *  - { kind: 'safari', rule, isException }
 *  - { kind: 'scriptlet', domains, name, args }
 *  - { kind: 'procedural', domains, selector }
 *  - null (comment / unsupported)
 */
export function parseFilterLine(rawLine) {
  const line = rawLine.trim();
  if (!line || line.startsWith('!') || line.startsWith('[Adblock')) {
    return null;
  }

  // Strip inline comments in hosts-file lines
  if (/^(0\.0\.0\.0|127\.0\.0\.1)\s+/.test(line)) {
    const parts = line.split(/\s+/);
    const domain = (parts[1] || '').toLowerCase().replace(/#.*$/, '');
    if (!domain || domain === 'localhost' || !isValidDomain(domain)) return null;
    return {
      kind: 'safari',
      isException: false,
      rule: {
        trigger: {
          'url-filter': `^https?://([a-z0-9-]+\\.)*${escapeRegexLiteral(domain)}([/:?&]|$)`,
        },
        action: { type: 'block' },
      },
    };
  }

  // Scriptlets: AdGuard syntax `domain#%#//scriptlet('name', 'arg1')` or uBO `domain##+js(name, arg1)`
  const agScriptletIdx = line.indexOf('#%#//scriptlet(');
  if (agScriptletIdx !== -1 && line.endsWith(')')) {
    const domainPart = line.slice(0, agScriptletIdx).trim();
    const argsRaw = line.slice(agScriptletIdx + '#%#//scriptlet('.length, -1);
    const parsedArgs = argsRaw
      .split(',')
      .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
    if (parsedArgs.length === 0) return null;
    const domains = domainPart && domainPart !== '*'
      ? domainPart.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean)
      : ['*'];
    return {
      kind: 'scriptlet',
      domains,
      name: parsedArgs[0],
      args: parsedArgs.slice(1),
    };
  }

  const uboScriptletIdx = line.indexOf('##+js(');
  if (uboScriptletIdx !== -1 && line.endsWith(')')) {
    const domainPart = line.slice(0, uboScriptletIdx).trim();
    const argsRaw = line.slice(uboScriptletIdx + '##+js('.length, -1);
    const parsedArgs = argsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (parsedArgs.length === 0) return null;
    const domains = domainPart && domainPart !== '*'
      ? domainPart.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean)
      : ['*'];
    return {
      kind: 'scriptlet',
      domains,
      name: parsedArgs[0],
      args: parsedArgs.slice(1),
    };
  }

  // Skip unsupported AdGuard/uBO extended rule types (#@#, #$#, #?#, #@%#, etc.)
  if (/#[@$%?~]#/.test(line) || line.includes('#%#')) {
    return null;
  }

  // Cosmetic hiding rules: [domains]##selector
  const cosmeticIdx = line.indexOf('##');
  if (cosmeticIdx !== -1) {
    const domainPart = line.slice(0, cosmeticIdx).trim();
    const selector = line.slice(cosmeticIdx + 2).trim();
    if (!selector || !isAscii(selector)) return null;

    // Route procedural cosmetic filters (e.g. :has-text(...)) to Web Extension
    if (PROCEDURAL_MARKERS.some((m) => selector.includes(m))) {
      const domains = domainPart && domainPart !== '*'
        ? domainPart.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean)
        : ['*'];
      return {
        kind: 'procedural',
        domains,
        selector,
      };
    }

    // Standard Safari css-display-none rule
    const trigger = { 'url-filter': '.*' };
    if (domainPart && domainPart !== '*') {
      const include = [];
      const exclude = [];
      for (const rawDomain of domainPart.split(',')) {
        const d = rawDomain.trim().toLowerCase();
        if (!d) continue;
        if (d.startsWith('~')) {
          const clean = d.slice(1);
          if (isValidDomain(clean)) exclude.push(`*${clean}`);
        } else if (isValidDomain(d)) {
          include.push(`*${d}`);
        }
      }
      // Safari forbids mixing if-domain and unless-domain in the same trigger
      if (include.length > 0 && exclude.length > 0) return null;
      if (include.length > 0) trigger['if-domain'] = include;
      else if (exclude.length > 0) trigger['unless-domain'] = exclude;
      else return null;
    }

    return {
      kind: 'safari',
      isException: false,
      rule: {
        trigger,
        action: {
          type: 'css-display-none',
          selector,
        },
      },
    };
  }

  // Network blocking or exception rule
  let isException = false;
  let working = line;
  if (working.startsWith('@@')) {
    isException = true;
    working = working.slice(2);
  }

  // Split modifiers after `$` (ignore `$` inside regex literals `/.../`)
  let pattern = working;
  let modifiersStr = '';
  const dollarIdx = working.lastIndexOf('$');
  if (dollarIdx !== -1 && !(working.startsWith('/') && working.endsWith('/'))) {
    pattern = working.slice(0, dollarIdx);
    modifiersStr = working.slice(dollarIdx + 1);
  }

  const trigger = {};
  let hasUnsupportedModifier = false;
  const resourceTypes = new Set();
  const excludedResourceTypes = new Set();
  const ifDomains = [];
  const unlessDomains = [];
  let loadType = null;

  if (modifiersStr) {
    const opts = modifiersStr.split(',').map((o) => o.trim()).filter(Boolean);
    for (const opt of opts) {
      const lower = opt.toLowerCase();
      if (lower === 'third-party' || lower === '3p') {
        loadType = 'third-party';
      } else if (lower === '~third-party' || lower === 'first-party' || lower === '1p') {
        loadType = 'first-party';
      } else if (lower === 'match-case') {
        trigger['url-filter-is-case-sensitive'] = true;
      } else if (lower.startsWith('domain=')) {
        const domainList = opt.slice('domain='.length).split('|');
        for (const rawD of domainList) {
          const d = rawD.trim().toLowerCase();
          if (!d) continue;
          if (d.startsWith('~')) {
            const clean = d.slice(1);
            if (isValidDomain(clean)) unlessDomains.push(`*${clean}`);
          } else if (isValidDomain(d)) {
            ifDomains.push(`*${d}`);
          }
        }
      } else if (lower.startsWith('~')) {
        const key = lower.slice(1);
        if (RESOURCE_TYPE_MAP[key]) {
          excludedResourceTypes.add(RESOURCE_TYPE_MAP[key]);
        }
      } else if (RESOURCE_TYPE_MAP[lower]) {
        resourceTypes.add(RESOURCE_TYPE_MAP[lower]);
      } else {
        const baseKey = lower.split('=')[0];
        if (UNSUPPORTED_MODIFIERS.has(baseKey)) {
          hasUnsupportedModifier = true;
          break;
        }
      }
    }
  }

  if (hasUnsupportedModifier) return null;
  if (ifDomains.length > 0 && unlessDomains.length > 0) return null;

  // Special case: `@@||example.com^$document` allowlist rule
  if (isException && resourceTypes.has('document') && pattern.startsWith('||')) {
    const cleanDomain = pattern.slice(2).replace(/[\^/|].*$/, '').toLowerCase();
    if (isValidDomain(cleanDomain)) {
      return {
        kind: 'safari',
        isException: true,
        rule: {
          trigger: {
            'url-filter': '.*',
            'if-domain': [`*${cleanDomain}`],
          },
          action: { type: 'ignore-previous-rules' },
        },
      };
    }
  }

  const urlFilter = patternToSafariRegex(pattern);
  if (!urlFilter) return null;
  trigger['url-filter'] = urlFilter;

  if (loadType) {
    trigger['load-type'] = [loadType];
  }

  if (resourceTypes.size > 0) {
    const list = [...resourceTypes].filter((t) => VALID_SAFARI_RESOURCE_TYPES.has(t));
    if (list.length > 0) trigger['resource-type'] = list;
  } else if (excludedResourceTypes.size > 0) {
    const list = [...VALID_SAFARI_RESOURCE_TYPES].filter((t) => !excludedResourceTypes.has(t));
    if (list.length > 0) trigger['resource-type'] = list;
  }

  if (ifDomains.length > 0) trigger['if-domain'] = ifDomains;
  else if (unlessDomains.length > 0) trigger['unless-domain'] = unlessDomains;

  return {
    kind: 'safari',
    isException,
    rule: {
      trigger,
      action: { type: isException ? 'ignore-previous-rules' : 'block' },
    },
  };
}

/**
 * Compile an array of filter text lines into Safari Content Blocker JSON + Advanced Rules.
 */
export function compileLines(lines, maxRules = MAX_RULES_PER_SHARD) {
  const blockingRules = [];
  const exceptionRules = [];
  const scriptlets = [];
  const procedural = [];
  const seen = new Set();

  let skipped = 0;

  for (const line of lines) {
    const parsed = parseFilterLine(line);
    if (!parsed) {
      if (line.trim() && !line.trim().startsWith('!') && !line.trim().startsWith('[')) {
        skipped++;
      }
      continue;
    }

    if (parsed.kind === 'scriptlet') {
      const key = `s:${parsed.domains.join(',')}:${parsed.name}:${parsed.args.join(',')}`;
      if (!seen.has(key)) {
        seen.add(key);
        scriptlets.push({
          domains: parsed.domains,
          name: parsed.name,
          args: parsed.args,
        });
      }
      continue;
    }

    if (parsed.kind === 'procedural') {
      const key = `p:${parsed.domains.join(',')}:${parsed.selector}`;
      if (!seen.has(key)) {
        seen.add(key);
        procedural.push({
          domains: parsed.domains,
          selector: parsed.selector,
        });
      }
      continue;
    }

    const serialized = JSON.stringify(parsed.rule);
    if (seen.has(serialized)) continue;
    seen.add(serialized);

    if (parsed.isException) {
      exceptionRules.push(parsed.rule);
    } else {
      blockingRules.push(parsed.rule);
    }
  }

  // Exceptions MUST come after blocking rules in Safari Content Blockers
  const maxBlocking = Math.max(0, maxRules - exceptionRules.length);
  const safariRules = [
    ...blockingRules.slice(0, maxBlocking),
    ...exceptionRules.slice(0, maxRules),
  ];

  // Safari requires at least one valid rule in every Content Blocker JSON file
  if (safariRules.length === 0) {
    safariRules.push({
      trigger: { 'url-filter': '^https?://adsaway-placeholder\\.invalid/' },
      action: { type: 'block' },
    });
  }

  return {
    safariRules,
    scriptlets,
    procedural,
    stats: {
      totalInputLines: lines.length,
      safariRulesCount: safariRules.length,
      scriptletsCount: scriptlets.length,
      proceduralCount: procedural.length,
      skippedLines: skipped,
    },
  };
}

function readLinesIfExists(filePath) {
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
}

function main() {
  const upstreamDir = path.join(ROOT, 'filters', 'upstream');

  const shardInputs = [
    {
      name: 'BlockerCore',
      output: path.join(ROOT, 'Extensions', 'BlockerCore', 'blockerList.json'),
      files: [
        path.join(ROOT, 'filters', 'core-ads.txt'),
        path.join(upstreamDir, 'core.txt'),
      ],
    },
    {
      name: 'BlockerPrivacy',
      output: path.join(ROOT, 'Extensions', 'BlockerPrivacy', 'blockerList.json'),
      files: [
        path.join(ROOT, 'filters', 'privacy-security.txt'),
        path.join(upstreamDir, 'privacy.txt'),
      ],
    },
    {
      name: 'BlockerCustom',
      output: path.join(ROOT, 'Extensions', 'BlockerCustom', 'blockerList.json'),
      files: [path.join(ROOT, 'filters', 'custom-defaults.txt')],
    },
  ];

  const allScriptlets = [];
  const allProcedural = [];

  for (const shard of shardInputs) {
    const lines = shard.files.flatMap(readLinesIfExists);
    const compiled = compileLines(lines, MAX_RULES_PER_SHARD);

    fs.mkdirSync(path.dirname(shard.output), { recursive: true });
    fs.writeFileSync(shard.output, JSON.stringify(compiled.safariRules, null, 2) + '\n', 'utf8');

    allScriptlets.push(...compiled.scriptlets);
    allProcedural.push(...compiled.procedural);

    console.log(
      `[ADsAway] ${shard.name}: ${compiled.stats.safariRulesCount} Safari rules` +
        ` (${compiled.stats.scriptletsCount} scriptlets, ${compiled.stats.proceduralCount} procedural)`
    );
  }

  // Write advanced rules for ADsAway Advanced MV3 Safari Web Extension
  const advancedOutput = path.join(
    ROOT,
    'Extensions',
    'WebExtension',
    'Resources',
    'advanced-rules.json'
  );
  fs.mkdirSync(path.dirname(advancedOutput), { recursive: true });

  const advancedPayload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    trackingParams: [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'utm_id',
      'utm_reader',
      'utm_name',
      'fbclid',
      'gclid',
      'gbraid',
      'wbraid',
      'dclid',
      'msclkid',
      'yclid',
      'mc_cid',
      'mc_eid',
      'igshid',
      'igsh',
      '_hsenc',
      '_hsmi',
      'hsCtaTracking',
      'vero_id',
      'oly_anon_id',
      'oly_enc_id',
      'mkt_tok',
      'si',
      'spm',
      'ref_src',
      'ref_url',
    ],
    scriptlets: allScriptlets,
    procedural: allProcedural,
  };

  fs.writeFileSync(advancedOutput, JSON.stringify(advancedPayload, null, 2) + '\n', 'utf8');
  console.log(
    `[ADsAway] Advanced MV3 Rules: ${allScriptlets.length} scriptlets, ` +
      `${allProcedural.length} procedural filters, ${advancedPayload.trackingParams.length} stripped tracking params`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
