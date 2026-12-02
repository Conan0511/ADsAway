import SwiftUI
import UIKit

struct PrivateSafariGuideView: View {
    @EnvironmentObject private var manager: FilterManager

    var body: some View {
        NavigationView {
            List {
                Section(header: Text("Why ADsAway Excels in Private Safari")) {
                    VStack(alignment: .leading, spacing: 8) {
                        Label("Zero-Leak Private Mode", systemImage: "eye.slash.fill")
                            .font(.headline)
                            .foregroundColor(.purple)

                        Text("All 3 Safari Content Blockers run natively inside WebKit in Private Browsing with zero history access, zero telemetry, and full compatibility even when iCloud+ Private Relay is enabled.")
                            .font(.caption)
                            .foregroundColor(.secondary)
                    }
                    .padding(.vertical, 4)
                }

                Section(header: Text("Step-by-Step iPhone 11 Setup")) {
                    GuideStepRow(
                        number: "1",
                        title: "Open iOS Safari Extensions Settings",
                        detail: "Go to Settings → Apps → Safari → Extensions (or Settings → Safari → Extensions on iOS 15–17)."
                    )

                    GuideStepRow(
                        number: "2",
                        title: "Enable All 3 Content Blockers",
                        detail: "Turn ON: ADsAway — Ads & Annoyances, ADsAway — Privacy & Security, and ADsAway — Custom & Allowlist. They work in Private Safari automatically!"
                    )

                    GuideStepRow(
                        number: "3",
                        title: "Enable ADsAway Advanced in Private Browsing",
                        detail: "Tap ADsAway Advanced → turn ON \"Allow Extension\", turn ON \"Allow in Private Browsing\", and set All Websites to \"Allow\"."
                    )

                    GuideStepRow(
                        number: "4",
                        title: "Verify in a Private Safari Tab",
                        detail: "Open Safari → switch to Private → tap the Extensions puzzle/aA button → tap ADsAway. You should see the purple \"Private Safari\" badge."
                    )
                }

                Section {
                    Button {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    } label: {
                        HStack {
                            Spacer()
                            Label("Open iOS Settings", systemImage: "gearshape.fill")
                            Spacer()
                        }
                    }

                    Button {
                        Task { await manager.refreshBlockerStates() }
                    } label: {
                        HStack {
                            Spacer()
                            Label("Re-check Blocker Status", systemImage: "arrow.clockwise")
                            Spacer()
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("Private Safari")
        }
        .navigationViewStyle(.stack)
    }
}

private struct GuideStepRow: View {
    let number: String
    let title: String
    let detail: String

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Text(number)
                .font(.caption.weight(.bold))
                .foregroundColor(.white)
                .frame(width: 24, height: 24)
                .background(Color.accentColor)
                .clipShape(Circle())

            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                Text(detail)
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
        }
        .padding(.vertical, 4)
    }
}
