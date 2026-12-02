using System.Data;
using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Domain;
using Perfumaria.Api.Security;

namespace Perfumaria.Api.Endpoints;

public record AssignBarcodesRequest(List<string> Ids);
public record CreateRawMaterialRequest(
    string Name,
    string MaterialType,
    string UnitOfMeasure,
    decimal DensityGPerMl,
    int CostPerUnitCents,
    decimal MinStock,
    decimal? MaxStock,
    string SupplierName,
    string? Description
);
public record ReceiveLotRequest(
    string LotCode,
    string SupplierName,
    int UnitCostCents,
    decimal Quantity,
    DateTime? ExpiresAt,
    string? Notes
);
public record AdjustRawMaterialRequest(decimal QuantityDelta, string MovementType, string Note);
public record SetRawMaterialStockRequest(decimal NewStock, string Note);
public record UpdateRawMaterialRequest(string Name, int CostPerUnitCents, decimal MinStock, string SupplierName, bool Active);

public static class BarcodeAndMaterialsEndpoints
{
    public static void MapBarcodeAndMaterialsEndpoints(this WebApplication app)
    {
        // ====================================================================
        // 1. Códigos de barras EAN-13 internos (prefijo 2) para Productos
        // ====================================================================
        app.MapGet("/api/admin/barcodes", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para consultar códigos de barras." }, statusCode: 403);

            var pending = await db.Products
                .Where(p => p.Barcode == null)
                .OrderBy(p => p.Name)
                .Select(p => new { p.Id, p.Sku, p.Name, p.Brand, p.Fragrance, p.Presentation })
                .ToListAsync();

            var assigned = await db.Products
                .Where(p => p.Barcode != null)
                .OrderBy(p => p.Name)
                .Select(p => new { p.Id, p.Sku, p.Name, p.Brand, p.Fragrance, p.Presentation, p.Barcode })
                .ToListAsync();

            return Results.Ok(new { products = pending, assigned });
        });

        app.MapPost("/api/admin/barcodes", async (
            AssignBarcodesRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para asignar códigos." }, statusCode: 403);

            var ids = req.Ids?.Distinct().ToList() ?? [];
            if (ids.Count == 0 || ids.Count > 500)
                return Results.BadRequest(new { error = "Selecciona entre 1 y 500 productos." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var assignedList = new List<object>();

            foreach (var productId in ids)
            {
                var product = await db.Products.FirstOrDefaultAsync(p => p.Id == productId && p.Barcode == null);
                if (product is null)
                    return Results.Conflict(new { error = "Uno o más productos ya tienen código asignado o no existen." });

                string barcode;
                do
                {
                    var seq = await db.Database
                        .SqlQueryRaw<long>("SELECT nextval('product_barcode_seq') AS \"Value\"")
                        .SingleAsync();
                    barcode = BarcodeUtility.CreateInternalEan13(seq);
                }
                while (await db.Products.AnyAsync(p => p.Barcode == barcode) ||
                       await db.ProductBarcodeRegistries.AnyAsync(r => r.Barcode == barcode));

                product.Barcode = barcode;
                product.UpdatedAt = DateTime.UtcNow;
                security.AddAudit(actor.Id, "product.barcode.assigned", "Product", product.Id, new { product.Sku, barcode });
                await db.SaveChangesAsync();

                assignedList.Add(new
                {
                    product.Id, product.Sku, product.Name, product.Brand, product.Fragrance, product.Presentation, product.Barcode
                });
            }

            await tx.CommitAsync();
            return Results.Created("/api/admin/barcodes", new { products = assignedList });
        });

        // ====================================================================
        // 2. Materias Primas (Esencias, Perfumol, Envases) + Lotes + Códigos
        // ====================================================================
        app.MapGet("/api/raw-materials", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var materials = await db.RawMaterials
                .Where(m => m.Active)
                .Include(m => m.Lots.Where(l => l.RemainingQty > 0))
                .OrderBy(m => m.MaterialType)
                .ThenBy(m => m.Name)
                .ToListAsync();

            var movements = await db.RawMaterialMovements
                .Include(m => m.RawMaterial)
                .Include(m => m.Actor)
                .OrderByDescending(m => m.CreatedAt)
                .Take(60)
                .Select(m => new
                {
                    m.Id,
                    m.MovementType,
                    m.PreviousStock,
                    m.QuantityDelta,
                    m.ResultingStock,
                    m.Note,
                    m.CreatedAt,
                    RawMaterial = m.RawMaterial == null ? null : new { m.RawMaterial.Name, m.RawMaterial.InternalCode, m.RawMaterial.UnitOfMeasure },
                    ActorName = m.Actor != null ? m.Actor.Name : "Sistema"
                })
                .ToListAsync();

            return Results.Ok(new { materials, movements });
        });

        app.MapPost("/api/raw-materials", async (
            CreateRawMaterialRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse or Roles.Formulator))
                return Results.Json(new { error = "Sin permiso para registrar materias primas." }, statusCode: 403);

            var seq = await db.Database
                .SqlQueryRaw<long>("SELECT nextval('raw_material_code_seq') AS \"Value\"")
                .SingleAsync();
            var internalCode = BarcodeUtility.CreateRawMaterialBarcode(req.MaterialType, seq);

            var material = new RawMaterial
            {
                InternalCode = internalCode,
                Name = req.Name.Trim(),
                Description = req.Description?.Trim() ?? "",
                MaterialType = req.MaterialType,
                UnitOfMeasure = req.UnitOfMeasure,
                DensityGPerMl = req.DensityGPerMl > 0 ? req.DensityGPerMl : 0.9000m,
                CostPerUnitCents = Math.Max(0, req.CostPerUnitCents),
                MinStock = Math.Max(0, req.MinStock),
                MaxStock = req.MaxStock,
                SupplierName = req.SupplierName?.Trim() ?? ""
            };

            db.RawMaterials.Add(material);
            security.AddAudit(actor.Id, "raw_material.created", "RawMaterial", material.Id, new { material.InternalCode, material.Name, material.MaterialType });
            await db.SaveChangesAsync();

            return Results.Created($"/api/raw-materials/{material.Id}", new { material });
        });

        app.MapPut("/api/raw-materials/{id}", async (
            string id,
            UpdateRawMaterialRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para modificar esencias o insumos." }, statusCode: 403);

            var mat = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == id);
            if (mat is null) return Results.NotFound(new { error = "Insumo no encontrado." });

            mat.Name = req.Name.Trim();
            mat.CostPerUnitCents = Math.Max(0, req.CostPerUnitCents);
            mat.MinStock = Math.Max(0, req.MinStock);
            mat.SupplierName = req.SupplierName?.Trim() ?? "";
            mat.Active = req.Active;
            mat.UpdatedAt = DateTime.UtcNow;

            security.AddAudit(actor.Id, "raw_material.updated", "RawMaterial", mat.Id, new
            {
                actorName = actor.Name,
                mat.Name,
                mat.CostPerUnitCents,
                mat.MinStock,
                mat.Active
            });

            await db.SaveChangesAsync();
            return Results.Ok(new { material = mat, updatedBy = actor.Name });
        });

        app.MapPost("/api/raw-materials/barcodes", async (
            AssignBarcodesRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para asignar códigos a esencias/materias primas." }, statusCode: 403);

            var ids = req.Ids?.Distinct().ToList() ?? [];
            if (ids.Count == 0 || ids.Count > 500)
                return Results.BadRequest(new { error = "Selecciona entre 1 y 500 materias primas." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var assigned = new List<object>();

            foreach (var matId in ids)
            {
                var mat = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == matId && m.Barcode == null);
                if (mat is null)
                    return Results.Conflict(new { error = "Una o más materias primas ya tienen código asignado o no existen." });

                var candidate = mat.InternalCode;
                if (await db.RawMaterials.AnyAsync(m => m.Barcode == candidate) ||
                    await db.RawMaterialBarcodeRegistries.AnyAsync(r => r.Barcode == candidate))
                {
                    var seq = await db.Database
                        .SqlQueryRaw<long>("SELECT nextval('raw_material_code_seq') AS \"Value\"")
                        .SingleAsync();
                    candidate = BarcodeUtility.CreateRawMaterialBarcode(mat.MaterialType, seq);
                }

                mat.Barcode = candidate;
                mat.UpdatedAt = DateTime.UtcNow;
                security.AddAudit(actor.Id, "raw_material.barcode.assigned", "RawMaterial", mat.Id, new { mat.Name, barcode = candidate });
                await db.SaveChangesAsync();

                assigned.Add(new { mat.Id, mat.InternalCode, mat.Name, mat.MaterialType, mat.UnitOfMeasure, mat.Barcode });
            }

            await tx.CommitAsync();
            return Results.Created("/api/raw-materials/barcodes", new { materials = assigned });
        });

        app.MapPost("/api/raw-materials/{id}/lots", async (
            string id,
            ReceiveLotRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para registrar lotes." }, statusCode: 403);

            if (req.Quantity <= 0) return Results.BadRequest(new { error = "La cantidad debe ser mayor a cero." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var mat = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == id);
            if (mat is null) return Results.NotFound(new { error = "Materia prima no encontrada." });

            var lot = new RawMaterialLot
            {
                RawMaterialId = mat.Id,
                LotCode = req.LotCode.Trim().ToUpperInvariant(),
                SupplierName = req.SupplierName?.Trim() ?? mat.SupplierName,
                UnitCostCents = Math.Max(0, req.UnitCostCents),
                InitialQty = req.Quantity,
                RemainingQty = req.Quantity,
                ExpiresAt = req.ExpiresAt,
                Notes = req.Notes?.Trim() ?? ""
            };
            db.RawMaterialLots.Add(lot);

            var prev = mat.StockOnHand;
            mat.StockOnHand += req.Quantity;
            mat.CostPerUnitCents = lot.UnitCostCents;
            mat.UpdatedAt = DateTime.UtcNow;

            db.RawMaterialMovements.Add(new RawMaterialMovement
            {
                RawMaterialId = mat.Id,
                LotId = lot.Id,
                ActorId = actor.Id,
                MovementType = "PURCHASE_IN",
                PreviousStock = prev,
                QuantityDelta = req.Quantity,
                ResultingStock = mat.StockOnHand,
                ReferenceType = "RawMaterialLot",
                ReferenceId = lot.Id,
                Note = $"Entrada de lote {lot.LotCode} ({lot.SupplierName})"
            });

            security.AddAudit(actor.Id, "raw_material.lot.received", "RawMaterialLot", lot.Id, new { mat.Name, lot.LotCode, req.Quantity });
            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Created($"/api/raw-materials/{id}/lots/{lot.Id}", new { lot, stockOnHand = mat.StockOnHand });
        });

        app.MapPost("/api/raw-materials/{id}/adjust", async (
            string id,
            AdjustRawMaterialRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse or Roles.Formulator))
                return Results.Json(new { error = "Sin permiso para ajustar materias primas." }, statusCode: 403);

            if (req.QuantityDelta == 0 || string.IsNullOrWhiteSpace(req.Note))
                return Results.BadRequest(new { error = "Indica una cantidad distinta de cero y un motivo de auditoría." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var mat = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == id);
            if (mat is null) return Results.NotFound(new { error = "Materia prima no encontrada." });

            var nextStock = mat.StockOnHand + req.QuantityDelta;
            if (nextStock < 0)
                return Results.Conflict(new { error = "El ajuste dejaría existencias negativas." });

            var prev = mat.StockOnHand;
            mat.StockOnHand = nextStock;
            mat.UpdatedAt = DateTime.UtcNow;

            db.RawMaterialMovements.Add(new RawMaterialMovement
            {
                RawMaterialId = mat.Id,
                ActorId = actor.Id,
                MovementType = req.MovementType is "WASTE" or "ADJUSTMENT" ? req.MovementType : "ADJUSTMENT",
                PreviousStock = prev,
                QuantityDelta = req.QuantityDelta,
                ResultingStock = nextStock,
                Note = req.Note.Trim()
            });

            security.AddAudit(actor.Id, "raw_material.adjusted", "RawMaterial", mat.Id, new { prev, delta = req.QuantityDelta, nextStock, req.Note });
            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Ok(new { stockOnHand = nextStock });
        });

        app.MapPost("/api/raw-materials/{id}/set-stock", async (
            string id,
            SetRawMaterialStockRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse or Roles.Formulator))
                return Results.Json(new { error = "No tienes permiso para editar cantidades de inventario." }, statusCode: 403);

            if (req.NewStock < 0)
                return Results.BadRequest(new { error = "La cantidad no puede ser negativa." });

            if (string.IsNullOrWhiteSpace(req.Note) || req.Note.Trim().Length < 3)
                return Results.BadRequest(new { error = "Escribe el motivo del cambio para dejar registro." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var mat = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == id);
            if (mat is null) return Results.NotFound(new { error = "Insumo no encontrado." });

            var prev = mat.StockOnHand;
            var delta = req.NewStock - prev;
            if (delta == 0) return Results.Ok(new { stockOnHand = prev, changedBy = actor.Name });

            mat.StockOnHand = req.NewStock;
            mat.UpdatedAt = DateTime.UtcNow;

            db.RawMaterialMovements.Add(new RawMaterialMovement
            {
                RawMaterialId = mat.Id,
                ActorId = actor.Id,
                MovementType = "ADJUSTMENT",
                PreviousStock = prev,
                QuantityDelta = delta,
                ResultingStock = req.NewStock,
                Note = $"Edición directa por {actor.Name}: {req.Note.Trim()}"
            });

            security.AddAudit(actor.Id, "raw_material.stock.edited", "RawMaterial", mat.Id, new
            {
                mat.Name,
                actorName = actor.Name,
                previousStock = prev,
                newStock = req.NewStock,
                delta,
                reason = req.Note.Trim()
            });

            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Ok(new { stockOnHand = req.NewStock, changedBy = actor.Name });
        });
    }
}
