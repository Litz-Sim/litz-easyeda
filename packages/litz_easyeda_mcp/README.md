# `@litz-sim/litz_easyeda_mcp`

Lightweight local **MCP (stdio)** to **WebSocket** bridge for the **Litz for EasyEDA Pro** extension.

Because EasyEDA Pro extensions run in a browser-like sandbox without TCP/HTTP server APIs, this package starts a local WebSocket server (`ws://127.0.0.1:4193/ws` by default) that EasyEDA Pro connects to via `eda.sys_WebSocket`, and exposes all 9 Litz EasyEDA MCP tools over standard MCP `stdio` to Cursor, Claude Code, Gemini CLI, or any MCP client.

## Exposed MCP Tools

- `read_schematic` — Read active schematic components, nets, and Litz mapping summary
- `modify_schematic` — Update component value, `LitzPart`, or properties and re-sync
- `inspect_unmapped_parts` — List components not yet mapped to Litz models
- `register_part_model` — Save a Litz Custom Part rule (LCSC/MPN, `pinMap`, fallback, or SPICE `.SUBCKT`)
- `push_firmware` — Push base64 firmware binary to a board slot
- `run_simulation` — Start, reset, or advance mixed-signal simulation
- `probe_signals` — Add oscilloscope probes and read waveform data
- `decode_bus` — Attach UART / I2C / SPI bus decoders
- `get_health_report` — Run circuit health diagnostics and power/current analysis

## MCP Client Configuration

Add to your MCP client config (Cursor / Claude Code / Gemini CLI):

```json
{
  "mcpServers": {
    "litz-easyeda": {
      "command": "npx",
      "args": ["-y", "@litz-sim/litz_easyeda_mcp"]
    }
  }
}
```

Optional flags / environment variables:

- `--port 4193` (`LITZ_EASYEDA_WS_PORT`)
- `--host 127.0.0.1` (`LITZ_EASYEDA_WS_HOST`)
- `--token <secret>` (`LITZ_EASYEDA_TOKEN`)

## Connect from EasyEDA Pro

1. Open **Litz Studio** inside EasyEDA Pro.
2. Open the **CLI / MCP** tab (or menu **工具 -> CLI / MCP 连接配置**).
3. Connect to `ws://127.0.0.1:4193/ws` (if `--token` is set, append `#<secret>` or enter the token in the Token field).
