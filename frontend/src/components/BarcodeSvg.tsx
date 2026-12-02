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
    <svg className="barcode-svg" viewBox="0 0 105 44" role="img" aria-label={`EAN-13 ${value}`}>
      <g fill="#181411">
        {[...bits].map((bit, i) =>
          bit === "1" ? (
            <rect key={i} x={5 + i} y={2} width={1} height={i < 3 || (i >= 45 && i < 50) || i >= 92 ? 34 : 29} />
          ) : null,
        )}
      </g>
      <text x="52.5" y="42" textAnchor="middle" fontSize="6.8" fontFamily="monospace" fill="#181411">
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
  let x = 6;
  const rects: Array<{ x: number; w: number }> = [];
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) rects.push({ x, w });
    x += w;
  });

  return (
    <svg className="barcode-svg" viewBox={`0 0 ${Math.max(110, x + 6)} 44`} role="img" aria-label={`Código ${value}`}>
      <g fill="#181411">
        {rects.map((r, i) => (
          <rect key={i} x={r.x} y={3} width={r.w} height={29} />
        ))}
      </g>
      <text x={Math.max(110, x + 6) / 2} y="42" textAnchor="middle" fontSize="7" fontFamily="monospace" fill="#181411">
        {value}
      </text>
    </svg>
  );
}

export function QrTokenBadge({ token }: { token: string }) {
  // Matriz visual determinística del token QR seguro (sin PII)
  const size = 21;
  const cells: Array<{ x: number; y: number }> = [];
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inFinder =
        (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);
      if (inFinder) {
        const lx = x < 7 ? x : x - (size - 7);
        const ly = y < 7 ? y : y - (size - 7);
        const border = lx === 0 || lx === 6 || ly === 0 || ly === 6;
        const center = lx >= 2 && lx <= 4 && ly >= 2 && ly <= 4;
        if (border || center) cells.push({ x, y });
      } else {
        const bit = ((hash ^ (x * 73856093) ^ (y * 19349663)) >>> ((x + y) % 16)) & 1;
        if (bit === 1) cells.push({ x, y });
      }
    }
  }

  return (
    <div className="qr-badge">
      <svg viewBox={`0 0 ${size + 2} ${size + 2}`} width="108" height="108" role="img" aria-label={`QR ${token}`}>
        <rect width={size + 2} height={size + 2} fill="#fff" rx="2" />
        <g fill="#181411">
          {cells.map((c, idx) => (
            <rect key={idx} x={c.x + 1} y={c.y + 1} width="1" height="1" />
          ))}
        </g>
      </svg>
      <code>{token}</code>
    </div>
  );
}
