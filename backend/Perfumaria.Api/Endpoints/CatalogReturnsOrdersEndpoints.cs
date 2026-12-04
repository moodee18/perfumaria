using System.Data;
using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Domain;
using Perfumaria.Api.Security;

namespace Perfumaria.Api.Endpoints;

public record CreateProductRequest(
    string Sku,
    string Name,
    string Brand,
    string Fragrance,
    string Presentation,
    int? VolumeMl,
    int PriceCents,
    int CostCents,
    int StockOnHand,
    int LowStockAt,
    bool ContainsAlcohol,
    bool AllowsRefill,
    int? RefillPriceCents,
    string? Description,
    string? ImageUrl
);

public record UpdateProductRequest(
    string Name,
    string Brand,
    string Fragrance,
    string Presentation,
    int? VolumeMl,
    int PriceCents,
    int? RefillPriceCents,
    int CostCents,
    int LowStockAt,
    bool ContainsAlcohol,
    bool AllowsRefill,
    bool Active,
    string? ImageUrl
);

public record SetProductStockRequest(int NewStock, string Note);

public record CreateReturnRequest(
    string IdempotencyKey,
    string SaleLineId,
    int Quantity,
    string Reason
);

public record StoreCheckoutLineRequest(string ProductId, int Quantity);

public record StoreCheckoutRequest(
    string IdempotencyKey,
    string CustomerName,
    string CustomerEmail,
    string CustomerPhone,
    string ShippingAddress,
    string ShippingPostalCode,
    bool PrivacyConsent,
    List<StoreCheckoutLineRequest> Lines
);

public static class CatalogReturnsOrdersEndpoints
{
    public static void MapCatalogReturnsOrdersEndpoints(this WebApplication app)
    {
        // ====================================================================
        // 1. Alta de productos (Perfumes)
        // ====================================================================
        app.MapPost("/api/products", async (
            CreateProductRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para registrar productos." }, statusCode: 403);

            var sku = req.Sku.Trim().ToUpperInvariant();
            if (string.IsNullOrWhiteSpace(sku) || string.IsNullOrWhiteSpace(req.Name))
                return Results.BadRequest(new { error = "SKU y nombre son obligatorios." });

            if (await db.Products.AnyAsync(p => p.Sku == sku))
                return Results.Conflict(new { error = $"Ya existe un producto con el SKU {sku}." });

            var product = new Product
            {
                Sku = sku,
                Name = req.Name.Trim(),
                Brand = req.Brand.Trim(),
                Fragrance = req.Fragrance.Trim(),
                Presentation = req.Presentation.Trim(),
                VolumeMl = req.VolumeMl,
                PriceCents = Math.Max(0, req.PriceCents),
                CostCents = Math.Max(0, req.CostCents),
                StockOnHand = Math.Max(0, req.StockOnHand),
                LowStockAt = Math.Max(0, req.LowStockAt),
                ContainsAlcohol = req.ContainsAlcohol,
                AllowsRefill = req.AllowsRefill,
                RefillPriceCents = req.RefillPriceCents,
                Description = req.Description?.Trim() ?? "",
                ImageUrl = string.IsNullOrWhiteSpace(req.ImageUrl) ? null : req.ImageUrl.Trim()
            };

            db.Products.Add(product);
            security.AddAudit(actor.Id, "product.created", "Product", product.Id, new { product.Sku, product.Name, product.PriceCents });
            await db.SaveChangesAsync();

            return Results.Created($"/api/products/{product.Id}", new { product });
        });

        app.MapPut("/api/products/{id}", async (
            string id,
            UpdateProductRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager))
                return Results.Json(new { error = "Solo Administración o Gerencia puede modificar productos y precios." }, statusCode: 403);

            var product = await db.Products.FirstOrDefaultAsync(p => p.Id == id);
            if (product is null) return Results.NotFound(new { error = "Producto no encontrado." });

            var oldPrice = product.PriceCents;
            var oldRefill = product.RefillPriceCents;

            product.Name = req.Name.Trim();
            product.Brand = req.Brand.Trim();
            product.Fragrance = req.Fragrance.Trim();
            product.Presentation = req.Presentation.Trim();
            product.VolumeMl = req.VolumeMl;
            product.PriceCents = Math.Max(0, req.PriceCents);
            product.RefillPriceCents = req.RefillPriceCents.HasValue ? Math.Max(0, req.RefillPriceCents.Value) : null;
            product.CostCents = Math.Max(0, req.CostCents);
            product.LowStockAt = Math.Max(0, req.LowStockAt);
            product.ContainsAlcohol = req.ContainsAlcohol;
            product.AllowsRefill = req.AllowsRefill;
            product.Active = req.Active;
            if (req.ImageUrl is not null)
                product.ImageUrl = string.IsNullOrWhiteSpace(req.ImageUrl) ? null : req.ImageUrl.Trim();
            product.UpdatedAt = DateTime.UtcNow;

            security.AddAudit(actor.Id, "product.updated", "Product", product.Id, new
            {
                actorName = actor.Name,
                product.Name,
                oldPriceCents = oldPrice,
                newPriceCents = product.PriceCents,
                oldRefillPriceCents = oldRefill,
                newRefillPriceCents = product.RefillPriceCents,
                product.Active
            });

            await db.SaveChangesAsync();
            return Results.Ok(new { product, updatedBy = actor.Name });
        });

        app.MapPost("/api/products/{id}/set-stock", async (
            string id,
            SetProductStockRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Warehouse))
                return Results.Json(new { error = "No tienes permiso para editar cantidades de productos." }, statusCode: 403);

            if (req.NewStock < 0)
                return Results.BadRequest(new { error = "La cantidad no puede ser negativa." });

            if (string.IsNullOrWhiteSpace(req.Note) || req.Note.Trim().Length < 3)
                return Results.BadRequest(new { error = "Escribe el motivo del cambio para dejar registro." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
            var product = await db.Products.FirstOrDefaultAsync(p => p.Id == id);
            if (product is null) return Results.NotFound(new { error = "Producto no encontrado." });

            var prev = product.StockOnHand;
            var delta = req.NewStock - prev;
            if (delta == 0) return Results.Ok(new { stockOnHand = prev, changedBy = actor.Name });

            product.StockOnHand = req.NewStock;
            product.UpdatedAt = DateTime.UtcNow;

            db.StockMovements.Add(new StockMovement
            {
                ProductId = product.Id,
                ActorId = actor.Id,
                Type = "ADJUSTMENT",
                Quantity = delta,
                Note = $"Cantidad cambiada de {prev} a {req.NewStock} por {actor.Name}: {req.Note.Trim()}"
            });

            security.AddAudit(actor.Id, "product.stock.edited", "Product", product.Id, new
            {
                product.Name,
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

        app.MapGet("/api/products/movements", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var movements = await db.StockMovements
                .Include(m => m.Product)
                .Include(m => m.Actor)
                .OrderByDescending(m => m.CreatedAt)
                .Take(60)
                .Select(m => new
                {
                    m.Id,
                    m.Type,
                    m.Quantity,
                    m.Note,
                    m.CreatedAt,
                    ProductName = m.Product != null ? m.Product.Name : "Producto",
                    ActorName = m.Actor != null ? m.Actor.Name : "Sistema"
                })
                .ToListAsync();

            return Results.Ok(new { movements });
        });

        // ====================================================================
        // 2. Historial de ventas POS y Devoluciones con reversión de puntos
        // ====================================================================
        app.MapGet("/api/pos/sales", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var sales = await db.Sales
                .Include(s => s.Lines)
                    .ThenInclude(l => l.Product)
                .OrderByDescending(s => s.CreatedAt)
                .Take(50)
                .ToListAsync();

            return Results.Ok(new { sales });
        });

        app.MapPost("/api/pos/returns", async (
            CreateReturnRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Cashier))
                return Results.Json(new { error = "Sin permiso para registrar devoluciones." }, statusCode: 403);

            if (req.Quantity <= 0 || string.IsNullOrWhiteSpace(req.Reason) || req.Reason.Trim().Length < 3)
                return Results.BadRequest(new { error = "Indica cantidad válida y un motivo de devolución." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

            var register = await db.CashRegisters.FirstOrDefaultAsync(r => r.ClosedAt == null);
            if (register is null) return Results.Conflict(new { error = "Abre la caja antes de procesar una devolución." });

            var line = await db.SaleLines
                .Include(l => l.Product)
                .FirstOrDefaultAsync(l => l.Id == req.SaleLineId);
            if (line is null) return Results.NotFound(new { error = "Línea de venta no encontrada." });

            var availableToReturn = line.Quantity - line.ReturnedQuantity;
            if (req.Quantity > availableToReturn)
                return Results.Conflict(new { error = $"Solo quedan {availableToReturn} unidad(es) disponibles para devolución." });

            var sale = await db.Sales.FirstAsync(s => s.Id == line.SaleId);
            var refundCents = line.UnitPriceCents * req.Quantity;

            line.ReturnedQuantity += req.Quantity;
            register.RefundCents += refundCents;

            // Reingresa stock solo si el producto no se preparó con fórmula de materias primas
            if (line.EssenceGramsUsed == 0 && line.ProductId is not null && line.Product is not null)
            {
                line.Product.StockOnHand += req.Quantity;
                db.StockMovements.Add(new StockMovement
                {
                    ProductId = line.ProductId,
                    ActorId = actor.Id,
                    Type = "CUSTOMER_RETURN",
                    Quantity = req.Quantity,
                    ReferenceId = sale.Id,
                    Note = $"Devolución recibo #{sale.ReceiptNumber}: {req.Reason.Trim()}"
                });
            }

            // Reversión proporcional de puntos si el cliente minorista acumuló puntos en esta venta
            var pointsReversed = 0;
            if (sale.CustomerId is not null && sale.PointsEarned > 0 && sale.TotalCents > 0)
            {
                var customer = await db.Customers.FirstOrDefaultAsync(c => c.Id == sale.CustomerId);
                if (customer is not null && customer.CustomerType == "RETAIL")
                {
                    var proportion = (decimal)refundCents / sale.TotalCents;
                    pointsReversed = Math.Min(customer.PointsBalance, (int)Math.Round(sale.PointsEarned * proportion, MidpointRounding.AwayFromZero));
                    if (pointsReversed > 0)
                    {
                        customer.PointsBalance -= pointsReversed;
                        db.LoyaltyPointMovements.Add(new LoyaltyPointMovement
                        {
                            CustomerId = customer.Id,
                            SaleId = sale.Id,
                            ActorId = actor.Id,
                            MovementType = "RETURN_REVERSAL",
                            PointsDelta = -pointsReversed,
                            BalanceAfter = customer.PointsBalance,
                            Note = $"Cancelación de puntos por devolución recibo #{sale.ReceiptNumber}",
                            IdempotencyKey = $"ret-{req.IdempotencyKey}"
                        });
                    }
                }
            }

            security.AddAudit(actor.Id, "pos.sale.returned", "SaleLine", line.Id, new
            {
                sale.ReceiptNumber,
                req.Quantity,
                refundCents,
                pointsReversed,
                reason = req.Reason.Trim()
            });

            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Ok(new { refundCents, pointsReversed });
        });

        // ====================================================================
        // 3. Checkout de Tienda en Línea y Gestión de Pedidos Web
        // ====================================================================
        app.MapPost("/api/store/checkout", async (
            StoreCheckoutRequest req,
            PerfumariaDbContext db,
            SecurityService security) =>
        {
            if (!req.PrivacyConsent)
                return Results.BadRequest(new { error = "Debes aceptar el aviso de privacidad para continuar." });

            if (string.IsNullOrWhiteSpace(req.ShippingPostalCode) || req.ShippingPostalCode.Trim().Length != 5)
                return Results.BadRequest(new { error = "Ingresa un código postal mexicano válido de 5 dígitos." });

            if (req.Lines is null || req.Lines.Count == 0)
                return Results.BadRequest(new { error = "Tu carrito está vacío." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

            var existing = await db.WebOrders.FirstOrDefaultAsync(o => o.IdempotencyKey == req.IdempotencyKey);
            if (existing is not null) return Results.Ok(new { order = existing });

            var subtotal = 0;
            foreach (var l in req.Lines)
            {
                if (l.Quantity <= 0) return Results.BadRequest(new { error = "Cantidad inválida." });
                var product = await db.Products.FirstOrDefaultAsync(p => p.Id == l.ProductId && p.Active);
                if (product is null) return Results.BadRequest(new { error = "Uno o más productos no están disponibles." });
                subtotal += product.PriceCents * l.Quantity;
            }

            var order = new WebOrder
            {
                IdempotencyKey = req.IdempotencyKey,
                CustomerName = req.CustomerName.Trim(),
                CustomerEmail = req.CustomerEmail.Trim().ToLowerInvariant(),
                CustomerPhone = req.CustomerPhone.Trim(),
                ShippingAddress = req.ShippingAddress.Trim(),
                ShippingPostalCode = req.ShippingPostalCode.Trim(),
                PrivacyNoticeVersion = "v1.0-mx",
                SubtotalCents = subtotal,
                TotalCents = subtotal,
                Status = "PENDING_PAYMENT",
                PaymentStatus = "UNPAID",
                ExpiresAt = DateTime.UtcNow.AddHours(24)
            };

            db.WebOrders.Add(order);
            security.AddAudit(null, "store.order.created", "Order", order.Id, new { order.CustomerEmail, order.ShippingPostalCode, order.TotalCents });
            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Created($"/api/store/orders/{order.Id}", new { order });
        });

        app.MapGet("/api/admin/orders", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Auditor))
                return Results.Json(new { error = "Acceso restringido." }, statusCode: 403);

            var orders = await db.WebOrders.OrderByDescending(o => o.CreatedAt).Take(100).ToListAsync();
            return Results.Ok(new { orders });
        });

        app.MapPost("/api/admin/orders/{id}/cancel", async (
            string id,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager))
                return Results.Json(new { error = "Solo Administración o Gerencia puede cancelar pedidos." }, statusCode: 403);

            var order = await db.WebOrders.FirstOrDefaultAsync(o => o.Id == id);
            if (order is null) return Results.NotFound(new { error = "Pedido no encontrado." });
            if (order.Status != "PENDING_PAYMENT")
                return Results.Conflict(new { error = "Solo se pueden cancelar pedidos pendientes de pago." });

            order.Status = "CANCELLED";
            order.UpdatedAt = DateTime.UtcNow;
            security.AddAudit(actor.Id, "store.order.cancelled", "Order", order.Id, new { order.CustomerEmail });
            await db.SaveChangesAsync();

            return Results.Ok(new { order });
        });
    }
}
