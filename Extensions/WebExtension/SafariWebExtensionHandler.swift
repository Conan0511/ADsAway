import Foundation
import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem
        let message = request?.userInfo?[SFExtensionMessageKey] as? [String: Any]
        let action = message?["action"] as? String ?? "ping"

        var responsePayload: [String: Any] = ["ok": true, "action": action]

        switch action {
        case "getConfig":
            responsePayload["allowlist"] = SharedRuleStore.loadAllowlist()
            responsePayload["ruleCounts"] = SharedRuleStore.loadRuleCounts()
            responsePayload["appGroupAvailable"] = (ADsAwayConstants.sharedContainerURL != nil)

        case "toggleAllowlist":
            let isPrivate = message?["isPrivate"] as? Bool ?? false
            // Zero-leak guarantee: never persist domains from Private Safari tabs to disk.
            if isPrivate {
                responsePayload["persisted"] = false
                responsePayload["reason"] = "private-browsing-ephemeral"
            } else if let domain = message?["domain"] as? String {
                let allowlisted = SharedRuleStore.toggleAllowlist(domain: domain)
                recompileCustomShard()
                responsePayload["persisted"] = true
                responsePayload["allowlisted"] = allowlisted
                responsePayload["allowlist"] = SharedRuleStore.loadAllowlist()
            }

        case "addCustomRule":
            let isPrivate = message?["isPrivate"] as? Bool ?? false
            if isPrivate {
                responsePayload["persisted"] = false
                responsePayload["reason"] = "private-browsing-ephemeral"
            } else if let rule = message?["rule"] as? String {
                let trimmed = rule.trimmingCharacters(in: .whitespacesAndNewlines)
                if !trimmed.isEmpty {
                    let current = SharedRuleStore.loadCustomRulesText()
                    let updated = current.hasSuffix("\n") ? "\(current)\(trimmed)\n" : "\(current)\n\(trimmed)\n"
                    SharedRuleStore.saveCustomRulesText(updated)
                    recompileCustomShard()
                    responsePayload["persisted"] = true
                }
            }

        default:
            responsePayload["status"] = "ready"
        }

        let response = NSExtensionItem()
        response.userInfo = [SFExtensionMessageKey: responsePayload]
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }

    private func recompileCustomShard() {
        let lines = SharedRuleStore.loadCustomRulesText().components(separatedBy: .newlines)
        let allowlist = SharedRuleStore.loadAllowlist()
        let compiled = FilterRuleConverter.compile(lines: lines, allowlistedDomains: allowlist)
        if let jsonData = try? FilterRuleConverter.encodeSafariJSON(compiled.safariRules) {
            try? SharedRuleStore.saveCompiledRules(jsonData, for: .custom, ruleCount: compiled.safariRules.count)
            SFContentBlockerManager.reloadContentBlocker(
                withIdentifier: BlockerShard.custom.extensionBundleIdentifier
            ) { _ in }
        }
    }
}
