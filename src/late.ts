import { createElement, lazy, useState, type ComponentType } from "react";

/**
 * A page's code, fetched when it is first needed or when asked to `load`. On a
 * poor connection a failed fetch is tried again rather than taking the whole
 * app down with it.
 */
export function late<P extends object, M>(
  fetch: () => Promise<M>,
  pick: (m: M) => ComponentType<P>,
) {
  let ready: ComponentType<P> | undefined;
  let coming: Promise<ComponentType<P>> | undefined;
  const load = () => (coming ??= insist(fetch).then((m) => (ready = pick(m))));
  const fetched = lazy(async () => ({
    default: await load(),
  })) as unknown as ComponentType<P>;
  // Once it is here it renders at once: going through Suspense again would
  // show the placeholder for a moment. The choice holds while it is mounted.
  function Late(props: P) {
    const [type] = useState(() => ready ?? fetched);
    return createElement(type, props);
  }
  return Object.assign(Late, { load });
}
export async function insist<T>(load: () => Promise<T>): Promise<T> {
  for (let miss = 0; ; miss++)
    try {
      return await load();
    } catch {
      await pause(Math.min(15000, 1000 * 2 ** miss));
    }
}
/** Ends early when the connection returns. */
export const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    const end = () => {
      clearTimeout(timer);
      window.removeEventListener("online", end);
      resolve();
    };
    const timer = setTimeout(end, ms);
    window.addEventListener("online", end);
  });
