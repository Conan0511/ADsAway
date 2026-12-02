#!/usr/bin/env node
/**
 * ADsAway Project Validation & Test Suite
 * Validates:
 *  1. Filter rule compiler unit tests
 *  2. Strict Apple WebKit Safari Content Blocker JSON schema for all 3 shards
 *  3. Safari MV3 Web Extension manifest, icons, and JS syntax
 *  4. Plist / Entitlements / MobileConfig XML validity
 *  5. XcodeGen project.yml path integrity
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseFilterLine, compileLines, MAX_RULES_PER_SHARD } from './compile-rules.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const VALID_ACTIONS = new Set([
  'block',
  'block-cookies',
  'css-display-none',
  'ignore-previous-rules',
  'make-https',
]);

const VALID_RESOURCE_TYPES = new Set([
  'document',
  'image',
  'style-sheet',
  'script',
  'font',
  'raw',
  'svg-document',
  'media',
  'popup',
  'ping',
  'fetch',
]);

const VALID_LOAD_TYPES = new Set(['first-party', 'third-party']);

function isAscii(s) {
  return typeof s === 'string' && /^[\x20-\x7E]+$/.test(s);
}

function testCompilerUnits() {
  // 1. Domain network blocking rule
  const r1 = parseFilterLine('||doubleclick.net^$third-party,script');
  assert.equal(r1.kind, 'safari');
  assert.equal(r1.isException, false);
  assert.equal(r1.rule.action.type, 'block');
  assert.deepEqual(r1.rule.trigger['load-type'], ['third-party']);
  assert.deepEqual(r1.rule.trigger['resource-type'], ['script']);
  assert.match(r1.rule.trigger['url-filter'], /doubleclick\\\.net/);

  // 2. Hosts-file rule
  const r2 = parseFilterLine('0.0.0.0 tracker.example.com');
  assert.equal(r2.kind, 'safari');
  assert.equal(r2.rule.action.type, 'block');

  // 3. Cosmetic hiding rule with domain scoping
  const r3 = parseFilterLine('youtube.com##.ytp-ad-module');
  assert.equal(r3.kind, 'safari');
  assert.equal(r3.rule.action.type, 'css-display-none');
  assert.equal(r3.rule.action.selector, '.ytp-ad-module');
  assert.deepEqual(r3.rule.trigger['if-domain'], ['*youtube.com']);

  // 4. Rejects mixed if-domain and unless-domain (forbidden by Safari WebKit)
  const r4 = parseFilterLine('a.com,~b.com##.ad');
  assert.equal(r4, null);

  // 5. Exception rule ordering (ignore-previous-rules MUST appear after block rules)
  const compiled = compileLines([
    '@@||good.example.com^$document',
    '||ads.example.com^',
    'youtube.com#%#//scriptlet(\'youtube-ad-skip\')',
    '*##:has-text(/Sponsored/)',
  ]);
  assert.equal(compiled.safariRules.length, 2);
  assert.equal(compiled.safariRules[0].action.type, 'block');
  assert.equal(compiled.safariRules[1].action.type, 'ignore-previous-rules');
  assert.deepEqual(compiled.safariRules[1].trigger['if-domain'], ['*good.example.com']);
  assert.equal(compiled.scriptlets.length, 1);
  assert.equal(compiled.scriptlets[0].name, 'youtube-ad-skip');
  assert.equal(compiled.procedural.length, 1);

  // 6. Empty input yields valid placeholder rule so Safari never rejects empty []
  const emptyCompiled = compileLines(['! comment only']);
  assert.equal(emptyCompiled.safariRules.length, 1);

  console.log('✓ Compiler unit tests passed');
}

function validateContentBlockerJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  assert.ok(fs.existsSync(fullPath), `Missing Content Blocker JSON: ${relPath}`);
  const rules = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  assert.ok(Array.isArray(rules), `${relPath} must be a JSON array`);
  assert.ok(rules.length >= 1, `${relPath} must contain at least 1 rule`);
  assert.ok(rules.length <= MAX_RULES_PER_SHARD, `${relPath} exceeds ${MAX_RULES_PER_SHARD} rules`);

  let seenException = false;
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    assert.ok(rule && typeof rule === 'object', `${relPath}[${i}] must be object`);
    assert.ok(rule.trigger && typeof rule.trigger === 'object', `${relPath}[${i}] missing trigger`);
    assert.ok(rule.action && typeof rule.action === 'object', `${relPath}[${i}] missing action`);

    // Action checks
    assert.ok(VALID_ACTIONS.has(rule.action.type), `${relPath}[${i}] invalid action.type: ${rule.action.type}`);
    if (rule.action.type === 'css-display-none') {
      assert.ok(
        typeof rule.action.selector === 'string' && rule.action.selector.length > 0 && isAscii(rule.action.selector),
        `${relPath}[${i}] invalid css-display-none selector`
      );
    }
    if (rule.action.type === 'ignore-previous-rules') {
      seenException = true;
    } else if (seenException) {
      assert.fail(`${relPath}[${i}] blocking rule appears after ignore-previous-rules`);
    }

    // Trigger checks
    assert.ok(isAscii(rule.trigger['url-filter']), `${relPath}[${i}] url-filter must be non-empty ASCII`);
    assert.doesNotThrow(() => new RegExp(rule.trigger['url-filter']), `${relPath}[${i}] invalid regex`);

    assert.ok(
      !(rule.trigger['if-domain'] && rule.trigger['unless-domain']),
      `${relPath}[${i}] cannot specify both if-domain and unless-domain`
    );

    for (const domainKey of ['if-domain', 'unless-domain']) {
      if (rule.trigger[domainKey]) {
        assert.ok(Array.isArray(rule.trigger[domainKey]) && rule.trigger[domainKey].length > 0);
        for (const d of rule.trigger[domainKey]) {
          assert.ok(isAscii(d) && d === d.toLowerCase(), `${relPath}[${i}] ${domainKey} must be lowercase ASCII: ${d}`);
        }
      }
    }

    if (rule.trigger['resource-type']) {
      for (const rt of rule.trigger['resource-type']) {
        assert.ok(VALID_RESOURCE_TYPES.has(rt), `${relPath}[${i}] invalid resource-type: ${rt}`);
      }
    }

    if (rule.trigger['load-type']) {
      for (const lt of rule.trigger['load-type']) {
        assert.ok(VALID_LOAD_TYPES.has(lt), `${relPath}[${i}] invalid load-type: ${lt}`);
      }
    }
  }

  console.log(`✓ WebKit schema valid: ${relPath} (${rules.length} rules)`);
}

function validateWebExtension() {
  const resDir = path.join(ROOT, 'Extensions', 'WebExtension', 'Resources');
  const manifestPath = path.join(resDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3, 'Must be Manifest V3');
  assert.ok(manifest.background && Array.isArray(manifest.background.scripts), 'Safari iOS compatible background.scripts required');
  assert.equal(manifest.background.persistent, false, 'Background must be non-persistent for iOS Safari');

  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  for (const iconPath of Object.values(manifest.icons || {})) {
    const full = path.join(resDir, iconPath);
    assert.ok(fs.existsSync(full), `Missing icon: ${iconPath}`);
    const header = fs.readFileSync(full).subarray(0, 8);
    assert.ok(header.equals(PNG_SIG), `Invalid PNG signature: ${iconPath}`);
  }

  for (const script of manifest.background.scripts) {
    assert.ok(fs.existsSync(path.join(resDir, script)), `Missing background script: ${script}`);
  }
  for (const cs of manifest.content_scripts || []) {
    for (const js of cs.js || []) {
      assert.ok(fs.existsSync(path.join(resDir, js)), `Missing content script: ${js}`);
    }
  }
  for (const war of manifest.web_accessible_resources || []) {
    for (const r of war.resources || []) {
      assert.ok(fs.existsSync(path.join(resDir, r)), `Missing web_accessible_resource: ${r}`);
    }
  }
  assert.ok(fs.existsSync(path.join(resDir, manifest.action.default_popup)), 'Missing popup.html');

  // Verify iOS AppIcon 1024x1024 PNG
  const appIconPath = path.join(ROOT, 'ADsAwayApp', 'Assets.xcassets', 'AppIcon.appiconset', 'AppIcon-1024.png');
  assert.ok(fs.existsSync(appIconPath), 'Missing iOS AppIcon-1024.png');
  assert.ok(fs.readFileSync(appIconPath).subarray(0, 8).equals(PNG_SIG), 'Invalid AppIcon PNG');

  // Verify JS syntax across all extension & tooling scripts
  const jsFiles = [
    'Extensions/WebExtension/Resources/background.js',
    'Extensions/WebExtension/Resources/content.js',
    'Extensions/WebExtension/Resources/scriptlets-main.js',
    'Extensions/WebExtension/Resources/popup.js',
    'scripts/compile-rules.mjs',
    'scripts/fetch-upstream.mjs',
    'scripts/generate-icons.mjs',
    'scripts/validate-project.mjs',
  ];
  for (const rel of jsFiles) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, rel)]);
  }

  console.log('✓ Safari MV3 Web Extension manifest, PNG icons, and JS syntax valid');
}

function validatePlistAndProjectFiles() {
  const xmlFiles = [
    'ADsAwayApp/Info.plist',
    'ADsAwayApp/ADsAwayApp.entitlements',
    'Extensions/BlockerCore/Info.plist',
    'Extensions/BlockerCore/BlockerCore.entitlements',
    'Extensions/BlockerPrivacy/Info.plist',
    'Extensions/BlockerPrivacy/BlockerPrivacy.entitlements',
    'Extensions/BlockerCustom/Info.plist',
    'Extensions/BlockerCustom/BlockerCustom.entitlements',
    'Extensions/WebExtension/Info.plist',
    'Extensions/WebExtension/WebExtension.entitlements',
    'profiles/ADsAway-Encrypted-DNS.mobileconfig',
  ];

  // Validate XML well-formedness via python3 xml.etree.ElementTree
  const pyCheck = `
import sys, xml.etree.ElementTree as ET
for p in sys.argv[1:]:
    ET.parse(p)
`;
  execFileSync('python3', ['-c', pyCheck, ...xmlFiles.map((f) => path.join(ROOT, f))]);

  // Verify every path referenced in project.yml exists
  const projectYml = fs.readFileSync(path.join(ROOT, 'project.yml'), 'utf8');
  const pathMatches = [...projectYml.matchAll(/\b(?:path|INFOPLIST_FILE|CODE_SIGN_ENTITLEMENTS):\s*([^\s#]+)/g)];
  for (const m of pathMatches) {
    const refPath = m[1].replace(/^['"]|['"]$/g, '');
    assert.ok(fs.existsSync(path.join(ROOT, refPath)), `project.yml references missing path: ${refPath}`);
  }

  // Verify iOS 15 compatibility in Swift sources (no iOS 16+ NavigationStack)
  const swiftFiles = [
    'Shared/ADsAwayConstants.swift',
    'Shared/FilterRuleConverter.swift',
    'Shared/SharedRuleStore.swift',
    'ADsAwayApp/ADsAwayApp.swift',
    'ADsAwayApp/FilterManager.swift',
    'ADsAwayApp/ContentView.swift',
    'ADsAwayApp/Views/DashboardView.swift',
    'ADsAwayApp/Views/FilterListsView.swift',
    'ADsAwayApp/Views/CustomRulesView.swift',
    'ADsAwayApp/Views/PrivateSafariGuideView.swift',
    'Extensions/BlockerCore/ContentBlockerRequestHandler.swift',
    'Extensions/BlockerPrivacy/ContentBlockerRequestHandler.swift',
    'Extensions/BlockerCustom/ContentBlockerRequestHandler.swift',
    'Extensions/WebExtension/SafariWebExtensionHandler.swift',
  ];
  for (const rel of swiftFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!content.includes('NavigationStack'), `${rel} uses iOS 16+ NavigationStack`);
    const opens = (content.match(/\{/g) || []).length;
    const closes = (content.match(/\}/g) || []).length;
    assert.equal(opens, closes, `${rel} has unbalanced braces ({=${opens}, }=${closes})`);
  }

  console.log(`✓ XML plists (${xmlFiles.length}), project.yml paths, and Swift sources (${swiftFiles.length}) valid`);
}

function main() {
  testCompilerUnits();
  validateContentBlockerJson('Extensions/BlockerCore/blockerList.json');
  validateContentBlockerJson('Extensions/BlockerPrivacy/blockerList.json');
  validateContentBlockerJson('Extensions/BlockerCustom/blockerList.json');
  validateWebExtension();
  validatePlistAndProjectFiles();
  console.log('\nALL ADSAWAY VALIDATION CHECKS PASSED!');
}

main();
