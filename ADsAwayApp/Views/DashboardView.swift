import SwiftUI

struct DashboardView: View {
    @EnvironmentObject private var manager: FilterManager

    var body: some View {
        NavigationView {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack(spacing: 14) {
                            Image(systemName: manager.enabledShardCount == BlockerShard.allCases.count ? "checkmark.shield.fill" : "shield.lefthalf.filled")
                                .font(.system(size: 38))
                                .foregroundColor(manager.enabledShardCount > 0 ? .green : .orange)

                            VStack(alignment: .leading, spacing: 4) {
                                Text(manager.enabledShardCount == BlockerShard.allCases.count
                                     ? "ADsAway Fully Active"
                                     : "\(manager.enabledShardCount)/\(BlockerShard.allCases.count) Blockers Enabled")
                                    .font(.headline)

                                Text("Normal & Private Safari Protected")
                                    .font(.subheadline)
                                    .foregroundColor(.secondary)
                            }
                        }

                        Text(manager.statusMessage)
                            .font(.caption)
                            .foregroundColor(.secondary)

                        if let updated = manager.lastUpdated {
                            Text("Last updated: \(updated.formatted(date: .abbreviated, time: .shortened))")
                                .font(.caption2)
                                .foregroundColor(.secondary)
                        }

                        HStack(spacing: 10) {
                            Button {
                                Task { await manager.updateAllFilterLists() }
                            } label: {
                                HStack {
                                    if manager.isUpdating {
                                        ProgressView()
                                            .progressViewStyle(CircularProgressViewStyle(tint: .white))
                                    } else {
                                        Image(systemName: "arrow.triangle.2.circlepath")
                                    }
                                    Text(manager.isUpdating ? "Updating…" : "Update Filters")
                                }
                                .frame(maxWidth: .infinity)
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(manager.isUpdating)

                            Button {
                                Task { await manager.reloadAllBlockers() }
                            } label: {
                                Image(systemName: "arrow.clockwise")
                            }
                            .buttonStyle(.bordered)
                            .disabled(manager.isUpdating)
                            .accessibilityLabel("Reload Content Blockers")
                        }
                    }
                    .padding(.vertical, 6)
                }

                Section(header: Text("Safari Content Blocker Shards (450k Capacity)")) {
                    ForEach(BlockerShard.allCases) { shard in
                        HStack(spacing: 12) {
                            Image(systemName: shard.systemImage)
                                .foregroundColor(.accentColor)
                                .frame(width: 26)

                            VStack(alignment: .leading, spacing: 3) {
                                Text(shard.shortName)
                                    .font(.subheadline.weight(.semibold))
                                Text(shard.subtitle)
                                    .font(.caption)
                                    .foregroundColor(.secondary)
                            }

                            Spacer()

                            VStack(alignment: .trailing, spacing: 2) {
                                let isOn = manager.blockerStates[shard] ?? false
                                Label(isOn ? "On" : "Off", systemImage: isOn ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                                    .font(.caption.weight(.semibold))
                                    .foregroundColor(isOn ? .green : .orange)

                                let count = manager.ruleCounts[shard] ?? 0
                                if count > 0 {
                                    Text("\(count.formatted()) rules")
                                        .font(.caption2)
                                        .foregroundColor(.secondary)
                                } else {
                                    Text("Bundled")
                                        .font(.caption2)
                                        .foregroundColor(.secondary)
                                }
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }

                Section(header: Text("Companion MV3 Engine")) {
                    HStack(spacing: 12) {
                        Image(systemName: "bolt.shield.fill")
                            .foregroundColor(.purple)
                            .frame(width: 26)

                        VStack(alignment: .leading, spacing: 3) {
                            Text("ADsAway Advanced")
                                .font(.subheadline.weight(.semibold))
                            Text("Anti-adblock scriptlets, YouTube ad skipper, URL tracker stripping & touch Element Zapper.")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                }

                if !manager.appGroupAvailable {
                    Section(header: Text("Sideload Notice")) {
                        Text("Shared App Group container is unavailable under the current signing profile. Bundled rules in all 3 Content Blockers still work automatically in Normal & Private Safari.")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("ADsAway")
            .refreshable {
                await manager.refreshBlockerStates()
            }
        }
        .navigationViewStyle(.stack)
    }
}
