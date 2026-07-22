# InkCanvas · 墨页工作室

一套面向 ESP32-C3 电子纸设备的浏览器端内容编辑与推送系统。

通过 Web Serial 直连 USB 即可完成固件备份、刷写和日常画面同步——无需安装任何本地软件，打开 Chrome / Edge 就能用。

---

## 硬件要求

| 项目 | 规格 |
|------|------|
| 主控 | ESP32-C3（USB Vendor ID `0x303A`） |
| 显示控制器 | UC8251D |
| 面板分辨率 | 152 × 296 像素（横屏使用 296 × 152） |
| Flash | 4 MB |
| 显示刷新 | 全刷（GC），单帧约 3–8 秒 |

## 功能一览

- **安全引导**：首次使用前强制备份原厂 4 MB Flash，验证通过后方可安装 InkCanvas 固件
- **可视化编辑**：文字、图片、矩形、分隔线，支持像素级拖拽定位与四角缩放
- **多页轮播**：Playlist 机制，每页可设独立停留时长（2–86400 秒）
- **单色适配**：阈值 / Bayer 有序抖动两种二值化算法，支持反相与 180° 旋转
- **USB 直连传输**：基于 Web Serial，画面与轮播配置直接通过 USB 推送，无需 Wi-Fi
- **Wi-Fi 配网**：通过 USB 串口扫描并配置 2.4 GHz Wi-Fi，也支持 AP 热点直连
- **项目导入 / 导出**：JSON 格式，可跨设备迁移
- **撤销 / 重做**：最多 40 步历史记录

## 快速开始

### 环境要求

- 桌面版 **Chrome 90+** 或 **Edge 90+**（需支持 Web Serial API）
- 页面须通过 **HTTPS** 或 **localhost** 访问（Web Serial 安全上下文要求）
- 一根 USB 数据线连接 ESP32-C3

### 启动

```bash
# 任选一种静态文件服务方式
cd web
npx serve .
# 或
python -m http.server 8080
```

打开 `http://localhost:8080`，按引导完成：

1. **备份原厂固件** — 自动读取 4 MB Flash 并下载 `.bin` 文件（约 40 秒）
2. **安装 InkCanvas 固件** — 通过 esptool-js 在浏览器内直接刷写
3. **开始创作** — 添加元素、调整布局、同步到设备

> 已有备份文件？可直接上传 4 MB `.bin` 跳过备份步骤。

## 项目结构

```
├── web/                        # 前端静态应用（即开即用）
│   ├── index.html              # 编辑器主界面
│   ├── app.js                  # 画布编辑、渲染、同步逻辑
│   ├── device-serial.js        # Web Serial 通信（备份/刷写/运行时传输）
│   ├── styles.css              # 样式
│   ├── firmware/               # 预编译固件镜像
│   │   ├── bootloader.bin
│   │   ├── partition-table.bin
│   │   └── inkcanvas.bin
│   └── vendor/
│       └── esptool-js-0.6.0.js # 浏览器端 ESP 刷写库
├── firmware/                   # ESP-IDF 固件源码
│   └── quote_lab/
│       ├── main/main.c         # 固件主程序（EPD 驱动 + HTTP + 串口协议）
│       ├── CMakeLists.txt
│       └── sdkconfig
├── backups/                    # 设备 Flash 备份（不入版本库）
└── docs/
    └── ARCHITECTURE.md         # 架构设计说明
```

## 通信协议

### USB 串口（运行时）

设备监听 stdin 文本命令，响应格式为 `INKCANVAS:{json}\n`：

| 命令 | 说明 |
|------|------|
| `INKCANVAS_DEVICE` | 查询设备状态 |
| `INKCANVAS_FRAME <id> <len>` | 接收一帧 5624 字节画面数据 |
| `INKCANVAS_PLAYLIST <len>` | 接收轮播配置 JSON |
| `INKCANVAS_STATUS` | 查询 Wi-Fi 连接状态 |
| `INKCANVAS_SCAN` | 扫描周围 Wi-Fi 网络 |
| `INKCANVAS_WIFI {json}` | 配置 Wi-Fi 凭据 |

### HTTP API（Wi-Fi / AP 模式）

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/status` | GET | 设备与屏幕状态 |
| `/api/frame?id=<id>` | POST | 上传帧（Body 恰好 5624 字节） |
| `/api/playlist` | POST | 更新轮播配置 |
| `/api/wifi` | GET | Wi-Fi 连接状态 |
| `/api/wifi` | POST | 配置 Wi-Fi（`{ssid, password}`） |
| `/api/wifi/scan` | GET | 扫描附近网络 |

设备 AP 热点：`InkCanvas-4088`（密码 `inkcanvas`），地址 `http://192.168.4.1`。

## 固件构建

需要 [ESP-IDF v5.x](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c3/) 环境：

```bash
cd firmware/quote_lab
idf.py build
idf.py -p COM5 flash
```

## 设计约束

- 电子纸为静态显示设备，不支持连续视频播放；轮播本质是定时全刷切换
- 单帧数据量固定 5624 字节（296 × 152 ÷ 8）
- 2.44 MB 存储分区理论可容纳 400+ 帧，建议实际使用不超过 200 帧以预留文件系统和磨损空间
- Wi-Fi 仅支持 2.4 GHz 频段

## 浏览器兼容性

| 浏览器 | 支持情况 |
|--------|----------|
| Chrome 90+（桌面） | ✅ 完整支持 |
| Edge 90+（桌面） | ✅ 完整支持 |
| Firefox / Safari | ❌ 不支持 Web Serial |
| Android Chrome | ⚠️ 可编辑，USB 连接不稳定 |

## License

私有项目，未公开发布。
