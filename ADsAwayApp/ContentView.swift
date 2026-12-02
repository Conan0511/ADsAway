import SwiftUI

struct ContentView: View {
    var body: some View {
        TabView {
            DashboardView()
                .tabItem {
                    Label("Shield", systemImage: "shield.fill")
                }

            FilterListsView()
                .tabItem {
                    Label("Filters", systemImage: "list.bullet.rectangle.portrait")
                }

            CustomRulesView()
                .tabItem {
                    Label("Custom", systemImage: "slider.horizontal.3")
                }

            PrivateSafariGuideView()
                .tabItem {
                    Label("Private Safari", systemImage: "eye.slash.fill")
                }
        }
        .accentColor(Color("AccentColor"))
    }
}
