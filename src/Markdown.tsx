import { Suspense } from "react";
import { late } from "./late";

export const box = /^(?:[-*+]|\d{1,9}[.)])\s+\[([ xX])\]/;
/** Flip the checkbox of the list row that starts at an offset. */
export function flip(body: string, at: number) {
  const found = box.exec(body.slice(at));
  if (!found) return body;
  const mark = at + found[0].length - 2;
  return (
    body.slice(0, mark) + (found[1] === " " ? "x" : " ") + body.slice(mark + 1)
  );
}

const Rich = late(
  () => import("./Rich"),
  (m) => m.default,
);
/** Formatted text. Until the formatter is here, the words themselves. */
export default function Markdown(props: {
  body: string;
  onFlip?: (at: number) => void;
  /** Follows links like #t=88000, a moment in a meeting. */
  onTime?: (ms: number) => void;
  /** Follows links like nook://task/<id>, one of the user's own records. */
  onRecord?: (kind: string, id: string) => void;
}) {
  return (
    <Suspense fallback={<div className="md plain">{props.body}</div>}>
      <Rich {...props} />
    </Suspense>
  );
}
