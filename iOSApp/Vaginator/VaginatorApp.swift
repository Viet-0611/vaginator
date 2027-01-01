import SwiftUI
import UserNotifications

@main
struct VaginatorApp: App {
    @StateObject private var navManager = NavigationManager()
    @StateObject private var bleManager = BLEScannerManager()

    init() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(navManager)
                .environmentObject(bleManager)
                .preferredColorScheme(.light)
        }
    }
}
