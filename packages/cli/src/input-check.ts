// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Magos Holdings, LLC
import type { Flow } from '@initfinity/flow-schema';
import type { InputMode, InputsResult } from '@initfinity/runtime';

type Runtime = Pick<typeof import('@initfinity/runtime'), 'validateInputs' | 'mapTriggerInput'>;
type Trigger = NonNullable<Flow['triggers']>[number];

const modeOf = (t: Trigger): InputMode | undefined => {
  const mode = (t.config as { inputMode?: unknown } | undefined)?.inputMode;
  return mode === 'strict' || mode === 'coerce' ? mode : undefined;
};

/** The inputs one trigger fire gives a run. As on the hosted service, they are checked only when the trigger asks for it. */
export function triggerInputs(rt: Runtime, flow: Flow, trigger: Trigger, payload: never): InputsResult {
  const inputs = rt.mapTriggerInput(trigger as never, payload);
  const mode = modeOf(trigger);
  return mode ? rt.validateInputs(flow.inputs, inputs, { mode }) : { ok: true, inputs, warnings: [] };
}

/**
 * The inputs for `infy run`, checked and with defaults filled in. A trigger's `inputMode` decides how its payload is
 * read. A trigger without one keeps to what was sent: those values are checked, and a missing input is not an error.
 */
export function runInputs(
  rt: Pick<Runtime, 'validateInputs'>,
  flow: Flow,
  given: unknown,
  trigger?: Trigger,
): InputsResult {
  const mode = trigger ? modeOf(trigger) : 'strict';
  if (mode) return rt.validateInputs(flow.inputs, given, { mode });
  const sent = Object.fromEntries(
    Object.entries(flow.inputs ?? {}).filter(([name]) => Object.hasOwn((given ?? {}) as object, name)),
  );
  return rt.validateInputs(sent, given, { mode: 'strict' });
}
