import SwiftUI
import CoreBluetooth

struct DiscoveredDevice: Identifiable {
    let id: UUID
    let peripheral: CBPeripheral
    var name: String
    var rssi: Int
    var serviceUUIDs: [String]
    var isXiaomiHint: Bool
}

struct DiscoveredServiceInfo: Identifiable {
    let id: String
    let uuid: String
    var characteristics: [DiscoveredCharInfo]
}

struct DiscoveredCharInfo: Identifiable {
    let id: String
    let uuid: String
    let properties: String
}

@MainActor
final class BLEScannerManager: NSObject, ObservableObject {
    @Published var bluetoothStateText: String = "Đang khởi tạo..."
    @Published var isScanning: Bool = false
    @Published var devices: [DiscoveredDevice] = []
    @Published var connectedDeviceName: String?
    @Published var batteryPercent: Int?
    @Published var heartRateBpm: Int?
    @Published var authKeyHex: String = UserDefaults.standard.string(forKey: "vaginator_auth_key") ?? "" {
        didSet {
            UserDefaults.standard.set(authKeyHex.trimmingCharacters(in: .whitespacesAndNewlines), forKey: "vaginator_auth_key")
        }
    }
    @Published var fe95Ready: Bool = false
    @Published var fdabReady: Bool = false
    @Published var discoveredServices: [DiscoveredServiceInfo] = []
    @Published var packetLog: [String] = []
    @Published var logText: String = "Nhấn Quét để tìm Xiaomi Smart Band 11 (M2616B1)."
    @Published var isUnauthorized: Bool = false

    private var central: CBCentralManager?
    private var activePeripheral: CBPeripheral?
    private var fe95WriteChar: CBCharacteristic?   // 005F
    private var fe95NotifyChar: CBCharacteristic?  // 005E
    private var fdabCmdChar: CBCharacteristic?     // 0002
    private var fdabBulkChar: CBCharacteristic?    // 0003

    override init() {
        super.init()
        // Lazy-initialize CBCentralManager ONLY when user opens BLE Scanner tab / taps Scan!
        // Prevents simultaneous permission crash on iOS launch.
    }

    func prepareBluetoothIfNeeded() {
        if central == nil {
            central = CBCentralManager(delegate: self, queue: nil)
        }
    }

    func toggleScan() {
        prepareBluetoothIfNeeded()
        guard let central else { return }
        if isScanning {
            central.stopScan()
            isScanning = false
            logText = "Đã dừng quét (\(devices.count) thiết bị)."
            return
        }
        guard central.state == .poweredOn else {
            if central.state == .unauthorized {
                logText = "Vaginator chưa được cấp quyền Bluetooth. Bấm nút Mở Cài đặt ở trên để bật."
            } else {
                logText = "Hãy bật Bluetooth trong Cài đặt iPhone."
            }
            return
        }
        devices = []
        discoveredServices = []
        isScanning = true
        logText = "Đang quét thiết bị BLE xung quanh..."

        // Check already connected wearables first (Mi Fitness holds Xiaomi Band connection!)
        let knownServiceUUIDs: [CBUUID] = [
            CBUUID(string: "FEE0"),
            CBUUID(string: "FEE1"),
            CBUUID(string: "180D"),
            CBUUID(string: "180F"),
            CBUUID(string: "FDAB")
        ]
        let connected = central.retrieveConnectedPeripherals(withServices: knownServiceUUIDs)
        for p in connected {
            upsertDevice(p, rssi: -45, advServices: knownServiceUUIDs.map(\.uuidString), note: "Đã kết nối")
        }

        central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
    }

    func connect(to device: DiscoveredDevice) {
        guard let central else { return }
        central.stopScan()
        isScanning = false
        discoveredServices = []
        activePeripheral = device.peripheral
        activePeripheral?.delegate = self
        logText = "Đang kết nối tới \(device.name)..."
        central.connect(device.peripheral, options: nil)
    }

    func disconnect() {
        guard let central, let p = activePeripheral else { return }
        central.cancelPeripheralConnection(p)
        activePeripheral = nil
        fe95WriteChar = nil
        fe95NotifyChar = nil
        fdabCmdChar = nil
        fdabBulkChar = nil
        fe95Ready = false
        fdabReady = false
        connectedDeviceName = nil
        batteryPercent = nil
        heartRateBpm = nil
        logText = "Đã ngắt kết nối."
    }

    func sendFE95AuthProbe() {
        guard let p = activePeripheral, let ch = fe95WriteChar else {
            logText = "Chưa tìm thấy kênh FE95/005F để gửi."
            return
        }
        let cleanKey = authKeyHex.trimmingCharacters(in: .whitespacesAndNewlines)
        guard cleanKey.count == 32, let _ = dataFromHex(cleanKey) else {
            logText = "Auth Key cần đúng 32 ký tự hex."
            return
        }
        let probe: [UInt8] = [0x00, 0x00, 0x00, 0x03, 0x04, 0x00]
        writeHex(bytes: probe, to: ch, peripheral: p, label: "TX FE95 AuthInit")
        logText = "Đã gửi gói bắt tay FE95/005F — xem phản hồi RX bên dưới!"
    }

    func sendTestNavPacket(json: String) {
        guard let p = activePeripheral else {
            logText = "Chưa kết nối Band 11."
            return
        }
        let target = fdabCmdChar ?? fe95WriteChar
        guard let ch = target, let data = json.data(using: .utf8) else {
            logText = "Không có kênh ghi BLE sẵn sàng."
            return
        }
        let type: CBCharacteristicWriteType = ch.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse
        p.writeValue(data, for: ch, type: type)
        let cu = ch.uuid.uuidString.uppercased()
        packetLog.insert("TX [\(cu)] \(data.count)B JSON", at: 0)
        logText = "Đã bắn gói dẫn đường \(data.count)B qua \(cu)!"
    }

    private func writeHex(bytes: [UInt8], to ch: CBCharacteristic, peripheral: CBPeripheral, label: String) {
        let data = Data(bytes)
        let type: CBCharacteristicWriteType = ch.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse
        peripheral.writeValue(data, for: ch, type: type)
        let hex = bytes.map { String(format: "%02X", $0) }.joined(separator: " ")
        packetLog.insert("\(label): \(hex)", at: 0)
    }

    private func dataFromHex(_ hex: String) -> Data? {
        let s = hex.replacingOccurrences(of: " ", with: "")
        guard s.count % 2 == 0 else { return nil }
        var bytes: [UInt8] = []
        bytes.reserveCapacity(s.count / 2)
        var i = s.startIndex
        while i < s.endIndex {
            let next = s.index(i, offsetBy: 2)
            guard let b = UInt8(s[i..<next], radix: 16) else { return nil }
            bytes.append(b)
            i = next
        }
        return Data(bytes)
    }

    func buildReportText() -> String {
        var lines: [String] = []
        lines.append("=== Vaginator BLE Report v1.0.2 (M2616B1 / fw 4.200.086) ===")
        lines.append("Device: \(connectedDeviceName ?? "Chưa kết nối")")
        if let b = batteryPercent { lines.append("Battery: \(b)%") }
        if let hr = heartRateBpm { lines.append("HeartRate: \(hr) bpm") }
        for svc in discoveredServices {
            lines.append("SERVICE \(svc.uuid)")
            for c in svc.characteristics {
                lines.append("  CHAR \(c.uuid) [\(c.properties)]")
            }
        }
        if !packetLog.isEmpty {
            lines.append("--- Recent RX Packets ---")
            lines.append(contentsOf: packetLog.prefix(15))
        }
        return lines.joined(separator: "\n")
    }

    private func upsertDevice(_ p: CBPeripheral, rssi: Int, advServices: [String], note: String? = nil) {
        let rawName = p.name ?? "Không tên"
        let upper = rawName.uppercased()
        let isXiaomi = upper.contains("XIAOMI") || upper.contains("BAND") || upper.contains("MI ") || upper.contains("M2616")
            || advServices.contains { $0.uppercased().contains("FEE0") || $0.uppercased().contains("FDAB") }

        let displayName = note != nil ? "\(rawName) (\(note!))" : rawName
        if let idx = devices.firstIndex(where: { $0.id == p.identifier }) {
            devices[idx].rssi = rssi
            devices[idx].serviceUUIDs = Array(Set(devices[idx].serviceUUIDs + advServices))
            devices[idx].isXiaomiHint = devices[idx].isXiaomiHint || isXiaomi
        } else {
            devices.append(DiscoveredDevice(
                id: p.identifier,
                peripheral: p,
                name: displayName,
                rssi: rssi,
                serviceUUIDs: advServices,
                isXiaomiHint: isXiaomi
            ))
        }
        devices.sort { ($0.isXiaomiHint ? 1 : 0, $0.rssi) > ($1.isXiaomiHint ? 1 : 0, $1.rssi) }
    }

    private func propsString(_ p: CBCharacteristicProperties) -> String {
        var out: [String] = []
        if p.contains(.read) { out.append("R") }
        if p.contains(.write) { out.append("W") }
        if p.contains(.writeWithoutResponse) { out.append("WNR") }
        if p.contains(.notify) { out.append("N") }
        if p.contains(.indicate) { out.append("I") }
        return out.isEmpty ? "-" : out.joined(separator: ",")
    }
}

extension BLEScannerManager: CBCentralManagerDelegate {
    nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) {
        let st = central.state
        Task { @MainActor in
            switch st {
            case .poweredOn:
                self.isUnauthorized = false
                self.bluetoothStateText = "Bluetooth Sẵn sàng"
            case .poweredOff:
                self.isUnauthorized = false
                self.bluetoothStateText = "Bluetooth đang tắt — hãy bật trong Cài đặt iPhone"
            case .unauthorized:
                self.isUnauthorized = true
                self.bluetoothStateText = "Chưa cấp quyền Bluetooth cho Vaginator"
                self.logText = "Hãy cấp quyền Bluetooth để quét Xiaomi Smart Band 11."
            case .unsupported:
                self.isUnauthorized = false
                self.bluetoothStateText = "Thiết bị không hỗ trợ Bluetooth LE"
            default:
                self.bluetoothStateText = "Đang kiểm tra Bluetooth..."
            }
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
        let uuids = (advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID])?.map(\.uuidString) ?? []
        let rssiVal = RSSI.intValue
        Task { @MainActor in
            self.upsertDevice(peripheral, rssi: rssiVal, advServices: uuids)
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        Task { @MainActor in
            self.connectedDeviceName = peripheral.name ?? peripheral.identifier.uuidString
            self.logText = "Đã kết nối \(self.connectedDeviceName ?? "") · Đang đọc Services..."
            peripheral.discoverServices(nil)
        }
    }

    nonisolated func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        let msg = error?.localizedDescription ?? "Lỗi không rõ"
        Task { @MainActor in
            self.logText = "Kết nối thất bại: \(msg)"
        }
    }
}

extension BLEScannerManager: CBPeripheralDelegate {
    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let services = peripheral.services else { return }
        Task { @MainActor in
            self.discoveredServices = services.map { DiscoveredServiceInfo(id: $0.uuid.uuidString, uuid: $0.uuid.uuidString, characteristics: []) }
            self.logText = "Tìm thấy \(services.count) Services. Đang đọc Characteristics..."
            for s in services { peripheral.discoverCharacteristics(nil, for: s) }
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let chars = service.characteristics else { return }
        let svcId = service.uuid.uuidString
        for c in chars {
            let cu = c.uuid.uuidString.uppercased()
            let su = svcId.uppercased()
            // Read & subscribe real Battery Level (180F/2A19) and Heart Rate (180D/2A37)
            if cu == "2A19" {
                if c.properties.contains(.read) { peripheral.readValue(for: c) }
                if c.properties.contains(.notify) { peripheral.setNotifyValue(true, for: c) }
            } else if cu == "2A37" {
                if c.properties.contains(.notify) { peripheral.setNotifyValue(true, for: c) }
            } else if cu == "2A50" && c.properties.contains(.read) {
                peripheral.readValue(for: c)
            } else if su == "FE95" {
                if c.properties.contains(.notify) { peripheral.setNotifyValue(true, for: c) }
                if cu == "005F" { Task { @MainActor in self.fe95WriteChar = c; self.fe95Ready = true } }
                if cu == "005E" { Task { @MainActor in self.fe95NotifyChar = c } }
            } else if su == "FDAB" {
                if c.properties.contains(.notify) { peripheral.setNotifyValue(true, for: c) }
                if cu == "0002" { Task { @MainActor in self.fdabCmdChar = c; self.fdabReady = true } }
                if cu == "0003" { Task { @MainActor in self.fdabBulkChar = c } }
            } else if su == "FD2D" && c.properties.contains(.notify) {
                peripheral.setNotifyValue(true, for: c)
            }
        }
        Task { @MainActor in
            if let idx = self.discoveredServices.firstIndex(where: { $0.id == svcId }) {
                self.discoveredServices[idx].characteristics = chars.map {
                    DiscoveredCharInfo(id: $0.uuid.uuidString, uuid: $0.uuid.uuidString, properties: self.propsString($0.properties))
                }
            }
            self.logText = "Đã kết nối & lắng nghe Pin / Nhịp tim / Notify từ M2616B1!"
        }
    }

    nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil, let data = characteristic.value, !data.isEmpty else { return }
        let cu = characteristic.uuid.uuidString.uppercased()
        let bytes = [UInt8](data)
        let hex = bytes.map { String(format: "%02X", $0) }.joined(separator: " ")

        Task { @MainActor in
            if cu == "2A19", let first = bytes.first {
                self.batteryPercent = Int(first)
            } else if cu == "2A37", bytes.count >= 2 {
                let is16Bit = (bytes[0] & 0x01) != 0
                if is16Bit && bytes.count >= 3 {
                    self.heartRateBpm = Int(UInt16(bytes[1]) | (UInt16(bytes[2]) << 8))
                } else {
                    self.heartRateBpm = Int(bytes[1])
                }
            }
            self.packetLog.insert("[\(cu)] \(hex)", at: 0)
            if self.packetLog.count > 25 {
                self.packetLog.removeLast(self.packetLog.count - 25)
            }
        }
    }
}
