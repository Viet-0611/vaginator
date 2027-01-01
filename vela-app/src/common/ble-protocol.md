# BandMap — Giao thức đồng bộ gọn nhẹ (iPhone / Android → Xiaomi Smart Band 11)

Gói tin JSON tối ưu cho BLE / `@system.interconnect` (< 110 bytes, không gửi ảnh bản đồ nặng để tránh lag):

```json
{
  "lat": 10.77251,
  "lng": 106.69802,
  "hdg": 62,
  "spd": 35,
  "trn": "right",
  "dst": 120,
  "rd": "Lê Duẩn",
  "eta": 11
}
```

## Ý nghĩa các trường
| Khóa | Kiểu | Mô tả |
|---|---|---|
| `lat`, `lng` | float | Tọa độ hiện tại (5 chữ số thập phân ≈ độ chính xác 1.1m) |
| `hdg` | int | Góc hướng di chuyển `0..359` (0 = Bắc, xoay bản đồ heading-up) |
| `spd` | int | Tốc độ km/h |
| `trn` | string | Mã rẽ (`straight`, `left`, `right`, `slight-left`, `slight-right`, `uturn`, `roundabout`, `arrive`) |
| `dst` | int | Khoảng cách tới khúc rẽ tiếp theo (mét) |
| `rd` | string | Tên đường (cắt tối đa 18 ký tự để hiển thị vừa màn hình 212px) |
| `eta` | int | Thời gian dự kiến còn lại (phút) |

## Cách mở bằng AIoT-IDE (khi có máy / cài AIoT-IDE)
1. Mở thư mục `vela-app/` trong **Xiaomi AIoT-IDE**.
2. Chọn thiết bị mục tiêu dạng **Watch / Band (212×520)**.
3. Build xuất file `.rpk` và nạp lên thiết bị (hoặc chạy trên trình giả lập của AIoT-IDE).
