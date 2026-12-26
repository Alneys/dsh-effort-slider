/**
 * Client half of the effort-slider decoration: a standalone reasoning-effort
 * picker placed beside the native model selector in the composer tool row.
 *
 * This decoration does NOT replace the built-in
 * model seat (conversation.input.model keeps its native selector). It
 * registers its own compact trigger in conversation.input.right — the list
 * slot of the composer tool row — and, because the slot anchors render with
 * display:contents inside the flex .standardControls container, a flex `order`
 * on this root moves the trigger to the right of the model seat while the
 * native selector stays exactly where it was.
 *
 * The slider panel (rail, fill, knob,
 * ticks, fluid drag with commit on release, pinned thumb until the
 * host projection settles) only controls reasoning effort; model
 * selection remains the native control's job. Writes go through the same
 * modelDirectories directory select() path the host seat uses.
 *
 * While this decoration is enabled the native seat's own effort caption is
 * hidden (the standalone trigger replaces it), the trigger renders as plain
 * text with no leading glyph, and its text style mirrors the native effort
 * caption (13/20 regular, caption tone).
 */
window.__ModuleLoader__.load({
  id: 'dsh-effort-slider',
  factory(require) {
    const React = require('react');
    const {
      createElement: h,
      useCallback,
      useEffect,
      useMemo,
      useRef,
      useState,
      useSyncExternalStore,
    } = React;

    /** Locale namespace owned by this decoration. */
    const NS = 'effortSlider';

    const zh = {
      'trigger.aria': '推理等级',
      'panel.title': '推理等级',
      'default.level': '默认',
      'err.busy': '当前会话已被占用，可能是其他正在运行的 DSH 导致的，请退出后重试。',
      'err.unsupported': '此模型不支持当前推理强度。',
      'err.default': '推理强度切换失败。',
    };
    const en = {
      'trigger.aria': 'Reasoning effort',
      'panel.title': 'Reasoning effort',
      'default.level': 'Default',
      'err.busy': 'The session is in use; close other running DSH instances and retry.',
      'err.unsupported': 'This model does not support the current reasoning effort.',
      'err.default': 'Could not change reasoning effort.',
    };

    /** Component-local styles rendered as React elements (unmount removes them); theme tokens only. */
    const STYLES = `
.dsh-esl-root {
  --dsh-esl-panel-bg: linear-gradient(var(--dsw-specific-menu), var(--dsw-specific-menu)), var(--dsw-alias-bg-base, #fff);
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
  /* The slot anchors are display:contents, so this root is the flex item of
     .standardControls; order 1 places it after the model seat (order 0). */
  order: 1;
  /* The host .standardControls gap is 12px (unlike .tools it never shrinks in
     the narrow-container rule); the negative margin pulls the trigger to a
     4px gap beside the model seat. */
  margin-left: -8px;
}
.dsh-esl-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  max-width: 240px;
  padding: 0 8px;
  border: none;
  border-radius: var(--dsw-radius-sm, 24px);
  background: 0 0;
  /* Mirrors the native seat's effort caption (ModelSelect .triggerEffort),
     which this trigger replaces (module header). */
  color: var(--dsw-alias-label-caption);
  font-size: 13px;
  font-weight: 400;
  line-height: 20px;
  cursor: pointer;
  outline: none;
}
@media (hover: hover) {
  .dsh-esl-trigger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-esl-trigger:focus-visible {
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-border-l3));
}
.dsh-esl-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dsh-esl-chevron { flex: none; color: var(--dsw-alias-label-caption); transition: transform .12s; }
.dsh-esl-chevronOpen { transform: rotate(180deg); }
.dsh-esl-menu {
  z-index: 9999;
  border: 1px solid var(--dsw-alias-border-inverted);
  background: var(--dsh-esl-panel-bg);
  width: min(280px, calc(100vw - 32px));
  max-height: min(380px, calc(100vh - 96px));
  box-shadow: var(--dsw-shadow-lv3);
  color: var(--dsw-alias-label-primary);
  border-radius: var(--dsw-radius-lg, 10px);
  flex-direction: column;
  padding: 3px;
  display: flex;
  overflow: hidden;
  animation: dsh-esl-pop .12s ease-out;
}
/* DSH 0.2+ applies corner-shape: superellipse(1.5) to every element, which
   turns border-radius circles into rounded squares. The slider's pill and
   round parts opt back out the same way the host's own circular controls do. */
.dsh-esl-sliderWrap {
  padding: 6px 8px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: none;
}
.dsh-esl-sliderHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-esl-sliderHead strong {
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
}
.dsh-esl-sliderRail {
  position: relative;
  height: 26px;
  margin: 8px 0 10px;
}
.dsh-esl-sliderGroove {
  position: absolute;
  inset: 0;
  overflow: hidden;
  corner-shape: round;
  border-radius: 13px;
  pointer-events: none;
}
.dsh-esl-sliderTrack, .dsh-esl-sliderFill {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  corner-shape: round;
  border-radius: 13px;
  pointer-events: none;
}
.dsh-esl-sliderTrack {
  right: 0;
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsh-esl-sliderFill {
  z-index: 1;
  overflow: hidden;
  background: #3b82f6;
  transition: width .315s ease;
}
.dsh-esl-sliderBloom {
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, #3b82f6 0%, #7b6cff 52%, #b56bff 100%);
  opacity: 0;
  transition: opacity .315s ease;
}
.dsh-esl-sliderFillMax .dsh-esl-sliderBloom { opacity: 1; }
.dsh-esl-sliderKnob {
  position: absolute;
  z-index: 4;
  top: 50%;
  width: 30px;
  height: 30px;
  margin-left: -15px;
  pointer-events: none;
  transform: translateY(-50%);
  transition: left .315s ease;
}
.dsh-esl-sliderKnobFace {
  width: 100%;
  height: 100%;
  corner-shape: round;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: none;
}
.dsh-esl-sliderTicks {
  position: absolute;
  z-index: 2;
  top: 0;
  right: 15px;
  bottom: 0;
  left: 15px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  pointer-events: none;
}
.dsh-esl-sliderTick {
  width: 4px;
  height: 4px;
  corner-shape: round;
  border-radius: 50%;
  background: rgb(255 255 255 / 38%);
}
.dsh-esl-slider {
  -webkit-appearance: none;
  appearance: none;
  position: absolute;
  z-index: 3;
  top: 50%;
  right: 0;
  bottom: auto;
  left: 0;
  width: 100%;
  height: 38px;
  transform: translateY(-50%);
  margin: 0;
  background: transparent;
  cursor: pointer;
  outline: none;
  accent-color: transparent;
  color: transparent;
}
/* Disabled while the directory is busy, but never dimmed — the flicker
   rationale is on the trigger below. The pinned thumb is the busy feedback. */
.dsh-esl-slider:disabled { cursor: wait; }
.dsh-esl-slider::-webkit-slider-runnable-track {
  height: 26px;
  border: none;
  border-radius: 13px;
  background: transparent;
}
.dsh-esl-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  box-sizing: border-box;
  width: 30px;
  height: 30px;
  margin-top: -2px;
  border-radius: 50%;
  background: transparent;
  border: none;
  box-shadow: none;
  cursor: pointer;
}
.dsh-esl-slider::-moz-range-track, .dsh-esl-slider::-moz-range-progress {
  height: 26px;
  border: none;
  border-radius: 13px;
  background: transparent;
}
.dsh-esl-slider::-moz-range-thumb {
  box-sizing: border-box;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: transparent;
  border: none;
  box-shadow: none;
  cursor: pointer;
}
.dsh-esl-sliderDesc {
  margin: 2px 0 0;
  color: var(--dsw-alias-label-caption);
  font-size: 11px;
  line-height: 15px;
}
.dsh-esl-sliderError {
  margin: 4px 2px 2px;
  padding: 4px 6px;
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-interactive-bg-hover-danger);
  color: var(--dsw-alias-state-error-primary);
  font-size: 11px;
  line-height: 15px;
}
@keyframes dsh-esl-pop {
  from { opacity: 0; transform: translateY(6px) scale(.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
`;

    /** Cap on the settle wait after an accepted write (see the settle effect). */
    const SETTLE_TIMEOUT_MS = 4000;

    /** Keys a native range input would consume to move the value; the slider
     *  is pointer-only, so keydown for these is preventDefault'd. */
    const RANGE_MOVE_KEYS = new Set([
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ]);

    /** Blocks the native keyboard movement of the range input (pointer-only). */
    const suppressRangeKeys = (event) => {
      if (RANGE_MOVE_KEYS.has(event.key)) event.preventDefault();
    };

    // Same glyphs as DSH's IconChevronDownOutline14.
    const ICON_CHEVRON_DOWN =
      'M11.8486 5.5L11.4238 5.92383L8.69727 8.65137C8.44157 8.90706 8.21562 9.13382 8.01172 9.29785C7.79912 9.46883 7.55595 9.61756 7.25 9.66602C7.08435 9.69222 6.91565 9.69222 6.75 9.66602C6.44405 9.61756 6.20088 9.46883 5.98828 9.29785C5.78438 9.13382 5.55843 8.90706 5.30273 8.65137L2.57617 5.92383L2.15137 5.5L3 4.65137L3.42383 5.07617L6.15137 7.80273C6.42595 8.07732 6.59876 8.24849 6.74023 8.3623C6.87291 8.46904 6.92272 8.47813 6.9375 8.48047C6.97895 8.48703 7.02105 8.48703 7.0625 8.48047C7.07728 8.47813 7.12709 8.46904 7.25977 8.3623C7.40124 8.24849 7.57405 8.07732 7.84863 7.80273L10.5762 5.07617L11 4.65137L11.8486 5.5Z';

    function Chevron({ open }) {
      return h(
        'svg',
        {
          className: open ? 'dsh-esl-chevron dsh-esl-chevronOpen' : 'dsh-esl-chevron',
          width: 14,
          height: 14,
          viewBox: '0 0 14 14',
          fill: 'none',
          'aria-hidden': true,
        },
        h('path', { d: ICON_CHEVRON_DOWN, fill: 'currentColor' }),
      );
    }

    /**
     * Selectable levels of a model. A model without a default effort also
     * offers the provider default first, the way the host's seat lists it.
     */
    function levelsOf(model, defaultName) {
      const reasoning = model?.reasoning;
      if (reasoning === undefined || reasoning === null) return [];
      const efforts = reasoning.efforts ?? [];
      return reasoning.defaultEffort === undefined
        ? [{ id: undefined, name: defaultName }, ...efforts]
        : efforts;
    }

    /** Index of the current effort among the levels, or -1 when it is not one of them. */
    function effortIndex(levels, current) {
      return levels.findIndex((level) => level.id === current);
    }

    function explainError(message, t) {
      if (typeof message === 'string' && message.includes('session/writer-held'))
        return t('err.busy');
      if (typeof message === 'string' && message.includes('does not support reasoning effort'))
        return t('err.unsupported');
      if (typeof message === 'string' && message.length > 0) return message;
      return t('err.default');
    }

    // Hides the native model seat's own effort caption while this decoration
    // renders its own trigger, so the two effort displays never stack. Pure
    // CSS (no observer): the caption is the span right after the seat's
    // model-label span — the one wrapping span[data-provider-id] inside the
    // trigger's button[aria-haspopup="menu"] — and body:has(.dsh-esl-root)
    // limits the hiding to when this plugin actually shows its trigger, so a
    // model with a single effort level (where this seat stays hidden) keeps
    // the native caption. Nothing depends on the generated CSS-module names.
    const NATIVE_EFFORT_HIDER_FLAG = '__dshEffortSliderNativeEffortHider';

    const NATIVE_EFFORT_HIDE_RULE = [
      'body:has(.dsh-esl-root)',
      ' button[aria-haspopup="menu"] > span:has(> span[data-provider-id]) + span',
      ' { display: none; }',
    ].join('');

    function installNativeEffortHider() {
      if (
        typeof document === 'undefined' ||
        typeof document.createElement !== 'function' ||
        !document.head
      )
        return;
      if (window[NATIVE_EFFORT_HIDER_FLAG]) return;
      window[NATIVE_EFFORT_HIDER_FLAG] = true;

      // Persistent global rule: the per-seat <style> unmounts with the seat,
      // but the native caption lives outside this decoration's subtree.
      const style = document.createElement('style');
      style.id = 'dsh-esl-native-effort-hide';
      style.textContent = NATIVE_EFFORT_HIDE_RULE;
      document.head.appendChild(style);
    }

    let seatSeq = 0;

    function EffortSliderSeat({ available, directory, load, select, t }) {
      // Defensive normalization: a host snapshot that lacks a field must not
      // crash the entry (a crashed list entry abdicates its cell silently).
      t = typeof t === 'function' ? t : (key) => zh[key] ?? en[key] ?? key;
      const subscribe = useCallback((listener) => directory.subscribe(listener), [directory]);
      const getSnapshot = useCallback(() => directory.getSnapshot(), [directory]);
      const state = useSyncExternalStore(subscribe, getSnapshot) ?? {};
      const groups = Array.isArray(state.groups) ? state.groups : [];
      const current = state.current ?? null;

      const [open, setOpen] = useState(false);
      // An effort the levels do not list keeps its own name; the thumb rests midway.
      const [draft, setDraft] = useState(-1);
      const [pendingIndex, setPendingIndex] = useState(-1);
      // A thumb release that arrived while the store was busy; sent once it settles.
      const [queued, setQueued] = useState(null);
      // An accepted write waiting for the store to reflect it: { index, from }.
      const [settled, setSettled] = useState(null);
      const [sliderError, setSliderError] = useState(null);
      const rootRef = useRef(null);
      const triggerRef = useRef(null);
      const idRef = useRef(null);
      if (idRef.current === null) idRef.current = `dsh-esl-${++seatSeq}`;
      const id = idRef.current;
      // Notch of the write in flight, so a duplicate release event (touchend
      // followed by the emulated mouseup) does not send it a second time.
      const inflightRef = useRef(-1);
      const aliveRef = useRef(true);
      // The host hands a fresh load() on every render; load once per directory.
      const loadRef = useRef(load);
      loadRef.current = load;

      useEffect(() => {
        aliveRef.current = true;
        return () => {
          aliveRef.current = false;
        };
      }, []);

      // Kick the load once per directory; the store notifies subscribers
      // when it lands.
      useEffect(() => {
        if (!available) return;
        void Promise.resolve(loadRef.current()).catch(() => {});
      }, [available, directory]);

      useEffect(() => {
        if (!open) return;
        const closeOutside = (event) => {
          if (!rootRef.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener('mousedown', closeOutside);
        return () => document.removeEventListener('mousedown', closeOutside);
      }, [open]);

      const currentChoice = useMemo(() => {
        if (current === null) return undefined;
        for (const group of groups) {
          const models = Array.isArray(group.models) ? group.models : [];
          const model = models.find((candidate) => candidate?.id === current.model);
          if (model !== undefined && group.id === current.provider) return { group, model };
        }
        return undefined;
      }, [current?.provider, current?.model, groups]);

      const busy =
        state.status === 'selecting' ||
        state.status === 'loading' ||
        (state.pending ?? null) !== null;
      const currentEffort =
        current?.reasoningEffort ?? currentChoice?.model?.reasoning?.defaultEffort ?? undefined;
      const levels =
        currentChoice === undefined ? [] : levelsOf(currentChoice.model, t('default.level'));
      // -1 when the store reports an effort that is not one of the levels.
      const currentIndex = effortIndex(levels, currentEffort);
      const effortLabel =
        currentChoice === undefined || levels.length === 0
          ? undefined
          : currentIndex >= 0
            ? levels[currentIndex].name
            : currentEffort;
      const currentModelKey = current === null ? null : `${current.provider}/${current.model}`;
      const modelKeyRef = useRef(null);
      modelKeyRef.current = currentModelKey;

      // A committed model switch replaces the effort server-side; reset the
      // local draft so the thumb follows the real selection.
      useEffect(() => {
        inflightRef.current = -1;
        setDraft(-1);
        setPendingIndex(-1);
        setQueued(null);
        setSettled(null);
        setSliderError(null);
      }, [current?.provider, current?.model]);

      const unpin = (index) => {
        setDraft((value) => (value === index ? -1 : value));
        setPendingIndex((value) => (value === index ? -1 : value));
      };

      // Submit a slider position as the current model's reasoning effort.
      // A refused write unpins the thumb at once. An accepted one keeps the
      // pin until the store reports a new effort (see the settle effect), so
      // the knob does not snap back while the session's projection catches up.
      const submitEffort = (nextIndex) => {
        if (inflightRef.current === nextIndex) return;
        const level = levels[nextIndex];
        if (level === undefined || current === null || level.id === currentEffort) {
          setDraft(-1);
          setPendingIndex(-1);
          return;
        }
        const submittedKey = currentModelKey;
        const from = currentEffort;
        inflightRef.current = nextIndex;
        setSliderError(null);
        setDraft(nextIndex);
        setPendingIndex(nextIndex);
        select({
          provider: current.provider,
          model: current.model,
          // The provider-default level carries no effort id: choosing it
          // submits the selection without reasoningEffort, as the host's
          // own seat does.
          ...(level.id === undefined ? {} : { reasoningEffort: level.id }),
        }).then((accepted) => {
          if (!aliveRef.current || modelKeyRef.current !== submittedKey) return;
          if (inflightRef.current === nextIndex) inflightRef.current = -1;
          if (accepted) {
            setSettled({ index: nextIndex, from });
            return;
          }
          unpin(nextIndex);
          setSliderError(explainError(directory.getSnapshot().error, t));
        });
      };

      useEffect(() => {
        if (pendingIndex < 0) return;
        if (currentIndex === pendingIndex) {
          setDraft(-1);
          setPendingIndex(-1);
        }
      }, [currentIndex, pendingIndex]);

      // After an accepted write: let go as soon as the store reports any new
      // effort (the requested one, or one the host normalised it to), or after
      // SETTLE_TIMEOUT_MS if it never changes.
      useEffect(() => {
        if (settled === null) return;
        const release = () => {
          unpin(settled.index);
          setSettled(null);
        };
        if (currentEffort !== settled.from) {
          release();
          return;
        }
        const timer = setTimeout(release, SETTLE_TIMEOUT_MS);
        return () => clearTimeout(timer);
      }, [settled, currentEffort]);

      // Send the release that was held back while the store was busy.
      useEffect(() => {
        if (busy || queued === null) return;
        setQueued(null);
        if (queued.key !== currentModelKey) return;
        submitEffort(queued.index);
      }, [busy, queued]);

      // Keep every hook above this line: bailing out earlier changes the hook
      // count between renders.
      if (!available) return null;
      // A model without reasoning, or with nothing to choose, leaves the
      // standalone selector hidden; the native seat is unaffected either way.
      if (currentChoice === undefined || levels.length < 2) return null;

      const closePanel = (focusTrigger) => {
        setOpen(false);
        if (focusTrigger) triggerRef.current?.focus?.();
      };

      const updateDraft = (event) => {
        setDraft(Number(event.currentTarget.value));
      };

      // Commit the live thumb value on release; a release that lands while
      // the store is busy is queued, not dropped.
      const commitEffort = (event) => {
        const nextIndex = Number(event?.currentTarget?.value ?? draft);
        if (!Number.isFinite(nextIndex) || nextIndex < 0) return;
        if (busy) {
          setQueued({ index: nextIndex, key: currentModelKey });
          return;
        }
        submitEffort(nextIndex);
      };

      // Focus moving to another part of the page closes the panel; a click on
      // a non-focusable spot inside it (relatedTarget null) does not.
      const onRootBlur = (event) => {
        const next = event.relatedTarget;
        if (!open || next === null || next === undefined) return;
        if (rootRef.current?.contains?.(next)) return;
        closePanel(false);
      };

      const displayedIndex =
        draft >= 0
          ? draft
          : pendingIndex >= 0
            ? pendingIndex
            : currentIndex >= 0
              ? currentIndex
              : Math.floor((levels.length - 1) / 2);
      const displayedName =
        draft >= 0 || pendingIndex >= 0 || currentIndex >= 0
          ? levels[displayedIndex]?.name
          : effortLabel;
      const displayedLevel = levels[displayedIndex];
      const maxIndex = levels.length - 1;
      const fillPct = maxIndex <= 0 ? 100 : Number(((displayedIndex / maxIndex) * 100).toFixed(4));
      const atMax = displayedIndex >= maxIndex;
      const thumbRadius = 15;
      const travel = `calc(${fillPct}% + ${Number((thumbRadius - (thumbRadius * 2 * fillPct) / 100).toFixed(4))}px)`;
      const knobLeft = atMax
        ? `calc(100% - ${thumbRadius}px)`
        : fillPct <= 0
          ? `${thumbRadius}px`
          : travel;
      // Fill always ends at the knob center; at max that is calc(100% - 15px),
      // never 100%, so no color bleeds past the knob.
      const fillWidth = fillPct <= 0 ? '0px' : travel;

      return h(
        'div',
        {
          className: 'dsh-esl-root',
          'data-dsh-plugin': 'dsh-effort-slider',
          ref: rootRef,
          onBlur: onRootBlur,
        },
        h('style', null, STYLES),
        // The trigger deliberately stays enabled while the directory is busy:
        // the Host cycles status selecting → ready → loading → ready within a
        // single switch (the background default-model save refreshes the
        // shared catalog after the selection resolves), and a disabled/dimmed
        // trigger there flickered twice per switch. The native model seat
        // keeps its trigger enabled the same way. aria-busy still announces
        // the state; the slider itself stays disabled while busy, so no
        // conflicting write can start.
        h(
          'button',
          {
            ref: triggerRef,
            type: 'button',
            className: 'dsh-esl-trigger',
            'aria-label': `${t('trigger.aria')}: ${effortLabel ?? '—'}`,
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            'aria-controls': open ? `${id}-panel` : undefined,
            'aria-busy': busy,
            title: `${t('trigger.aria')}: ${effortLabel ?? '—'}`,
            onClick: () => setOpen((value) => !value),
          },
          h('span', { className: 'dsh-esl-label' }, effortLabel ?? '—'),
          h(Chevron, { open }),
        ),
        open
          ? h(
              'div',
              {
                id: `${id}-panel`,
                className: 'dsh-esl-menu',
                role: 'dialog',
                'aria-label': t('panel.title'),
                'aria-busy': busy,
                style: { position: 'absolute', bottom: 'calc(100% + 8px)', right: '0' },
              },
              h(
                'div',
                { className: 'dsh-esl-sliderWrap' },
                h(
                  'div',
                  { className: 'dsh-esl-sliderHead' },
                  h('span', { id: `${id}-slider-label` }, t('panel.title')),
                  h('strong', null, displayedName ?? '—'),
                ),
                h(
                  'div',
                  { className: 'dsh-esl-sliderRail' },
                  h(
                    'div',
                    { className: 'dsh-esl-sliderGroove', 'aria-hidden': true },
                    h('div', { className: 'dsh-esl-sliderTrack' }),
                    h(
                      'div',
                      {
                        className: atMax
                          ? 'dsh-esl-sliderFill dsh-esl-sliderFillMax'
                          : 'dsh-esl-sliderFill',
                        style: { width: fillWidth },
                      },
                      h('div', { className: 'dsh-esl-sliderBloom' }),
                    ),
                  ),
                  h(
                    'div',
                    {
                      className: 'dsh-esl-sliderKnob',
                      'aria-hidden': true,
                      style: { left: knobLeft },
                    },
                    h('div', { className: 'dsh-esl-sliderKnobFace' }),
                  ),
                  h(
                    'div',
                    { className: 'dsh-esl-sliderTicks', 'aria-hidden': true },
                    levels.map((level, index) =>
                      h('span', {
                        key: level.id ?? `default-${index}`,
                        className: 'dsh-esl-sliderTick',
                      }),
                    ),
                  ),
                  h('input', {
                    className: 'dsh-esl-slider',
                    type: 'range',
                    min: 0,
                    max: Math.max(maxIndex, 0),
                    step: 1,
                    value: displayedIndex,
                    disabled: busy,
                    onInput: updateDraft,
                    onChange: updateDraft,
                    onMouseUp: commitEffort,
                    onTouchEnd: commitEffort,
                    onKeyDown: suppressRangeKeys,
                    'aria-labelledby': `${id}-slider-label`,
                    'aria-valuetext': displayedName,
                  }),
                ),
                displayedLevel?.description
                  ? h('p', { className: 'dsh-esl-sliderDesc' }, displayedLevel.description)
                  : null,
                sliderError === null
                  ? null
                  : h('div', { className: 'dsh-esl-sliderError', role: 'status' }, sliderError),
              ),
            )
          : null,
      );
    }

    // A write counts as accepted unless it rejects, resolves false or
    // resolves { ok: false }.
    const accepted = (outcome) =>
      outcome !== false &&
      !(outcome !== null && typeof outcome === 'object' && outcome.ok === false);

    // Mirrors dsh-plan-button's registration shape: every service the plugin
    // reads is declared unconditionally on the module face, and each slot
    // registration rides one ctx.effect. `directoryFor()` reads the caller
    // context's `remote.session`, so this face declares it too.
    return {
      inject: ['slots', 'locale', 'modelDirectories', 'sessions', 'remote', 'remote.session'],
      apply(ctx) {
        installNativeEffortHider();
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'effort-slider: dictionaries');
        ctx.effect(
          () =>
            ctx.slots.inject('conversation.input.right', () =>
              ctx.slots.register(
                {
                  name: 'conversation.input.right',
                  id: 'effort-slider',
                  locale: NS,
                  inject: (sessionId) => {
                    const directory = ctx.modelDirectories.directoryFor(sessionId);
                    const available = ctx.sessions.subagentAddress(sessionId) === void 0;
                    return {
                      available,
                      directory: directory.store,
                      load: () => {
                        if (available) return directory.load().catch(() => {});
                        return Promise.resolve();
                      },
                      select: (selection) =>
                        available
                          ? directory.select(selection).then(accepted, () => false)
                          : Promise.resolve(false),
                    };
                  },
                },
                EffortSliderSeat,
              ),
            ),
          'effort-slider: effort seat',
        );
      },
    };
  },
});
