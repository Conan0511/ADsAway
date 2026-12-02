import Foundation

public struct SafariContentBlockerTrigger: Codable, Hashable, Sendable {
    public var urlFilter: String
    public var urlFilterIsCaseSensitive: Bool?
    public var ifDomain: [String]?
    public var unlessDomain: [String]?
    public var resourceType: [String]?
    public var loadType: [String]?

    enum CodingKeys: String, CodingKey {
        case urlFilter = "url-filter"
        case urlFilterIsCaseSensitive = "url-filter-is-case-sensitive"
        case ifDomain = "if-domain"
        case unlessDomain = "unless-domain"
        case resourceType = "resource-type"
        case loadType = "load-type"
    }

    public init(
        urlFilter: String,
        urlFilterIsCaseSensitive: Bool? = nil,
        ifDomain: [String]? = nil,
        unlessDomain: [String]? = nil,
        resourceType: [String]? = nil,
        loadType: [String]? = nil
    ) {
        self.urlFilter = urlFilter
        self.urlFilterIsCaseSensitive = urlFilterIsCaseSensitive
        self.ifDomain = ifDomain
        self.unlessDomain = unlessDomain
        self.resourceType = resourceType
        self.loadType = loadType
    }
}

public struct SafariContentBlockerAction: Codable, Hashable, Sendable {
    public var type: String
    public var selector: String?

    public init(type: String, selector: String? = nil) {
        self.type = type
        self.selector = selector
    }
}

public struct SafariContentBlockerRule: Codable, Hashable, Sendable {
    public var trigger: SafariContentBlockerTrigger
    public var action: SafariContentBlockerAction

    public init(trigger: SafariContentBlockerTrigger, action: SafariContentBlockerAction) {
        self.trigger = trigger
        self.action = action
    }
}

public struct ScriptletRule: Codable, Hashable, Sendable {
    public let domains: [String]
    public let name: String
    public let args: [String]
}

public struct ProceduralCosmeticRule: Codable, Hashable, Sendable {
    public let domains: [String]
    public let selector: String
}

public struct CompiledFilterOutput: Sendable {
    public let safariRules: [SafariContentBlockerRule]
    public let scriptlets: [ScriptletRule]
    public let procedural: [ProceduralCosmeticRule]
    public let skippedCount: Int
}

/// Pure-Swift Adblock Plus / AdGuard / uBlock Origin -> Safari Content Blocker JSON converter.
/// Produces strictly WebKit-valid rules (ASCII regex, mutually exclusive domain lists, ordered exceptions).
public enum FilterRuleConverter {
    private static let validSafariResourceTypes: Set<String> = [
        "document", "image", "style-sheet", "script",
        "font", "raw", "svg-document", "media", "popup"
    ]

    private static let resourceTypeMap: [String: String] = [
        "script": "script",
        "image": "image",
        "stylesheet": "style-sheet",
        "style-sheet": "style-sheet",
        "xmlhttprequest": "raw",
        "xhr": "raw",
        "fetch": "raw",
        "websocket": "raw",
        "other": "raw",
        "ping": "raw",
        "subdocument": "document",
        "document": "document",
        "font": "font",
        "media": "media",
        "popup": "popup"
    ]

    private static let unsupportedModifiers: Set<String> = [
        "redirect", "redirect-rule", "removeparam", "csp", "replace",
        "rewrite", "header", "permissions", "cookie", "webrtc",
        "generichide", "elemhide", "genericblock", "badfilter",
        "important", "mp4", "empty", "noop", "strict1p", "strict3p",
        "all", "inline-script", "inline-font"
    ]

    private static let proceduralMarkers: [String] = [
        ":has-text(", ":-abp-", ":xpath(", ":upward(",
        ":matches-css(", ":matches-attr(", ":matches-path(",
        ":style(", ":remove(", ":watch-attr(", ":min-text-length("
    ]

    public static func compile(
        lines: [String],
        allowlistedDomains: [String] = [],
        maxRules: Int = BlockerShard.maxRulesPerShard
    ) -> CompiledFilterOutput {
        var blockingRules: [SafariContentBlockerRule] = []
        var exceptionRules: [SafariContentBlockerRule] = []
        var scriptlets: [ScriptletRule] = []
        var procedural: [ProceduralCosmeticRule] = []
        var seenSafari = Set<SafariContentBlockerRule>()
        var seenScriptlets = Set<ScriptletRule>()
        var seenProcedural = Set<ProceduralCosmeticRule>()
        var skipped = 0

        for rawLine in lines {
            let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if line.isEmpty || line.hasPrefix("!") || line.hasPrefix("[Adblock") {
                continue
            }

            if let parsed = parse(line: line) {
                switch parsed {
                case .safari(let rule, let isException):
                    if seenSafari.insert(rule).inserted {
                        if isException {
                            exceptionRules.append(rule)
                        } else {
                            blockingRules.append(rule)
                        }
                    }
                case .scriptlet(let rule):
                    if seenScriptlets.insert(rule).inserted {
                        scriptlets.append(rule)
                    }
                case .procedural(let rule):
                    if seenProcedural.insert(rule).inserted {
                        procedural.append(rule)
                    }
                }
            } else {
                skipped += 1
            }
        }

        // Append user site allowlist rules as ignore-previous-rules at the end of the shard
        for rawDomain in allowlistedDomains {
            let domain = normalizeDomain(rawDomain)
            guard isValidDomain(domain) else { continue }
            let rule = SafariContentBlockerRule(
                trigger: SafariContentBlockerTrigger(urlFilter: ".*", ifDomain: ["*\(domain)"]),
                action: SafariContentBlockerAction(type: "ignore-previous-rules")
            )
            if seenSafari.insert(rule).inserted {
                exceptionRules.append(rule)
            }
        }

        let maxBlocking = max(0, maxRules - exceptionRules.count)
        var finalRules = Array(blockingRules.prefix(maxBlocking))
        finalRules.append(contentsOf: exceptionRules.prefix(maxRules))

        if finalRules.isEmpty {
            finalRules.append(
                SafariContentBlockerRule(
                    trigger: SafariContentBlockerTrigger(urlFilter: "^https?://adsaway-placeholder\\.invalid/"),
                    action: SafariContentBlockerAction(type: "block")
                )
            )
        }

        return CompiledFilterOutput(
            safariRules: finalRules,
            scriptlets: scriptlets,
            procedural: procedural,
            skippedCount: skipped
        )
    }

    public static func encodeSafariJSON(_ rules: [SafariContentBlockerRule]) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        return try encoder.encode(rules)
    }

    private enum ParsedLine {
        case safari(SafariContentBlockerRule, isException: Bool)
        case scriptlet(ScriptletRule)
        case procedural(ProceduralCosmeticRule)
    }

    private static func parse(line: String) -> ParsedLine? {
        // Hosts file entry (0.0.0.0 domain.com or 127.0.0.1 domain.com)
        if line.hasPrefix("0.0.0.0 ") || line.hasPrefix("127.0.0.1 ") || line.hasPrefix("0.0.0.0\t") {
            let parts = line.split(whereSeparator: { $0 == " " || $0 == "\t" })
            guard parts.count >= 2 else { return nil }
            let candidate = String(parts[1]).components(separatedBy: "#").first?.lowercased() ?? ""
            guard candidate != "localhost", isValidDomain(candidate) else { return nil }
            let regex = "^https?://([a-z0-9-]+\\.)*\(escapeRegexLiteral(candidate))([/:?&]|$)"
            return .safari(
                SafariContentBlockerRule(
                    trigger: SafariContentBlockerTrigger(urlFilter: regex),
                    action: SafariContentBlockerAction(type: "block")
                ),
                isException: false
            )
        }

        // AdGuard scriptlet syntax: domain#%#//scriptlet('name', 'arg')
        if let range = line.range(of: "#%#//scriptlet("), line.hasSuffix(")") {
            let domainPart = String(line[..<range.lowerBound]).trimmingCharacters(in: .whitespaces)
            let argsPart = String(line[range.upperBound..<line.index(before: line.endIndex)])
            let args = argsPart.split(separator: ",").map {
                $0.trimmingCharacters(in: .whitespacesAndNewlines)
                    .trimmingCharacters(in: CharacterSet(charactersIn: "'\""))
            }.filter { !$0.isEmpty }
            guard let name = args.first else { return nil }
            let domains = parseDomainTargetList(domainPart)
            return .scriptlet(ScriptletRule(domains: domains, name: name, args: Array(args.dropFirst())))
        }

        // uBlock scriptlet syntax: domain##+js(name, arg)
        if let range = line.range(of: "##+js("), line.hasSuffix(")") {
            let domainPart = String(line[..<range.lowerBound]).trimmingCharacters(in: .whitespaces)
            let argsPart = String(line[range.upperBound..<line.index(before: line.endIndex)])
            let args = argsPart.split(separator: ",").map {
                $0.trimmingCharacters(in: .whitespacesAndNewlines)
            }.filter { !$0.isEmpty }
            guard let name = args.first else { return nil }
            let domains = parseDomainTargetList(domainPart)
            return .scriptlet(ScriptletRule(domains: domains, name: name, args: Array(args.dropFirst())))
        }

        // Ignore unsupported extended cosmetic / script syntax
        if line.contains("#@#") || line.contains("#$#") || line.contains("#?#") || line.contains("#%#") {
            return nil
        }

        // Cosmetic hiding rule: [domains]##selector
        if let range = line.range(of: "##") {
            let domainPart = String(line[..<range.lowerBound]).trimmingCharacters(in: .whitespaces)
            let selector = String(line[range.upperBound...]).trimmingCharacters(in: .whitespaces)
            guard !selector.isEmpty, isASCII(selector) else { return nil }

            if proceduralMarkers.contains(where: { selector.contains($0) }) {
                return .procedural(
                    ProceduralCosmeticRule(domains: parseDomainTargetList(domainPart), selector: selector)
                )
            }

            var trigger = SafariContentBlockerTrigger(urlFilter: ".*")
            if !domainPart.isEmpty && domainPart != "*" {
                var include: [String] = []
                var exclude: [String] = []
                for raw in domainPart.split(separator: ",") {
                    let d = raw.trimmingCharacters(in: .whitespaces).lowercased()
                    if d.hasPrefix("~") {
                        let clean = String(d.dropFirst())
                        if isValidDomain(clean) { exclude.append("*\(clean)") }
                    } else if isValidDomain(d) {
                        include.append("*\(d)")
                    }
                }
                if !include.isEmpty && !exclude.isEmpty { return nil }
                if !include.isEmpty {
                    trigger.ifDomain = include
                } else if !exclude.isEmpty {
                    trigger.unlessDomain = exclude
                } else {
                    return nil
                }
            }

            return .safari(
                SafariContentBlockerRule(
                    trigger: trigger,
                    action: SafariContentBlockerAction(type: "css-display-none", selector: selector)
                ),
                isException: false
            )
        }

        // Network rule or exception rule
        var working = line
        var isException = false
        if working.hasPrefix("@@") {
            isException = true
            working = String(working.dropFirst(2))
        }

        var pattern = working
        var modifiersString = ""
        if !(working.hasPrefix("/") && working.hasSuffix("/")),
           let dollarIndex = working.lastIndex(of: "$") {
            pattern = String(working[..<dollarIndex])
            modifiersString = String(working[working.index(after: dollarIndex)...])
        }

        var caseSensitive: Bool?
        var loadType: String?
        var resourceTypes = Set<String>()
        var excludedResourceTypes = Set<String>()
        var ifDomains: [String] = []
        var unlessDomains: [String] = []

        if !modifiersString.isEmpty {
            for rawOpt in modifiersString.split(separator: ",") {
                let opt = rawOpt.trimmingCharacters(in: .whitespaces)
                let lower = opt.lowercased()
                if lower == "third-party" || lower == "3p" {
                    loadType = "third-party"
                } else if lower == "~third-party" || lower == "first-party" || lower == "1p" {
                    loadType = "first-party"
                } else if lower == "match-case" {
                    caseSensitive = true
                } else if lower.hasPrefix("domain=") {
                    let domainSpec = String(opt.dropFirst("domain=".count))
                    for rawD in domainSpec.split(separator: "|") {
                        let d = rawD.trimmingCharacters(in: .whitespaces).lowercased()
                        if d.hasPrefix("~") {
                            let clean = String(d.dropFirst())
                            if isValidDomain(clean) { unlessDomains.append("*\(clean)") }
                        } else if isValidDomain(d) {
                            ifDomains.append("*\(d)")
                        }
                    }
                } else if lower.hasPrefix("~") {
                    let key = String(lower.dropFirst())
                    if let mapped = resourceTypeMap[key] {
                        excludedResourceTypes.insert(mapped)
                    }
                } else if let mapped = resourceTypeMap[lower] {
                    resourceTypes.insert(mapped)
                } else {
                    let baseKey = lower.split(separator: "=").first.map(String.init) ?? lower
                    if unsupportedModifiers.contains(baseKey) {
                        return nil
                    }
                }
            }
        }

        if !ifDomains.isEmpty && !unlessDomains.isEmpty {
            return nil
        }

        // Document-level site allowlist: @@||example.com^$document
        if isException, resourceTypes.contains("document"), pattern.hasPrefix("||") {
            let domainCandidate = String(pattern.dropFirst(2))
                .components(separatedBy: CharacterSet(charactersIn: "^/|"))
                .first?
                .lowercased() ?? ""
            if isValidDomain(domainCandidate) {
                return .safari(
                    SafariContentBlockerRule(
                        trigger: SafariContentBlockerTrigger(urlFilter: ".*", ifDomain: ["*\(domainCandidate)"]),
                        action: SafariContentBlockerAction(type: "ignore-previous-rules")
                    ),
                    isException: true
                )
            }
        }

        guard let urlFilter = patternToSafariRegex(pattern) else { return nil }

        var finalResourceTypes: [String]?
        if !resourceTypes.isEmpty {
            let filtered = resourceTypes.filter { validSafariResourceTypes.contains($0) }.sorted()
            if !filtered.isEmpty { finalResourceTypes = filtered }
        } else if !excludedResourceTypes.isEmpty {
            let filtered = validSafariResourceTypes.subtracting(excludedResourceTypes).sorted()
            if !filtered.isEmpty { finalResourceTypes = filtered }
        }

        let trigger = SafariContentBlockerTrigger(
            urlFilter: urlFilter,
            urlFilterIsCaseSensitive: caseSensitive,
            ifDomain: ifDomains.isEmpty ? nil : ifDomains,
            unlessDomain: unlessDomains.isEmpty ? nil : unlessDomains,
            resourceType: finalResourceTypes,
            loadType: loadType.map { [$0] }
        )

        return .safari(
            SafariContentBlockerRule(
                trigger: trigger,
                action: SafariContentBlockerAction(type: isException ? "ignore-previous-rules" : "block")
            ),
            isException: isException
        )
    }

    private static func parseDomainTargetList(_ domainPart: String) -> [String] {
        guard !domainPart.isEmpty && domainPart != "*" else { return ["*"] }
        let items = domainPart.split(separator: ",").map {
            $0.trimmingCharacters(in: .whitespaces).lowercased()
        }.filter { !$0.isEmpty }
        return items.isEmpty ? ["*"] : items
    }

    private static func patternToSafariRegex(_ rawPattern: String) -> String? {
        var p = rawPattern.trimmingCharacters(in: .whitespaces)
        guard !p.isEmpty, isASCII(p) else { return nil }

        if p.hasPrefix("/") && p.hasSuffix("/") && p.count > 2 {
            let inner = String(p.dropFirst().dropLast())
            if inner.contains("(?=") || inner.contains("(?!") || inner.contains("(?<") {
                return nil
            }
            guard (try? NSRegularExpression(pattern: inner)) != nil else { return nil }
            return inner
        }

        var prefix = ""
        var suffix = ""
        if p.hasPrefix("||") {
            prefix = "^https?://([a-z0-9-]+\\.)*"
            p = String(p.dropFirst(2))
        } else if p.hasPrefix("|") {
            prefix = "^"
            p = String(p.dropFirst())
        }

        if p.hasSuffix("|") {
            suffix = "$"
            p = String(p.dropLast())
        }

        var result = prefix
        let chars = Array(p)
        for (idx, ch) in chars.enumerated() {
            if ch == "*" {
                result += ".*"
            } else if ch == "^" {
                result += (idx == chars.count - 1) ? "([/:?&]|$)" : "[/:?&]"
            } else {
                result += escapeRegexLiteral(String(ch))
            }
        }
        result += suffix

        guard !result.isEmpty, result != ".*", result != "^", result.count <= 512 else {
            return nil
        }
        guard (try? NSRegularExpression(pattern: result)) != nil else {
            return nil
        }
        return result
    }

    private static func escapeRegexLiteral(_ str: String) -> String {
        let specials: Set<Character> = [".", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]
        var out = ""
        for ch in str {
            if specials.contains(ch) { out.append("\\") }
            out.append(ch)
        }
        return out
    }

    private static func isASCII(_ str: String) -> Bool {
        str.unicodeScalars.allSatisfy { $0.value >= 0x20 && $0.value <= 0x7E }
    }

    public static func normalizeDomain(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if let schemeRange = s.range(of: "://") {
            s = String(s[schemeRange.upperBound...])
        }
        if let slash = s.firstIndex(of: "/") {
            s = String(s[..<slash])
        }
        if let colon = s.firstIndex(of: ":") {
            s = String(s[..<colon])
        }
        if s.hasPrefix("www.") {
            s = String(s.dropFirst(4))
        }
        return s.trimmingCharacters(in: CharacterSet(charactersIn: "."))
    }

    public static func isValidDomain(_ domain: String) -> Bool {
        guard !domain.isEmpty, domain.contains("."), isASCII(domain) else { return false }
        let labels = domain.split(separator: ".", omittingEmptySubsequences: false)
        guard labels.count >= 2 else { return false }
        for label in labels {
            guard !label.isEmpty, !label.hasPrefix("-"), !label.hasSuffix("-") else { return false }
            let valid = label.unicodeScalars.allSatisfy { scalar in
                (scalar.value >= 97 && scalar.value <= 122) ||
                (scalar.value >= 48 && scalar.value <= 57) ||
                scalar.value == 45
            }
            if !valid { return false }
        }
        return true
    }
}
