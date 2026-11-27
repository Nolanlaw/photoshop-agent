<div align="center">

# Photoshop Agent · Creative Studio OS

**Production-grade local MCP server for Adobe Photoshop 2025 (26.8.0+) — 27 typed tools, single-writer daemon, color pipeline contract & save/reopen physical DRC.**

[![MCP](https://img.shields.io/badge/Protocol-MCP-1f6feb?style=flat-square)](https://modelcontextprotocol.io/)
[![Release](https://img.shields.io/badge/Release-v0.2.0-2da44e?style=flat-square)](https://github.com/Nolanlaw/photoshop-agent/releases/tag/v0.2.0)
[![Host](https://img.shields.io/badge/Photoshop-2025%20(26.8.0%2B)-31a8ff?style=flat-square)](https://www.adobe.com/products/photoshop.html)
[![Live E2E](https://img.shields.io/badge/Live%20Reopen%20E2E-13%2F13%20PASS-2da44e?style=flat-square)](#verified-real-host-benchmarks)
[![License](https://img.shields.io/badge/License-All%20Rights%20Reserved-6e7781?style=flat-square)](LICENSE)

**English** · [简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md) · [Agent Skill](SKILL.md)

---

**Creative Studio OS Suite:**
[**Photoshop Agent**](https://github.com/Nolanlaw/photoshop-agent) ·
[Lightroom Classic Agent](https://github.com/Nolanlaw/lightroom-classic-agent) ·
[DaVinci Resolve Agent](https://github.com/Nolanlaw/davinci-resolve-agent)

</div>

---

## Why Photoshop Agent?

Most community Photoshop MCP servers are thin wrappers that expose raw `execute_script` eval endpoints, mutate active files in place, crash under concurrent calls, and return `ok: true` without ever checking whether Photoshop actually saved valid pixels.

**Photoshop Agent** treats Adobe Photoshop as a deterministic, fault-tolerant local execution engine:

| Dimension | Typical Community MCP Wrappers | Photoshop Agent (`v0.2.0`) |
| :--- | :--- | :--- |
| **Security & Surface** | Raw arbitrary JSX eval + telemetry | **27 typed tools only**; arbitrary `photoshop_execute_script` & telemetry disabled by default |
| **Concurrency & Crash Safety** | Race conditions crash Photoshop / corrupt PSD | **Single-writer daemon** (SQLite WAL job ledger, VRAM arbiter, NTFS alias guard, C1–C5 chaos verified) |
| **Source Protection** | Overwrites active documents in place | **Immutable source policy**: every mutation writes a brand-new PSD/PSB work copy; hardlinks & path aliases rejected |
| **Color Integrity** | Blindly applies unannotated LUTs / drops bit depth | **`ColorPipelineContract`** blocks unannotated `.cube` LUTs, unauthorized gamut/bit-depth collapse |
| **Verification Oracle** | Trusts ExtendScript return string | **Save-As → Close → Reopen → Native Descriptor Readback → 8/16-bit ICC/DPI Physical DRC** |
| **Photoshop 26.8 Accuracy** | Broken on modern AM descriptors | **Binary-verified ActionManager IDs** (`Dstt` Blend If + `json` readback, `Dspl` displace, `Nm+medn` stack, `paintbrushTool` options) |

---

## Architecture

```mermaid
flowchart LR
  Client["AI Client<br/>Claude / Cursor / Codex / Antigravity"] -->|"MCP stdio (27 typed tools)"| Facade["photoshop-mcp-local.mjs<br/>Schema Validation + Whitelist"]
  Facade -->|"Idempotent Job / Lock"| Daemon["Single-Writer Daemon<br/>SQLite WAL · VRAM Arbiter · File Guard"]
  Facade -->|"Preferred / Fallback"| Router["Transport Router<br/>TCP 49494 Remote · File-Locked JSX"]
  Router -->|"SuspendHistory (1 Undo Step)"| Host["Adobe Photoshop 2025 (26.8.0+)"]
  Host -->|"Save-As New Work Copy → Close → Reopen"| Readback["Native Descriptor Readback<br/>Layers · BlendRange JSON · ACR Ex12/Cl12 · Paths"]
  Readback -->|"Export Verification TIFF"| DRC["Physical DRC Engine (verify_engine.py)<br/>8/16-bit · ICC SHA-256 · DPI ≥ 300 · 100% ROI"]
```

---

## Visual Demo (Pre-Public Media Slot)

> _Repository is currently **Private**. Before any public release, drop 2–3 real before/after comparisons or 15-second recordings here:_
> - `docs/media/demo-acr-blend-if.gif` — 16-bit ACR Smart Filter + Blend If + reopen readback
> - `docs/media/demo-hair-retouch.png` — 16-bit frequency separation & BiRefNet hair matte 100% crop comparison
> - `docs/media/demo-mockup-batch.gif` — Smart Object perspective quad & batch SKU export

---

## Capability Matrix & 27-Tool Catalog

| Category | Tools | Key Native Capabilities |
| :--- | :--- | :--- |
| **Pro Native Expansion (6)** | `photoshop_acr_smart_filter`, `photoshop_blend_if_and_styles`, `photoshop_luminosity_masks_and_channels`, `photoshop_vector_path_and_typography`, `photoshop_color_preflight_and_print`, `photoshop_daemon_control` | 16-bit ACR Smart Filter (`Ex12/Cl12` reopen readback), 8-slider Blend If (`SrcB..Srcm / DstB..Dstt` + `json` readback) & 6 layer styles, 5-channel luminosity masks & spot channels, closed Bezier booleans + CJK typography without font substitution, ActionManager `depth` 16-bit/300 DPI/ICC/CMYK/32-bit EXR preflight |
| **Tail Pro Recipes (5)** | `photoshop_selection_and_mask_ops`, `photoshop_adjustment_layers_and_lut`, `photoshop_warp_and_displace`, `photoshop_stack_actions_and_batch`, `photoshop_timeline_and_stroke_handoff` | Color Range/feather/vector masks with zero-delta complement check, Curves/Levels/HSL/annotated 3D `.cube` LUT, Smart Object perspective warp & `Dspl` displace, `Nm+medn` Smart Object median stack & SHA-256 CSV batch plans, frame/keyframe timeline, `paintbrushTool` path strokes & pressure-painting handoff manifest |
| **Commercial Finishing (4)** | `photoshop_local_retouch`, `photoshop_hair_isolation`, `photoshop_mockup_quad`, `photoshop_mockup_batch` | 16-bit frequency separation, neutral-gray Dodge & Burn, Content-Aware Fill on isolated layers, device Subject / local BiRefNet Lite ONNX hair matting, Smart Object packaging mockup batch replacement |
| **Document, Layer & Safety Core (12)** | `photoshop_ping`, `photoshop_get_state`, `photoshop_get_document_info`, `photoshop_open_image`, `photoshop_save_document`, `photoshop_close_document`, `photoshop_get_layers`, `photoshop_select_layer_by_name`, `photoshop_update_text_content`, `photoshop_export_as`, `photoshop_inspect_advanced`, `photoshop_reconcile_pending` | Document/layer inspection, safe export, explicit timeout receipt reconciliation (never blind retry) |

---

## 1-Minute Quickstart

### Prerequisites
- **Windows 10/11 (x64)** with **Adobe Photoshop 2025 (26.8.0+)** installed
- **Node.js 22+** (tested on Node.js 24) and **Python 3.12**

### 1. Install Dependencies
```powershell
npm ci --ignore-scripts --prefix runtime/photoshop
python -m pip install -r requirements.txt
```

### 2. Register in Your MCP Client

<details open>
<summary><b>Claude Desktop / Cursor / Antigravity (<code>mcp.config.example.json</code>)</b></summary>

Replace `${CREATIVE_AGENT_ROOT}` and `${NODE_BIN}` with absolute paths (see [mcp.config.example.json](mcp.config.example.json)):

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
<summary><b>Codex CLI (<code>codex.config.example.toml</code>)</b></summary>

Copy [codex.config.example.toml](codex.config.example.toml) into `~/.codex/config.toml` and replace path placeholders.
</details>

### Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `PHOTOSHOP_PATH` | No | Standard Adobe 2025 path | Custom `Photoshop.exe` absolute path |
| `PHOTOSHOP_INCLUDE_LOCAL_RECIPES` | Yes | `1` | Enables all typed Pro + Tail + Commercial recipes |
| `PHOTOSHOP_TOOL_WHITELIST` | No | Safe 27-tool allowlist | Comma-separated tool filter (blocks arbitrary script eval) |
| `PHOTOSHOP_MCP_NO_LAUNCH` | No | `1` | Prevents unintended GUI launches during offline calls |
| `CREATIVE_PS_TRANSPORT_DIR` | No | `%LOCALAPPDATA%/CreativeAgent/Photoshop/transport` | Shared serialization lock directory for the Photoshop host |
| `PHOTOSHOP_REMOTE_PASSWORD` | No | _(unset)_ | Optional TCP `49494` remote connection password (falls back to JSX lock if unset) |

---

## Verified Real-Host Benchmarks

All metrics below were measured directly on **Windows x64 + Adobe Photoshop 2025 `26.8.0` + Node.js 24 + Python 3.12**:

| Verification Suite | Scope | Measured Result |
| :--- | :--- | :--- |
| **Isolated Live Reopen E2E** | `P02, P03, P04, P06, P07, P10-perspective, P10-displace, P11-P12, P13, P14, P15-stack, P15-csv, P16` | **13 / 13 PASS** · `P50 = 11.57s` · `P95 = 21.00s` · 12/12 source SHA-256 unchanged · 0 stray PIDs |
| **MCP Stdio Surface Benchmark** | 27 tools (`initialize` / `tools/list` / warm recipe call) | Init `582 ms` · List `6.24 ms` · Warm call `8.74 ms` · 62.8 KB schema |
| **Automated Unit & Contract Tests** | Core kernel, daemon C1–C5 chaos, Pro/Tail JSX syntax & safety guards | **100% PASS** (part of 81/81 full-suite regression + 5/5 chaos) |

---

## Safety Guarantees & Known Boundaries

- **Zero Source Mutation**: Every write recipe duplicates into a fresh output path and rejects hardlinks, junctions, and existing target paths.
- **Explicit Timeout Reconciliation**: If Photoshop times out, the transport enters quarantine; call `photoshop_reconcile_pending` to verify state instead of blindly re-running edits.
- **Honest Host Boundaries**:
  - Adobe cloud Generative Fill / Firefly endpoints are intentionally excluded (not exposed to local ExtendScript).
  - Tablet pressure-sensitive artistic brushwork emits a structured `human_handoff_manifest` rather than faking flat strokes.
  - Full 27-blend-mode exhaustive matrix, Liquify `.msh` file loading, 32-bit EXR export, and CMYK physical soft-proofing are covered by typed contracts/dry-runs and queued for real-asset studio acceptance.

---

## Testing

```powershell
# Offline regression suite (does not launch Photoshop)
node --test tests/test_core_kernel.mjs tests/test_creative_host_daemon.mjs tests/test_photoshop_mcp_local.mjs tests/test_phase2_pro_expansion.mjs tests/test_phase3_tail_and_pipelines.mjs

# Isolated live host E2E (close any running Photoshop first)
node scripts/spikes/live-e2e-photoshop.mjs --dry-run
node scripts/spikes/live-e2e-photoshop.mjs --out-dir ./runs/live-ps
```

---

## Roadmap

- [ ] Real heavy studio asset end-to-end showcase (32-bit EXR, CMYK print proof, 16-bit portrait retouch 100% crops)
- [ ] Cross-app real-host pipeline (`Lightroom Classic ↔ Photoshop ↔ DaVinci Resolve`) with visual-servo grading loop
- [ ] One-line installer & GitHub Actions CI workflow prior to public release

## Third-Party Notices & License

- Third-party open-source dependencies (MIT) are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `licenses/`.
- Original code in this private repository is currently **All Rights Reserved** — see [LICENSE](LICENSE).
