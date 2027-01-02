import SwiftUI
import MapKit
import UIKit

struct ContentView: View {
    @State private var selectedTab = 0

    var body: some View {
        TabView(selection: $selectedTab) {
            MapTabView()
                .tabItem {
                    Label("Bản đồ", systemImage: "map.fill")
                }
                .tag(0)

            BLEScannerTabView()
                .tabItem {
                    Label("Band 11 BLE", systemImage: "antenna.radiowaves.left.and.right")
                }
                .tag(1)
        }
        .tint(Color(red: 0.85, green: 0.15, blue: 0.11))
    }
}

struct MapTabView: View {
    @EnvironmentObject var nav: NavigationManager
    @EnvironmentObject var ble: BLEScannerManager
    @State private var showSteps = false

    var body: some View {
        ZStack(alignment: .bottom) {
            Map(position: $nav.cameraPosition) {
                UserAnnotation()
                if let dest = nav.destination {
                    Marker(nav.selectedPlaceName ?? "Điểm đến", coordinate: dest.placemark.coordinate)
                        .tint(Color(red: 0.85, green: 0.15, blue: 0.11))
                }
                if let route = nav.route {
                    MapPolyline(route.polyline)
                        .stroke(Color(red: 0.10, green: 0.45, blue: 0.91), lineWidth: 6)
                }
            }
            .mapStyle(.standard)
            .ignoresSafeArea()

            VStack(spacing: 8) {
                // Active Turn Banner or Search Bar
                if nav.isNavigating, nav.steps.indices.contains(nav.currentStepIndex) {
                    let step = nav.steps[nav.currentStepIndex]
                    HStack(spacing: 12) {
                        Text(step.symbol)
                            .font(.system(size: 28, weight: .bold))
                            .frame(width: 46, height: 46)
                            .background(.white.opacity(0.2))
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(formatDist(nav.distanceToNextTurn))
                                .font(.title2.bold())
                            Text(step.instruction)
                                .font(.caption.weight(.medium))
                                .lineLimit(2)
                        }
                        Spacer()
                        Button {
                            nav.stopNavigation()
                        } label: {
                            Image(systemName: "xmark")
                                .font(.subheadline.bold())
                                .frame(width: 32, height: 32)
                                .background(.white.opacity(0.22))
                                .clipShape(Circle())
                        }
                    }
                    .foregroundStyle(.white)
                    .padding(12)
                    .background(LinearGradient(colors: [Color(red: 0.05, green: 0.58, blue: 0.53), Color(red: 0.06, green: 0.46, blue: 0.43)], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .shadow(radius: 10, y: 4)
                    .padding(.horizontal, 12)
                } else {
                    VStack(spacing: 6) {
                        HStack(spacing: 8) {
                            Image(systemName: "magnifyingglass")
                                .foregroundStyle(.secondary)
                            TextField("Tìm đường, địa điểm...", text: Binding(
                                get: { nav.searchQuery },
                                set: { nav.updateSearch($0) }
                            ))
                            .font(.subheadline)
                            .autocorrectionDisabled()
                            if !nav.searchQuery.isEmpty {
                                Button {
                                    nav.updateSearch("")
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))

                        if !nav.searchResults.isEmpty {
                            ScrollView {
                                VStack(alignment: .leading, spacing: 0) {
                                    ForEach(nav.searchResults, id: \.self) { item in
                                        Button {
                                            Task { await nav.selectCompletion(item) }
                                        } label: {
                                            VStack(alignment: .leading, spacing: 2) {
                                                Text(item.title)
                                                    .font(.subheadline.weight(.semibold))
                                                    .foregroundStyle(.primary)
                                                Text(item.subtitle)
                                                    .font(.caption)
                                                    .foregroundStyle(.secondary)
                                            }
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 9)
                                        }
                                        Divider().padding(.leading, 12)
                                    }
                                }
                            }
                            .frame(maxHeight: 210)
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
                        }
                    }
                    .padding(.horizontal, 12)
                }

                Spacer()

                // Floating Live Band 11 Pill + Recenter Button
                HStack {
                    if ble.connectedDeviceName != nil {
                        HStack(spacing: 8) {
                            Circle()
                                .fill(Color.green)
                                .frame(width: 7, height: 7)
                            Text(ble.batteryPercent.map { "Band \($0)%" } ?? "Band 11")
                                .font(.caption.bold())
                            if let hr = ble.heartRateBpm {
                                Text("· \(hr) bpm")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.red)
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(.ultraThinMaterial, in: Capsule())
                        .shadow(radius: 4, y: 2)
                    }
                    Spacer()
                    Button {
                        nav.recenter()
                    } label: {
                        Image(systemName: "location.fill")
                            .font(.body.bold())
                            .foregroundStyle(Color(red: 0.10, green: 0.45, blue: 0.91))
                            .frame(width: 44, height: 44)
                            .background(.ultraThinMaterial, in: Circle())
                            .shadow(radius: 6, y: 2)
                    }
                }
                .padding(.horizontal, 14)

                // Bottom Liquid Glass Sheet
                VStack(spacing: 10) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(nav.selectedPlaceName ?? "Vaginator · Sẵn sàng")
                                .font(.headline)
                                .lineLimit(1)
                            if nav.route != nil {
                                Text("\(nav.remainingMinutes) phút · \(formatDist(nav.remainingDistance))")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.green)
                            } else {
                                Text("Tìm điểm đến để dẫn đường lên Mi Band 11")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        VStack(spacing: 0) {
                            Text("\(Int(nav.speedKmh))")
                                .font(.title3.bold())
                            Text("km/h")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(.black.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                    }

                    // Vehicle Mode Picker
                    HStack(spacing: 6) {
                        ForEach(TransportMode.allCases) { mode in
                            Button {
                                nav.transportMode = mode
                                Task { await nav.calculateRoute() }
                            } label: {
                                Label(mode.rawValue, systemImage: mode.icon)
                                    .font(.caption.weight(.semibold))
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 8)
                                    .background(nav.transportMode == mode ? Color.blue.opacity(0.14) : Color.black.opacity(0.05))
                                    .foregroundStyle(nav.transportMode == mode ? .blue : .primary)
                                    .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                        }
                    }

                    HStack(spacing: 12) {
                        Toggle("Gửi Mi Band", isOn: $nav.bandForwardEnabled)
                            .font(.caption.weight(.medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Toggle("Tiết kiệm pin", isOn: $nav.batterySaver)
                            .font(.caption.weight(.medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }

                    if nav.route != nil {
                        HStack(spacing: 8) {
                            Button {
                                nav.isNavigating ? nav.stopNavigation() : nav.startNavigation()
                            } label: {
                                Label(nav.isNavigating ? "Dừng dẫn đường" : "Bắt đầu đi", systemImage: nav.isNavigating ? "pause.fill" : "location.north.fill")
                                    .font(.subheadline.bold())
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 12)
                                    .background(nav.isNavigating ? Color.orange : Color(red: 0.85, green: 0.15, blue: 0.11))
                                    .foregroundStyle(.white)
                                    .clipShape(RoundedRectangle(cornerRadius: 14))
                            }
                            Button("Các rẽ") { showSteps.toggle() }
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 14)
                                .padding(.vertical, 12)
                                .background(.black.opacity(0.06), in: RoundedRectangle(cornerRadius: 14))
                        }
                    }

                    if let err = nav.statusMessage {
                        Text(err)
                            .font(.caption)
                            .foregroundStyle(.red)
                    }
                }
                .padding(14)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 26))
                .shadow(color: .black.opacity(0.1), radius: 14, y: 6)
                .padding(.horizontal, 10)
                .padding(.bottom, 8)
            }
            .padding(.top, 8)
        }
        .sheet(isPresented: $showSteps) {
            NavigationStack {
                List(nav.steps) { s in
                    HStack(spacing: 12) {
                        Text(s.symbol).font(.title3.bold()).frame(width: 28)
                        VStack(alignment: .leading) {
                            Text(s.instruction).font(.subheadline)
                            Text(formatDist(s.distance)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                .navigationTitle("Các bước rẽ")
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Đóng") { showSteps = false }
                    }
                }
            }
        }
    }

    private func formatDist(_ m: CLLocationDistance) -> String {
        if m >= 1000 { return String(format: "%.1f km", m / 1000) }
        return "\(max(0, Int(m / 5) * 5)) m"
    }
}

struct BLEScannerTabView: View {
    @EnvironmentObject var ble: BLEScannerManager
    @EnvironmentObject var nav: NavigationManager
    @State private var copied = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(ble.bluetoothStateText)
                                .font(.subheadline.bold())
                            Text("Mục tiêu: Xiaomi Smart Band 11 · M2616B1 (fw 4.200.086)")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Button(ble.isScanning ? "Dừng" : "Quét") {
                            ble.toggleScan()
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(ble.isScanning ? .orange : Color(red: 0.85, green: 0.15, blue: 0.11))
                    }
                    Text(ble.logText)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if ble.isUnauthorized {
                        Button("Mở Cài đặt để cấp quyền Bluetooth") {
                            if let url = URL(string: UIApplication.openSettingsURLString) {
                                UIApplication.shared.open(url)
                            }
                        }
                        .font(.caption.bold())
                    }
                }

                if let name = ble.connectedDeviceName {
                    Section("Trực tiếp từ \(name)") {
                        HStack(spacing: 16) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Pin Band 11")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                Text(ble.batteryPercent.map { "\($0)%" } ?? "Đang đọc...")
                                    .font(.title2.bold())
                                    .foregroundStyle(.green)
                            }
                            Divider().frame(height: 34)
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Nhịp tim")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                Text(ble.heartRateBpm.map { "\($0) bpm" } ?? "Chờ đo...")
                                    .font(.title2.bold())
                                    .foregroundStyle(.red)
                            }
                            Spacer()
                        }
                        .padding(.vertical, 4)
                    }

                    if ble.fe95Ready || ble.fdabReady {
                        Section("Kết nối trực tiếp FE95 / FDAB") {
                            TextField("Dán Auth Key (32 ký tự hex)", text: $ble.authKeyHex)
                                .font(.caption.monospaced())
                                .autocorrectionDisabled()
                                .textInputAutocapitalization(.never)
                            HStack(spacing: 8) {
                                Button("Bắt tay FE95") {
                                    ble.sendFE95AuthProbe()
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(Color(red: 0.85, green: 0.15, blue: 0.11))
                                Button("Gửi gói Nav thử") {
                                    ble.sendTestNavPacket(json: nav.compactBLEPacketJSON())
                                }
                                .buttonStyle(.bordered)
                            }
                        }
                    }

                    if !ble.packetLog.isEmpty {
                        Section("Gói tin BLE nhận được (\(ble.packetLog.count))") {
                            ForEach(ble.packetLog.prefix(8), id: \.self) { line in
                                Text(line)
                                    .font(.system(size: 10, design: .monospaced))
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }

                    Section("GATT Services của \(name)") {
                        if ble.discoveredServices.isEmpty {
                            Text("Đang đọc danh sách UUID...")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        } else {
                            ForEach(ble.discoveredServices) { svc in
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("SERVICE \(svc.uuid)")
                                        .font(.caption.monospaced().bold())
                                        .foregroundStyle(.blue)
                                    ForEach(svc.characteristics) { c in
                                        Text("  • \(c.uuid) [\(c.properties)]")
                                            .font(.caption2.monospaced())
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                .padding(.vertical, 2)
                            }
                        }
                        HStack {
                            Button(copied ? "Đã chép!" : "Sao chép báo cáo") {
                                UIPasteboard.general.string = ble.buildReportText()
                                copied = true
                                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { copied = false }
                            }
                            .buttonStyle(.borderedProminent)
                            Spacer()
                            Button("Ngắt kết nối", role: .destructive) {
                                ble.disconnect()
                            }
                        }
                    }
                }

                Section("Thiết bị tìm thấy (\(ble.devices.count))") {
                    if ble.devices.isEmpty {
                        Text("Chưa có thiết bị. Bấm Quét khi Mi Band 11 ở gần.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(ble.devices) { d in
                            Button {
                                ble.connect(to: d)
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        HStack(spacing: 6) {
                                            Text(d.name)
                                                .font(.subheadline.weight(d.isXiaomiHint ? .bold : .regular))
                                                .foregroundStyle(.primary)
                                            if d.isXiaomiHint {
                                                Text("XIAOMI")
                                                    .font(.system(size: 9, weight: .bold))
                                                    .padding(.horizontal, 6)
                                                    .padding(.vertical, 2)
                                                    .background(Color.orange.opacity(0.18))
                                                    .foregroundStyle(.orange)
                                                    .clipShape(Capsule())
                                            }
                                        }
                                        Text(d.serviceUUIDs.isEmpty ? d.id.uuidString : d.serviceUUIDs.joined(separator: ", "))
                                            .font(.caption2.monospaced())
                                            .foregroundStyle(.secondary)
                                            .lineLimit(1)
                                    }
                                    Spacer()
                                    Text("\(d.rssi) dBm")
                                        .font(.caption2.monospaced())
                                        .foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("BLE Scanner · Band 11")
            .onAppear {
                ble.prepareBluetoothIfNeeded()
            }
        }
    }
}
