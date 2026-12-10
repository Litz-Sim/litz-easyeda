<div align="center">

<img src="images/logo.png" width="96" alt="Litz for EasyEDA Pro">

# Litz for EasyEDA Pro

**在嘉立创 EDA 专业版中直接运行 MCU 真实固件 + 模拟/数字混合信号联合仿真**

[![CI](https://img.shields.io/github/actions/workflow/status/Litz-Sim/litz-easyeda/ci.yml?branch=main&style=flat-square&logo=github)](https://github.com/Litz-Sim/litz-easyeda/actions)
[![Release](https://img.shields.io/github/v/release/Litz-Sim/litz-easyeda?include_prereleases&style=flat-square)](https://github.com/Litz-Sim/litz-easyeda/releases)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue?style=flat-square)](LICENSE)
[![EasyEDA Pro](https://img.shields.io/badge/EasyEDA%20Pro-%5E3.2.0-1f6feb?style=flat-square)](https://prodocs.easyeda.com/)

`#嘉立创EDA AI生态热身赛` · 工具生态赛道（EDA 插件）

[核心特性](#-核心特性) · [工作原理](#-工作原理) · [支持器件](#-支持器件与映射) · [安装与使用](#-安装与使用) · [示例工程](#-示例工程-eprj3) · [本地开发](#-本地开发与测试)

</div>

---

## 为什么需要 Litz？

嘉立创 EDA 专业版内置的仿真基于 ngspice，擅长纯模拟与离散电路分析，但无法直接加载并运行编译后的 MCU 固件（`.bin` / `.elf` / `.uf2`），也难以验证 GPIO、I2C、SPI、UART 等外设与外围电路的实时交互。

**Litz for EasyEDA Pro** 将基于 Rust + WebAssembly 的固件级混合信号仿真引擎（`@litz-sim/litz`）直接集成到嘉立创 EDA 专业版原理图编辑器中。画完原理图后无需导出文件、无需离开 EDA 界面，即可直接打开示波器与串口监控验证硬件拓扑与固件逻辑。

---

## ✨ 核心特性

- **0-MCU 与 MCU 联合仿真**：纯模拟/数字电路（如 NE555 振荡器、RC 滤波）无需固件即可直接运行；原理图包含 MCU 时自动识别开发板并支持导入 `.bin` / `.elf` / `.uf2` 固件。
- **原生原理图网表提取**：通过 `eda.sch_PrimitiveComponent` 与 `eda.sch_Netlist.getNetlist('PROTEL2')` 实时解析器件属性与网络拓扑，支持第三代 `.eprj3` 工程格式。
- **属性映射与画布排错**：支持通过器件自定义属性 `Litz Part` 精确绑定仿真模型，内置「高亮未映射器件」与「绑定选中器件 Litz Part...」原生交互弹窗。
- **内置示波器与串口浮窗**：在 EDA 内部展示紧凑仿真面板，提供实时节点波形采样、LED 亮灭状态同步以及 UART 串口输出。
- **兼容桌面端 V8 环境**：仿真核心 `litz_wasm.wasm` 采用纯 Rust 实现，不依赖外部 C++ 运行时或实验性 Wasm 特性，可在立创 EDA 桌面端稳定加载。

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

1. 前往 [GitHub Releases](https://github.com/Litz-Sim/litz-easyeda/releases) 下载最新的 `litz-easyeda_v*.eext` 文件（或本地构建获取 `build/dist/litz-easyeda_v0.3.1.eext`）。
2. 打开 **嘉立创 EDA 专业版**（`v3.2+` / `v4.x`），确保已登录账号（EDA 扩展宿主需要有效登录会话）。
3. 进入 **扩展管理器 -> 本地安装**，选择下载的 `.eext` 文件完成导入。

### 菜单功能说明

打开任意原理图文档后，顶部菜单栏会出现 **Litz** 菜单：

| 菜单项 | 说明 |
| :--- | :--- |
| **运行仿真 (示波器与串口)** | 打开仿真监控浮窗，同步当前原理图并启动/观测波形与串口输出。 |
| **绑定选中器件 Litz Part...** | 为当前选中的原理图元件写入或清除自定义属性 `Litz Part`。 |
| **高亮未映射器件** | 扫描当前原理图，并在画布中自动选中尚未映射到 Litz 模型的元件。 |
| **导入固件 (.bin/.elf/.uf2)...** | 打开原生文件选择器，为原理图中的 MCU 载入编译后的固件文件。 |
| **同步原理图** | 手动将最新原理图修改重新同步至仿真引擎。 |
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
├── .github/workflows/    # GitHub Actions CI 与自动 Release 流水线
├── build/                # 扩展打包脚本与产物输出目录 (build/dist/*.eext)
├── config/               # esbuild 生产构建配置
├── examples/             # 3 个第三代 .eprj3 示例工程及配套固件
├── iframe/               # 仿真监控浮窗页面与纯 Rust Wasm 运行时资源
├── images/               # 扩展图标 (logo.png)
├── locales/              # 多语言本地化资源
├── src/
│   ├── index.ts          # 扩展入口，注册菜单与宿主交互逻辑
│   ├── schematic.ts      # 原理图器件与 PROTEL2 网表提取
│   ├── mapper.ts         # 器件映射规则与 Diagram JSON 构建
│   └── engine.ts         # 宿主与仿真浮窗通信桥接
├── tests/
│   └── mapper.test.ts    # 网表映射与异常场景单元测试
├── CHANGELOG.md          # 版本更新记录
├── extension.json        # EasyEDA Pro 扩展清单
└── package.json          # 依赖与构建脚本配置
```

---

## 🙏 致谢与协议

- 核心仿真引擎：[`@litz-sim/litz`](https://www.npmjs.com/package/@litz-sim/litz)
- 扩展开发工具链：[EasyEDA Pro API Docs](https://prodocs.easyeda.com/en/api/guide/) · [`@jlceda/pro-api-types`](https://www.npmjs.com/package/@jlceda/pro-api-types)
- 本项目基于 **Apache-2.0** 协议开源，详见 [LICENSE](LICENSE)。
