-- ============================================================================
-- Migración aditiva: Sistema Integral de Perfumería (sin borrar datos previos)
-- Compatible con la base existente (Product, User, Sale, Order, AuditEvent...)
-- ============================================================================

-- 1. Ampliar roles existentes de manera segura (fuera de bloque transaccional)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Role') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'WAREHOUSE' AND enumtypid = '"Role"'::regtype) THEN
      ALTER TYPE "Role" ADD VALUE 'WAREHOUSE';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'FORMULATOR' AND enumtypid = '"Role"'::regtype) THEN
      ALTER TYPE "Role" ADD VALUE 'FORMULATOR';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'AUDITOR' AND enumtypid = '"Role"'::regtype) THEN
      ALTER TYPE "Role" ADD VALUE 'AUDITOR';
    END IF;
  END IF;
END $$;

BEGIN;

-- 2. Ampliar Product con campos de formulación base (sin perder registros existentes)
ALTER TABLE IF EXISTS "Product"
  ADD COLUMN IF NOT EXISTS "itemCategory" TEXT NOT NULL DEFAULT 'FINISHED_PERFUME',
  ADD COLUMN IF NOT EXISTS "allowsRefill" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "refillPriceCents" INTEGER,
  ADD COLUMN IF NOT EXISTS "essenceGramsDefault" NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS "perfumolGramsDefault" NUMERIC(10,3);

-- 3. Materias primas (Esencias, Perfumol, Alcohol, Fijadores, Envases, Atomizadores, Tapas)
CREATE SEQUENCE IF NOT EXISTS "raw_material_code_seq"
  AS BIGINT
  START WITH 1
  INCREMENT BY 1
  MINVALUE 1
  MAXVALUE 999999999
  NO CYCLE;

CREATE TABLE IF NOT EXISTS "RawMaterial" (
  "id" TEXT PRIMARY KEY,
  "internalCode" TEXT NOT NULL UNIQUE,
  "barcode" TEXT UNIQUE,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "materialType" TEXT NOT NULL, -- ESSENCE | PERFUMOL | ALCOHOL | FIXATIVE | CONTAINER | ATOMIZER | CAP | PACKAGING
  "unitOfMeasure" TEXT NOT NULL, -- GRAM | PIECE | ML
  "densityGPerMl" NUMERIC(8,4) NOT NULL DEFAULT 0.9000,
  "costPerUnitCents" INTEGER NOT NULL DEFAULT 0,
  "stockOnHand" NUMERIC(14,3) NOT NULL DEFAULT 0,
  "minStock" NUMERIC(14,3) NOT NULL DEFAULT 0,
  "maxStock" NUMERIC(14,3),
  "supplierName" TEXT NOT NULL DEFAULT '',
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RawMaterial_type_check" CHECK ("materialType" IN ('ESSENCE','PERFUMOL','ALCOHOL','FIXATIVE','CONTAINER','ATOMIZER','CAP','PACKAGING')),
  CONSTRAINT "RawMaterial_unit_check" CHECK ("unitOfMeasure" IN ('GRAM','PIECE','ML')),
  CONSTRAINT "RawMaterial_stock_nonneg" CHECK ("stockOnHand" >= 0)
);

CREATE INDEX IF NOT EXISTS "RawMaterial_type_active_idx" ON "RawMaterial" ("materialType", "active");

-- Registro permanente e inmutable de códigos de barras de materias primas/esencias
CREATE TABLE IF NOT EXISTS "RawMaterialBarcodeRegistry" (
  "barcode" TEXT PRIMARY KEY,
  "rawMaterialId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "RawMaterialBarcodeRegistry_mat_idx" ON "RawMaterialBarcodeRegistry" ("rawMaterialId");

CREATE OR REPLACE FUNCTION "is_valid_raw_material_barcode"(code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
BEGIN
  -- Acepta formato Code 128 interno ESE-000001 / MAT-000001 o EAN-13 interno prefijo 2
  IF code ~ '^(ESE|MAT|ENV)-[0-9]{6,9}$' THEN
    RETURN TRUE;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'is_internal_ean13') THEN
    RETURN "is_internal_ean13"(code);
  END IF;
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION "protect_raw_material_barcode"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  registry_rows INTEGER;
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD."barcode" IS NOT NULL
    AND NEW."barcode" IS DISTINCT FROM OLD."barcode" THEN
    RAISE EXCEPTION 'An assigned raw material barcode cannot be changed or removed.';
  END IF;

  IF NEW."barcode" IS NOT NULL AND NOT "is_valid_raw_material_barcode"(NEW."barcode") THEN
    RAISE EXCEPTION 'Raw material barcode format is invalid (expected ESE-000001 / MAT-000001 or valid internal EAN-13).';
  END IF;

  IF NEW."barcode" IS NOT NULL THEN
    INSERT INTO "RawMaterialBarcodeRegistry" ("barcode", "rawMaterialId")
    VALUES (NEW."barcode", NEW."id")
    ON CONFLICT ("barcode") DO UPDATE
      SET "rawMaterialId" = EXCLUDED."rawMaterialId"
      WHERE "RawMaterialBarcodeRegistry"."rawMaterialId" = EXCLUDED."rawMaterialId";
    GET DIAGNOSTICS registry_rows = ROW_COUNT;
    IF registry_rows = 0 THEN
      RAISE EXCEPTION 'Raw material barcode has already been assigned to another material.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "RawMaterial_barcode_protection" ON "RawMaterial";
CREATE TRIGGER "RawMaterial_barcode_protection"
  BEFORE INSERT OR UPDATE OF "barcode" ON "RawMaterial"
  FOR EACH ROW
  EXECUTE FUNCTION "protect_raw_material_barcode"();

-- 4. Lotes de materias primas (evita mezclar recepciones/costos/proveedores de una misma esencia)
CREATE TABLE IF NOT EXISTS "RawMaterialLot" (
  "id" TEXT PRIMARY KEY,
  "rawMaterialId" TEXT NOT NULL REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "lotCode" TEXT NOT NULL UNIQUE,
  "supplierName" TEXT NOT NULL DEFAULT '',
  "unitCostCents" INTEGER NOT NULL DEFAULT 0,
  "initialQty" NUMERIC(14,3) NOT NULL,
  "remainingQty" NUMERIC(14,3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "notes" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "RawMaterialLot_qty_nonneg" CHECK ("remainingQty" >= 0 AND "initialQty" > 0)
);

CREATE INDEX IF NOT EXISTS "RawMaterialLot_mat_rem_idx" ON "RawMaterialLot" ("rawMaterialId", "receivedAt");

-- 5. Kardex auditable e inmutable de materias primas
CREATE TABLE IF NOT EXISTS "RawMaterialMovement" (
  "id" TEXT PRIMARY KEY,
  "rawMaterialId" TEXT NOT NULL REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "lotId" TEXT REFERENCES "RawMaterialLot"("id") ON DELETE RESTRICT,
  "actorId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT,
  "movementType" TEXT NOT NULL, -- PURCHASE_IN | SALE_PREPARATION | REFILL_PREPARATION | WASTE | ADJUSTMENT | RETURN_IN
  "previousStock" NUMERIC(14,3) NOT NULL,
  "quantityDelta" NUMERIC(14,3) NOT NULL,
  "resultingStock" NUMERIC(14,3) NOT NULL,
  "referenceType" TEXT,
  "referenceId" TEXT,
  "note" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "RawMaterialMovement_mat_date_idx" ON "RawMaterialMovement" ("rawMaterialId", "createdAt" DESC);

-- 6. Fórmulas versionadas por producto (esencia en g, perfumol en g, envase/accesorios)
CREATE TABLE IF NOT EXISTS "ProductFormula" (
  "id" TEXT PRIMARY KEY,
  "productId" TEXT NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "baseVolumeMl" INTEGER NOT NULL,
  "essenceMaterialId" TEXT NOT NULL REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "essenceGrams" NUMERIC(10,3) NOT NULL,
  "perfumolMaterialId" TEXT NOT NULL REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "perfumolGrams" NUMERIC(10,3) NOT NULL,
  "containerMaterialId" TEXT REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "atomizerMaterialId" TEXT REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "capMaterialId" TEXT REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  "tolerancePercent" NUMERIC(5,2) NOT NULL DEFAULT 2.00,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdById" TEXT REFERENCES "User"("id") ON DELETE RESTRICT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductFormula_positive_check" CHECK ("baseVolumeMl" > 0 AND "essenceGrams" > 0 AND "perfumolGrams" >= 0),
  CONSTRAINT "ProductFormula_product_version_uq" UNIQUE ("productId", "version")
);

CREATE INDEX IF NOT EXISTS "ProductFormula_product_active_idx" ON "ProductFormula" ("productId", "active");

-- 7. Clientes y Tarjetas de Lealtad QR (Minoristas + Mayoristas)
CREATE TABLE IF NOT EXISTS "Customer" (
  "id" TEXT PRIMARY KEY,
  "customerType" TEXT NOT NULL DEFAULT 'RETAIL', -- RETAIL | WHOLESALE
  "fullName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "rfc" TEXT,
  "businessName" TEXT,
  "lifetimeSpendCents" BIGINT NOT NULL DEFAULT 0,
  "pointsBalance" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Customer_type_check" CHECK ("customerType" IN ('RETAIL', 'WHOLESALE')),
  CONSTRAINT "Customer_points_nonneg" CHECK ("pointsBalance" >= 0)
);

CREATE INDEX IF NOT EXISTS "Customer_phone_idx" ON "Customer" ("phone");
CREATE INDEX IF NOT EXISTS "Customer_type_idx" ON "Customer" ("customerType");

CREATE TABLE IF NOT EXISTS "LoyaltyCard" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL UNIQUE REFERENCES "Customer"("id") ON DELETE RESTRICT,
  "qrToken" TEXT NOT NULL UNIQUE, -- Token aleatorio criptográfico; nunca contiene PII
  "cardType" TEXT NOT NULL, -- RETAIL | WHOLESALE
  "blocked" BOOLEAN NOT NULL DEFAULT FALSE,
  "blockedReason" TEXT,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyCard_type_check" CHECK ("cardType" IN ('RETAIL', 'WHOLESALE'))
);

CREATE TABLE IF NOT EXISTS "LoyaltyPointMovement" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT,
  "saleId" TEXT REFERENCES "Sale"("id") ON DELETE RESTRICT,
  "actorId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT,
  "movementType" TEXT NOT NULL, -- EARN | REDEEM | RETURN_REVERSAL | ADJUSTMENT
  "pointsDelta" INTEGER NOT NULL,
  "balanceAfter" INTEGER NOT NULL,
  "note" TEXT NOT NULL,
  "idempotencyKey" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "LoyaltyPointMovement_cust_idx" ON "LoyaltyPointMovement" ("customerId", "createdAt" DESC);

-- Niveles mayoristas configurables (cálculo por historial total acumulado)
CREATE TABLE IF NOT EXISTS "WholesaleTier" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "minLifetimeSpendCents" BIGINT NOT NULL,
  "discountPercent" NUMERIC(5,2) NOT NULL,
  "benefitValidityDays" INTEGER NOT NULL DEFAULT 90,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT "WholesaleTier_discount_check" CHECK ("discountPercent" > 0 AND "discountPercent" <= 80)
);

-- Beneficios mayoristas habilitados para la siguiente compra
CREATE TABLE IF NOT EXISTS "WholesaleBenefit" (
  "id" TEXT PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT,
  "tierId" TEXT NOT NULL REFERENCES "WholesaleTier"("id") ON DELETE RESTRICT,
  "discountPercent" NUMERIC(5,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'AVAILABLE', -- AVAILABLE | USED | EXPIRED | REVOKED
  "unlockedBySaleId" TEXT REFERENCES "Sale"("id") ON DELETE RESTRICT,
  "usedInSaleId" TEXT REFERENCES "Sale"("id") ON DELETE RESTRICT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "usedAt" TIMESTAMP(3),
  CONSTRAINT "WholesaleBenefit_status_check" CHECK ("status" IN ('AVAILABLE','USED','EXPIRED','REVOKED'))
);

CREATE INDEX IF NOT EXISTS "WholesaleBenefit_cust_status_idx" ON "WholesaleBenefit" ("customerId", "status");

-- Sembrar niveles mayoristas iniciales solo si la tabla está vacía
INSERT INTO "WholesaleTier" ("id", "name", "minLifetimeSpendCents", "discountPercent", "benefitValidityDays", "sortOrder", "active")
SELECT * FROM (VALUES
  ('tier-bronce',  'Bronce',  200000::BIGINT,  10.00, 90, 1, TRUE),
  ('tier-plata',   'Plata',   500000::BIGINT,  20.00, 90, 2, TRUE),
  ('tier-oro',     'Oro',     1000000::BIGINT, 30.00, 90, 3, TRUE),
  ('tier-platino', 'Platino', 2000000::BIGINT, 35.00, 90, 4, TRUE)
) AS defaults(id, name, min_spend, pct, days, ord, act)
WHERE NOT EXISTS (SELECT 1 FROM "WholesaleTier");

-- 8. Ampliar Sale y SaleLine para soportar rellenado, clientes, descuentos y puntos
ALTER TABLE IF EXISTS "Sale"
  ADD COLUMN IF NOT EXISTS "customerId" TEXT REFERENCES "Customer"("id") ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS "discountCents" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pointsEarned" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pointsRedeemed" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "wholesaleBenefitId" TEXT REFERENCES "WholesaleBenefit"("id") ON DELETE RESTRICT;

ALTER TABLE IF EXISTS "SaleLine"
  ADD COLUMN IF NOT EXISTS "serviceMode" TEXT NOT NULL DEFAULT 'WITH_CONTAINER', -- WITH_CONTAINER | REFILL
  ADD COLUMN IF NOT EXISTS "volumeMl" INTEGER,
  ADD COLUMN IF NOT EXISTS "essenceGramsUsed" NUMERIC(10,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "perfumolGramsUsed" NUMERIC(10,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "productionCostCents" INTEGER NOT NULL DEFAULT 0;

-- 9. Seguridad: Sesiones revocables, eventos de seguridad y protección contra fuerza bruta
CREATE TABLE IF NOT EXISTS "UserSession" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "UserSession_user_idx" ON "UserSession" ("userId", "revokedAt");

CREATE TABLE IF NOT EXISTS "SecurityEvent" (
  "id" TEXT PRIMARY KEY,
  "eventType" TEXT NOT NULL, -- LOGIN_SUCCESS | LOGIN_FAILED | LOGIN_LOCKED | SESSION_REVOKED | UNAUTHORIZED_ACCESS | BARCODE_TAMPER_ATTEMPT
  "email" TEXT,
  "actorId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT,
  "ipAddress" TEXT,
  "details" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "SecurityEvent_type_date_idx" ON "SecurityEvent" ("eventType", "createdAt" DESC);

-- 10. Auditoría inalterable: bloquear UPDATE y DELETE en bitácoras y movimientos históricos
CREATE OR REPLACE FUNCTION "forbid_audit_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Historical audit and inventory movement records are immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS "AuditEvent_immutable" ON "AuditEvent";
CREATE TRIGGER "AuditEvent_immutable"
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW
  EXECUTE FUNCTION "forbid_audit_mutation"();

DROP TRIGGER IF EXISTS "StockMovement_immutable" ON "StockMovement";
CREATE TRIGGER "StockMovement_immutable"
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW
  EXECUTE FUNCTION "forbid_audit_mutation"();

DROP TRIGGER IF EXISTS "RawMaterialMovement_immutable" ON "RawMaterialMovement";
CREATE TRIGGER "RawMaterialMovement_immutable"
  BEFORE UPDATE OR DELETE ON "RawMaterialMovement"
  FOR EACH ROW
  EXECUTE FUNCTION "forbid_audit_mutation"();

DROP TRIGGER IF EXISTS "LoyaltyPointMovement_immutable" ON "LoyaltyPointMovement";
CREATE TRIGGER "LoyaltyPointMovement_immutable"
  BEFORE UPDATE OR DELETE ON "LoyaltyPointMovement"
  FOR EACH ROW
  EXECUTE FUNCTION "forbid_audit_mutation"();

COMMIT;
