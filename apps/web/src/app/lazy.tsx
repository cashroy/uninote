import { type ComponentType, lazy, Suspense } from 'react';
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
