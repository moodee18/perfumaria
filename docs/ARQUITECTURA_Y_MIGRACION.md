# Arquitectura Integral de Perfumería (React + C# ASP.NET Core + PostgreSQL)

## 1. Migración de base de datos sin pérdida de datos

La migración aditiva [`database/migrations/20261202180000_perfumery_integral_expansion.sql`](../database/migrations/20261202180000_perfumery_integral_expansion.sql) **no borra ninguna tabla ni registro existente** (`Product`, `User`, `Sale`, `Order`, `AuditEvent`, `ProductBarcodeRegistry`).

### Aplicar migración sobre PostgreSQL existente

Con `psql` o contenedor Docker:

```powershell
# Usando Docker Compose (conserva el volumen perfumaria_pgdata)
Get-Content database/migrations/20261202180000_perfumery_integral_expansion.sql | docker compose exec -T db psql -U perfumaria -d perfumaria
```

Si ya tenías instalada la base sin la migración previa de EAN-13, ejecuta primero `prisma/migrations/20261202170000_internal_ean13_barcodes/migration.sql` y después `database/migrations/20261202180000_perfumery_integral_expansion.sql`.

## 2. Reglas de negocio implementadas

- **Preparación al momento en POS:** al cobrar un perfume con fórmula configurada, el servidor descuenta en una transacción `Serializable` los **gramos de esencia** y **gramos de perfumol** (escalados proporcionalmente al volumen en ml) de los lotes FIFO.
- **Con envase vs. Rellenado:** si la línea es `WITH_CONTAINER`, descuenta envase, atomizador y tapa; si es `REFILL` (cliente trae su envase), omite el descuento de envase y accesorios.
- **Códigos de barras inmutables:**
  - Productos: EAN-13 interno con prefijo `2`, secuencia `product_barcode_seq`, dígito verificador, `UNIQUE` y trigger `Product_barcode_protection`.
  - Esencias / Materias primas: secuencia `raw_material_code_seq` (`ESE-000001`), `UNIQUE`, tabla `RawMaterialBarcodeRegistry` y trigger `RawMaterial_barcode_protection`.
- **Lealtad QR y Mayoristas:**
  - Minoristas: tarjeta digital con token criptográfico aleatorio (`QRP-...`, sin datos personales), enlace listo para envío por WhatsApp, acumulación automática y canje en POS.
  - Mayoristas: cálculo por **historial total acumulado** (`lifetimeSpendCents`); al cruzar un umbral (p. ej. `$10,000` → nivel Oro `30%`), se desbloquea automáticamente un beneficio de un solo uso con vigencia para su **siguiente compra** (sin apilarse con otras promociones).
- **Seguridad OWASP:** consultas parametrizadas (EF Core), BCrypt (cost 12), cookies `HttpOnly + Secure + SameSite=Strict`, sesiones revocables con cierre por inactividad (45 min), bloqueo temporal contra fuerza bruta (`BruteForceGuard`), cabecera CSP/Same-Origin y triggers en PostgreSQL que impiden `UPDATE`/`DELETE` en bitácoras y movimientos históricos.

## 3. Cómo ejecutar el sistema

### Opción A · Docker Compose (recomendada)

```powershell
docker compose up -d --build
```

- Frontend React: `http://localhost:5173`
- API ASP.NET Core + Swagger: `http://localhost:8080/swagger`

### Opción B · Desarrollo local (requiere .NET 8 SDK y Node.js 20+)

1. Backend C#:
   ```powershell
   cd backend/Perfumaria.Api
   dotnet restore
   dotnet run
   ```
2. Frontend React:
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
