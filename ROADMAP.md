# Kế hoạch triển khai BandMap trên iPhone 14 + Xiaomi Smart Band 11 (Quốc tế)

## Kiến trúc tổng thể
```text
iPhone 14 (SwiftUI App)                Xiaomi Smart Band 11 (Vela OS)
├─ Tìm đường & GPS live                ├─ Hiển thị mũi tên / khoảng cách / tên đường
├─ Apple MapKit (miễn phí)             ├─ Rung cảnh báo mốc 200m / 50m / Rẽ ngay
├─ Dynamic Island / Live Activity      └─ Chế độ siêu nhẹ (nền đen AMOLED, không lag)
└─ Đẩy dữ liệu gọn (< 110 bytes) ─── Bluetooth (BLE) / Notification ──►
```

## 3 cấp độ triển khai (làm dần từ dễ đến khó)

### Cấp 1 — Chạy ngay trên iPhone 14 + Mi Band 11 Quốc tế *(khuyên làm trước)*
- **Không cần máy Android phụ, không cần giải mã Bluetooth.**
- Build app **iOS SwiftUI (`.ipa`)** qua GitHub Actions (`macos-15-intel`) và cài lên iPhone 14 bằng **Sideloadly** (giống quy trình WinRemote).
- Dùng **Apple MapKit** (miễn phí, đường nhỏ/một chiều chuẩn hơn OSRM) + **Dynamic Island** khi chạy xe.
- Khi di chuyển tới gần khúc rẽ (`200m` → `50m` → `Rẽ ngay`), iPhone tự bắn **Local Notification** siêu gọn (ví dụ: `↰ 120m · Rẽ trái Nguyễn Huệ`) → **Mi Fitness** chuyển tiếp rung thẳng lên cổ tay Mi Band 11.

### Cấp 2 — Cài giao diện `.rpk` thật lên Mi Band 11 *(cần mượn Android 1 lần)*
- Mở thư mục [vela-app/](file:///C:/Users/icefr/.gemini/antigravity/scratch/BandMap/vela-app/) bằng **Xiaomi AIoT-IDE** trên Windows.
- Hoàn thiện giao diện `212 × 520` (màn hình đồng hồ cong + `% pin` + mũi tên lớn + bản đồ Canvas nhẹ + la bàn).
- Build ra file **`.rpk`**, mượn tạm máy Android nạp vào bộ nhớ band, sau đó chuyển lại ghép đôi với iPhone (`Settings > System > Connect new phone`).

### Cấp 3 — Liên kết Bluetooth 2 chiều trực tiếp trên iOS *(giống G Navigation / Gnavi)*
- Gắn module **BLE Scanner (`CoreBluetooth`)** vào app iOS để quét thực tế chiếc **Mi Band 11 Quốc tế** của bạn khi cầm trên tay.
- Kiểm tra Service/Characteristic UUID & cơ chế xác thực (auth key) theo tài liệu cộng đồng (Gadgetbridge / OpenMemeBand).
- Nếu kênh dữ liệu mở/giải mã được, truyền thẳng gói JSON `< 110 bytes` (xem [ble-protocol.md](file:///C:/Users/icefr/.gemini/antigravity/scratch/BandMap/vela-app/src/common/ble-protocol.md)) xuống app `.rpk` trên band theo thời gian thực.

---

## Quy tắc tối ưu pin (khi đeo cả ngày)
- **Trên Mi Band 11 (`vela-app`):**
  - Ưu tiên **màn hình Mũi tên nền đen AMOLED (`#000000`)** — điểm ảnh đen gần như không tốn điện.
  - Chỉ vẽ lại UI khi **đổi khoảng cách ≥ 10m**, **đổi góc ≥ 15°** hoặc **đổi khúc rẽ** (chống render thừa).
  - **Tự giảm sáng** khi đi thẳng xa (`> 250m`), tự sáng rõ khi sắp rẽ (`≤ 200m`).
  - **Rung ngắn đúng 1 nhịp** ở mốc `200m` và `50m`.
- **Trên iPhone 14 (SwiftUI):**
  - Chỉ bật GPS chính xác cao (`kCLLocationAccuracyBestForNavigation`) khi đang dẫn đường; dừng ngay khi kết thúc chuyến đi.
  - Chỉ bắn gói BLE khi dữ liệu thực sự thay đổi (giảm tải Bluetooth & CPU cả 2 thiết bị).

## Thông tin thiết bị thực tế của user
- **Thiết bị:** `Xiaomi Smart Band 11` (bản Quốc tế)
- **Model:** `M2616B1`
- **Firmware:** `4.200.086`
*(Không lưu Serial/MAC vào repo công khai để bảo mật.)*

## Checklist chuẩn bị khi có đồng hồ trên tay
- [x] Ghi lại chính xác **mã model (`M2616B1`) & phiên bản firmware (`4.200.086`)** trong Mi Fitness.
- [ ] Bật quyền **Bluetooth**, **Vị trí chính xác**, **Làm mới nền** và **Thông báo** cho app BandMap trên iPhone.
- [ ] Cài sẵn **Xiaomi AIoT-IDE** trên Windows (nếu muốn tự build `.rpk`).
- [ ] Chuẩn bị 1 máy Android phụ (chỉ cần khi muốn nạp `.rpk` theo Cấp 2).
- [ ] Chạy thử bản **Cấp 1 (`.ipa`)** ngoài đường thật trước khi nâng cấp lên Cấp 2/3.
