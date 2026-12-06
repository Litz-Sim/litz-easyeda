# Litz for EasyEDA

在嘉立创EDA专业版里运行 [Litz](https://github.com/Litz-Sim/litz-simulator) 的固件级电路仿真。

嘉立创EDA专业版自带的 Simulide / NGSpice 覆盖模拟与数字电路，但不面向微控制器和固件：官方文档明确说明它不适用于涉及微处理器、微控制器、DSP、FPGA 的通信系统，也不支持代码开发工具的集成。这个扩展把 Litz 接进来，补上"板子画好之后，固件到底跑不跑"这一层。

## 状态

脚手架阶段。扩展在原理图页注册 `Litz` 菜单，打开一个 iframe 面板并读取当前工程信息。电路导入、器件映射、固件加载和 Litz 引擎接入还在开发中。

## 开发

需要 Node.js 20.17 或更高版本，以及嘉立创EDA专业版桌面客户端（CLI 与扩展 API 建议 4.1.118+）。

```bash
npm install
npm run build
```

构建产物在 `build/dist/litz-easyeda_v0.1.0.eext`。

导入扩展：嘉立创EDA专业版 → 高级 → 扩展管理器… → 导入，选择上面生成的 `.eext` 文件。然后在原理图页的 `Litz` 菜单里选择 `Run Simulation...`。

开发时可让扩展直接加载本地 `iframe/` 目录并热更新：

```bash
npm run debug
```

## 结构

```
src/index.ts        扩展入口：注册菜单、打开仿真 iframe
iframe/             仿真面板，运行在独立上下文，可用 WebAssembly 等浏览器 API
extension.json      扩展配置（名称、菜单、入口）
build/              扩展打包脚本
config/             esbuild 配置
```

## 计划

- 把 Litz 的器件目录、连线模型和示例电路移植进 iframe。
- 读取当前原理图的器件、引脚与网络，转换为 Litz 的电路描述。
- 用 LCSC 料号映射常用开发板与外设，未建模的器件明确标灰。
- 加载 MicroPython 或用户提供的固件，显示串口、LED、屏幕与波形。

## 许可

Apache-2.0。
