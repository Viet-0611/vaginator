import { connectAstroboxWeb } from "@astrobox/plugin-v5/web";

const byId = (id) => document.getElementById(id);
const logEl = byId("log");
let seq = 0;
let demoTimer = null;
let demoStep = 0;

function log(msg) {
  const time = new Date().toLocaleTimeString("vi-VN");
  logEl.textContent = `[${time}] ${msg}\n` + logEl.textContent;
}

// Khung bản đồ vector heading-up 212x520: tuyến chính + đường phụ (tọa độ pixel),
// HUD rẽ/ETA/còn lại/tốc độ. progress 0..1 = tiến gần điểm rẽ.
function buildFrame(progress) {
  seq += 1;
  const shift = Math.round(progress * 190); // tuyến trôi xuống khi tiến gần
  const dist = Math.max(0, Math.round(400 * (1 - progress)));
  const route = [
    [106, 520], [106, 430], [104, 360], [106, 300],
    [118, 252 - shift], [150, 218 - shift], [196, 206 - shift], [212, 204 - shift],
  ].filter((p) => p[1] > 40);
  const roads = [
    [[20, 520], [52, 400], [86, 300], [120, 210 - shift], [170, 120 - shift]],
    [[196, 520], [168, 410], [150, 320], [158, 230 - shift], [150, 130 - shift]],
    [[0, 330 - Math.round(shift / 2)], [70, 318 - Math.round(shift / 2)], [150, 306 - Math.round(shift / 2)], [212, 300 - Math.round(shift / 2)]],
    [[40, 150 - shift], [100, 168 - shift], [180, 150 - shift]],
  ].map((rd) => rd.filter((p) => p[1] > 30)).filter((rd) => rd.length > 1);
  return {
    t: "nav", seq,
    r: route, d: roads,
    turn: dist === 0 ? "arrive" : "right",
    dist, road: "Đường thử nghiệm",
    eta: 12, rem: Math.max(0, Math.round((3.4 - progress * 0.4) * 10) / 10),
    spd: dist === 0 ? 0 : 28,
  };
}

async function start() {
  const web = connectAstroboxWeb();
  web.on("band.reply", (m) => log("Band trả lời: " + JSON.stringify(m)));
  web.on("devices.changed", () => refreshDevices(web).catch(() => {}));
  await web.ready;
  log("Plugin đã sẵn sàng.");

  async function refreshDevices() {
    const list = await web.request("devices.list");
    const sel = byId("device");
    sel.innerHTML = "";
    (list || []).forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d.addr;
      opt.textContent = d.name || "Band";
      sel.appendChild(opt);
    });
    log(list && list.length ? `Thấy ${list.length} band đang kết nối.` : "Chưa thấy band nào kết nối. Kết nối band trong AstroBox trước nhé.");
  }
  const addr = () => byId("device").value;

  byId("refresh").onclick = () => refreshDevices().catch((e) => log("Lỗi: " + e.message));
  byId("launch").onclick = async () => {
    try {
      const r = await web.request("nav.launch", { addr: addr() });
      log("Đã mở " + r.appName + " trên band.");
    } catch (e) { log("Lỗi mở app: " + e.message); }
  };
  byId("sendOne").onclick = async () => {
    try {
      const frame = buildFrame(0.5);
      const r = await web.request("nav.send", { addr: addr(), frame });
      log(`Đã gửi khung #${r.seq} (${r.bytes} bytes), còn ${frame.dist} m. Chờ band ack…`);
    } catch (e) { log("Lỗi gửi: " + e.message); }
  };
  byId("demo").onclick = () => {
    if (demoTimer) {
      clearInterval(demoTimer);
      demoTimer = null;
      byId("demo").textContent = "3. Chạy demo di chuyển (1 khung/giây)";
      log("Đã dừng demo.");
      return;
    }
    demoStep = 0;
    byId("demo").textContent = "Dừng demo";
    log("Demo bắt đầu: tiến gần điểm rẽ trong ~20 giây.");
    demoTimer = setInterval(async () => {
      demoStep += 1;
      const progress = Math.min(1, demoStep / 20);
      try {
        const frame = buildFrame(progress);
        await web.request("nav.send", { addr: addr(), frame });
        log(`Khung #${frame.seq}: còn ${frame.dist} m`);
      } catch (e) {
        log("Lỗi demo: " + e.message);
        clearInterval(demoTimer);
        demoTimer = null;
        byId("demo").textContent = "3. Chạy demo di chuyển (1 khung/giây)";
      }
      if (progress >= 1) {
        clearInterval(demoTimer);
        demoTimer = null;
        byId("demo").textContent = "3. Chạy demo di chuyển (1 khung/giây)";
        log("Demo xong: đã đến nơi.");
      }
    }, 1000);
  };
  byId("gps").onclick = () => {
    if (!navigator.geolocation) {
      log("GPS: plugin KHÔNG có navigator.geolocation.");
      return;
    }
    log("GPS: đang xin vị trí…");
    navigator.geolocation.getCurrentPosition(
      (pos) => log(`GPS OK: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)} (±${Math.round(pos.coords.accuracy)} m)`),
      (err) => log(`GPS lỗi (${err.code}): ${err.message}`),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  await refreshDevices();
}

start().catch((e) => log("Không kết nối được plugin: " + e.message));
