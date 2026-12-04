CREATE SEQUENCE IF NOT EXISTS "product_barcode_seq"
  AS BIGINT
  START WITH 1
  INCREMENT BY 1
  MINVALUE 1
  MAXVALUE 99999999999
  NO CYCLE;

CREATE UNIQUE INDEX IF NOT EXISTS "Product_barcode_key"
  ON "Product" ("barcode");

CREATE TABLE IF NOT EXISTS "ProductBarcodeRegistry" (
  "barcode" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductBarcodeRegistry_pkey" PRIMARY KEY ("barcode")
);

CREATE INDEX IF NOT EXISTS "ProductBarcodeRegistry_productId_idx"
  ON "ProductBarcodeRegistry" ("productId");

INSERT INTO "ProductBarcodeRegistry" ("barcode", "productId", "createdAt")
SELECT "barcode", "id", "createdAt"
FROM "Product"
WHERE "barcode" IS NOT NULL
ON CONFLICT ("barcode") DO NOTHING;

CREATE OR REPLACE FUNCTION "is_internal_ean13"(code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
STRICT
AS $$
DECLARE
  weighted_sum INTEGER := 0;
  digit_index INTEGER;
BEGIN
  IF code !~ '^2[0-9]{12}$' THEN
    RETURN FALSE;
  END IF;

  FOR digit_index IN 1..12 LOOP
    weighted_sum := weighted_sum
      + substring(code, digit_index, 1)::INTEGER
      * CASE WHEN digit_index % 2 = 1 THEN 1 ELSE 3 END;
  END LOOP;

  RETURN substring(code, 13, 1)::INTEGER = (10 - (weighted_sum % 10)) % 10;
END;
$$;

CREATE OR REPLACE FUNCTION "protect_product_barcode"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  registry_rows INTEGER;
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD."barcode" IS NOT NULL
    AND NEW."barcode" IS DISTINCT FROM OLD."barcode" THEN
    RAISE EXCEPTION 'An assigned product barcode cannot be changed or removed.';
  END IF;

  IF NEW."barcode" IS NOT NULL AND NOT "is_internal_ean13"(NEW."barcode") THEN
    RAISE EXCEPTION 'Product barcode must be a valid internal EAN-13 code.';
  END IF;

  IF NEW."barcode" IS NOT NULL THEN
    INSERT INTO "ProductBarcodeRegistry" ("barcode", "productId")
    VALUES (NEW."barcode", NEW."id")
    ON CONFLICT ("barcode") DO UPDATE
      SET "productId" = EXCLUDED."productId"
      WHERE "ProductBarcodeRegistry"."productId" = EXCLUDED."productId";
    GET DIAGNOSTICS registry_rows = ROW_COUNT;
    IF registry_rows = 0 THEN
      RAISE EXCEPTION 'Product barcode has already been assigned.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS "Product_barcode_protection" ON "Product";
CREATE TRIGGER "Product_barcode_protection"
  BEFORE INSERT OR UPDATE OF "barcode" ON "Product"
  FOR EACH ROW
  EXECUTE FUNCTION "protect_product_barcode"();
