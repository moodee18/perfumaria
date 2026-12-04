import { useEffect, useId, useState } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";

export function CameraScannerModal({
  mode = "BARCODE",
  onDetected,
  onClose,
}: {
  mode?: "BARCODE" | "QR";
  onDetected: (code: string) => void;
  onClose: () => void;
}) {
  const regionId = `qr-reader-${useId().replace(/:/g, "")}`;
  const [status, setStatus] = useState("Iniciando cámara…");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let scanner: Html5Qrcode | null = null;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Tu navegador no permite abrir la cámara en esta conexión. Asegúrate de entrar por https://.");
        return;
      }

      try {
        scanner = new Html5Qrcode(regionId, {
          verbose: false,
          formatsToSupport:
            mode === "QR"
              ? [Html5QrcodeSupportedFormats.QR_CODE]
              : [
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.EAN_8,
                Html5QrcodeSupportedFormats.CODE_128,
                Html5QrcodeSupportedFormats.UPC_A,
                Html5QrcodeSupportedFormats.QR_CODE,
              ],
        });

        const onSuccess = (decodedText: string) => {
          if (!active) return;
          const raw = decodedText.trim();
          if (!raw) return;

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
          const s = scanner;
          scanner = null;
          void (s ? s.stop().catch(() => undefined) : Promise.resolve()).finally(() => {
            window.setTimeout(() => onDetected(normalized), 60);
          });
        };

        const config = {
          fps: 15,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
            width: Math.max(220, Math.floor(viewfinderWidth * 0.86)),
            height: Math.max(180, Math.floor(viewfinderHeight * 0.68)),
          }),
          aspectRatio: 1.333,
        };

        try {
          await scanner.start({ facingMode: "environment" }, config, onSuccess, () => undefined);
        } catch {
          // Respaldo para computadoras con cámara frontal / webcam única
          const cams = await Html5Qrcode.getCameras();
          if (!cams.length) {
            throw new Error("No se encontró ninguna cámara conectada.");
          }
          await scanner.start(cams[0].id, config, onSuccess, () => undefined);
        }

        if (active) {
          setStatus(
            mode === "QR"
              ? "Apunta al código QR de la tarjeta del cliente…"
              : "Apunta al código de barras del perfume o esencia…",
          );
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : "";
        setError(
          msg
            ? `No se pudo abrir la cámara (${msg}). Verifica el permiso de cámara en tu navegador.`
            : "No se pudo abrir la cámara. Verifica el permiso de cámara en tu navegador.",
        );
      }
    }

    void start();

    return () => {
      active = false;
      if (scanner) {
        void scanner.stop().catch(() => undefined);
      }
    };
  }, [onDetected, regionId]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h2>{mode === "QR" ? "Escanear QR de cliente" : "Escanear código de barras"}</h2>
          <button type="button" className="btn" onClick={onClose}>Cerrar</button>
        </div>
        {error ? (
          <div className="alert alert-error">{error}</div>
        ) : (
          <>
            <div
              id={regionId}
              style={{
                width: "100%",
                borderRadius: 12,
                overflow: "hidden",
                background: "#000",
                minHeight: 260,
              }}
            />
            <p style={{ margin: "10px 0 0", fontSize: "0.86rem", color: "var(--ink-muted)", textAlign: "center" }}>
              {status}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
