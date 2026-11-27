---
name: photoshop-agent
description: 通过本机 Photoshop 2025 (26.8.0+) MCP 闭环完成图层栈、Blend If、ACR 智能滤镜、矢量/CJK 排版、亮度蒙版、透视/置换变形、堆栈批处理、色彩预检与发丝/样机精修。
---

优先使用 27 个类型化 MCP 工具（默认关闭任意脚本入口与遥测）。所有破坏性或结构编辑必须写入新 PSD/PSB 工作副本，经保存→关闭→重开→原生描述符回读→物理 DRC 验收，并校验源资产 SHA-256 零变动。

完整架构、27 工具清单与本机配置见 [README.md](README.md) 与 [CHANGELOG.md](CHANGELOG.md)。
