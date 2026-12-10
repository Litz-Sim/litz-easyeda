# Litz for EasyEDA Pro（嘉立创 EDA 专业版固件级电路仿真扩展）

#嘉立创EDA AI生态热身赛

将 **Litz**（基于 Rust + WebAssembly 的固件级混合信号电路仿真引擎）直接接入**嘉立创 EDA 专业版**与第三代 `.eprj3` 工程，补齐原理图仿真中 **MCU 固件（ESP32-C3 / RP2040 / AVR 等）与 MNA 模拟/数字电路联合仿真** 的能力。

## 立项信息与核心定位

* **参赛赛道**：工具生态赛道（EDA 插件）
* **用户任务**：电子工程师与嵌入式开发者在嘉立创 EDA 专业版画好原理图后，无需离开 EDA 环境，即可直接对「模拟/数字外围电路 + MCU 真实编译固件（`.bin` / `.elf` / `.uf2`）」进行实时仿真、波形观测与串口交互。
* **EDA 接入方式**：
  1. **原生扩展宿主集成**：通过 `eda.sch_PrimitiveComponent`、`eda.sch_Netlist.getNetlist(PROTEL2)` 与 `eda.sch_SelectControl` 实时提取原理图器件、引脚和网表拓扑。
  2. **原生属性绑定**：利用器件自定义属性 `Litz Part` 将立创原理图符号精确映射到 Litz 器件库（支持顶部菜单弹窗写入及画布高亮未映射器件）。
  3. **第三代工程兼容**：本仓库 `examples/` 下全部示范工程均采用嘉立创 EDA 专业版 `.eprj3` 文件夹格式，可直接通过 `LCEDA-Pro open --path <*.eprj3>` 或客户端直接打开。
* **核心目标**：
  1. 支持 0-MCU 纯模拟/数字电路（如 NE555 振荡器、RC 滤波）直接仿真。
  2. 支持 MCU + 外围电路联合仿真（自动识别板卡并提示/导入固件）。
  3. 在立创 EDA 桌面端内置旧版 V8 环境下稳定编译并运行 `litz_wasm.wasm`（纯 Rust 实现 FM/混合信号核心，不依赖外部 C++/exnref）。

## 目标验收表

| 编号 | 验收场景 | 类型 | 验收方式与预期结果 |
| :--- | :--- | :--- | :--- |
| 1 | 0-MCU NE555 闪烁电路仿真 | 正常 | 打开案例 1 `.eprj3` 工程，点击「Litz -> 运行仿真」，示波器实时输出 `U1:OUT` 方波，LED 状态灯随输出周期性亮灭。 |
| 2 | ESP32-C3 + 固件协同仿真 | 正常 | 打开案例 2 `.eprj3` 工程，通过「Litz -> 导入固件」选择 `blinky.bin`，示波器输出 `GPIO8` 波形且 LED 同步闪烁。 |
| 3 | 纯模拟 RC 低通滤波仿真 | 正常 | 打开案例 3 `.eprj3` 工程，开启 MNA 模拟求解，示波器观测 `VOUT` 节点电压收敛至稳态值。 |
| 4 | 未映射器件检测与原生绑定 | 异常/条件变化 | 原理图存在未绑定 `Litz Part` 的自定义芯片时，点击「高亮未映射器件」可在画布自动选中该器件，点击「绑定选中器件 Litz Part...」弹出原生输入框写入后即可正常同步。 |
| 5 | 缺少 MCU 固件提示 | 异常 | 原理图包含 `board-esp32-c3-devkitm-1` 但尚未导入固件时，仿真监控窗状态栏提示「请导入固件 (.bin/.elf)」，不会崩溃或静默失败。 |

## 安装步骤与运行命令

### 1. 本地开发、测试与打包

需要 Node.js >= 20.17.0。

```bash
npm ci
npx tsc --noEmit
npm run lint
npm test
npm run build
```

执行 `npm run build` 后会在 `build/dist/` 下生成可直接安装的扩展包 `litz-easyeda_v0.3.0.eext`（也可直接从 GitHub Releases 下载）。

### 2. 在嘉立创 EDA 专业版中安装与使用

1. 打开嘉立创 EDA 专业版（v3.2+ / v4.x），进入 **扩展管理器 -> 本地安装**，选择 `build/dist/litz-easyeda_v0.3.0.eext`。
2. 打开 `examples/` 下任意 `.eprj3` 工程中的原理图。
3. 在顶部菜单 **Litz** 中使用：
   * **运行仿真 (示波器与串口)**：打开紧凑监控浮窗并同步当前原理图。
   * **绑定选中器件 Litz Part...**：选中原理图器件后弹窗写入或清除 `Litz Part`。
   * **高亮未映射器件**：自动在画布上选中尚未映射到 Litz 的元件。
   * **导入固件 (.bin/.elf/.uf2)...**：通过原生文件选择器载入固件。

## 3 个可运行测试案例

本仓库 `examples/` 目录提供 3 个第三代 `.eprj3` 测试工程（均配套有 `tests/mapper.test.ts` 自动化测试）：

### 案例 1：NE555 锂电池闪烁灯（0-MCU 混合信号）
* **工程路径**：`examples/01-ne555-blinker/project/`（`*.eprj3`）
* **电路组成**：`BAT1`（3.7V）、`U1`（`litz-ne555`）、`R1`（1k）、`R2`（10k）、`C1`（100nF）、`R3`（220Ω）、`LED1`（`litz-led`）
* **操作与预期结果**：打开原理图后点击「Litz -> 运行仿真」，无需固件即可启动；示波器展示 `OUT` 脉冲波形，顶部 `LED1` 指示灯随振荡频率闪烁。

### 案例 2：ESP32-C3 Blinky（MCU 固件协同仿真）
* **工程路径**：`examples/02-esp32c3-blinky/project/`（`*.eprj3`）
* **配套固件**：`examples/02-esp32c3-blinky/blinky.bin`
* **电路组成**：`U1`（`board-esp32-c3-devkitm-1`）、`R1`（220Ω）、`LED1`（`litz-led`）
* **操作与预期结果**：先点击「Litz -> 导入固件」选择 `blinky.bin`（若未导入会提示缺少固件），再点击「运行仿真」，示波器观测 `GPIO8` 数字翻转且 `LED1` 同步闪烁。

### 案例 3：RC 低通滤波响应（纯模拟 MNA）
* **工程路径**：`examples/03-rc-lowpass/project/`（`*.eprj3`）
* **电路组成**：`BAT1`（5.0V）、`R1`（10kΩ）、`C1`（1μF）
* **操作与预期结果**：打开原理图并点击「Litz -> 运行仿真」（确保勾选 MNA），示波器可观测 `VIN` 与 `VOUT` 节点的模拟电压曲线。
