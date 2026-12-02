import SwiftUI

struct FilterListsView: View {
    @EnvironmentObject private var manager: FilterManager
    @State private var showingAddSheet = false
    @State private var newListName = ""
    @State private var newListURL = ""
    @State private var newListShard: BlockerShard = .core

    var body: some View {
        NavigationView {
            List {
                Section(
                    header: Text("State-of-the-Art Subscriptions"),
                    footer: Text("After toggling lists, tap Update Filters on the Shield tab to compile and push fresh rules to Safari.")
                ) {
                    ForEach(manager.subscriptions) { sub in
                        HStack(alignment: .top, spacing: 12) {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 6) {
                                    Text(sub.name)
                                        .font(.subheadline.weight(.semibold))
                                    Text(sub.category)
                                        .font(.caption2.weight(.semibold))
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(Color.accentColor.opacity(0.14))
                                        .foregroundColor(.accentColor)
                                        .cornerRadius(6)
                                }
                                Text(sub.description)
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                                Text("Shard: \(sub.shard.shortName)")
                                    .font(.caption2)
                                    .foregroundColor(.secondary)
                            }

                            Spacer()

                            Toggle("", isOn: Binding(
                                get: { sub.isEnabled },
                                set: { _ in manager.toggleSubscription(sub) }
                            ))
                            .labelsHidden()
                        }
                        .padding(.vertical, 4)
                    }
                    .onDelete(perform: manager.removeCustomSubscription)
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Filter Lists")
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        showingAddSheet = true
                    } label: {
                        Image(systemName: "plus.circle.fill")
                    }
                    .accessibilityLabel("Add Filter List URL")
                }
            }
            .sheet(isPresented: $showingAddSheet) {
                NavigationView {
                    Form {
                        Section(header: Text("Custom Filter List")) {
                            TextField("Name (e.g., Regional Ads)", text: $newListName)
                            TextField("https://example.com/filter.txt", text: $newListURL)
                                .keyboardType(.URL)
                                .autocapitalization(.none)
                                .disableAutocorrection(true)

                            Picker("Target Shard", selection: $newListShard) {
                                Text("Ads & Annoyances").tag(BlockerShard.core)
                                Text("Privacy & Security").tag(BlockerShard.privacy)
                                Text("Custom").tag(BlockerShard.custom)
                            }
                        }
                    }
                    .navigationTitle("Add List")
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { showingAddSheet = false }
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Add") {
                                manager.addCustomSubscription(name: newListName, url: newListURL, shard: newListShard)
                                newListName = ""
                                newListURL = ""
                                showingAddSheet = false
                            }
                            .disabled(URL(string: newListURL.trimmingCharacters(in: .whitespacesAndNewlines)) == nil)
                        }
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}
