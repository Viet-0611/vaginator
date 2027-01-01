import SwiftUI
import UserNotifications

@main
struct VaginatorApp: App {
    @StateObject private var navManager = NavigationManager()
    @StateObject private var bleManager = BLEScannerManager()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(navManager)
                .environmentObject(bleManager)
                .preferredColorScheme(.light)
                .task {
                    // Request permissions gently AFTER the first UI frame renders
                    try? await Task.sleep(for: .milliseconds(450))
                    navManager.requestLocationIfNeeded()
                }
        }
    }
}

