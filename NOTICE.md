# 第三方代码与素材说明

本项目在开发学习过程中移植/借鉴了以下外部项目的代码与设计，按其许可条款使用。

## neural-creator-dashboard

- 仓库：https://github.com/luoluo-121/neural-creator-dashboard
- 许可：PolyForm Noncommercial 1.0.0（源码公开，**非商业使用**；商业使用需另行授权）
- Required Notice: Copyright (c) 2026 luoluo-121 and neural-creator-dashboard contributors
- 使用范围：本项目为课程学习用途（非商业），移植了其图谱推理算法思路并适配企业资料库数据模型，见：
  - `frontend/src/lib/relevance/graph.js` —— 多类型边模型（归属/引用/标签/共振）、
    一跳邻居方向分组、二度关联、图谱统计、本地规则问答
  - `frontend/src/components/RelevanceInsight.vue` —— 关系链与「问你的图谱」交互范式
- 未移植：React 组件、视频素材（orb.mp4 / jellyfish.mp4，AI 生成内容）、Obsidian 笔记导入脚本。

## 素材

本仓库不包含任何第三方视频、图片素材；界面图形均由 CSS / SVG / Canvas 在本地绘制。

## 依赖

`frontend/package.json` 中的依赖（Vue / Vite / Pinia / Vue Router）各自保留其原有许可与版权声明。
