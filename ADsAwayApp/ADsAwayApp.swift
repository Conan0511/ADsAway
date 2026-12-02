import SwiftUI

@main
struct ADsAwayApp: App {
    @StateObject private var filterManager = FilterManager()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(filterManager)
                .task {
                    await filterManager.refreshBlockerStates()
                }
        }
    }
}
