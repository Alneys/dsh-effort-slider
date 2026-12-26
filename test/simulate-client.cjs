/**
 * Node-side simulation of the client half: stubs window.__ModuleLoader__,
 * React, and the Cordis client services, then materializes the module and
 * runs apply() to prove the slot registration path executes.
 */
'use strict';
const path = require('node:path');

const registrations = [];
const globalWindow = {
  __ModuleLoader__: {
    mode: 'queue',
    pendingQueue: [],
    load(reg) {
      globalWindow.__ModuleLoader__.pendingQueue.push(reg);
    },
  },
};

// Minimal React stand-in: hooks are no-ops; createElement returns a descriptor.
const React = {
  createElement: (...args) => ({ type: args[0], args: args.slice(1) }),
  Fragment: 'Fragment',
  useCallback: (fn) => fn,
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useRef: (v) => ({ current: v }),
  useState: (v) => [v, () => {}],
  useSyncExternalStore: (_sub, get) => get(),
};

const reactModule = { createElement: React.createElement, ...React };

global.window = globalWindow;

const registration = globalWindow.__ModuleLoader__.pendingQueue[0];
if (registration === undefined) {
  // The module source must be evaluated first; require it with a stubbed require.
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8');
  // Evaluate in a function scope that sees the stubbed window/require.
  const runner = new Function('window', 'require', 'module', 'exports', src);
  const mod = { exports: {} };
  runner(
    globalWindow,
    (spec) => (spec === 'react' ? reactModule : require(spec)),
    mod,
    mod.exports,
  );
}
const reg = globalWindow.__ModuleLoader__.pendingQueue.find((r) => r.id === 'dsh-effort-slider');
if (reg === undefined) throw new Error('client module did not register its factory');

const face = reg.factory((spec) => (spec === 'react' ? reactModule : require(spec)));
if (typeof face.apply !== 'function' || !Array.isArray(face.inject)) {
  throw new Error('client module did not export a plugin face (inject + apply)');
}

// Fake Cordis context with the services the module declares.
const calls = [];
function makeScope() {
  const services = {
    slots: {
      inject: (key, factory) => {
        calls.push(`slots.inject:${key}`);
        const effect = factory();
        calls.push(`register:${JSON.stringify((effect && effect.name) ?? effect)}`);
        return () => {};
      },
      register: (options, component) => {
        calls.push(`slots.register:${options.name}:${options.id}`);
        return { name: options.name };
      },
    },
    locale: {
      register: (ns, dicts) => {
        calls.push(`locale.register:${ns}:${Object.keys(dicts).join(',')}`);
        return () => {};
      },
    },
    modelDirectories: {
      directoryFor: (sessionId) => ({
        store: {
          subscribe: () => () => {},
          getSnapshot: () => ({ current: null, groups: [], status: 'idle' }),
        },
        load: () => Promise.resolve(),
        select: () => Promise.resolve(true),
      }),
    },
    sessions: { subagentAddress: () => undefined },
    get(name) {
      if (name === 'remote') return { $on: () => {} };
      if (name === 'remote.session') return {};
      return services[name];
    },
    inject: (deps, cb) => {
      calls.push(`scope.inject:${deps.join(',')}`);
      return cb(services);
    },
  };
  return services;
}

const services = makeScope();
const ctx = {
  effect: (fn, label) => {
    const cleanup = fn();
    calls.push(`effect:${label}`);
    return cleanup;
  },
};
ctx.slots = services.slots;
ctx.locale = services.locale;
ctx.modelDirectories = services.modelDirectories;
ctx.sessions = services.sessions;

face.apply(ctx);

console.log('CALLS:');
for (const c of calls) console.log('  ' + c);
const ok =
  calls.some((c) => c === 'slots.inject:conversation.input.right') &&
  calls.some((c) => c === 'slots.register:conversation.input.right:effort-slider');
console.log(
  ok ? 'SIMULATION OK: registration path executes' : 'SIMULATION FAILED: no registration',
);
process.exit(ok ? 0 : 1);
