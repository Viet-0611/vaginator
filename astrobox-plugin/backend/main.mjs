// Vaginator Nav Test — AstroBox plugin backend (API level 5).
// Sends nav frames (JSON) to the Vaginator quick app on the band over
// interconnect, and forwards band replies (ack) to the web UI.
const packageName = "com.viet.vaginator";
let target = null;

function ensureOnline(host, addr) {
  const online = host.device.getConnectedDeviceList();
  if (!addr || !online.some((d) => d.addr === addr)) {
    throw new Error("Band chua ket noi trong AstroBox. Ket noi band truoc roi thu lai.");
  }
}

export function onWebRequest(method, payload, host) {
  if (method === "devices.list") {
    return host.device.getConnectedDeviceList();
  }

  if (method === "nav.launch") {
    const addr = payload?.addr;
    ensureOnline(host, addr);
    host.register.registerInterconnectRecv(addr, packageName);
    target = addr;
    const apps = host.thirdpartyapp.getThirdpartyAppList(addr) || [];
    const app = apps.find((a) => a.packageName === packageName);
    if (!app) {
      throw new Error("Khong thay Vaginator tren band. Cai Vaginator-nav.rpk truoc.");
    }
    host.thirdpartyapp.launchQa(addr, app, "pages/index");
    return { launched: true, appName: app.appName || "Vaginator" };
  }

  if (method === "nav.send") {
    const addr = payload?.addr;
    const frame = payload?.frame;
    ensureOnline(host, addr);
    if (!frame || typeof frame !== "object") throw new Error("Frame khong hop le");
    host.register.registerInterconnectRecv(addr, packageName);
    target = addr;
    const text = JSON.stringify(frame);
    host.interconnect.sendQaicMessage(addr, packageName, text);
    return { sent: true, bytes: text.length, seq: frame.seq };
  }

  throw new Error("Unknown method: " + method);
}

export function onEvent(kind, event, host) {
  if (kind === "device-action") {
    if (event.action === "disconnected" && event.addr === target) target = null;
    host.emit("devices.changed", null);
    return;
  }
  if (kind !== "interconnect-message") return;
  if (event.pkgName !== packageName) return;
  let message = null;
  try {
    message = JSON.parse(event.payloadText);
  } catch (e) {
    message = { type: "raw", text: String(event.payloadText || "").slice(0, 200) };
  }
  host.emit("band.reply", message);
}
