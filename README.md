# Photoshop Agent v0.2.0

面向 **Adobe Photoshop 2025 (26.8.0+)** 的专业级本机 MCP 代理与 **Creative Studio OS** 核心工作流。提供 **27 个类型化 MCP 工具**、单写者主机守护进程、严格色彩契约（`ColorPipelineContract`）、三层物理 DRC 验收（保存→关闭→重开→原生回读→图像物理核验），默认禁用任意脚本入口与遥测，确保源资产 SHA-256 零污染。

## 实机验收结果（Adobe Photoshop 2025 26.8.0）

- **隔离真机 E2E（`scripts/spikes/live-e2e-photoshop.mjs`）**：**13/13 全绿通过**（`P02, P03, P04, P06, P07, P10-perspective, P10-displace, P11-P12, P13, P14, P15-stack, P15-csv, P16`），每项均完成新 PSD 另存、关闭、重开、原生描述符回读、8/16-bit sRGB/ICC/300 DPI 物理 DRC 与源哈希一致性核对，退出零残留进程。
- **自动化回归**：Node + Python 核心契约、单写者守护进程（C1–C5 混沌测试）、蜕变/差分校准全部通过。

## 核心架构与目录

| 模块 | 路径 | 说明 |
| --- | --- | --- |
| MCP 本地入口与路由 | `scripts/photoshop-mcp-local.mjs`、`photoshop-transport-router.mjs` | 27 工具白名单暴露、49494 远程/原生 JSX 双路串行路由 |
| 专业扩展工具（6） | `scripts/mcp/photoshop-pro-tools.mjs` | ACR 智能滤镜、Blend If 与图层样式、16-bit 亮度蒙版、贝塞尔矢量与 CJK 排版、色彩/印刷预检、守护进程控制 |
| 长尾配方工具（5） | `scripts/mcp/photoshop-tail-tools.mjs` | 选区与蒙版运算、调整图层与带声明 3D LUT、智能对象透视/置换变形、焦点/中值堆栈与 CSV 批清单、时间轴/画笔描边与压感交接 |
| 既有商业精修/发丝/样机 | `scripts/mcp/photoshop-recipes.mjs`、`scripts/workflows/photoshop/` | 16-bit 频率分离、中性灰 D&B、内容识别填充、BiRefNet 发丝抠图、智能对象样机批换 |
| 单写者守护进程 | `scripts/daemon/` | SQLite WAL 幂等账本、VRAM 仲裁器、单锁文件守卫 |
| 核心内核与物理 DRC | `scripts/core/` | 色彩管线契约、工作单 IR、增量缓存、视觉伺服、`verify_engine.py` |

## 安装与配置

1. 安装 **Node.js 22+（推荐 24）** 与 **Python 3.12**，在仓库根目录安装依赖：
   ```powershell
   npm ci --ignore-scripts --prefix runtime/photoshop
   python -m pip install -r requirements.txt
   ```
2. 安装并启动 **Adobe Photoshop 2025 (26.8.0+)**（非默认安装路径请设置 `PHOTOSHOP_PATH`）。
3. 复制 [`mcp.config.example.json`](mcp.config.example.json) 或 [`codex.config.example.toml`](codex.config.example.toml)，将 `${CREATIVE_AGENT_ROOT}`、`${NODE_BIN}` 替换为本机绝对路径后注册到 MCP 客户端（默认禁用自动拉起 Photoshop 与遥测，仅暴露 27 个受控工具）。

## 验证命令

```powershell
# 离线单测（不启动 Photoshop）
node --test tests/test_core_kernel.mjs tests/test_creative_host_daemon.mjs tests/test_photoshop_mcp_local.mjs tests/test_phase2_pro_expansion.mjs tests/test_phase3_tail_and_pipelines.mjs

# 隔离真机全量重开 E2E（需确保当前无运行中的 Photoshop 实例）
node scripts/spikes/live-e2e-photoshop.mjs --dry-run
node scripts/spikes/live-e2e-photoshop.mjs --out-dir ./runs/live-ps
```

## 恢复与许可

每次调用默认要求全新输出路径（防硬链接/同路径覆盖源资产），同一 Photoshop 实例按单写者锁串行执行。超时后需先通过 `photoshop_reconcile_pending` 核对回执与工作副本，禁止盲目自动重试。第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
