import {ESPLoader, Transport} from './vendor/esptool-js-0.6.0.js';

const FLASH_SIZE = 4 * 1024 * 1024;
const FRAME_BYTES = 5624;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let loader = null;
let loaderTransport = null;
let selectedPort = null;
let runtimePort = null;

function supported() {
  return 'serial' in navigator && window.isSecureContext;
}

async function choosePort() {
  if (!supported()) throw Error('请使用桌面版 Chrome 或 Edge 打开此页面');
  if (selectedPort) return selectedPort;
  const granted = await navigator.serial.getPorts();
  selectedPort = granted.find(port => port.getInfo().usbVendorId === 0x303a) || null;
  if (!selectedPort) selectedPort = await navigator.serial.requestPort({filters: [{usbVendorId: 0x303a}]});
  return selectedPort;
}

async function disconnectLoader(reset = false) {
  if (!loaderTransport) return;
  try { if (reset && loader) await loader.after('hard_reset'); } catch {}
  try { await loaderTransport.disconnect(); } catch {}
  loader = null;
  loaderTransport = null;
}

async function connectLoader(onLog = () => {}) {
  if (runtimePort?.readable) {
    try { await runtimePort.close(); } catch {}
    runtimePort = null;
  }
  if (loader) return loader;
  const port = await choosePort();
  loaderTransport = new Transport(port, true);
  loader = new ESPLoader({
    transport: loaderTransport,
    baudrate: 460800,
    terminal: {clean() {}, writeLine: onLog, write: onLog},
    debugLogging: false,
  });
  const chip = await loader.main();
  if (!String(chip).includes('ESP32-C3')) {
    await disconnectLoader(true);
    throw Error(`设备型号不匹配：${chip}`);
  }
  return loader;
}

async function backupOriginal(onProgress = () => {}) {
  const device = await connectLoader();
  const data = await device.readFlash(0, FLASH_SIZE, (_packet, progress, total) => onProgress(progress / total));
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength !== FLASH_SIZE) throw Error('备份大小校验失败');
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(value => value.toString(16).padStart(2, '0')).join('');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'}));
  link.download = `inkcanvas-original-${new Date().toISOString().slice(0, 10)}.bin`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return {ok: true, sha256: digest, bytes: FLASH_SIZE, file: link.download, browser: true};
}

async function fetchBinary(path) {
  const response = await fetch(path);
  if (!response.ok) throw Error(`固件文件缺失：${path}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function installFirmware(onProgress = () => {}) {
  const device = await connectLoader();
  const [bootloader, partitions, application] = await Promise.all([
    fetchBinary('./firmware/bootloader.bin'),
    fetchBinary('./firmware/partition-table.bin'),
    fetchBinary('./firmware/inkcanvas.bin'),
  ]);
  await device.writeFlash({
    fileArray: [
      {data: bootloader, address: 0x0000},
      {data: partitions, address: 0x8000},
      {data: application, address: 0x10000},
    ],
    flashMode: 'dio', flashFreq: '80m', flashSize: '4MB', eraseAll: false, compress: true,
    reportProgress: (_index, written, total) => onProgress(written / total),
  });
  await disconnectLoader(true);
  selectedPort = null;
  await new Promise(resolve => setTimeout(resolve, 1800));
  return {ok: true};
}

async function ensureRuntimePort() {
  if (loader) await disconnectLoader(true);
  if (runtimePort?.readable && runtimePort?.writable) return runtimePort;
  runtimePort = await choosePort();
  if (!runtimePort.readable) await runtimePort.open({baudRate: 115200, bufferSize: 32768});
  return runtimePort;
}

async function runtimeCommand(command, payload = new Uint8Array(), timeout = 15000) {
  const port = await ensureRuntimePort();
  const writer = port.writable.getWriter();
  const reader = port.readable.getReader();
  let timer;
  try {
    await writer.write(encoder.encode(command + '\n'));
    if (payload.byteLength) await writer.write(payload);
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('USB 设备响应超时')), timeout); });
    let buffered = '';
    while (true) {
      const {value, done} = await Promise.race([reader.read(), deadline]);
      if (done) throw Error('USB 连接已断开');
      buffered += decoder.decode(value, {stream: true});
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop() || '';
      for (const line of lines) {
        const marker = line.indexOf('INKCANVAS:');
        if (marker < 0) continue;
        const response = JSON.parse(line.slice(marker + 10));
        if (response.type === 'error') throw Error(response.error || '设备拒绝了操作');
        return response;
      }
    }
  } catch (error) {
    if (String(error.message).includes('超时')) {
      try { await reader.cancel(); } catch {}
    }
    throw error;
  } finally {
    clearTimeout(timer);
    writer.releaseLock();
    try { reader.releaseLock(); } catch {}
  }
}

async function runtimeFetch(path, options = {}) {
  const body = options.body instanceof Uint8Array ? options.body :
    options.body instanceof ArrayBuffer ? new Uint8Array(options.body) :
    typeof options.body === 'string' ? encoder.encode(options.body) : new Uint8Array();
  let response;
  if (path === '/api/status') response = await runtimeCommand('INKCANVAS_DEVICE');
  else if (path.startsWith('/api/frame?id=')) {
    const id = decodeURIComponent(path.split('=')[1] || '');
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(id) || body.byteLength !== FRAME_BYTES) throw Error('画面数据不正确');
    response = await runtimeCommand(`INKCANVAS_FRAME ${id} ${body.byteLength}`, body);
  } else if (path === '/api/playlist') response = await runtimeCommand(`INKCANVAS_PLAYLIST ${body.byteLength}`, body);
  else throw Error('USB 接口不存在');
  return new Response(JSON.stringify(response), {status: 200, headers: {'Content-Type': 'application/json'}});
}

window.InkSerial = {supported: supported(), backupOriginal, installFirmware, runtimeFetch};
