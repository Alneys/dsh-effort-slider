# 推理等级滑块选择器 / Effort slider selector

中文 | [English](README.en.md)

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

## 功能概览

独立的推理等级滑块选择器：在对话输入框工具行中，模型选择器右侧
添加一个触发器与滑块面板，不替换原生模型选择器；
拖动调整后提交当前模型的 `reasoningEffort`，界面参考 dsh-effort-switcher 的滑块。

A standalone reasoning-effort slider picker: adds its own trigger and slider
panel to the right of the built-in model selector in the composer tool row,
without replacing it; dragging submits the current model's `reasoningEffort`.
The slider UI mirrors dsh-effort-switcher.

## 安装

```sh
dsh plugin add github:Alneys/dsh-effort-slider
```

## 预览

![推理等级滑块面板](screenshot.png)

## 与原生选择器的关系

触发器与滑块面板注册于 `conversation.input.right` 列表槽，借助 flex `order` 排到模型座位之后。

- 启用本插件且独立座位可见时，原生选择器触发器上的推理等级文字
  （`ModelSelect` 的 `.triggerEffort`）被隐藏，避免与独立触发器重复显示。
  隐藏通过结构选择器实现（原生触发器的模型名包裹 span 带有
  `data-provider-id`/`data-model-id`），不依赖构建生成的 CSS 模块类名。
- 仅在独立座位实际渲染时隐藏：模型只有一个可选档位（独立座位自动隐藏）
  时，原生推理等级文字仍正常显示。
- 触发器为纯文本：不再有滑块图标，仅显示当前档位名（与一个下拉箭头）。
- 触发器文字样式与原生推理等级文字一致：13px/20px、字重 400、
  caption 色调（`--dsw-alias-label-caption`）。

界面参考 dsh-effort-switcher 的滑块：轨道、填充、旋钮、刻度点、拖拽 fluid
更新与释放提交、被拒绝写入时的错误提示与回弹。滑块只控制推理等级，模型切换
仍由原生选择器负责。

## 用法

- 触发器显示当前强度档位名（如 `Xhigh`）；点击打开滑块面板。
- 拖动滑块并释放即提交。
- 面板内显示当前档位名与档位描述。
- 写入经 `modelDirectories` 的 `select()` 提交当前模型的 `reasoningEffort`，
  与原生选择器同一路径；被拒绝时滑块回到真实值并显示原因。
- 切换期间触发器与面板不置灰、不变暗：单次切换内 Host 目录状态会经历
  selecting → ready → loading → ready 的循环（写入成功后台保存默认模型会
  刷新共享模型目录），若随状态置灰会多次闪烁。busy 期间仅滑块本身禁用，
  `aria-busy` 仍会播报，旋钮钉住（pinned thumb）即写入中的反馈。

## 限制

- 模型未暴露推理强度、或可选档位不足两个时，选择器自动隐藏（含「默认」档
  在内仍只有一个选项的模型）。
- 子代理会话中不显示。
- 档位名来自模型目录（如 `Xhigh`），保持原样不翻译；界面文案走 locale。
- 纯客户端装饰：不修改原生模型选择器、host 插件、agent 预设或 profile 配置；
  启用期间对原生界面的唯一改动是隐藏触发器上的推理等级文字（见上）。

## 许可

[MIT + NO CLAUDE License（MITNC-1.0）](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
