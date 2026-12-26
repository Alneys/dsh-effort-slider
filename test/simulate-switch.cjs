/**
 * Node-side simulation of the effort-slider seat across a full reasoning-effort
 * switch. Renders the REAL client component over a fake snapshot store whose
 * updates replay the Host sequence read from the installed DSH sources:
 *
 *   1. ModelDirectory.select (dsh-client-ui-model-selection/src/client/directory.ts)
 *      synchronously marks the store `selecting` and holds `pending`.
 *   2. The Host appends `model/selection` (dsh-agent/src/model-selection.ts); the
 *      projection view `next` lands and directory.syncInputs() replaces `current`
 *      while the operation is still `selecting`.
 *   3. The remote response resolves: `ready`, `pending` cleared.
 *   4. selectModel (dsh-api-session-controller/src/commands.ts) fire-and-forgets
 *      agentDefaultModel.saveSelection(), whose profile write emits
 *      `settings/document-updated`; the resolver refreshes the shared catalog
 *      (catalog.ts invalidate → idle → loading → reload → ready), and every
 *      catalog change re-runs syncInputs(), so the directory status cycles
 *      `selecting → ready → loading → ready` WITHIN ONE SWITCH.
 *
 * The seat must not flicker across that cycle: it never unmounts, the trigger
 * is never disabled/dimmed (the bug: `disabled: busy` pulsed twice), the level
 * name changes exactly once (old → target) and never to the '—' placeholder,
 * while the slider itself stays functionally disabled while the store is busy.
 *
 * A second scenario drives a refused write (session/writer-held) to pin the
 * snap-back and error-notice behavior.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// ---------------------------------------------------------------------------
// Minimal deterministic React runtime (hooks + commit/effect flush).
// The api returned here is also the face handed to the client module, so the
// component's hooks and the render/effect loop are one consistent runtime.
// ---------------------------------------------------------------------------
function createMiniReact() {
  let hooks = [];
  let hookIndex = 0;
  let component = null;
  let props = null;
  let tree = null;
  let dirty = false;
  let effectQueue = [];
  let subQueue = [];

  const sameDeps = (a, b) => {
    if (a === undefined || b === undefined) return a === b;
    if (a.length !== b.length) return false;
    return a.every((value, index) => Object.is(value, b[index]));
  };

  const api = {
    createElement(type, elementProps, ...children) {
      return { type, props: elementProps ?? {}, children };
    },
    useCallback(fn, deps) {
      const index = hookIndex++;
      const prev = hooks[index];
      if (prev === undefined || !sameDeps(prev.deps, deps)) hooks[index] = { deps, fn };
      return hooks[index].fn;
    },
    useMemo(fn, deps) {
      const index = hookIndex++;
      const prev = hooks[index];
      if (prev === undefined || !sameDeps(prev.deps, deps)) hooks[index] = { deps, value: fn() };
      return hooks[index].value;
    },
    useRef(initial) {
      const index = hookIndex++;
      if (hooks[index] === undefined) hooks[index] = { current: initial };
      return hooks[index];
    },
    useState(initial) {
      const index = hookIndex++;
      if (hooks[index] === undefined) {
        hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      }
      const slot = hooks[index];
      const setter = (action) => {
        const next = typeof action === 'function' ? action(slot.value) : action;
        if (Object.is(next, slot.value)) return;
        slot.value = next;
        dirty = true;
      };
      return [slot.value, setter];
    },
    useEffect(fn, deps) {
      const index = hookIndex++;
      const prev = hooks[index];
      if (prev === undefined || !sameDeps(prev.deps, deps)) {
        hooks[index] = { deps, fn, cleanup: prev === undefined ? undefined : prev.cleanup };
        effectQueue.push(index);
      }
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const index = hookIndex++;
      if (hooks[index] === undefined) hooks[index] = { subscribe: null, unsub: null };
      const slot = hooks[index];
      if (slot.subscribe !== subscribe) {
        slot.subscribe = subscribe;
        subQueue.push(index);
      }
      return getSnapshot();
    },
  };

  function renderOnce() {
    hookIndex = 0;
    effectQueue = [];
    subQueue = [];
    tree = component(props);
  }

  function commitSubs() {
    for (const index of subQueue) {
      const slot = hooks[index];
      if (slot.unsub !== null) slot.unsub();
      slot.unsub = slot.subscribe(() => {
        dirty = true;
      });
    }
  }

  function runEffects() {
    const queue = effectQueue;
    effectQueue = [];
    for (const index of queue) {
      const slot = hooks[index];
      if (typeof slot.cleanup === 'function') slot.cleanup();
      slot.cleanup = null;
      const cleanup = slot.fn();
      slot.cleanup = typeof cleanup === 'function' ? cleanup : null;
    }
  }

  function flush(maxRounds = 100) {
    let rounds = 0;
    while (rounds++ < maxRounds && (dirty || effectQueue.length > 0 || subQueue.length > 0)) {
      if (dirty || tree === null) {
        dirty = false;
        renderOnce();
        commitSubs();
      }
      if (effectQueue.length > 0) runEffects();
    }
  }

  return {
    api,
    mount(nextComponent, nextProps) {
      hooks = [];
      component = nextComponent;
      props = nextProps;
      tree = null;
      dirty = true;
      flush();
    },
    flush,
    getTree() {
      return tree;
    },
  };
}

// ---------------------------------------------------------------------------
// Tree helpers over the h() descriptors.
// ---------------------------------------------------------------------------
function findNode(node, predicate) {
  if (node === null || node === undefined) return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, predicate);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  if (predicate(node)) return node;
  return findNode(node.children, predicate);
}

function textOf(node) {
  if (typeof node === 'string') return node;
  if (node === null || node === undefined) return '';
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.children);
}

const isTrigger = (node) => node.type === 'button' && node.props?.className === 'dsh-esl-trigger';
const isLabelSpan = (node) => node.type === 'span' && node.props?.className === 'dsh-esl-label';
const isRange = (node) => node.type === 'input' && node.props?.type === 'range';
const isPanel = (node) => node.type === 'div' && node.props?.className === 'dsh-esl-menu';
const isError = (node) => node.type === 'div' && node.props?.className === 'dsh-esl-sliderError';

// ---------------------------------------------------------------------------
// Fake per-session directory replaying the Host sequence (see file header).
// ---------------------------------------------------------------------------
function createFakeDirectory(initial) {
  let snapshot = initial;
  const listeners = new Set();
  let remoteResolve = null;
  const store = {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSnapshot() {
      return snapshot;
    },
    set(next) {
      snapshot = next;
      for (const fn of [...listeners]) fn();
    },
  };
  return {
    store,
    load: () => Promise.resolve(snapshot),
    select(selection) {
      // directory.ts select(): the synchronous selecting/pending part.
      store.set({ ...snapshot, status: 'selecting', pending: selection, error: null });
      return new Promise((resolve) => {
        remoteResolve = resolve;
      });
    },
    project(current) {
      // syncInputs() after the model/selection projection lands.
      store.set({
        ...snapshot,
        current,
        status: snapshot.status === 'selecting' ? 'selecting' : 'ready',
        pending: snapshot.pending,
        error: null,
      });
    },
    settleRemote(result) {
      // directory.ts continuation: ready+clear, or error+clear on refusal.
      if (result.ok) {
        store.set({ ...snapshot, status: 'ready', pending: null, error: null });
      } else {
        store.set({
          ...snapshot,
          status: 'error',
          pending: null,
          error: `${result.error.code}: ${result.error.message}`,
        });
      }
      const resolve = remoteResolve;
      remoteResolve = null;
      resolve?.(result);
    },
    catalogLoading() {
      // syncInputs() not-ready branch during the catalog refresh.
      store.set({ ...snapshot, status: 'loading', pending: snapshot.pending, error: null });
    },
    catalogReady() {
      store.set({ ...snapshot, status: 'ready', error: null });
    },
  };
}

// ---------------------------------------------------------------------------
// Module loading + seat mounting.
// ---------------------------------------------------------------------------
const moduleWindow = {
  __ModuleLoader__: {
    mode: 'queue',
    pendingQueue: [],
    load(reg) {
      moduleWindow.__ModuleLoader__.pendingQueue.push(reg);
    },
  },
};
global.window = moduleWindow;
global.document = { addEventListener() {}, removeEventListener() {} };

function loadRegistration(reactApi) {
  moduleWindow.__ModuleLoader__.pendingQueue.length = 0;
  const src = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8');
  const runner = new Function('window', 'require', 'module', 'exports', src);
  const mod = { exports: {} };
  runner(moduleWindow, (spec) => (spec === 'react' ? reactApi : require(spec)), mod, mod.exports);
  const reg = moduleWindow.__ModuleLoader__.pendingQueue.find((r) => r.id === 'dsh-effort-slider');
  if (reg === undefined) throw new Error('client module did not register its factory');
  return reg;
}

const GROUPS = [
  {
    id: 'deepseek-official',
    name: 'DeepSeek',
    models: [
      {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat',
        reasoning: {
          defaultEffort: 'medium',
          efforts: [
            { id: 'low', name: 'Low', description: 'Fast answers' },
            { id: 'medium', name: 'Medium' },
            { id: 'high', name: 'High', description: 'Deep reasoning' },
          ],
        },
      },
    ],
  },
];
const CURRENT_LOW = {
  provider: 'deepseek-official',
  model: 'deepseek-chat',
  reasoningEffort: 'low',
};
const TARGET_HIGH = {
  provider: 'deepseek-official',
  model: 'deepseek-chat',
  reasoningEffort: 'high',
};

function setupSeat() {
  const rt = createMiniReact();
  const reg = loadRegistration(rt.api);
  const face = reg.factory((spec) => (spec === 'react' ? rt.api : require(spec)));
  let seatComponent = null;
  let slotOptions = null;
  const directory = createFakeDirectory({
    current: CURRENT_LOW,
    routable: true,
    groups: GROUPS,
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
  });
  const ctx = {
    effect: (fn) => {
      fn();
      return () => {};
    },
    locale: { register: () => () => {} },
    slots: {
      inject: (key, factory) => {
        factory();
        return () => {};
      },
      register: (options, component) => {
        slotOptions = options;
        seatComponent = component;
        return options;
      },
    },
    modelDirectories: { directoryFor: () => directory },
    sessions: { subagentAddress: () => undefined },
    get: (name) => (name === 'remote' ? { $on: () => {} } : {}),
  };
  face.apply(ctx);
  rt.mount(seatComponent, slotOptions.inject('session-1'));
  return { rt, directory };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function recordFrame(rt, label) {
  const tree = rt.getTree();
  const trigger = findNode(tree, isTrigger);
  const labelSpan = trigger === null ? null : findNode(trigger.children, isLabelSpan);
  const input = findNode(tree, isRange);
  const panel = findNode(tree, isPanel);
  const head = panel === null ? null : findNode(panel.children, (node) => node.type === 'strong');
  const error = findNode(tree, isError);
  return {
    label,
    seat: tree !== null,
    triggerText: labelSpan === null ? null : textOf(labelSpan),
    triggerDisabled: trigger === null ? null : trigger.props.disabled === true,
    sliderDisabled: input === null ? null : input.props.disabled === true,
    panelOpen: panel !== null,
    panelName: head === null ? null : textOf(head),
    errorText: error === null ? null : textOf(error),
  };
}

// ---------------------------------------------------------------------------
// Scenarios.
// ---------------------------------------------------------------------------
async function runSuccessScenario() {
  const { rt, directory } = setupSeat();
  const frames = [];
  const step = async (label) => {
    rt.flush();
    frames.push(recordFrame(rt, label));
  };

  await step('mount');

  // Open the panel via the trigger button.
  findNode(rt.getTree(), isTrigger).props.onClick();
  await step('panel-open');

  // Drag to the top level and release (mouse).
  findNode(rt.getTree(), isRange).props.onInput({ currentTarget: { value: '2' } });
  await step('dragged');
  findNode(rt.getTree(), isRange).props.onMouseUp({ currentTarget: { value: '2' } });
  await step('submitted');

  // Host: model/selection projection lands (current replaced, still selecting).
  directory.project(TARGET_HIGH);
  await step('projected');

  // Host: remote resolves (ready, pending cleared); plugin .then runs on a tick.
  directory.settleRemote({ ok: true, value: undefined });
  await tick();
  await step('remote-ready');

  // Host: background saveSelection → settings/document-updated → catalog refresh.
  directory.catalogLoading();
  await step('catalog-loading');
  directory.catalogReady();
  await step('catalog-ready');

  return frames;
}

async function runRefusalScenario() {
  const { rt, directory } = setupSeat();
  const frames = [];
  const step = async (label) => {
    rt.flush();
    frames.push(recordFrame(rt, label));
  };

  await step('mount');
  findNode(rt.getTree(), isTrigger).props.onClick();
  await step('panel-open');
  findNode(rt.getTree(), isRange).props.onInput({ currentTarget: { value: '2' } });
  findNode(rt.getTree(), isRange).props.onMouseUp({ currentTarget: { value: '2' } });
  await step('submitted');
  directory.settleRemote({
    ok: false,
    error: { code: 'session/writer-held', message: 'the session writer is held' },
  });
  await tick();
  await step('refused');

  return frames;
}

// ---------------------------------------------------------------------------
// Assertions.
// ---------------------------------------------------------------------------
const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

async function main() {
  const success = await runSuccessScenario();
  const byLabel = Object.fromEntries(success.map((frame) => [frame.label, frame]));

  // The seat renders through the whole switch and never flickers away.
  for (const frame of success)
    check(frame.seat, `[${frame.label}] seat unmounted (whole plugin would blink)`);

  // The trigger must never enter the disabled/dimmed state during the Host's
  // selecting → ready → loading → ready cycle (the flicker being fixed).
  for (const frame of success) {
    check(
      frame.triggerDisabled === false,
      `[${frame.label}] trigger disabled (dimmed) — visual busy pulse`,
    );
  }

  // The level name changes exactly once: Low until the projection lands, High after.
  check(byLabel['panel-open'].triggerText === 'Low', 'trigger should show Low before switching');
  check(
    byLabel.submitted.triggerText === 'Low',
    'trigger should still show Low until the projection lands',
  );
  check(
    byLabel.projected.triggerText === 'High',
    'trigger should show High once the projection lands',
  );
  check(
    byLabel['remote-ready'].triggerText === 'High',
    'trigger should stay High after the remote resolves',
  );
  check(
    byLabel['catalog-loading'].triggerText === 'High',
    'trigger should stay High during the catalog refresh',
  );
  check(
    byLabel['catalog-ready'].triggerText === 'High',
    'trigger should stay High after the catalog reload',
  );
  for (const frame of success)
    check(frame.triggerText !== '—', `[${frame.label}] trigger collapsed to the placeholder`);

  // The panel shows the dragged target from the drag onward.
  check(byLabel.dragged.panelName === 'High', 'panel should show the dragged level');
  for (const label of [
    'submitted',
    'projected',
    'remote-ready',
    'catalog-loading',
    'catalog-ready',
  ]) {
    check(byLabel[label].panelName === 'High', `[${label}] panel level name flickered`);
  }

  // The slider itself stays functionally disabled while the store is busy
  // (selecting / catalog loading) and enabled at ready — guard preserved.
  check(byLabel.submitted.sliderDisabled === true, 'slider should be disabled while selecting');
  check(
    byLabel.projected.sliderDisabled === true,
    'slider should be disabled while still selecting',
  );
  check(byLabel['remote-ready'].sliderDisabled === false, 'slider should be enabled once ready');
  check(
    byLabel['catalog-loading'].sliderDisabled === true,
    'slider should be disabled during the catalog refresh',
  );
  check(
    byLabel['catalog-ready'].sliderDisabled === false,
    'slider should be enabled after the catalog reload',
  );

  // Refusal path: the thumb snaps back to the real value and the reason shows.
  const refusal = await runRefusalScenario();
  const refusalByLabel = Object.fromEntries(refusal.map((frame) => [frame.label, frame]));
  for (const frame of refusal) check(frame.seat, `[refused/${frame.label}] seat unmounted`);
  for (const frame of refusal)
    check(frame.triggerDisabled === false, `[refused/${frame.label}] trigger disabled`);
  check(
    refusalByLabel.refused.triggerText === 'Low',
    'refused write should snap the trigger back to the real level',
  );
  check(
    typeof refusalByLabel.refused.errorText === 'string' &&
      refusalByLabel.refused.errorText.includes('当前会话已被占用'),
    'refused write should show the busy error notice',
  );

  // Report.
  console.log('SUCCESS-PATH FRAMES:');
  for (const frame of success) {
    console.log(
      `  ${frame.label.padEnd(16)} seat=${frame.seat} trigger="${frame.triggerText}" disabled=${frame.triggerDisabled} sliderDisabled=${frame.sliderDisabled} panel="${frame.panelName}"`,
    );
  }
  console.log('REFUSAL-PATH FRAMES:');
  for (const frame of refusal) {
    console.log(
      `  ${frame.label.padEnd(16)} seat=${frame.seat} trigger="${frame.triggerText}" disabled=${frame.triggerDisabled} error="${frame.errorText ?? ''}"`,
    );
  }
  if (failures.length > 0) {
    console.log('\nFAILURES:');
    for (const failure of failures) console.log('  - ' + failure);
    console.log('SIMULATION FAILED: ' + failures.length + ' problem(s)');
    process.exit(1);
  }
  console.log('\nSIMULATION OK: switch does not flicker; busy guards preserved');
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
