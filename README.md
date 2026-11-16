# Photoshop Agent

Windows 本机 Photoshop 2025 26.8 工作流。用原生 ExtendScript 修改编辑对象和图层。以新 PSD 保存并重开，用完整预览和原尺寸局部裁切检查成图。

## 设置

安装 Node.js 22 或更新版本，从本仓库根执行 `npm ci --ignore-scripts --prefix runtime/photoshop`。启动已安装的 Photoshop 2025 26.8。非默认安装路径可以设置 `PHOTOSHOP_PATH`，指向正在使用的 Photoshop.exe。可选本机 MCP 的 stdio 命令为 `node scripts/photoshop-mcp-local.mjs`，请在 Agent 配置中使用 node 和本文件的绝对路径。其准许工具见源文件中的允许列表。运行走本机，禁止遥测及任意脚本入口。

## 调用

| 任务 | 入口 |
| --- | --- |
| 样机建立、智能对象换图、批量导出 | `ps-capability.mjs mockup-quad` 或 `mockup-batch` |
| 局部修饰、16 位频率分离、加深减淡 | `ps-capability.mjs local-retouch` |
| 内容识别填充和独立清理图层 | `local-retouch` 工单中的 `remove_distraction` |
| 发丝和主体边缘 | `hair/ps-hair-isolation.mjs isolate` 或 `import-matte` |

```powershell
node scripts/workflows/photoshop/ps-capability.mjs local-retouch --help
node scripts/workflows/photoshop/ps-capability.mjs local-retouch --input .\retouch.json --output-report .\output\retouch.json
node scripts/workflows/photoshop/hair/ps-hair-isolation.mjs schema
node scripts/workflows/photoshop/hair/ps-hair-isolation.mjs isolate --input .\hair.json --output-report .\output\hair.json
```

最小清理工单示例。把路径换成本地素材和新输出，范围以照片宽高归一化。

```json
{
  "source_path": "C:/work/input.jpg",
  "output_psd_path": "C:/work/output/clean.psd",
  "output_dir": "C:/work/output/review",
  "frequency_separation": { "enabled": false },
  "dodge_burn": { "enabled": false },
  "rois": [
    {
      "id": "spot",
      "mode": "remove_distraction",
      "shape": "rectangle",
      "bounds": { "x1": 0.1, "y1": 0.2, "x2": 0.17, "y2": 0.27 },
      "feather_px": 2
    }
  ],
  "export_100pct_crops": true,
  "verify_reopen": true
}
```

关闭频率分离时，每个清理区写入独立的可切换图层。开启频率分离时，清理区进入频率分离的工作底图。选择适合单图材质的范围，检查前后裁切，再保存交付版。执行器保留原始智能对象。发丝可用 Photoshop 的设备端选主体，也可将 [本地 BiRefNet Lite ONNX](runtime/photoshop/models/birefnet-source.json) 的灰度遮罩写入可编辑用户蒙版。Adobe 云端生成式功能不在此本机入口中。 [Adobe Content-Aware Fill](https://helpx.adobe.com/photoshop/desktop/repair-retouch/remove-objects-fill-space/remove-objects-with-content-aware-fill.html)

## 恢复

每次调用指定新 PSD 和预览路径。同一 Photoshop 实例顺序执行。如果上一次原生调用超时，先检查它的 PSD 与回执，再接下一条命令。将原始文件或旧 PSD 作为恢复起点。各来源许可见 [Third-party notices](THIRD_PARTY_NOTICES.md)。
新部署默认在 `%LOCALAPPDATA%/CreativeAgent/Photoshop/transport` 串行化原生调用。已有旧桥接时，将 `CREATIVE_PS_TRANSPORT_DIR` 指到当前使用的传输状态目录，确保同一 Photoshop 实例共用锁。
