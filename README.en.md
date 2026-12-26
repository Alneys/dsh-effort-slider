# Effort slider selector

[中文](README.md) | English

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

## Features

A standalone reasoning-effort slider picker: adds its own trigger and slider
panel to the right of the built-in model selector in the composer tool row,
without replacing it; dragging submits the current model's `reasoningEffort`.
The slider UI mirrors dsh-effort-switcher.

## Installation

```sh
dsh plugin add github:Alneys/dsh-effort-slider
```

## Preview

![Effort slider panel](screenshot.png)

## Relation to the native selector

The trigger and slider panel are registered in the `conversation.input.right` list slot, ordered after the model seat via flex `order`.

- When this plugin is enabled and its standalone seat is on screen, the native
  trigger's effort caption (`ModelSelect`'s `.triggerEffort`) is hidden so it
  does not duplicate the standalone trigger. Hiding uses a structural selector
  (the native trigger's model-label wrapper carries
  `data-provider-id`/`data-model-id`), not the build-generated CSS-module
  class names.
- The caption is hidden only while the standalone seat actually renders; a
  model with a single selectable level (where the standalone seat hides itself)
  keeps showing the native effort caption.
- The trigger is plain text: no slider glyph, only the current level name
  (with a dropdown chevron).
- The trigger text style matches the native effort caption: 13px/20px, weight
  400, caption tone (`--dsw-alias-label-caption`).

The slider UI mirrors dsh-effort-switcher: rail, fill, knob, tick dots, fluid
drag with commit on release, error notice and snap-back on refused writes. The
slider controls thinking effort only; model switching stays with the native
selector.

## Usage

- The trigger shows the current effort level name (e.g. `Xhigh`); clicking it
  opens the slider panel.
- Drag the slider and release to submit.
- The panel shows the current level name and description.
- Writes submit the current model's `reasoningEffort` through the
  `modelDirectories` `select()` path, same as the native seat; a refused write
  snaps the thumb back to the real value and shows the reason.
- The trigger and panel never dim during a switch: within one switch the Host
  directory status cycles selecting → ready → loading → ready (a background
  default-model save refreshes the shared catalog after the write resolves),
  so following it with a disabled state flickered. While busy only the slider
  itself is disabled, `aria-busy` still announces it, and the pinned thumb is
  the in-flight feedback.

## Limitations

- The selector hides itself when a model exposes no reasoning levels or fewer
  than two selectable ones (counting the provider-default level when present).
- Hidden in subagent sessions.
- Level names come from the model directory (e.g. `Xhigh`) and are shown as
  reported; UI strings are localized.
- Pure client-side decoration: the native model selector, host plugins, agent
  presets, and profile configuration are untouched; the only change to the
  native surface while enabled is hiding the trigger's effort caption (above).

## License

[MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
