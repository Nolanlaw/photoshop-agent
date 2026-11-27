# Changelog

## v0.2.0 (2026-11-27) — Creative Studio OS 架构升级

### 新增能力
- **27 工具类型化 MCP 界面**（禁用任意 `photoshop_execute_script` 与遥测）：
  - 新增 6 个专业工具（`photoshop-pro-tools.mjs`）：`photoshop_acr_smart_filter`（ACR 智能滤镜，16-bit 重开读回 `Ex12`/`Cl12`）、`photoshop_blend_if_and_styles`（8 滑块 Blend If 与 6 类图层样式，基于 Photoshop 26.8 二进制核对的 `SrcB/Srcl/SrcW/Srcm` & `DstB/Dstl/DstW/Dstt` 及图层 `json` 描述符读回）、`photoshop_luminosity_masks_and_channels`（16-bit 多级亮度蒙版与专色通道）、`photoshop_vector_path_and_typography`（闭合贝塞尔路径布尔运算与 CJK 排版防字体替换）、`photoshop_color_preflight_and_print`（ActionManager 整数 `depth` 16-bit/300 DPI/ICC/CMYK/32-bit EXR 预检）、`photoshop_daemon_control`。
  - 新增 5 个长尾工具（`photoshop-tail-tools.mjs`）：`photoshop_selection_and_mask_ops`、`photoshop_adjustment_layers_and_lut`（带色彩空间声明 3D `.cube` 守卫）、`photoshop_warp_and_displace`（智能对象透视变形与 `Dspl` 置换滤镜）、`photoshop_stack_actions_and_batch`（官方 `Nm + medn` 智能对象中值堆栈与防覆盖 CSV SHA-256 批清单）、`photoshop_timeline_and_stroke_handoff`（`paintbrushTool` 画笔参数设置/读回、贝塞尔描边与压感艺术手绘交接清单）。
- **单写者主机守护进程与可靠传输层**：新增 `scripts/daemon/`（SQLite WAL 任务账本、VRAM 仲裁器、单锁文件守卫、C1–C5 混沌故障恢复）与 `scripts/photoshop-remote-transport.mjs` / `photoshop-transport-router.mjs`（支持 TCP 49494 加密远程路由 + 文件锁 JSX 兜底）。
- **核心契约与三层物理验证引擎**：新增 `scripts/core/`（`ColorPipelineContract`、`WorkOrderIR`、`IncrementalCache`、`VisualServo`、`verify_engine.py` 图像 8/16-bit/ICC/DPI/ROI DRC、`cross-app-pipeline.mjs`）。
- **隔离真机全量 E2E 验收**：`scripts/spikes/live-e2e-photoshop.mjs` 在真实 Adobe Photoshop 2025 26.8.0 跑通 **13/13** 项隔离另存重开 + 原生回读 + 物理 DRC（`P50 = 11.57s`，`P95 = 21.00s`，零残留进程，源 SHA-256 100% 不变）。

### 关键修复
- 修正 Blend If 底层白场柔化键名（`Dstt`，非 `Dstm`）与 Photoshop 26.8 `blendRange` 仅暴露在图层 `json` 描述符中的读回机制。
- 修正置换滤镜四字符 ID（`Dspl`，非复制命令 `Dplc`）与图像堆栈渲染器 `Nm`/`medn` 参数。
- 修正 16-bit 文档位深检测（采用 ActionManager `depth` 整数，避免 ExtendScript 枚举差异）与 `paintbrushTool` 画笔选项写入方式。
