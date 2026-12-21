# 更新日志 (Changelog)

## v0.8.3

- 运行时保留 SPICE/MNA，采用 cooperative async stepping 拆分仿真推进，减少单次同步阻塞。
- 增加增量状态更新，运行中减少状态传输和无关 UI 面板重绘。
- 增加可开关的运行时 Profiler，记录 MNA、串口、状态发布和调度耗时。
- 修复 Profiler 开关状态同步与停止仿真后的循环残留问题。

## v0.8.2

- 增加仿真状态增量更新，运行中减少消息传输和无关面板重绘，保持实时刷新频率。

## v0.8.1

- 新增声明式器件与引脚规则库 `src/partsDb.json` / `src/partsDb.ts`，支持 `CH32V003`、`INA219`、`AMS1117 ADJ/GND`、`WS2812B`（`litz-neopixel`）与 `ESP32-S3` 映射。
- 拆分代码结构：抽离 `iframe/src/styles/studio.css`、`iframe/src/scopeMath.ts`、`src/engine/cmdAnalysis.ts`、`src/engine/cmdExportAndParts.ts`、`src/engine/pythonRunner.ts` 与 `src/engine/statePublisher.ts`。
- 性能优化：`loadPartCache()` 增加内存快照缓存，运行中跳过高频 `readDebugSnapshot()` 并降频 `analyzeCircuitHealth()` 求解。

## v0.8.0

- 重构宿主引擎（`src/engine/`）与前端监控模块（`iframe/src/`），提升可维护性与打包构建一致性。
- 修复裸芯片封装（如 `ESP32-C3FH4` QFN）引脚别名映射，并自动去重外部 3.3V LDO 与开发板 `3V3` 网络的并联理想源冲突。
- 修复 `ME6210A33M3G` / `CJ3401` / `SS8050W` 器件识别与 `VI/VO/GND` 引脚顺序，以及 `litz-crystal` 频率字符串格式校验。
- 新增针对复杂混合信号工程的单元测试并验证 `赛博挂坠【源码已开放】` 真实固件 + MNA 联合仿真。

## v0.3.1

- 新增 3 个第三代 `.eprj3` 示例工程（NE555 闪烁灯、ESP32-C3 Blinky、RC 低通滤波）及网表映射单元测试。
- 优化 `.edaignore` 打包排除规则，移除扩展包上传时的邮箱正则误报风险。
- 重写中文 `README.md`，补充架构说明、支持器件映射表、安装步骤与验收对照表。

## v0.3.0

- 将 Litz WASM 仿真引擎迁移至立创 EDA 扩展宿主进程，解决部分桌面端内嵌 iframe 环境下无法编译 WebAssembly 的问题。
- 升级至 Litz 核心引擎 0.16.10 版本（纯 Rust 实现 FM 合成核心，兼容旧版 V8 运行时）。
- 将交互入口融入立创 EDA 原生顶部菜单与弹窗：支持选中器件直接绑定/清除 `Litz Part`、一键高亮未映射器件、原生文件选择器导入固件（`.bin` / `.elf` / `.uf2`）。
- 精简监控浮窗为纯输出界面，保留实时数字/模拟示波器波形、探针管理、外设状态与 UART 串口监视器，并新增诊断日志面板。
- 替换扩展图标为 Litz 官方芯片图标，并新增 GitHub Actions CI 自动构建 `.eext` 产物。

## v0.2.0

- 支持解析立创 EDA 专业版原理图元件与 Protel2 网表，自动映射常见电阻、电容、电感、二极管、LED、按键及 MCU 开发板。
- 支持通过自定义属性 `Litz Part` 显式绑定元器件至 Litz 器件库，支持 0-MCU 纯模拟/数字电路仿真。

## v0.1.0

- 初始版本：提供立创 EDA 专业版菜单集成与内置 Litz WASM 仿真预览窗口。
