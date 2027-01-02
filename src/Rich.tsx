import { memo, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import gfm from "remark-gfm";
import { box } from "./Markdown";
import { pick } from "./i18n";

const ours = /^nook:\/\/(task|note|board|schedule|loan)\/([\w-]+)$/;
type Node = {
  position?: { start: { offset?: number } };
  properties?: { className?: unknown };
};
/**
 * Raw HTML is dropped, remote images are never fetched, and only web and mail
 * links can be followed.
 */
export default memo(function Rich({
  body,
  onFlip,
  onTime,
  onRecord,
}: {
  body: string;
  onFlip?: (at: number) => void;
  onTime?: (ms: number) => void;
  onRecord?: (kind: string, id: string) => void;
}) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[gfm]}
        skipHtml
        urlTransform={(url) =>
          onRecord && ours.test(url) ? url : defaultUrlTransform(url)
        }
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ children, href }) =>
            /^(https?:|mailto:)/i.test(href ?? "") ? (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                {children}
              </a>
            ) : onTime && /^#t=\d+$/.test(href ?? "") ? (
              <button
                type="button"
                className="moment"
                onClick={() => onTime(+href!.slice(3))}
              >
                {children}
              </button>
            ) : onRecord && ours.test(href ?? "") ? (
              <button
                type="button"
                className="record"
                onClick={() => {
                  const [, kind, id] = ours.exec(href!)!;
                  onRecord(kind, id);
                }}
              >
                {children}
              </button>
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
            <div
              className="md-table"
              tabIndex={0}
              role="region"
              aria-label={pick("表格", "Table")}
            >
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
