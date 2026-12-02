# ADsAway — State-of-the-Art iOS Safari Ad Blocker

**ADsAway** is a hybrid, privacy-first ad & tracker blocker engineered specifically for **iPhone 11 and all iOS 15–18+ devices**, with first-class, zero-leak support for **Safari Private Browsing**.

Inspired by the latest open-source Safari ad-blocking architectures on GitHub — including [**0xCUB3/wBlock**](https://github.com/0xCUB3/wBlock), [**AdGuard / SafariConverterLib**](https://github.com/AdguardTeam/SafariConverterLib), [**uBlock Origin Lite (uBOL)**](https://github.com/uBlockOrigin/uBOL-home), and [**HaGeZi DNS Blocklists**](https://github.com/hagezi/dns-blocklists) — ADsAway combines **multi-sharded native Safari Content Blockers** with a **Manifest V3 Scriptlets & Cosmetic Engine**.

---

## Architecture Highlights

| Layer | Target / Component | Capacity & Purpose | Private Safari Support |
| :--- | :--- | :--- | :--- |
| **Content Blocker Shard 1** | `ADsAwayBlockerCore` | **Ads & Annoyances** (AdGuard Base, AdGuard Mobile, EasyList, uBlock Origin Filters, Cookie Walls) — up to **150,000 rules** | Automatic (WebKit native, works even with iCloud+ Private Relay) |
| **Content Blocker Shard 2** | `ADsAwayBlockerPrivacy` | **Privacy, Trackers & Security** (AdGuard Tracking, EasyPrivacy, uBlock Privacy, HaGeZi TIF, Badware & Cryptominers) — up to **150,000 rules** | Automatic (WebKit native) |
| **Content Blocker Shard 3** | `ADsAwayBlockerCustom` | **Custom Rules & Allowlist** — up to **150,000 rules** | Automatic (WebKit native) |
| **MV3 Safari Web Extension** | `ADsAwayWebExtension` | **ADsAway Advanced**: Anti-adblock defusers, YouTube mobile/desktop ad pruner & skipper, popunder blocker, URL tracking parameter stripper (`utm_*`, `fbclid`, `gclid`, etc.), procedural `:has-text` cosmetic hiding, cookie-wall scroll unlocker, and a mobile touch **Element Zapper** | Full zero-leak Private Mode (toggle **Allow in Private Browsing** once) |
| **Native SwiftUI App** | `ADsAway` | Live upstream filter list downloader & pure-Swift WebKit compiler, custom rule editor, site allowlist, live `SFContentBlockerManager` status checks, and Private Safari guide | Zero telemetry |

> **Why 5 App IDs total (App + 3 Shards + 1 Web Extension)?**  
> You get **450,000 native WebKit rules** plus full MV3 scriptlets while staying comfortably within a **free Apple ID's 10-App-ID sideloading limit** (leaving plenty of room for SideStore / AltStore). Every extension also bundles pre-compiled `blockerList.json` rules inside its `.appex` bundle, so blocking works immediately even if App Group entitlements are altered during sideloading.

---

## Zero-Leak Private Safari Design

1. **Content Blockers run automatically in Private Browsing** with zero JavaScript execution and zero access to browsing history or page contents.
2. **Unaffected by iCloud+ Private Relay:** Unlike DNS-only blockers (which Private Relay bypasses in Safari Private Browsing), ADsAway filters directly inside Safari's WebKit engine.
3. **Zero-Leak MV3 Extension:** When `tab.incognito === true`:
   * Visited domains and page counters are **never** written to `storage.local` or native App Group storage.
   * Per-tab stats live strictly in volatile memory and are wiped immediately when the tab closes.
   * Pausing protection on a Private Safari tab is **ephemeral (tab-only)** and never saved to your allowlist.

---

## Installing on Your iPhone 11

### Option A: Automated GitHub Actions Build (No Mac Required!)
Every push to `main` automatically runs `.github/workflows/build-ios.yml` on `macos-latest`, fetches the latest upstream filter lists, compiles all shards, builds `ADsAway`, and uploads **`ADsAway-iOS-unsigned.ipa`** as a workflow artifact.

1. Open the **Actions** tab in this GitHub repository and select the latest **Build ADsAway iOS IPA** run.
2. Download the **`ADsAway-iOS-unsigned-ipa`** artifact and unzip it to get `ADsAway-iOS-unsigned.ipa`.
3. Sideload `ADsAway-iOS-unsigned.ipa` onto your iPhone 11 using **[SideStore](https://sidestore.io/)**, **[AltStore](https://altstore.io/)**, or **Sideloadly**.
4. Open **ADsAway** once on your iPhone 11.

### Option B: Build Locally with Xcode (macOS)
```bash
npm run icons
npm run fetch-lists   # Fetches latest AdGuard / EasyList / uAssets / HaGeZi & compiles shards
brew install xcodegen
xcodegen generate
open ADsAway.xcodeproj
```
Select your Apple Developer Team in Xcode for all 5 targets, connect your iPhone 11, and press **Run**.

---

## Enabling ADsAway in Normal & Private Safari (iPhone 11)

1. Open iPhone **Settings → Apps → Safari → Extensions** *(or **Settings → Safari → Extensions** on iOS 15–17)*.
2. Turn **ON** all three Content Blockers:
   * **ADsAway — Ads & Annoyances**
   * **ADsAway — Privacy & Security**
   * **ADsAway — Custom & Allowlist**
   *(These automatically protect both Normal and Private Safari.)*
3. Tap **ADsAway Advanced**:
   * Turn **ON** **Allow Extension**
   * Turn **ON** **Allow in Private Browsing**
   * Under *Permissions*, set **All Websites** → **Allow**
4. Open a **Private Safari** tab, tap the extensions button (`aA` or puzzle icon), and tap **ADsAway** — you'll see the purple **Private Safari** zero-leak indicator!

---

## Optional: System-Wide Ad Blocking for Native iOS Apps

Safari extensions only filter web traffic inside Safari. If you also want to block ads inside native iOS apps and games, install the included Encrypted DNS profile:
* Download [`profiles/ADsAway-Encrypted-DNS.mobileconfig`](profiles/ADsAway-Encrypted-DNS.mobileconfig) on your iPhone 11.
* Go to **Settings → General → VPN & Device Management** and install the profile.
* *(Note: If you use iCloud+ Private Relay, Safari continues to be protected by ADsAway's Safari Extensions while native apps use the Encrypted DNS profile.)*

---

## Local Development & Testing (Linux / macOS / Windows)

```bash
# Generate crisp PNG icons for iOS App & Web Extension
npm run icons

# Compile bundled filter lists into WebKit-validated Safari Content Blocker JSON + MV3 advanced rules
npm run compile

# Optional: Fetch fresh upstream lists from AdGuard, EasyList, uBlock Origin uAssets & HaGeZi
npm run fetch-lists

# Run full unit, schema, manifest, and JS syntax validation suite
npm test
```

## License
MIT — see [LICENSE](LICENSE).
