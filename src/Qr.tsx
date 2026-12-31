import qrcode from "qrcode-generator";
import { useMemo } from "react";
/** Drawn here, so an invitation is never handed to an image service. */
export default function Qr({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let path = "";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { path, size: n };
  }, [text]);
  return (
    <svg
      className="qr"
      role="img"
      aria-label={label}
      viewBox={`-3 -3 ${size + 6} ${size + 6}`}
      shapeRendering="crispEdges"
    >
      <path d={path} />
    </svg>
  );
}
