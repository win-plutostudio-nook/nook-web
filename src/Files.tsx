import { Download, ExternalLink, Paperclip, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { App } from "./app";
import { useApp } from "./app";
import { fileLimit } from "./engine";
import { pick } from "./i18n";
import { uid, type Attachment } from "./model";
import { Sheet, Sure, useLeave } from "./ui";

// Only formats a browser draws without running anything in them.
const pictures = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const isText = (f: Attachment) =>
  f.size < 1e6 &&
  (/^text\/|json|xml|yaml/.test(f.type) ||
    /\.(txt|md|csv|log|json|ya?ml|toml|ini)$/i.test(f.name));
export const sizeText = (n: number) =>
  n < 1024
    ? n + " B"
    : n < 1048576
      ? Math.round(n / 1024) + " KB"
      : (n / 1048576).toFixed(1) + " MB";

function base64(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
function bytes(content: string) {
  const raw = atob(content);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
export async function addFiles(
  { engine, toast }: App,
  files: Iterable<File>,
): Promise<Attachment[]> {
  const list: Attachment[] = [];
  for (const file of files) {
    if (file.size > fileLimit) {
      toast(
        pick(
          `${file.name} 超过 ${sizeText(fileLimit)}`,
          `${file.name} is over ${sizeText(fileLimit)}`,
        ),
      );
      continue;
    }
    try {
      const id = uid();
      await engine.addFile(id, await base64(file));
      list.push({ id, name: file.name, type: file.type, size: file.size });
    } catch {
      toast(pick("无法添加 " + file.name, "Couldn’t add " + file.name));
    }
  }
  return list;
}
/** Files belong to one row; take them along when it goes for good. */
export function dropFiles({ engine }: App, files: Attachment[]) {
  for (const f of files) engine.remove("files", f.id);
}

export function AddFile({ add }: { add: (files: Attachment[]) => void }) {
  const app = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        className="icon"
        aria-label={pick("添加附件", "Attach files")}
        title={pick("添加附件", "Attach files")}
        disabled={busy}
        onClick={() => input.current!.click()}
      >
        <Paperclip size={18} />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          setBusy(true);
          const list = await addFiles(app, files);
          setBusy(false);
          if (list.length) add(list);
        }}
      />
    </>
  );
}

/** A blob URL of the content, under a type that cannot run. */
function useUrl(f: Attachment, type: string, on = true) {
  const { engine } = useApp();
  const [url, setUrl] = useState<string>();
  const [missing, miss] = useState(false);
  useEffect(() => {
    if (!on) return;
    let made: string | undefined;
    let live = true;
    engine
      .file(f.id)
      .then((content) => {
        if (!live) return;
        if (content === undefined) return miss(true);
        made = URL.createObjectURL(new Blob([bytes(content)], { type }));
        setUrl(made);
      })
      .catch(() => live && miss(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [f.id, on]);
  return { url, missing };
}
function Thumb({ f }: { f: Attachment }) {
  const { url } = useUrl(f, f.type);
  return url ? <img src={url} alt="" /> : <span className="thumb" />;
}
export function FileList({
  files,
  remove,
}: {
  files: Attachment[];
  remove?: (f: Attachment) => void;
}) {
  const [shown, show] = useState<Attachment>();
  if (!files.length) return null;
  return (
    <>
      <ul className="files">
        {files.map((f) => (
          <li key={f.id}>
            <button type="button" onClick={() => show(f)}>
              {pictures.includes(f.type) ? (
                <Thumb f={f} />
              ) : (
                <Paperclip size={15} aria-hidden />
              )}
              <span>{f.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {shown && (
        <Preview f={shown} remove={remove} close={() => show(undefined)} />
      )}
    </>
  );
}
function Preview({
  f,
  remove,
  close,
}: {
  f: Attachment;
  remove?: (f: Attachment) => void;
  close: () => void;
}) {
  const picture = pictures.includes(f.type);
  const pdf = f.type === "application/pdf";
  const { url, missing } = useUrl(
    f,
    picture || pdf ? f.type : "application/octet-stream",
  );
  const { engine } = useApp();
  const [text, setText] = useState<string>();
  const leave = useLeave();
  useEffect(() => {
    if (isText(f) && !picture)
      void engine
        .file(f.id)
        .then((c) => c && setText(new TextDecoder().decode(bytes(c))))
        .catch(() => {});
  }, [f.id]);
  return (
    <Sheet
      wide
      title={f.name}
      onClose={close}
      foot={
        <>
          {remove && (
            <Sure
              ask={pick("确认删除", "Delete file")}
              onSure={() => {
                remove(f);
                leave();
              }}
            >
              <Trash2 size={16} />
              {pick("删除", "Delete")}
            </Sure>
          )}
          <span className="gap" />
          {pdf && url && (
            <a className="subtle" href={url} target="_blank" rel="noopener">
              <ExternalLink size={16} />
              {pick("打开", "Open")}
            </a>
          )}
          {url && (
            <a className="primary" href={url} download={f.name}>
              <Download size={16} />
              {pick("下载", "Download")}
            </a>
          )}
        </>
      }
    >
      {missing ? (
        <div className="quiet">
          {pick(
            "附件还没有同步到这台设备",
            "This file hasn’t reached this device yet",
          )}
        </div>
      ) : picture ? (
        url && <img className="full" src={url} alt={f.name} />
      ) : text !== undefined ? (
        <pre className="plain">{text}</pre>
      ) : (
        <div className="quiet">
          <Paperclip size={26} />
          {sizeText(f.size)}
        </div>
      )}
    </Sheet>
  );
}
