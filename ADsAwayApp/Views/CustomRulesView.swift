import SwiftUI

struct CustomRulesView: View {
    @EnvironmentObject private var manager: FilterManager
    @State private var newDomain = ""

    var body: some View {
        NavigationView {
            List {
                Section(
                    header: Text("Trusted Sites (Allowlist)"),
                    footer: Text("Domains here bypass ADsAway rules. In Private Safari, pausing a site via the toolbar stays in memory and is never added here.")
                ) {
                    HStack {
                        TextField("example.com", text: $newDomain)
                            .keyboardType(.URL)
                            .autocapitalization(.none)
                            .disableAutocorrection(true)

                        Button("Add") {
                            manager.addAllowlistDomain(newDomain)
                            newDomain = ""
                        }
                        .disabled(!FilterRuleConverter.isValidDomain(FilterRuleConverter.normalizeDomain(newDomain)))
                    }

                    if manager.allowlist.isEmpty {
                        Text("No allowlisted domains yet.")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    } else {
                        ForEach(manager.allowlist, id: \.self) { domain in
                            Label(domain, systemImage: "checkmark.seal")
                        }
                        .onDelete(perform: manager.removeAllowlistDomains)
                    }
                }

                Section(
                    header: Text("Custom Adblock / CSS Rules"),
                    footer: Text("Supports Adblock Plus, AdGuard, Hosts, and CSS rules (e.g. ||tracker.example^ or site.com##.banner).")
                ) {
                    TextEditor(text: $manager.customRulesText)
                        .font(.system(.caption, design: .monospaced))
                        .frame(minHeight: 180)
                        .disableAutocorrection(true)
                        .autocapitalization(.none)

                    Button {
                        Task { await manager.saveAndApplyCustomRules() }
                    } label: {
                        HStack {
                            Spacer()
                            Label("Compile & Apply Custom Rules", systemImage: "checkmark.circle.fill")
                            Spacer()
                        }
                    }
                    .disabled(manager.isUpdating)
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Custom Rules")
        }
        .navigationViewStyle(.stack)
    }
}
