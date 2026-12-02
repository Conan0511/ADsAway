import Foundation

final class ContentBlockerRequestHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let bundle = Bundle(for: ContentBlockerRequestHandler.self)
        guard let url = SharedRuleStore.resolveBlockerListURL(for: .privacy, bundle: bundle),
              let attachment = NSItemProvider(contentsOf: url) else {
            context.completeRequest(returningItems: nil, completionHandler: nil)
            return
        }

        let item = NSExtensionItem()
        item.attachments = [attachment]
        context.completeRequest(returningItems: [item], completionHandler: nil)
    }
}
