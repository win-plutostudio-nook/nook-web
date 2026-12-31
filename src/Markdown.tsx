import { memo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import gfm from "remark-gfm";

type Node = {
  position?: { start: { offset?: number } };
  properties?: { className?: unknown };
};
const box = /^(?:[-*+]|\d{1,9}[.)])\s+\[([ xX])\]/;
/** Flip the checkbox of the list row that starts at an offset. */
export function flip(body: string, at: number) {
  const found = box.exec(body.slice(at));
  if (!found) return body;
  const mark = at + found[0].length - 2;
  return (
    body.slice(0, mark) + (found[1] === " " ? "x" : " ") + body.slice(mark + 1)
  );
}

/**
 * Raw HTML is dropped, remote images are never fetched, and only web and mail
 * links can be followed.
 */
export default memo(function Markdown({
  body,
  onFlip,
}: {
  body: string;
  onFlip?: (at: number) => void;
}) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[gfm]}
        skipHtml
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ children, href }) =>
            /^(https?:|mailto:)/i.test(href ?? "") ? (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          li: ({ node, children, className }) => {
            const at = (node as Node)?.position?.start.offset;
            const task = String(className).includes("task-list-item");
            return (
              <li className={className}>
                {task && at !== undefined ? (
                  <Row at={at} body={body} onFlip={onFlip}>
                    {children}
                  </Row>
                ) : (
                  children
                )}
              </li>
            );
          },
          input: () => null,
          table: ({ children }) => (
            <div className="md-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
});
function Row({
  at,
  body,
  onFlip,
  children,
}: {
  at: number;
  body: string;
  onFlip?: (at: number) => void;
  children: ReactNode;
}) {
  const done = box.exec(body.slice(at))?.[1] !== " ";
  return (
    <>
      <button
        type="button"
        className="tick square"
        role="checkbox"
        aria-checked={done}
        aria-label={body.slice(at).split("\n")[0].replace(box, "").trim()}
        disabled={!onFlip}
        onClick={() => onFlip?.(at)}
      >
        <i>
          <svg viewBox="0 0 12 12" aria-hidden>
            <path d="M2.4 6.4 5 8.9 9.7 3.4" pathLength="1" />
          </svg>
        </i>
      </button>
      <div>{children}</div>
    </>
  );
}
