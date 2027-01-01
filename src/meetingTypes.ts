export type Mode = "online" | "room";
export interface Line {
  id: string;
  at: number; // milliseconds from start, excluding pauses
  speaker: string; // stable speaker key, resolved via speakers
  text: string;
  translation?: string;
  target?: string;
  star?: boolean;
}
export interface Action {
  id: string;
  title: string;
  owner?: string;
  due?: string; // YYYY-MM-DD
  taskId?: string;
  at?: number;
}
export interface Meeting {
  id: string;
  created: number;
  updated: number;
  deleted?: number;
  title: string;
  mode: Mode;
  duration: number; // ms
  eventId?: string;
  speakers: Record<string, string>;
  lines: Line[];
  notes: { id: string; at: number; text: string }[];
  summary: string; // Markdown, citations [hh:mm:ss]
  actions: Action[];
}
