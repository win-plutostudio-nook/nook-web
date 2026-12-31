import { createContext, useContext, useSyncExternalStore } from "react";
import type { Kind, Session } from "./api";
import type { Engine } from "./engine";
import type { Prefs } from "./prefs";

export type Overlay =
  | { kind: "task"; id: string }
  | { kind: "event"; id?: string; day?: string }
  | { kind: "loan"; id?: string }
  | { kind: "search" }
  | { kind: "more" };
export type App = {
  engine: Engine;
  session: Session;
  edit: boolean;
  online: boolean;
  now: number;
  today: string;
  prefs: Prefs;
  setPrefs: (p: Prefs) => void;
  open: (o?: Overlay) => void;
  toast: (text: string, undo?: () => void) => void;
};
export const AppContext = createContext<App>(null!);
export const useApp = () => useContext(AppContext);
export function useRows<T>(kind: Kind): T[] {
  const { engine } = useApp();
  return useSyncExternalStore(engine.subscribe, () => engine.list<T>(kind));
}
export function useVersion() {
  const { engine } = useApp();
  return useSyncExternalStore(engine.subscribe, () => engine.version);
}
