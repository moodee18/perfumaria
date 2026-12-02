import { useEffect, useRef, useState } from "react";

type DetectedBarcode = { rawValue?: string };
type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]>;
};

export function CameraScannerModal({
  onDetected,
  onClose,
}: {
  onDetected: (code: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState("Iniciando cámara…");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let timer: number | undefined;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Tu navegador no permite abrir la cámara en este contexto.");
        return;
      }

      const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
      if (!DetectorCtor) {
        setError("Este navegador no soporta lectura automática por cámara. Usa Chrome o Edge actualizado, o un lector USB.");
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatus("Apunta al código QR de la tarjeta o al código de barras…");

        const detector = new DetectorCtor({ formats: ["qr_code", "ean_13", "code_128", "ean_8"] });

        const tick = async () => {
          if (!active || !videoRef.current) return;
          try {
            const results = await detector.detect(videoRef.current);
            const raw = results[0]?.rawValue?.trim();
            if (raw) {
              // Si el QR contiene la URL completa (?card=QRP-...), extraer el token
              let normalized = raw;
              try {
                const parsed = new URL(raw);
                const cardParam = parsed.searchParams.get("card");
                if (cardParam) normalized = cardParam;
              } catch {
                // No es URL, usar código directo
              }
              active = false;
              stream?.getTracks().forEach((t) => t.stop());
              onDetected(normalized);
              return;
            }
          } catch {
            // Reintentar en el siguiente cuadro
          }
          timer = window.setTimeout(tick, 220);
        };
        timer = window.setTimeout(tick, 300);
      } catch {
        setError("No se pudo acceder a la cámara. Verifica el permiso de cámara en tu navegador.");
      }
    }

    void start();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDetected]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2>Escanear con cámara</h2>
          <button type="button" className="btn" onClick={onClose}>Cerrar</button>
        </div>
        {error ? (
          <div className="alert alert-error">{error}</div>
        ) : (
          <>
            <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#000", aspectRatio: "4 / 3" }}>
              <video ref={videoRef} playsInline muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              <div
                style={{
                  position: "absolute",
                  inset: "18%",
                  border: "2px solid #d4af64",
                  borderRadius: 10,
                  boxShadow: "0 0 0 9999px rgba(0,0,0,0.32)",
                  pointerEvents: "none",
                }}
              />
            </div>
            <p style={{ margin: "10px 0 0", fontSize: "0.86rem", color: "var(--ink-muted)", textAlign: "center" }}>
              {status}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
