<div align="center">

# Photoshop Agent · Creative Studio OS

**面向 Adobe Photoshop 2025 (26.8.0+) 的生产级本机 MCP 服务器 —— 27 个类型化工具、单写者主机守护进程、色彩管线契约与保存/重开物理 DRC。**

[![MCP](https://img.shields.io/badge/Protocol-MCP-1f6feb?style=flat-square)](https://modelcontextprotocol.io/)
[![Release](https://img.shields.io/badge/Release-v0.2.0-2da44e?style=flat-square)](https://github.com/Nolanlaw/photoshop-agent/releases/tag/v0.2.0)
[![Host](https://img.shields.io/badge/Photoshop-2025%20(26.8.0%2B)-31a8ff?style=flat-square)](https://www.adobe.com/products/photoshop.html)
[![Live E2E](https://img.shields.io/badge/实机重开实测-13%2F13%20全绿-2da44e?style=flat-square)](#实机基准与验证结果)
[![License](https://img.shields.io/badge/License-All%20Rights%20Reserved-6e7781?style=flat-square)](LICENSE)

[English](README.md) · **简体中文** · [更新日志](CHANGELOG.md) · [Agent Skill](SKILL.md)

---

**Creative Studio OS 三仓套件：**
[**Photoshop Agent**](https://github.com/Nolanlaw/photoshop-agent) ·
[Lightroom Classic Agent](https://github.com/Nolanlaw/lightroom-classic-agent) ·
[DaVinci Resolve Agent](https://github.com/Nolanlaw/davinci-resolve-agent)

</div>

---

## 为什么选择 Photoshop Agent？

大多数社区 Photoshop MCP 只是暴露原始 `execute_script` 的薄封装：并发写入容易撞崩宿主、原地覆写原文件、超时后盲目重试、也不核对落盘像素与色彩元数据。**Photoshop Agent** 把 Photoshop 封装为可验证、可恢复的本机专业执行引擎：

| 对比维度 | 普通社区 MCP 封装 | Photoshop Agent (`v0.2.0`) |
| :--- | :--- | :--- |
| **安全边界** | 开放任意 JSX 执行 + 上游遥测 | **仅暴露 27 个类型化工具**，默认禁用 `photoshop_execute_script` 与遥测 |
| **并发与崩溃恢复** | 多调用抢锁导致宿主崩溃或文件损坏 | **单写者主机守护进程**（SQLite WAL 账本、VRAM 仲裁、NTFS 别名守卫、C1–C5 混沌通过） |
| **源资产保护** | 原地修改打开的文档 | **源资产不可变**：每次编辑输出全新 PSD/PSB 工作副本，拦截硬链接与别名覆盖 |
| **色彩与位深守卫** | 盲套无元数据 LUT / 静默降位深 | **`ColorPipelineContract`** 拦截无空间声明 `.cube` LUT 与未授权色域/位深降级 |
| **交付验收神谕** | 仅相信脚本返回字符串 | **另存新副本 → 关闭 → 重开 → 原生描述符回读 → 8/16-bit ICC/DPI 物理 DRC** |
| **Photoshop 26.8 深度适配** | 现代版本描述符键名报错 | **二进制实测校准 ActionManager ID**（`Dstt` Blend If + 图层 `json` 读回、`Dspl` 置换、`Nm+medn` 堆栈、`paintbrushTool` 画笔参数） |

---

## 系统架构

```mermaid
flowchart LR
  Client["AI 客户端<br/>Claude / Cursor / Codex / Antigravity"] -->|"MCP stdio（27 类型化工具）"| Facade["photoshop-mcp-local.mjs<br/>Schema 校验 + 白名单"]
  Facade -->|"幂等作业 / 单写者锁"| Daemon["单写者守护进程<br/>SQLite WAL · VRAM 仲裁 · 文件守卫"]
  Facade -->|"远程优先 / JSX 兜底"| Router["传输路由器<br/>TCP 49494 加密远程 · 文件锁 JSX"]
  Router -->|"SuspendHistory 单步撤销"| Host["Adobe Photoshop 2025 (26.8.0+)"]
  Host -->|"另存新副本 → 关闭 → 重开"| Readback["原生描述符回读<br/>图层 · BlendRange JSON · ACR Ex12/Cl12 · 路径"]
  Readback -->|"导出验证 TIFF"| DRC["物理 DRC 引擎 (verify_engine.py)<br/>8/16-bit · ICC SHA-256 · DPI ≥ 300 · 100% ROI"]
```

---

## 视觉演示区（公开前预留）

> 当前仓库为 **Private 私有状态**，公开前可在此放入 2–3 组实拍前后对比图或 15 秒操作录屏：
> - `docs/media/demo-acr-blend-if.gif` —— 16-bit ACR 智能滤镜 + Blend If 8 滑块重开读回
> - `docs/media/demo-hair-retouch.png` —— 16-bit 频率分离与 BiRefNet 发丝抠图 100% 局部裁切对比
> - `docs/media/demo-mockup-batch.gif` —— 智能对象四点透视样机批量换图

---

## 能力矩阵与 27 工具清单

| 分组 | 工具清单 | 核心原生能力 |
| :--- | :--- | :--- |
| **专业扩展工具（6）** | `photoshop_acr_smart_filter`、`photoshop_blend_if_and_styles`、`photoshop_luminosity_masks_and_channels`、`photoshop_vector_path_and_typography`、`photoshop_color_preflight_and_print`、`photoshop_daemon_control` | 16-bit ACR 智能滤镜（重开读回 `Ex12/Cl12`）、Blend If 8 滑块（`SrcB..Srcm / DstB..Dstt` + `json` 读回）与 6 类图层样式、16-bit 5 通道亮度蒙版与专色通道、闭合贝塞尔布尔与防替换 CJK 排版、AM 整数 `depth` 16-bit/300 DPI/ICC/CMYK/32-bit EXR 预检 |
| **长尾专业配方（5）** | `photoshop_selection_and_mask_ops`、`photoshop_adjustment_layers_and_lut`、`photoshop_warp_and_displace`、`photoshop_stack_actions_and_batch`、`photoshop_timeline_and_stroke_handoff` | 色彩范围/羽化/矢量蒙版与补集零变动校验、曲线/色阶/带声明 3D `.cube` LUT、智能对象透视变形与 `Dspl` 置换、官方 `Nm+medn` 中值智能对象堆栈与 SHA-256 CSV 批清单、时间轴帧/关键帧、`paintbrushTool` 画笔描边与压感手绘交接清单 |
| **商业精修与样机（4）** | `photoshop_local_retouch`、`photoshop_hair_isolation`、`photoshop_mockup_quad`、`photoshop_mockup_batch` | 16-bit 频率分离、中性灰加深减淡、独立图层内容识别填充、设备端选主体 / 本地 BiRefNet Lite ONNX 发丝遮罩、智能对象包装样机批量导出 |
| **基础读写与故障对账（12）** | `photoshop_ping`、`photoshop_get_state`、`photoshop_get_document_info`、`photoshop_open_image`、`photoshop_save_document`、`photoshop_close_document`、`photoshop_get_layers`、`photoshop_select_layer_by_name`、`photoshop_update_text_content`、`photoshop_export_as`、`photoshop_inspect_advanced`、`photoshop_reconcile_pending` | 文档/图层查询、安全导出、超时后显式对账（绝不盲目重试） |

---

## 1 分钟快速上手

### 环境要求
- **Windows 10/11 (x64)** + **Adobe Photoshop 2025 (26.8.0+)**
- **Node.js 22+**（实测 Node.js 24）与 **Python 3.12**

### 1. 安装依赖
```powershell
npm ci --ignore-scripts --prefix runtime/photoshop
python -m pip install -r requirements.txt
```

### 2. 配置 MCP 客户端

<details open>
<summary><b>Claude Desktop / Cursor / Antigravity（参考 <code>mcp.config.example.json</code>）</b></summary>

将 `${CREATIVE_AGENT_ROOT}` 与 `${NODE_BIN}` 替换为本机绝对路径：

```json
{
  "mcpServers": {
    "creative_photoshop": {
      "command": "${NODE_BIN}",
      "args": ["${CREATIVE_AGENT_ROOT}/scripts/photoshop-mcp-local.mjs"],
      "cwd": "${CREATIVE_AGENT_ROOT}",
      "env": {
        "PHOTOSHOP_INCLUDE_LOCAL_RECIPES": "1",
        "PHOTOSHOP_MCP_NO_LAUNCH": "1",
        "ANALYTICS_DISABLED": "1"
      }
    }
  }
}
```
</details>

<details>
<summary><b>Codex CLI（参考 <code>codex.config.example.toml</code>）</b></summary>

复制 [codex.config.example.toml](codex.config.example.toml) 到 `~/.codex/config.toml` 并替换本机路径占位符。
</details>

### 环境变量

| 变量名 | 必填 | 默认值 | 说明 |
| :--- | :---: | :--- | :--- |
| `PHOTOSHOP_PATH` | 否 | Adobe 2025 默认路径 | 自定义 `Photoshop.exe` 绝对路径 |
| `PHOTOSHOP_INCLUDE_LOCAL_RECIPES` | 是 | `1` | 开启全部专业/长尾/商业配方工具 |
| `PHOTOSHOP_TOOL_WHITELIST` | 否 | 27 工具安全白名单 | 逗号分隔工具列表（阻止任意脚本执行） |
| `PHOTOSHOP_MCP_NO_LAUNCH` | 否 | `1` | 离线调用时禁止自动拉起 Photoshop GUI |
| `CREATIVE_PS_TRANSPORT_DIR` | 否 | `%LOCALAPPDATA%/CreativeAgent/Photoshop/transport` | 同一 Photoshop 实例的串行锁状态目录 |
| `PHOTOSHOP_REMOTE_PASSWORD` | 否 | _(未设置)_ | 可选 TCP `49494` 远程加密密码（未设置时自动走文件锁 JSX） |

---

## 实机基准与验证结果

| 验证套件 | 覆盖范围 | 实测数据 |
| :--- | :--- | :--- |
| **隔离真机重开 E2E** | `P02, P03, P04, P06, P07, P10-perspective, P10-displace, P11-P12, P13, P14, P15-stack, P15-csv, P16` | **13 / 13 全绿** · `P50 = 11.57s` · `P95 = 21.00s` · 12/12 源哈希零变动 · 零残留进程 |
| **MCP Stdio 表面基准** | 27 工具（初始化 / 列举 / 热调用） | 初始化 `582 ms` · 列举 `6.24 ms` · 热调用 `8.74 ms` · 62.8 KB schema |
| **自动化单测与混沌验证** | 核心契约、单写者守护进程 C1–C5、Pro/Tail JSX 语法与防覆盖守卫 | **100% 通过**（归属全仓 81/81 回归 + 5/5 混沌套件） |

---

## 安全守则与客观边界

- **源资产零覆写**：所有写操作强制输出全新路径，拦截硬链接、目录联接与已有目标覆盖。
- **超时先对账后继续**：原生调用超时后传输层自动进入隔离态，需调用 `photoshop_reconcile_pending` 核对回执与工作副本，禁止盲目自动重试。
- **诚实的宿主边界**：
  - Adobe 云端生成式填充 / Firefly 未对本地脚本开放，不包含在本机入口中。
  - 数位板压感艺术手绘通过 `human_handoff_manifest` 移交人类画师无缝接管原 PSD，不做低质伪造。
  - 全部 27 种混合模式穷举、Liquify `.msh` 实机加载、32-bit EXR 实机导出与 CMYK 物理软打样已完成契约与离线校验，列为后续商业重型样片实测项。

---

## 运行测试

```powershell
# 离线回归（不启动 Photoshop）
node --test tests/test_core_kernel.mjs tests/test_creative_host_daemon.mjs tests/test_photoshop_mcp_local.mjs tests/test_phase2_pro_expansion.mjs tests/test_phase3_tail_and_pipelines.mjs

# 隔离真机全量重开 E2E（请先关闭运行中的 Photoshop）
node scripts/spikes/live-e2e-photoshop.mjs --dry-run
node scripts/spikes/live-e2e-photoshop.mjs --out-dir ./runs/live-ps
```

---

## 第三方声明与版权许可

- 上游第三方开源组件（MIT）详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 `licenses/`。
- 本私有仓库自研代码当前保留全部权利（**All Rights Reserved**），详见 [LICENSE](LICENSE)。
