# Litz for EasyEDA Pro

> **在打板前，让 EasyEDA 工程真正跑起来。**
>
> 从 **原理图 → 固件 → 波形 → 诊断 → 修复 → 再验证**，Litz 把硬件设计从“画完就交付”变成一条可以反复运行、观察和修正的验证闭环。

在嘉立创 EDA 专业版中直接运行 MCU 真实固件，联动模拟/数字混合信号仿真、示波器、协议监控和电气健康诊断。

[![CI](https://img.shields.io/github/actions/workflow/status/Litz-Sim/litz-easyeda/ci.yml?branch=main&style=flat-square&logo=github)](https://github.com/Litz-Sim/litz-easyeda/actions)
[![Release](https://img.shields.io/github/v/release/Litz-Sim/litz-easyeda?include_prereleases&style=flat-square)](https://github.com/Litz-Sim/litz-easyeda/releases)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue?style=flat-square)](LICENSE)
[![EasyEDA Pro](https://img.shields.io/badge/EasyEDA%20Pro-%5E3.2.0-1f6feb?style=flat-square)](https://prodocs.easyeda.com/)

`#嘉立创EDA AI生态热身赛` · 工具生态赛道（EDA 插件）

[验证闭环](#-验证闭环) · [功能演示](#-功能演示) · [核心特性](#-核心特性) · [工作原理](#-工作原理) · [支持器件](#-支持器件与映射) · [安装与使用](#-安装与使用) · [示例工程](#-示例工程-eprj3) · [本地开发](#-本地开发与测试)

---

## 为什么需要 Litz？

原理图能表达连接关系，固件能表达控制逻辑，但真正决定板子能否工作的，是两者接在一起后产生的电压、电流、时序和协议波形。传统流程往往要等到打样、焊接、上电之后，才开始发现映射错误、时序不对、驱动不匹配或电气应力超标。

Litz 把这段验证过程带回嘉立创 EDA 专业版：直接读取 `.eprj3` 原理图和网表，加载真实 MCU 固件，在仿真工作台观察波形与串口，并把诊断结果回写到原理图。修改之后立即重新运行，直到硬件拓扑和固件行为对上。

## 🔁 验证闭环

| 步骤 | 在 Litz 中完成什么 | 得到什么结果 |
| :--- | :--- | :--- |
| **1. 原理图** | 读取多页原理图、网表、器件属性和 PCB 寄生参数 | 电路拓扑进入仿真模型，未映射器件可被定位 |
| **2. 固件** | 导入 `.bin` / `.elf` / `.uf2`，或运行内置 MicroPython、CircuitPython 和 8051 ASM | MCU 真实代码参与电路运行 |
| **3. 波形** | 启动混合信号仿真，打开示波器、串口监控、协议解码和游标 | 看到 GPIO、I2C、SPI、UART 及模拟节点的实际响应 |
| **4. 诊断** | 检查电气应力、压降、功耗、过流、PI/SI、原生 DRC 和 BOM 风险 | 找到异常器件、网络和波形位置 |
| **5. 修复** | 修改原理图连接或参数，绑定 Custom Part，替换模型或更新固件 | 修复可以直接回到当前 EDA 工程 |
| **6. 再验证** | 重新同步、运行仿真并对比参考波形 | 在打板前确认修改确实生效 |

---

## 🎬 功能演示

### 原理图联动与实时波形监控

![Litz Studio 功能演示](images/demo.png)

### 实时混合信号仿真与健康诊断 / FFT / 蒙特卡洛演示

![Litz Studio 实时仿真演示](images/demo.gif)

---

## ✨ 核心特性

- **0-MCU 与多板联合仿真**：纯模拟/数字电路（如 NE555、RC 滤波）无需固件即可运行；含 MCU 时自动识别多块开发板并支持 `.bin` / `.elf` / `.uf2` 固件及内置 MicroPython / CircuitPython / 8051 ASM 在线编辑。
- **多页原理图与原生网表提取**：通过 `eda.sch_PrimitiveComponent`、`eda.lib_Device.getByLcscIds` 与 `eda.sch_Netlist.getNetlist('PROTEL2')` 实时解析器件属性与网络拓扑，支持 `.eprj3` 多页全量扫描与画布变更/选中事件同步。
- **Custom Part 与 Litz Hub 器件生态**：支持 `Litz Part` 属性绑定、引脚别名智能匹配（`suggestPinMap`）、SPICE `.SUBCKT` 自定义模型、`.zip` 器件包导入及 Litz Hub 在线安装。
- **PCB 寄生与健康诊断 / BOM 评审**：从 PCB 只读提取走线与过孔寄生 RLC 并对比参考波形，联合 `sch_Drc` / `pcb_Drc` 原生检查与电气应力分析，一键导出 Markdown BOM 仿真评审报告。
- **工作台与 MCP / CLI 桥接**：支持浮窗或底部停靠面板打开 Litz Studio（示波器、T1/T2 游标、协议解码、Bode 图、串口绘图仪、屏幕触摸），并支持连接本地 MCP 中继与 `litz connect editor`。

---

## 🏗️ 工作原理

```text
+-----------------------------------------------------------------------+
|                    嘉立创 EDA 专业版原理图 (.eprj3)                     |
|          器件属性 (Designator / Value / Litz Part) + 导线连接           |
+-----------------------------------+-----------------------------------+
                                    |  eda.sch_PrimitiveComponent
                                    |  eda.sch_Netlist (PROTEL2)
                                    v
+-----------------------------------------------------------------------+
|                  Extension Host (src/schematic.ts & mapper.ts)        |
|        提取器件与网表拓扑 -> 自动匹配 / Litz Part 绑定 -> 生成 Diagram JSON |
+-----------------------------------+-----------------------------------+
                                    |
                                    v
+-----------------------------------------------------------------------+
|                仿真监控浮窗 (iframe + @litz-sim/litz Wasm)              |
|     MNA 模拟求解器 + MCU 固件执行引擎 (.bin/.elf/.uf2) -> 示波器 & 串口    |
+-----------------------------------------------------------------------+
```

---

## 🧩 支持器件与映射

`src/mapper.ts` 会根据器件名称、型号、位号或参数值自动匹配仿真模型；对于自定义符号或特殊型号，可通过菜单「绑定选中器件 Litz Part...」写入 `Litz Part` 属性完成显式映射。

| 类别 | 自动识别关键词 / 位号 | 对应 Litz 模型 |
| :--- | :--- | :--- |
| **MCU 开发板** | `ESP32-C3` / `ESP32-C6` / `RP2040` / `Pico` / `CH32V003` / `ATmega328` / `Arduino Uno` / `ATtiny85` / `STC89C52` | `board-esp32-c3-devkitm-1` 等对应板卡 |
| **模拟与有源器件** | `NE555` / `LM386` / `LM358` / `TL072` / `AMS1117` / `7805` / `MOSFET` / `NPN` / `PNP` / `Battery` | `litz-ne555` / `litz-lm386` / `litz-opamp` 等 |
| **传感器与显示外设** | `SSD1306` / `OLED` / `BMP280` / `MPU6050` / `INA219` / `DHT22` / `74HC164` / `74HC595` | `litz-ssd1306` / `litz-bmp280` 等 |
| **无源与交互器件** | `R*`（电阻）、`C*`（电容）、`L*`（电感）、`D*`（二极管）、`LED*`、`SW*` / `K*`（按键）、`RV*`（电位器） | `litz-resistor` / `litz-capacitor` / `litz-led` 等 |

---

## 📦 安装与使用

### 方法一：安装预编译 `.eext` 扩展包（推荐）

1. 前往 [GitHub Releases](https://github.com/Litz-Sim/litz-easyeda/releases) 下载最新的 `litz-easyeda_v*.eext` 文件（或本地构建获取 `build/dist/litz-easyeda_v0.8.3.eext`）。
2. 打开 **嘉立创 EDA 专业版**（`v3.2+` / `v4.x`），确保已登录账号（EDA 扩展宿主需要有效登录会话）。
3. 进入 **扩展管理器 -> 本地安装**，选择下载的 `.eext` 文件完成导入。

### 菜单功能说明

打开任意原理图文档后，顶部菜单栏的 **Litz** 二级菜单提供以下入口：

| 菜单项 | 说明 |
| :--- | :--- |
| **打开 Litz 仿真工作台** | 以独立工作台浮窗打开 Litz Studio（示波器、串口、多板代码、健康诊断、器件映射等）。 |
| **在底部面板停靠打开 Litz** | 将 Litz Studio 停靠在 EDA 底部面板中运行（不支持停靠的旧版客户端自动回退为浮窗）。 |
| **同步多页原理图** | 手动将当前/多页原理图与网表重新同步至仿真引擎。 |
| **绑定选中器件 Litz Part...** | 为当前选中的原理图元件写入或清除自定义属性 `Litz Part`。 |
| **管理 Custom Part...** | 打开 Litz Custom Part 弹窗，管理 LCSC 映射、SPICE `.SUBCKT`、`.zip` 器件包与 Litz Hub 安装。 |
| **交叉探测未映射器件** | 扫描当前原理图，在画布中高亮并缩放定位尚未映射到 Litz 模型的元件。 |
| **运行电气应力与 PI/SI 健康检查** | 运行电路健康检查、压降/功耗与过流诊断，并在画布上交叉标出异常器件。 |
| **连接本地 MCP 中继 (4193)...** | 连接到 `@litz-sim/litz_easyeda_mcp` 本地 WebSocket 中继（默认 `ws://127.0.0.1:4193/ws`）。 |
| **连接 Litz CLI (connect editor)...** | 连接到 `litz connect editor`（默认 `ws://127.0.0.1:4190`），支持远程编译推送固件。 |
| **关于 Litz...** | 查看扩展版本与引擎信息。 |

---

## 🧪 示例工程（`.eprj3`）

仓库 `examples/` 目录内置 3 个可直接打开的第三代 `.eprj3` 工程（可直接用 `LCEDA-Pro open --path <工程目录>` 或在客户端中打开），并配有 `tests/mapper.test.ts` 自动化校验：

| 示例工程 | 类型 | 核心电路组成 | 预期仿真效果 |
| :--- | :--- | :--- | :--- |
| `examples/01-ne555-blinker/project/` | 0-MCU 混合信号 | `BAT1`(3.7V)、`U1`(`litz-ne555`)、`R1`(1k)、`R2`(10k)、`C1`(100nF)、`R3`(220Ω)、`LED1` | 无需固件，点击「运行仿真」即可在示波器看到 `U1:OUT` 方波，LED 周期性亮灭。 |
| `examples/02-esp32c3-blinky/project/` | MCU 固件协同 | `U1`(`board-esp32-c3-devkitm-1`)、`R1`(220Ω)、`LED1` + `blinky.bin` | 导入 `examples/02-esp32c3-blinky/blinky.bin` 后运行，示波器观测 `GPIO8` 数字翻转且 LED 同步闪烁。 |
| `examples/03-rc-lowpass/project/` | 纯模拟 MNA | `BAT1`(5.0V)、`R1`(10kΩ)、`C1`(1μF) | 开启 MNA 模拟求解后运行，示波器可观测 `VIN` 与 `VOUT` 节点电压收敛至稳态。 |

### 验收对照表（含异常场景）

| 场景 | 类型 | 操作与预期结果 |
| :--- | :--- | :--- |
| 0-MCU / MCU / 纯模拟电路仿真 | 正常 | 分别打开上述 3 个 `.eprj3` 示例工程并运行仿真，示波器与 LED 状态均按预期输出。 |
| 存在未映射的自定义芯片 | 异常 / 排错 | 点击「高亮未映射器件」会在画布自动选中该元件；通过「绑定选中器件 Litz Part...」写入映射后可正常同步。 |
| 包含 MCU 但未导入固件 | 异常提示 | 原理图含 `board-esp32-c3-devkitm-1` 且未载入固件时，监控窗状态栏明确提示「请导入固件 (.bin/.elf)」，不会崩溃或静默失败。 |

---

## 🛠️ 本地开发与测试

环境要求：**Node.js >= 20.17.0**

```bash
# 安装依赖
npm ci

# 类型检查、代码规范检查与自动化测试
npx tsc --noEmit
npm run lint
npm test

# 构建并打包为 .eext 扩展包（输出至 build/dist/）
npm run build
```

### 目录结构

```text
litz_easyeda/
├── .github/workflows/        # GitHub Actions CI、MCP 检查与自动 Release 流水线
├── assets/                   # 内置示例固件与脚本资源
├── build/                    # 扩展打包脚本与产物输出目录 (build/dist/*.eext)
├── config/                   # esbuild 生产构建配置
├── examples/                 # 3 个第三代 .eprj3 示例工程及配套固件
├── iframe/                   # Litz Studio 前端页面（src/*.ts 模块 + index.html）与内联构建产物
├── images/                   # 扩展图标与演示图 (logo.png, demo.png, demo.gif)
├── locales/                  # 多语言本地化资源
├── packages/
│   └── litz_easyeda_mcp/     # 本地 MCP Server 与 WebSocket 中继包
├── src/
│   ├── index.ts              # 扩展入口、菜单注册、底部停靠面板与编辑器事件监听
│   ├── engine.ts             # 仿真引擎模块统一出口 (barrel)
│   ├── engine/               # 仿真会话拆分模块（types, exports, state, schematicSync, session, commands）
│   ├── schematic.ts          # 多页原理图器件与 PROTEL2 网表提取
│   ├── mapper.ts             # 器件自动映射规则与 Diagram JSON 构建
│   ├── catalog.ts            # 内置 Litz 目录、引脚别名智能匹配、LCSC 补全与 Litz Hub
│   ├── cache.ts              # Custom Part 本地缓存与规则导入导出
│   ├── partPackages.ts       # .zip 器件包安装与清单管理
│   ├── spice.ts              # SPICE .SUBCKT 解析与声明式 manifest 生成
│   ├── boardManager.ts       # 多板固件槽位与芯片运行时管理
│   ├── python.ts             # MicroPython / CircuitPython 挂载与脚本模板
│   ├── pcb.ts                # PCB 走线与过孔几何提取
│   ├── parasitics.ts         # 集中 RLC 寄生计算与网络注入
│   ├── health.ts             # 电气应力、PI/SI 诊断与原生 DRC 合并
│   ├── report.ts             # Markdown BOM 仿真应力评审报告生成
│   ├── writeback.ts          # 画布交叉探测高亮与参数回写
│   ├── mcpBridge.ts          # MCP 工具路由与原理图读写/仿真控制
│   ├── editorLink.ts         # WebSocket CLI / MCP Bridge 客户端
│   ├── studioPrefs.ts        # 工作台偏好设置持久化
│   └── attachUrl.ts          # 连接地址与 Token 解析
├── tests/
│   ├── mapper.test.ts        # 网表映射与异常场景单元测试
│   ├── advanced.test.ts      # 寄生、健康诊断、SPICE 包、Catalog 与 BOM 报告测试
│   └── v017.test.ts          # @litz-sim/litz 0.17.0 FFT / 波形数学 / 蒙特卡洛 ABI 测试
├── CHANGELOG.md              # 版本更新记录
├── extension.json            # EasyEDA Pro 扩展清单与菜单定义
└── package.json              # 依赖与构建脚本配置
```

---

## 🙏 致谢与协议

- 核心仿真引擎：[`@litz-sim/litz`](https://www.npmjs.com/package/@litz-sim/litz)
- 扩展开发工具链：[EasyEDA Pro API Docs](https://prodocs.easyeda.com/en/api/guide/) · [`@jlceda/pro-api-types`](https://www.npmjs.com/package/@jlceda/pro-api-types)
- 本项目基于 **Apache-2.0** 协议开源，详见 [LICENSE](LICENSE)。
