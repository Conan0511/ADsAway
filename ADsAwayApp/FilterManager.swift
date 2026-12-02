import Foundation
import SafariServices
import SwiftUI

@MainActor
final class FilterManager: ObservableObject {
    @Published var subscriptions: [FilterSubscription]
    @Published var blockerStates: [BlockerShard: Bool] = [:]
    @Published var ruleCounts: [BlockerShard: Int] = [:]
    @Published var customRulesText: String
    @Published var allowlist: [String]
    @Published var isUpdating: Bool = false
    @Published var statusMessage: String = "Ready — bundled rules active for Normal & Private Safari."
    @Published var lastUpdated: Date?
    @Published var appGroupAvailable: Bool

    init() {
        self.subscriptions = SharedRuleStore.loadSubscriptions()
        self.customRulesText = SharedRuleStore.loadCustomRulesText()
        self.allowlist = SharedRuleStore.loadAllowlist()
        self.lastUpdated = SharedRuleStore.loadLastUpdated()
        self.appGroupAvailable = (ADsAwayConstants.sharedContainerURL != nil)

        let storedCounts = SharedRuleStore.loadRuleCounts()
        for shard in BlockerShard.allCases {
            self.ruleCounts[shard] = storedCounts[shard.rawValue] ?? 0
        }
    }

    var enabledShardCount: Int {
        BlockerShard.allCases.filter { blockerStates[$0] == true }.count
    }

    var totalCompiledRules: Int {
        ruleCounts.values.reduce(0, +)
    }

    func refreshBlockerStates() async {
        for shard in BlockerShard.allCases {
            let enabled = await fetchBlockerState(identifier: shard.extensionBundleIdentifier)
            blockerStates[shard] = enabled
        }
    }

    func toggleSubscription(_ subscription: FilterSubscription) {
        guard let idx = subscriptions.firstIndex(where: { $0.id == subscription.id }) else { return }
        subscriptions[idx].isEnabled.toggle()
        SharedRuleStore.saveSubscriptions(subscriptions)
    }

    func addCustomSubscription(name: String, url: String, shard: BlockerShard) {
        let trimmedURL = url.trimmingCharacters(in: .whitespacesAndNewlines)
        guard URL(string: trimmedURL) != nil else { return }
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let sub = FilterSubscription(
            id: "custom-\(UUID().uuidString.prefix(8))",
            name: cleanName.isEmpty ? "Custom List" : cleanName,
            category: "Custom",
            shard: shard,
            url: trimmedURL,
            description: "User-added filter subscription.",
            isEnabled: true
        )
        subscriptions.append(sub)
        SharedRuleStore.saveSubscriptions(subscriptions)
    }

    func removeCustomSubscription(at offsets: IndexSet) {
        subscriptions.remove(atOffsets: offsets)
        SharedRuleStore.saveSubscriptions(subscriptions)
    }

    func addAllowlistDomain(_ rawDomain: String) {
        let domain = FilterRuleConverter.normalizeDomain(rawDomain)
        guard FilterRuleConverter.isValidDomain(domain) else { return }
        if !allowlist.contains(domain) {
            allowlist.append(domain)
            allowlist.sort()
            SharedRuleStore.saveAllowlist(allowlist)
        }
    }

    func removeAllowlistDomains(at offsets: IndexSet) {
        allowlist.remove(atOffsets: offsets)
        SharedRuleStore.saveAllowlist(allowlist)
    }

    func saveAndApplyCustomRules() async {
        SharedRuleStore.saveCustomRulesText(customRulesText)
        SharedRuleStore.saveAllowlist(allowlist)

        isUpdating = true
        statusMessage = "Compiling Custom & Allowlist shard…"
        defer { isUpdating = false }

        let lines = customRulesText.components(separatedBy: .newlines)
        let compiled = FilterRuleConverter.compile(lines: lines, allowlistedDomains: allowlist)

        do {
            let data = try FilterRuleConverter.encodeSafariJSON(compiled.safariRules)
            try SharedRuleStore.saveCompiledRules(data, for: .custom, ruleCount: compiled.safariRules.count)
            ruleCounts[.custom] = compiled.safariRules.count
            try await reloadBlocker(identifier: BlockerShard.custom.extensionBundleIdentifier)
            statusMessage = "Applied \(compiled.safariRules.count) custom & allowlist rules to Safari."
        } catch {
            statusMessage = "Saved locally. Reload error: \(error.localizedDescription)"
        }

        await refreshBlockerStates()
    }

    /// Downloads latest upstream lists (AdGuard, EasyList, uBlock Origin, HaGeZi),
    /// compiles each shard into Safari Content Blocker JSON, and reloads all 3 extensions.
    func updateAllFilterLists() async {
        guard !isUpdating else { return }
        isUpdating = true
        statusMessage = "Downloading state-of-the-art filter lists…"
        defer { isUpdating = false }

        var shardLines: [BlockerShard: [String]] = [
            .core: [],
            .privacy: [],
            .custom: customRulesText.components(separatedBy: .newlines)
        ]

        let enabledSubs = subscriptions.filter { $0.isEnabled }
        var fetchedCount = 0
        var failedCount = 0

        for sub in enabledSubs {
            guard let url = URL(string: sub.url) else { continue }
            statusMessage = "Fetching \(sub.name)…"
            do {
                var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
                request.setValue("ADsAway-iOS/1.0", forHTTPHeaderField: "User-Agent")
                let (data, response) = try await URLSession.shared.data(for: request)
                if let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode),
                   let text = String(data: data, encoding: .utf8) {
                    shardLines[sub.shard, default: []].append(contentsOf: text.components(separatedBy: .newlines))
                    fetchedCount += 1
                } else {
                    failedCount += 1
                }
            } catch {
                failedCount += 1
            }
        }

        statusMessage = "Compiling WebKit rules for Normal & Private Safari…"

        for shard in BlockerShard.allCases {
            let lines = shardLines[shard] ?? []
            if lines.isEmpty && shard != .custom {
                // Keep existing bundled rules untouched if network failed for this shard.
                continue
            }

            let allowDomains = (shard == .custom) ? allowlist : []
            let compiled = FilterRuleConverter.compile(
                lines: lines,
                allowlistedDomains: allowDomains,
                maxRules: BlockerShard.maxRulesPerShard
            )

            do {
                let jsonData = try FilterRuleConverter.encodeSafariJSON(compiled.safariRules)
                try SharedRuleStore.saveCompiledRules(jsonData, for: shard, ruleCount: compiled.safariRules.count)
                ruleCounts[shard] = compiled.safariRules.count
            } catch {
                statusMessage = "Failed saving \(shard.shortName): \(error.localizedDescription)"
            }
        }

        statusMessage = "Reloading Safari Content Blockers…"
        for shard in BlockerShard.allCases {
            _ = try? await reloadBlocker(identifier: shard.extensionBundleIdentifier)
        }

        let now = Date()
        SharedRuleStore.saveLastUpdated(now)
        lastUpdated = now
        await refreshBlockerStates()

        if failedCount == 0 {
            statusMessage = "Updated \(fetchedCount) lists — \(totalCompiledRules.formatted()) active Safari rules."
        } else {
            statusMessage = "Updated \(fetchedCount) lists (\(failedCount) offline) — \(totalCompiledRules.formatted()) rules active."
        }
    }

    func reloadAllBlockers() async {
        isUpdating = true
        statusMessage = "Reloading all Safari extensions…"
        defer { isUpdating = false }

        for shard in BlockerShard.allCases {
            _ = try? await reloadBlocker(identifier: shard.extensionBundleIdentifier)
        }
        await refreshBlockerStates()
        statusMessage = "All Safari Content Blockers reloaded."
    }

    private func fetchBlockerState(identifier: String) async -> Bool {
        await withCheckedContinuation { continuation in
            SFContentBlockerManager.getStateOfContentBlocker(withIdentifier: identifier) { state, _ in
                continuation.resume(returning: state?.isEnabled ?? false)
            }
        }
    }

    private func reloadBlocker(identifier: String) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            SFContentBlockerManager.reloadContentBlocker(withIdentifier: identifier) { error in
                if let error = error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume(returning: ())
                }
            }
        }
    }
}
