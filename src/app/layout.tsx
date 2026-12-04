import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Perfumería | Tapachula",
  description: "Perfumes, aromas y atención personal desde Tapachula, Chiapas.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="es-MX">
      <body>
        <div
          className="design-contract"
          dangerouslySetInnerHTML={{
            __html:
              "<!-- THESIS: el inventario real conecta mostrador y tienda; rechazamos el catálogo anónimo sin disponibilidad. OWN-WORLD: tinta berenjena, lima de etiqueta y papel técnico limpio. STORY: descubre una fragancia, verifica existencias y decide dónde comprar. FIRST VIEWPORT: encabezado compacto, manifiesto del producto y catálogo navegable con acción directa al carrito. FORM: escaparate de perfumería de autor, compatible con lectura rápida y operación de mostrador. -->",
          }}
        />
        {children}
      </body>
    </html>
  );
}
