# Perfumería POS y tienda en línea

Aplicación web de una sola sucursal para administrar catálogo, inventario, ventas de mostrador y pedidos en línea. El punto de partida es Tapachula, Chiapas (30700); los datos de muestra se identifican como demostración y no representan inventario, precios ni acuerdos comerciales reales.

## Requisitos

- Node.js 20.9 o posterior y npm.
- PostgreSQL 15 o posterior, local o administrado.
- HTTPS y almacenamiento persistente para operar una tienda pública.

## Desarrollo local

1. Copia `.env.example` a `.env` y configura `DATABASE_URL` y un `SESSION_SECRET` aleatorio de al menos 32 caracteres.
2. `npm install`
3. `docker compose up -d db` (opcional si ya tienes PostgreSQL).
4. `npm run db:push`
5. Aplica la migración de códigos y registra su historial:
   ```powershell
   npx prisma db execute --file=prisma/migrations/20261202170000_internal_ean13_barcodes/migration.sql --schema=prisma/schema.prisma
   npx prisma migrate resolve --applied 20261202170000_internal_ean13_barcodes --schema=prisma/schema.prisma
   ```
6. `npm run db:seed` (requiere `ADMIN_EMAIL` y `ADMIN_PASSWORD`; no hay contraseñas predeterminadas).
7. `npm run dev` y abre `http://localhost:3000`.

Los productos de demostración se agregan únicamente cuando `SEED_DEMO_DATA=true`. Cambia precios, catálogo, existencias, dirección y datos comerciales antes de aceptar ventas.

## Funcionalidad del primer corte

- Catálogo público adaptable con búsqueda, carrito y solicitud de pedido.
- POS de contado con catálogo en tarjetas, carrito lateral, búsqueda manual, escaneo USB, apertura/cierre de caja, recibo y descuento transaccional de existencias.
- Asignación individual o por lote de EAN-13 internos con prefijo `2`, códigos inmutables, vista previa e impresión/reimpresión de etiquetas.
- Gestión de catálogo, ajustes de existencias, alertas, ventas y devoluciones de efectivo con movimientos auditables.
- Perfiles de paquete configurables; el peso del producto y el paquete exterior requieren mediciones reales antes de cotizar.
- Inicio de sesión con contraseñas scrypt/bcrypt, sesiones firmadas HttpOnly y roles revisados en servidor.
- Reservas de stock para pedidos web, claves de idempotencia, expiración y liberación al cancelar.
- Puntos de integración desactivados para pagos, cotizaciones/envíos y CFDI; no se generan cobros, guías ni comprobantes simulados.

Para registrar pedidos, configura `STORE_CHECKOUT_ENABLED=true` y publica `PRIVACY_NOTICE_URL` (HTTPS) junto con una `PRIVACY_NOTICE_VERSION`. El checkout del prototipo registra un pedido pendiente de confirmación, no cobra ni promete fecha de envío. Habilitarlo en producción requiere configurar el proveedor de pago y completar la confirmación de los eventos antes de cambiar el estado a pagado.

## Arquitectura Integral (React + C# ASP.NET Core 8 + PostgreSQL)

Además del prototipo inicial en Next.js (`src/`), el repositorio ahora incluye el sistema integral completo en:

- **Migración aditiva PostgreSQL:** [`database/migrations/20261202180000_perfumery_integral_expansion.sql`](database/migrations/20261202180000_perfumery_integral_expansion.sql)
- **Backend C# ASP.NET Core 8 + EF Core:** [`backend/Perfumaria.Api/`](backend/Perfumaria.Api/)
- **Frontend React + TypeScript (Vite):** [`frontend/`](frontend/)
- **Guía de despliegue y migración:** [`docs/ARQUITECTURA_Y_MIGRACION.md`](docs/ARQUITECTURA_Y_MIGRACION.md)

Para levantarlo completo con Docker Compose:
```powershell
docker compose up -d --build
```
- **Interfaz web (POS, Códigos de barras, Fórmulas, Lealtad QR, Tienda):** `http://localhost:5173`
- **API C# ASP.NET Core + Swagger:** `http://localhost:8080/swagger`
- **Vista pública de tarjeta QR (enlace WhatsApp):** `http://localhost:5173/?card=<QR_TOKEN>`

## Seguridad, despliegue y operación

Consulta [`docs/OPERACION.md`](docs/OPERACION.md) para roles, configuración de proveedores, mercancía con alcohol, respaldos, privacidad, requisitos fiscales y lista de salida a producción. No almacenes datos de tarjeta o CVV. Mantén secretos fuera del repositorio y rota claves ante cualquier exposición.

El servicio no está listo para producción por omisión. Antes de hacerlo público hace falta infraestructura con HTTPS, PostgreSQL persistente, backups probados, valores comerciales verificados y pruebas de aceptación con proveedores, paqueterías y PAC.

## Comandos

- `npm run dev`: desarrollo local.
- `npm run build`: compilación de producción.
- `npm test`: pruebas unitarias.
- `npm run lint`: ESLint.
- `npm run db:migrate`: aplica migraciones versionadas pendientes sin borrar datos.
- `npm run db:push`: sincroniza el esquema de Prisma con la base configurada.
- `npm run db:seed`: crea el usuario inicial y, opcionalmente, productos de demostración.

Las devoluciones de efectivo se registran en el POS contra un recibo existente y caja abierta. La migración EAN-13 es aditiva y conserva productos y códigos existentes. En una base que ya tenga historial de migraciones, aplica cambios pendientes con `npm run db:migrate`; el procedimiento `db execute` + `migrate resolve` de arriba es solo para adoptar esta migración en una base existente sin historial.
