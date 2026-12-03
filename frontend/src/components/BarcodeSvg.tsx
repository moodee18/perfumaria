import { useEffect, useState } from "react";
import QRCode from "qrcode";

const EAN13_PATTERNS = {
  L: ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"],
  G: ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"],
  R: ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"],
};
const EAN13_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function Ean13Svg({ value }: { value: string }) {
  if (!/^\d{13}$/.test(value)) {
    return <Code128LikeSvg value={value} />;
  }
  const digits = [...value].map(Number);
  const parity = EAN13_PARITY[digits[0]];
  const bits = [
    "101",
    ...digits.slice(1, 7).map((d, i) => EAN13_PATTERNS[parity[i] as "L" | "G"][d]),
    "01010",
    ...digits.slice(7).map((d) => EAN13_PATTERNS.R[d]),
    "101",
  ].join("");

  return (
    <svg className="barcode-svg" viewBox="0 0 115 56" role="img" aria-label={`EAN-13 ${value}`}>
      <rect width="115" height="56" fill="#ffffff" />
      <g fill="#000000">
        {[...bits].map((bit, i) =>
          bit === "1" ? (
            <rect key={i} x={10 + i} y={4} width={1} height={i < 3 || (i >= 45 && i < 50) || i >= 92 ? 40 : 35} />
          ) : null,
        )}
      </g>
      <text x="57.5" y="52" textAnchor="middle" fontSize="8" fontWeight="600" fontFamily="monospace" fill="#000000">
        {value}
      </text>
    </svg>
  );
}

export function Code128LikeSvg({ value }: { value: string }) {
  const bars: number[] = [];
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    bars.push(1, (code % 3) + 1, 1, ((code >> 2) % 2) + 1, 2, 1);
  }
  let x = 10;
  const rects: Array<{ x: number; w: number }> = [];
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) rects.push({ x, w });
    x += w;
  });
  const totalW = Math.max(120, x + 10);

  return (
    <svg className="barcode-svg" viewBox={`0 0 ${totalW} 56`} role="img" aria-label={`Código ${value}`}>
      <rect width={totalW} height="56" fill="#ffffff" />
      <g fill="#000000">
        {rects.map((r, i) => (
          <rect key={i} x={r.x} y={4} width={r.w} height={36} />
        ))}
      </g>
      <text x={totalW / 2} y="52" textAnchor="middle" fontSize="8" fontWeight="600" fontFamily="monospace" fill="#000000">
        {value}
      </text>
    </svg>
  );
}

export function QrTokenBadge({ token, size = 188 }: { token: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(token, {
      errorCorrectionLevel: "L",
      margin: 2,
      width: Math.max(280, size * 2),
      color: { dark: "#111111", light: "#ffffff" },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token, size]);

  return (
    <div className="qr-badge">
      <div
        style={{
          display: "inline-block",
          padding: 12,
          background: "#ffffff",
          borderRadius: 18,
          border: "1px solid var(--border)",
          boxShadow: "0 4px 14px rgba(0, 0, 0, 0.06)",
        }}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR ${token}`}
            width={size}
            height={size}
            style={{
              display: "block",
              background: "#ffffff",
              imageRendering: "pixelated",
            }}
          />
        ) : (
          <div style={{ width: size, height: size, background: "#fff" }} />
        )}
      </div>
      <code style={{ fontSize: "0.78rem", marginTop: 6 }}>{token}</code>
    </div>
  );
}
