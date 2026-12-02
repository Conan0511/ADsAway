import Foundation

public struct SharedRuleStore {
    private static let subscriptionsKey = "adsaway.subscriptions.v1"
    private static let customRulesKey = "adsaway.customRules.v1"
    private static let allowlistKey = "adsaway.allowlist.v1"
    private static let lastUpdatedKey = "adsaway.lastUpdated.v1"
    private static let ruleCountsKey = "adsaway.ruleCounts.v1"

    public static var defaults: UserDefaults {
        ADsAwayConstants.sharedDefaults
    }

    public static func sharedRuleFileURL(for shard: BlockerShard) -> URL? {
        guard let dir = ADsAwayConstants.sharedContainerURL else { return nil }
        return dir.appendingPathComponent(shard.sharedFileName)
    }

    /// Used by each ContentBlockerRequestHandler: prefers freshly compiled App Group rules,
    /// and automatically falls back to the bundled `blockerList.json` (essential for sideloading).
    public static func resolveBlockerListURL(for shard: BlockerShard, bundle: Bundle) -> URL? {
        if let sharedURL = sharedRuleFileURL(for: shard),
           FileManager.default.fileExists(atPath: sharedURL.path),
           let attrs = try? FileManager.default.attributesOfItem(atPath: sharedURL.path),
           let size = attrs[.size] as? Int,
           size > 10 {
            return sharedURL
        }
        return bundle.url(forResource: "blockerList", withExtension: "json")
    }

    public static func saveCompiledRules(_ data: Data, for shard: BlockerShard, ruleCount: Int) throws {
        if let sharedURL = sharedRuleFileURL(for: shard) {
            try data.write(to: sharedURL, options: .atomic)
        }
        var counts = loadRuleCounts()
        counts[shard.rawValue] = ruleCount
        defaults.set(counts, forKey: ruleCountsKey)
    }

    public static func loadRuleCounts() -> [String: Int] {
        (defaults.dictionary(forKey: ruleCountsKey) as? [String: Int]) ?? [:]
    }

    public static func loadSubscriptions() -> [FilterSubscription] {
        guard let data = defaults.data(forKey: subscriptionsKey),
              let decoded = try? JSONDecoder().decode([FilterSubscription].self, from: data),
              !decoded.isEmpty else {
            return FilterSubscription.defaultCatalog
        }
        return decoded
    }

    public static func saveSubscriptions(_ subscriptions: [FilterSubscription]) {
        if let data = try? JSONEncoder().encode(subscriptions) {
            defaults.set(data, forKey: subscriptionsKey)
        }
    }

    public static func loadCustomRulesText() -> String {
        defaults.string(forKey: customRulesKey) ?? """
        ! Add your own Adblock / AdGuard / CSS rules below:
        ! ||annoying-tracker.example^
        ! example.com##.promo-banner
        """
    }

    public static func saveCustomRulesText(_ text: String) {
        defaults.set(text, forKey: customRulesKey)
    }

    public static func loadAllowlist() -> [String] {
        (defaults.stringArray(forKey: allowlistKey) ?? []).sorted()
    }

    public static func saveAllowlist(_ domains: [String]) {
        let normalized = Array(Set(domains.map(FilterRuleConverter.normalizeDomain).filter(FilterRuleConverter.isValidDomain))).sorted()
        defaults.set(normalized, forKey: allowlistKey)
    }

    public static func toggleAllowlist(domain rawDomain: String) -> Bool {
        let domain = FilterRuleConverter.normalizeDomain(rawDomain)
        guard FilterRuleConverter.isValidDomain(domain) else { return false }
        var list = Set(loadAllowlist())
        let isNowAllowlisted: Bool
        if list.contains(domain) {
            list.remove(domain)
            isNowAllowlisted = false
        } else {
            list.insert(domain)
            isNowAllowlisted = true
        }
        saveAllowlist(Array(list))
        return isNowAllowlisted
    }

    public static func loadLastUpdated() -> Date? {
        defaults.object(forKey: lastUpdatedKey) as? Date
    }

    public static func saveLastUpdated(_ date: Date) {
        defaults.set(date, forKey: lastUpdatedKey)
    }
}
