import Foundation

public enum ADsAwayConstants {
    public static let defaultBaseBundleID = "com.conan0511.ADsAway"
    public static let defaultAppGroupID = "group.com.conan0511.ADsAway"

    /// Derives the host app bundle ID cleanly even when sideloading tools append a team ID suffix.
    public static var hostBundleIdentifier: String {
        guard let id = Bundle.main.bundleIdentifier else {
            return defaultBaseBundleID
        }
        for suffix in [".BlockerCore", ".BlockerPrivacy", ".BlockerCustom", ".WebExtension"] {
            if id.hasSuffix(suffix) {
                return String(id.dropLast(suffix.count))
            }
        }
        return id
    }

    /// Resolves the App Group container URL dynamically for both Xcode and sideloaded builds.
    public static var sharedContainerURL: URL? {
        let candidates = [
            "group.\(hostBundleIdentifier)",
            defaultAppGroupID
        ]
        var seen = Set<String>()
        for groupID in candidates where seen.insert(groupID).inserted {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupID) {
                return url
            }
        }
        return nil
    }

    public static var sharedDefaults: UserDefaults {
        for groupID in ["group.\(hostBundleIdentifier)", defaultAppGroupID] {
            if FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupID) != nil,
               let defaults = UserDefaults(suiteName: groupID) {
                return defaults
            }
        }
        return .standard
    }
}

public enum BlockerShard: String, CaseIterable, Identifiable, Codable, Sendable {
    case core
    case privacy
    case custom

    public var id: String { rawValue }

    public var bundleSuffix: String {
        switch self {
        case .core: return "BlockerCore"
        case .privacy: return "BlockerPrivacy"
        case .custom: return "BlockerCustom"
        }
    }

    public var extensionBundleIdentifier: String {
        "\(ADsAwayConstants.hostBundleIdentifier).\(bundleSuffix)"
    }

    public var displayName: String {
        switch self {
        case .core: return "ADsAway — Ads & Annoyances"
        case .privacy: return "ADsAway — Privacy & Security"
        case .custom: return "ADsAway — Custom & Allowlist"
        }
    }

    public var shortName: String {
        switch self {
        case .core: return "Ads & Annoyances"
        case .privacy: return "Privacy & Security"
        case .custom: return "Custom & Allowlist"
        }
    }

    public var subtitle: String {
        switch self {
        case .core: return "Ad networks, banners, popups & cookie walls (up to 150k rules)"
        case .privacy: return "Trackers, telemetry, fingerprinting & malware (up to 150k rules)"
        case .custom: return "Your custom rules and trusted site exceptions (up to 150k rules)"
        }
    }

    public var systemImage: String {
        switch self {
        case .core: return "shield.lefthalf.filled"
        case .privacy: return "hand.raised.fill"
        case .custom: return "slider.horizontal.3"
        }
    }

    public var sharedFileName: String {
        switch self {
        case .core: return "blockerCore.json"
        case .privacy: return "blockerPrivacy.json"
        case .custom: return "blockerCustom.json"
        }
    }

    public static let maxRulesPerShard = 150_000
}

public struct FilterSubscription: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let category: String
    public let shard: BlockerShard
    public let url: String
    public let description: String
    public var isEnabled: Bool

    public init(
        id: String,
        name: String,
        category: String,
        shard: BlockerShard,
        url: String,
        description: String,
        isEnabled: Bool
    ) {
        self.id = id
        self.name = name
        self.category = category
        self.shard = shard
        self.url = url
        self.description = description
        self.isEnabled = isEnabled
    }

    public static let defaultCatalog: [FilterSubscription] = [
        FilterSubscription(
            id: "adguard-base",
            name: "AdGuard Base Filter",
            category: "Ads",
            shard: .core,
            url: "https://filters.adtidy.org/extension/safari/filters/2_optimized.txt",
            description: "Safari-optimized core ad blocking rules.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "adguard-mobile",
            name: "AdGuard Mobile Ads",
            category: "Ads",
            shard: .core,
            url: "https://filters.adtidy.org/extension/safari/filters/11_optimized.txt",
            description: "Blocks mobile banners, sticky footers, and iOS ad SDKs.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "easylist",
            name: "EasyList",
            category: "Ads",
            shard: .core,
            url: "https://easylist.to/easylist/easylist.txt",
            description: "Foundational community ad filter list.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "ublock-filters",
            name: "uBlock Origin Filters",
            category: "Ads",
            shard: .core,
            url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt",
            description: "State-of-the-art uBlock Origin ad & anti-adblock rules.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "adguard-annoyances",
            name: "AdGuard Annoyances & Cookies",
            category: "Annoyances",
            shard: .core,
            url: "https://filters.adtidy.org/extension/safari/filters/14_optimized.txt",
            description: "Hides cookie consent banners, overlays, and app prompts.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "adguard-tracking",
            name: "AdGuard Tracking Protection",
            category: "Privacy",
            shard: .privacy,
            url: "https://filters.adtidy.org/extension/safari/filters/3_optimized.txt",
            description: "Stops analytics scripts, tracking pixels, and beacons.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "easyprivacy",
            name: "EasyPrivacy",
            category: "Privacy",
            shard: .privacy,
            url: "https://easylist.to/easylist/easyprivacy.txt",
            description: "Comprehensive web tracker and telemetry protection.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "ublock-privacy",
            name: "uBlock Origin Privacy",
            category: "Privacy",
            shard: .privacy,
            url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/privacy.txt",
            description: "uBlock Origin tracking and telemetry defenses.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "hagezi-tif",
            name: "HaGeZi Threat Intelligence (Mini)",
            category: "Security",
            shard: .privacy,
            url: "https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/tif.mini.txt",
            description: "Blocks phishing, malware, scams, and cryptominers.",
            isEnabled: true
        ),
        FilterSubscription(
            id: "ublock-badware",
            name: "uBlock Origin Badware Risks",
            category: "Security",
            shard: .privacy,
            url: "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/badware.txt",
            description: "Protects against deceptive redirects and badware.",
            isEnabled: true
        )
    ]
}
