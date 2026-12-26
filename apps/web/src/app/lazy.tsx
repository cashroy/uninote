import { Component as ReactComponent, type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import type { Load } from './feature';

// One lazy component per `load`, or every render would start again with a new one.
const cache = new WeakMap<object, unknown>();

function component<P extends object>(load: Load<P>): ComponentType<P> {
  const made = (cache.get(load) as ComponentType<P> | undefined) ?? (lazy(load) as unknown as ComponentType<P>);
  cache.set(load, made);
  return made;
}

/** Shows a component from a feature's `load`, fetching its code the first time. */
export function Loaded<P extends object>({ load, props }: { load: Load<P>; props: P }) {
  const Component = component(load);
  return (
    <Suspense fallback={null}>
      <Component {...props} />
    </Suspense>
  );
}

const RETRY_AFTER = [2_000, 10_000, 60_000];
const Nothing = () => null;

/** Tries again a few times, then does without. Never rejects. */
async function patiently(load: Load<object>): Promise<{ default: ComponentType<object> }> {
  for (const wait of [...RETRY_AFTER, 0]) {
    try {
      return await load();
    } catch {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return { default: Nothing };
}

class Contained extends ReactComponent<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const extras = new WeakMap<object, Load<object>>();

/** For pieces the app can do without, such as sync and the header icons. If one fails, the rest carries on. */
export function Extra({ load }: { load: Load<object> }) {
  const patient = extras.get(load) ?? (() => patiently(load));
  extras.set(load, patient);
  return (
    <Contained>
      <Loaded load={patient} props={{}} />
    </Contained>
  );
}
