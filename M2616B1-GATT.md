# Xiaomi Smart Band 11 (`M2616B1` / fw `4.200.086`) — Real BLE GATT Map

Captured directly on `iPhone 14` (`iOS 27.3`) via **Vaginator BLE Scanner (`v1.0.1`)**.

```text
Device: Xiaomi Smart Band 11 77B9

SERVICE FE95  (Xiaomi MiOT / Auth & Encrypted Session)
  CHAR 0050 [R]
  CHAR 005E [WNR,N]
  CHAR 005F [WNR,N]

SERVICE FDAB  (Xiaomi Wearable Protobuf / Mass Data / App Transfer)
  CHAR 0001 [R]
  CHAR 0002 [WNR,N]
  CHAR 0003 [WNR,N]
  CHAR 0004 [R,N]

SERVICE FD2D  (Xiaomi HyperConnect / Fast-Pair / Interconnect)
  CHAR 0000CF07-0000-0000-0000-000000000000 [WNR,N]
  CHAR 0000CF08-0000-0000-0000-000000000000 [WNR,N]

SERVICE 3802  (Xiaomi Proprietary Control/Sensor)
  CHAR 4A02 [R,W,N]

SERVICE CC353442-BE58-4EA2-876E-11D8D6976366  (Custom Vendor Service)
  CHAR C551C36A-0377-4A29-9657-74FFB655A188 [R,W,N]

SERVICE 180F  (Standard Battery Service)
  CHAR 2A19 [R,N]   -> Battery Level (%)

SERVICE 180D  (Standard Heart Rate Service)
  CHAR 2A37 [N]     -> Heart Rate Measurement

SERVICE 180A  (Standard Device Information Service)
  CHAR 2A50 [R]     -> PnP ID
```

## Ghi chú phát triển tiếp theo (Cách 3 — kiểu Gnavi)
- **`180F/2A19` (`% pin`)** và **`180D/2A37` (`nhịp tim`)** là service chuẩn Bluetooth SIG — có thể đọc thẳng từ `Vaginator` trên iOS.
- **`FE95`**, **`FDAB`**, **`FD2D`** là các kênh độc quyền của Xiaomi (dùng cho xác thực `auth key`, truyền file `.rpk`/`.bin` và gửi gói interconnect).
- Bước tiếp theo để cài **`Vaginator.rpk`** lên band: build `vela-app/` bằng **Xiaomi AIoT-IDE** và đối chiếu giao thức `FE95`/`FDAB` với các dự án mở (Gadgetbridge / OpenMemeBand).
