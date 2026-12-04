# Operación y preparación de producción

## Alcance implementado y límites

La aplicación requiere conexión a internet y a PostgreSQL; el POS **no tiene modo offline** ni cola local. Si pierde conectividad, no registres una venta de forma local: espera a recuperar conexión o usa el procedimiento manual de contingencia de la tienda y captura la operación en el sistema después de verificar existencias. No existe una sincronización offline que pueda competir con el stock web.

El catálogo y las ventas usan precios y existencias del servidor. Una venta de mostrador descuenta inventario dentro de una transacción serializable; la solicitud web reserva temporalmente unidades y también descuenta la disponibilidad. El pedido permanece `PENDING_PAYMENT` hasta que llegue un evento de pago válido o venza su reserva. Los pedidos vencidos/cancelados devuelven sus unidades al stock con movimientos auditables. No se cobra en el checkout del prototipo y el precio mostrado no incluye envío ni impuestos calculados.

Las devoluciones de ventas POS en efectivo se registran contra una caja abierta, restablecen stock y anotan el importe devuelto y el motivo. El cajero debe entregar el efectivo y capturar el conteo real al cierre. Los reembolsos de pagos en línea, notas de crédito y CFDI requieren el flujo operativo adicional y no se simulan. Pedidos ya pagados no pueden cancelarse desde el panel, para evitar afirmar un reembolso que no se ha procesado.

## Acceso y protección de datos

- Crea el primer usuario con secretos de entorno, luego crea personal desde la sección **Equipo**. Roles: `ADMIN` (accesos, configuración y personal), `MANAGER` (productos, stock y pedidos) y `CASHIER` (caja y ventas).
- Contraseñas con bcrypt y sesión firmada por `SESSION_SECRET` en cookie HttpOnly/SameSite Strict. En producción `Secure` se activa con `NODE_ENV=production`; usa HTTPS y restringe los orígenes con `APP_ORIGIN`.
- Las mutaciones del navegador verifican `Origin`; valida también el proxy de borde, HTTPS, límites de tasa de inicio de sesión/checkout y protección DDoS antes de publicar. No hay un limitador distribuido integrado.
- No guardar tarjetas, CVV, credenciales de proveedores ni certificados en el repositorio. Los datos de pedido contienen nombre, correo, teléfono y domicilio: publica aviso de privacidad, restringe su acceso, establece retención/eliminación y limita acceso de soporte antes de operar.
- El checkout requiere `PRIVACY_NOTICE_URL` HTTPS y `PRIVACY_NOTICE_VERSION`, además de aceptación expresa del cliente, antes de guardar sus datos. Publica el aviso definitivo revisado por la persona responsable; el sistema guarda la versión aceptada.
- No hay PWA, ventas offline ni servicio de almacenamiento del carrito. No pongas datos personales de clientes en dispositivos compartidos.
- CSP con nonce por solicitud y encabezados de defensa son controles iniciales, no una revisión de seguridad. Revisa la política al añadir integraciones que necesiten imágenes, iframes o conexiones externas y valida dependencias/configuración del hosting.

## Pagos

El candidato de evaluación es Mercado Pago Checkout Pro; proveedor, tarifas y cuenta no están aprobados todavía. Ningún endpoint usa credenciales de Mercado Pago o Stripe ni crea pagos externos. Las interfaces `PaymentAdapter` y `CfdiAdapter` indican el límite interno esperado; deben implementarse con SDK/API oficiales y pruebas sandbox antes de habilitar pedidos cobrables, incluyendo creación de checkout, verificación de eventos y reembolsos idempotentes. El proveedor debe verificar su firma de webhook, IDs de evento, importe, moneda, pedido, expiración e idempotencia usando sus reglas oficiales.

`PAYMENT_PROVIDER=internal-hmac` solo activa un receptor técnico de prueba que valida HMAC-SHA256 del cuerpo raw y un ID de evento único. Es **una herramienta de prueba interna**, no un adaptador comercial. Nunca lo publiques con pagos de clientes. Las solicitudes web aceptadas por el prototipo son pedidos pendientes, no pagos ni confirmaciones de entrega.

## Envío y perfumes con alcohol

Tapachula, Chiapas (30700) está configurado como origen. Registra el peso medido de cada producto y crea en Inventario un perfil con medidas reales del paquete exterior. Selecciona su código en `SHIPPING_PACKAGE_PROFILE` (por omisión `default`). La aplicación combina el peso de los artículos con la tara y medidas del perfil para validar los datos, pero aún no solicita cotizaciones reales. Cotizaciones, guías y rastreo de Envia.com u otro agregador no están conectados, y ninguna guía se inventa.

`ALCOHOL_SHIPPING_APPROVED` permanece `false`. Solo cámbialo a `true` después de documentar autorización **por escrito** de cada transportista y revisar restricciones, modalidad nacional, empaque y cobertura para las presentaciones concretas. Aun con ese valor, este corte no crea una guía: se requiere el adaptador y una prueba real aprobada.

## Facturación e impuestos en México

No está seleccionado el PAC y no se afirma cumplimiento fiscal. Con el contador hay que definir RFC/emisor, régimen, uso/forma/método de pago, IVA y demás impuestos aplicables, certificado de sello digital, llave privada, reglas de CFDI 4.0, cancelación, complemento de pago, devoluciones/notas de crédito, resguardo y contingencia. El endpoint de timbrado está bloqueado y no genera XML ni CFDI ficticio. Nunca subas CSD o contraseña al repositorio; almacénalos en un gestor de secretos.

## Despliegue, backups y monitoreo

1. Despliega Next.js detrás de un balanceador/proxy con HTTPS y dominios configurados. Sirve la tienda pública desde una infraestructura disponible permanentemente; una app solo local no satisface las ventas en línea.
2. Usa PostgreSQL administrado con backups automáticos, cifrado, acceso de red privado y credenciales de mínimo privilegio. Evita SQLite/volúmenes efímeros para el servicio público.
3. Genera `SESSION_SECRET` criptográficamente aleatorio (32 bytes como mínimo), configura `APP_ORIGIN`, limita secretos al runtime y rota todo ante incidentes.
4. Crea y revisa migraciones versionadas en un entorno de desarrollo; aplica `prisma migrate deploy` como paso de release. `prisma db push` se reserva para prototipos/desarrollo.
   La migración EAN-13 conserva productos y códigos preexistentes; si la base ya existía sin historial de Prisma, sigue el paso de adopción documentado en el README antes de usar `migrate deploy`.
5. Antes de cambios o migraciones, exporta la base (`pg_dump -Fc "$DATABASE_URL" -f backup.dump`), cifra la copia, guárdala fuera del host y prueba restauración periódica en otra base (`pg_restore --clean --if-exists --no-owner --dbname="$RESTORE_DATABASE_URL" backup.dump`). Ajusta retención y RPO/RTO con el negocio.
6. Centraliza logs con acceso restringido y redacción de información personal. Añade alertas de errores, base de datos, pedidos pendientes vencidos, diferencias de caja y fallos de pagos. No registres contraseñas, tokens, domicilio ni cuerpo completo de webhooks.

## Lista antes de producción

- [ ] Sustituir productos/precios/costos y validarlos; verificar SKU y códigos de barras.
- [ ] Configurar HTTPS, PostgreSQL, migraciones, copias y restauración probada.
- [ ] Decidir proveedor, cuenta, comisiones y flujo de pago; implementar adaptador y probar sandbox/webhooks/reembolsos.
- [ ] Elegir paquetería, validar CP origen/destinos, peso/dimensiones y reglas de mercancía peligrosa. Obtener aprobación escrita de perfume con alcohol.
- [ ] Elegir PAC y validar flujos CFDI con un contador; configurar CSD en un vault.
- [ ] Completar aviso de privacidad, consentimiento, retención y proceso de derechos de datos personales.
- [ ] Ejecutar pruebas de concurrencia de stock en PostgreSQL, recuperación de respaldo, pruebas de seguridad y aceptación operativa en la sucursal.
- [ ] Confirmar que personal puede operar cierre de caja, devoluciones y contingencia sin conectividad.
