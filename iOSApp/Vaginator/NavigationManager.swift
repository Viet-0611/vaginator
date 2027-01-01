import SwiftUI
import MapKit
import CoreLocation
import UserNotifications

enum TransportMode: String, CaseIterable, Identifiable {
    case motorbike = "Xe máy"
    case car = "Ô tô"
    case walk = "Đi bộ"

    var id: String { rawValue }

    var mkType: MKDirectionsTransportType {
        switch self {
        case .motorbike, .car: return .automobile
        case .walk: return .walking
        }
    }

    var icon: String {
        switch self {
        case .motorbike: return "scooter"
        case .car: return "car.fill"
        case .walk: return "figure.walk"
        }
    }
}

struct NavStepInfo: Identifiable {
    let id = UUID()
    let instruction: String
    let distance: CLLocationDistance
    let coordinate: CLLocationCoordinate2D
    let symbol: String
}

@MainActor
final class NavigationManager: NSObject, ObservableObject {
    @Published var userLocation: CLLocation?
    @Published var headingDegrees: Double = 0
    @Published var speedKmh: Double = 0
    @Published var cameraPosition: MapCameraPosition = .userLocation(fallback: .automatic)

    @Published var searchQuery: String = ""
    @Published var searchResults: [MKLocalSearchCompletion] = []
    @Published var selectedPlaceName: String?
    @Published var destination: MKMapItem?

    @Published var transportMode: TransportMode = .motorbike
    @Published var route: MKRoute?
    @Published var steps: [NavStepInfo] = []
    @Published var currentStepIndex: Int = 0
    @Published var distanceToNextTurn: CLLocationDistance = 0
    @Published var remainingDistance: CLLocationDistance = 0
    @Published var remainingMinutes: Int = 0

    @Published var isNavigating: Bool = false
    @Published var batterySaver: Bool = true
    @Published var bandForwardEnabled: Bool = true
    @Published var statusMessage: String?

    private let locationManager = CLLocationManager()
    private let completer = MKLocalSearchCompleter()
    private var lastAlertKey: String = ""
    private var lastSentPacketTime: Date = .distantPast
    private var didStartLocationUpdates = false

    override init() {
        super.init()
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBest
        locationManager.distanceFilter = 10
        locationManager.pausesLocationUpdatesAutomatically = true

        completer.delegate = self
        completer.resultTypes = [.pointOfInterest, .address, .query]

        // Start immediately only if user already granted permission previously
        let status = locationManager.authorizationStatus
        if status == .authorizedWhenInUse || status == .authorizedAlways {
            startLocationUpdatesSafely()
        }
    }

    func requestLocationIfNeeded() {
        let status = locationManager.authorizationStatus
        if status == .notDetermined {
            locationManager.requestWhenInUseAuthorization()
        } else if status == .authorizedWhenInUse || status == .authorizedAlways {
            startLocationUpdatesSafely()
        }
    }

    func requestNotificationIfNeeded() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }

    private func startLocationUpdatesSafely() {
        guard !didStartLocationUpdates else { return }
        didStartLocationUpdates = true
        locationManager.startUpdatingLocation()
        if CLLocationManager.headingAvailable() {
            locationManager.startUpdatingHeading()
        }
    }

    func updateSearch(_ query: String) {
        searchQuery = query
        if let loc = userLocation {
            completer.region = MKCoordinateRegion(
                center: loc.coordinate,
                latitudinalMeters: 25000,
                longitudinalMeters: 25000
            )
        }
        if query.trimmingCharacters(in: .whitespaces).count >= 2 {
            completer.queryFragment = query
        } else {
            searchResults = []
        }
    }

    func selectCompletion(_ completion: MKLocalSearchCompletion) async {
        let req = MKLocalSearch.Request(completion: completion)
        do {
            let res = try await MKLocalSearch(request: req).start()
            if let item = res.mapItems.first {
                destination = item
                selectedPlaceName = item.name ?? completion.title
                searchQuery = selectedPlaceName ?? ""
                searchResults = []
                await calculateRoute()
            }
        } catch {
            statusMessage = "Không tìm được tọa độ điểm đến."
        }
    }

    func calculateRoute() async {
        guard let dest = destination else { return }
        let req = MKDirections.Request()
        req.source = userLocation.map { MKMapItem(placemark: MKPlacemark(coordinate: $0.coordinate)) } ?? .forCurrentLocation()
        req.destination = dest
        req.transportType = transportMode.mkType
        req.requestsAlternateRoutes = false

        do {
            let res = try await MKDirections(request: req).calculate()
            guard let first = res.routes.first else {
                statusMessage = "Không có lộ trình phù hợp."
                return
            }
            route = first
            remainingDistance = first.distance
            let factor = transportMode == .motorbike ? 0.88 : 1.0
            remainingMinutes = max(1, Int((first.expectedTravelTime * factor) / 60))
            steps = first.steps.filter { !$0.instructions.isEmpty }.map { s in
                let coord = s.polyline.coordinate
                return NavStepInfo(
                    instruction: s.instructions,
                    distance: s.distance,
                    coordinate: coord,
                    symbol: arrowSymbol(for: s.instructions)
                )
            }
            currentStepIndex = 0
            lastAlertKey = ""
            if let rect = route?.polyline.boundingMapRect {
                cameraPosition = .rect(rect.insetBy(dx: -rect.size.width * 0.2, dy: -rect.size.height * 0.2))
            }
            statusMessage = nil
        } catch {
            statusMessage = "Lỗi tính đường: \(error.localizedDescription)"
        }
    }

    func startNavigation() {
        guard route != nil else { return }
        requestNotificationIfNeeded()
        isNavigating = true
        lastAlertKey = ""
        locationManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        locationManager.distanceFilter = batterySaver ? 10 : 5
        // Only enable background updates when Always or authorized on device with UIBackgroundModes
        if let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String],
           modes.contains("location") {
            locationManager.allowsBackgroundLocationUpdates = true
        }
        locationManager.pausesLocationUpdatesAutomatically = false
        if let loc = userLocation {
            cameraPosition = .camera(MapCamera(centerCoordinate: loc.coordinate, distance: 450, heading: headingDegrees, pitch: 45))
        }
        if let first = steps.first, bandForwardEnabled {
            sendBandNotification(title: "\(first.symbol) Bắt đầu đi", body: first.instruction, key: "start")
        }
    }

    func stopNavigation() {
        isNavigating = false
        locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        locationManager.distanceFilter = 20
        locationManager.allowsBackgroundLocationUpdates = false
        locationManager.pausesLocationUpdatesAutomatically = true
    }

    func recenter() {
        if let loc = userLocation {
            cameraPosition = .camera(MapCamera(centerCoordinate: loc.coordinate, distance: isNavigating ? 450 : 1200, heading: isNavigating ? headingDegrees : 0, pitch: isNavigating ? 45 : 0))
        } else {
            cameraPosition = .userLocation(fallback: .automatic)
        }
    }

    private func evaluateTurnGuidance(location: CLLocation) {
        guard isNavigating, !steps.isEmpty else { return }

        // Find closest upcoming step
        var bestIdx = currentStepIndex
        var bestDist = CLLocationDistance.greatestFiniteMagnitude
        for i in currentStepIndex..<steps.count {
            let stepLoc = CLLocation(latitude: steps[i].coordinate.latitude, longitude: steps[i].coordinate.longitude)
            let d = location.distance(from: stepLoc)
            if d < bestDist {
                bestDist = d
                bestIdx = i
            }
        }
        currentStepIndex = bestIdx
        let nextStep = steps[min(bestIdx, steps.count - 1)]
        let stepLoc = CLLocation(latitude: nextStep.coordinate.latitude, longitude: nextStep.coordinate.longitude)
        distanceToNextTurn = location.distance(from: stepLoc)

        if let destCoord = destination?.placemark.coordinate {
            let destLoc = CLLocation(latitude: destCoord.latitude, longitude: destCoord.longitude)
            remainingDistance = location.distance(from: destLoc)
            let speedMps = transportMode == .walk ? 1.4 : (transportMode == .car ? 9.5 : 8.2)
            remainingMinutes = max(1, Int((remainingDistance / speedMps) / 60))
            if remainingDistance < 30 {
                sendBandNotification(title: "🏁 Đã đến nơi", body: selectedPlaceName ?? "Điểm đến", key: "arrive")
                stopNavigation()
                return
            }
        }

        if bandForwardEnabled {
            let distText = distanceToNextTurn >= 1000
                ? String(format: "%.1fkm", distanceToNextTurn / 1000)
                : "\(Int(distanceToNextTurn / 5) * 5)m"

            if distanceToNextTurn <= 55 && distanceToNextTurn > 10 {
                sendBandNotification(title: "\(nextStep.symbol) \(distText) · Rẽ ngay", body: nextStep.instruction, key: "\(bestIdx)-50")
            } else if distanceToNextTurn <= 200 && distanceToNextTurn > 140 {
                sendBandNotification(title: "\(nextStep.symbol) \(distText)", body: nextStep.instruction, key: "\(bestIdx)-200")
            }
        }

        if isNavigating {
            cameraPosition = .camera(MapCamera(centerCoordinate: location.coordinate, distance: 420, heading: headingDegrees, pitch: 45))
        }
    }

    private func sendBandNotification(title: String, body: String, key: String) {
        guard lastAlertKey != key else { return }
        // Throttle minimum gap to avoid draining Mi Band vibration motor
        guard Date().timeIntervalSince(lastSentPacketTime) >= 3 else { return }
        lastAlertKey = key
        lastSentPacketTime = Date()

        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let req = UNNotificationRequest(identifier: "vaginator-\(key)", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
    }

    private func arrowSymbol(for instruction: String) -> String {
        let lower = instruction.lowercased()
        if lower.contains("trái") || lower.contains("left") { return "↰" }
        if lower.contains("phải") || lower.contains("right") { return "↱" }
        if lower.contains("quay đầu") || lower.contains("u-turn") { return "↶" }
        if lower.contains("vòng") || lower.contains("roundabout") { return "⟳" }
        return "↑"
    }

    func compactBLEPacketJSON() -> String {
        let step = steps.indices.contains(currentStepIndex) ? steps[currentStepIndex] : nil
        let lat = String(format: "%.5f", userLocation?.coordinate.latitude ?? 0)
        let lng = String(format: "%.5f", userLocation?.coordinate.longitude ?? 0)
        let hdg = Int(headingDegrees.rounded())
        let spd = Int(speedKmh.rounded())
        let dst = Int(distanceToNextTurn.rounded())
        let trn = (step?.symbol == "↰") ? "left" : (step?.symbol == "↱") ? "right" : "straight"
        let rd = String((step?.instruction ?? "").prefix(18)).replacingOccurrences(of: "\"", with: "")
        return "{\"lat\":\(lat),\"lng\":\(lng),\"hdg\":\(hdg),\"spd\":\(spd),\"trn\":\"\(trn)\",\"dst\":\(dst),\"rd\":\"\(rd)\",\"eta\":\(remainingMinutes)}"
    }
}

extension NavigationManager: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            if status == .authorizedWhenInUse || status == .authorizedAlways {
                self.startLocationUpdatesSafely()
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        Task { @MainActor in
            self.userLocation = loc
            if loc.speed >= 0 { self.speedKmh = loc.speed * 3.6 }
            if loc.course >= 0 { self.headingDegrees = loc.course }
            self.evaluateTurnGuidance(location: loc)
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
        let deg = newHeading.trueHeading >= 0 ? newHeading.trueHeading : newHeading.magneticHeading
        Task { @MainActor in
            if self.speedKmh < 4 {
                self.headingDegrees = deg
            }
        }
    }
}

extension NavigationManager: MKLocalSearchCompleterDelegate {
    nonisolated func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        let results = completer.results
        Task { @MainActor in
            self.searchResults = Array(results.prefix(6))
        }
    }

    nonisolated func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {}
}
