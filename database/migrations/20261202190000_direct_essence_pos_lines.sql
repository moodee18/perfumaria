-- Migración aditiva: permite vender esencia directa (con o sin envase) en SaleLine
BEGIN;

ALTER TABLE IF EXISTS "SaleLine"
  ALTER COLUMN "productId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "itemLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "essenceMaterialId" TEXT REFERENCES "RawMaterial"("id") ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS "containerMaterialId" TEXT REFERENCES "RawMaterial"("id") ON DELETE RESTRICT;

COMMIT;
