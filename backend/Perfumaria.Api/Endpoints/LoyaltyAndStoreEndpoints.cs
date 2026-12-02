using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Domain;
using Perfumaria.Api.Security;

namespace Perfumaria.Api.Endpoints;

public record CreateCustomerRequest(
    string CustomerType, // RETAIL | WHOLESALE
    string FullName,
    string Phone,
    string? Email,
    string? Rfc,
    string? BusinessName
);

public record BlockCardRequest(bool Blocked, string? Reason);

public record UpdateTierRequest(
    string Name,
    long MinLifetimeSpendCents,
    decimal DiscountPercent,
    int BenefitValidityDays
);

public static class LoyaltyAndStoreEndpoints
{
    public static void MapLoyaltyAndStoreEndpoints(this WebApplication app)
    {
        // ====================================================================
        // Clientes y Tarjetas QR (Minoristas + Mayoristas) con envío WhatsApp
        // ====================================================================
        app.MapGet("/api/loyalty/customers", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var customers = await db.Customers
                .Include(c => c.LoyaltyCard)
                .Include(c => c.WholesaleBenefits.Where(b => b.Status == "AVAILABLE" && b.ExpiresAt > DateTime.UtcNow))
                    .ThenInclude(b => b.Tier)
                .OrderByDescending(c => c.CreatedAt)
                .Take(200)
                .ToListAsync();

            var tiers = await db.WholesaleTiers.Where(t => t.Active).OrderBy(t => t.MinLifetimeSpendCents).ToListAsync();

            return Results.Ok(new { customers, tiers });
        });

        app.MapPost("/api/loyalty/customers", async (
            CreateCustomerRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            IConfiguration config,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Cashier))
                return Results.Json(new { error = "Sin permiso para registrar clientes." }, statusCode: 403);

            var type = string.Equals(req.CustomerType, "WHOLESALE", StringComparison.OrdinalIgnoreCase) ? "WHOLESALE" : "RETAIL";
            var cleanPhone = new string((req.Phone ?? "").Where(char.IsDigit).ToArray());
            if (cleanPhone.Length < 10)
                return Results.BadRequest(new { error = "Ingresa un número de WhatsApp válido (10 dígitos o más)." });

            var customer = new Customer
            {
                CustomerType = type,
                FullName = req.FullName.Trim(),
                Phone = cleanPhone,
                Email = req.Email?.Trim().ToLowerInvariant(),
                Rfc = req.Rfc?.Trim().ToUpperInvariant(),
                BusinessName = req.BusinessName?.Trim()
            };

            var qrToken = SecurityService.GenerateQrToken();
            var card = new LoyaltyCard
            {
                CustomerId = customer.Id,
                QrToken = qrToken,
                CardType = type
            };

            db.Customers.Add(customer);
            db.LoyaltyCards.Add(card);
            security.AddAudit(actor.Id, "loyalty.customer.created", "Customer", customer.Id, new { customer.CustomerType, qrToken });
            await db.SaveChangesAsync();

            var publicOrigin = (config["APP_ORIGIN"] ?? "http://localhost:5173").TrimEnd('/');
            var cardUrl = $"{publicOrigin}/?card={Uri.EscapeDataString(qrToken)}";
            var waPhone = cleanPhone.Length == 10 ? $"52{cleanPhone}" : cleanPhone;
            var programText = type == "WHOLESALE"
                ? "Tu tarjeta QR de Cliente Mayorista está lista para acumular historial y desbloquear descuentos progresivos."
                : "Tu tarjeta QR de Lealtad está lista para acumular puntos en cada compra.";
            var waMessage = Uri.EscapeDataString($"Hola {customer.FullName}, {programText}\nCódigo de tarjeta: {qrToken}\nConsulta tu tarjeta aquí: {cardUrl}");
            var whatsappUrl = $"https://wa.me/{waPhone}?text={waMessage}";

            return Results.Created($"/api/loyalty/customers/{customer.Id}", new
            {
                customer,
                card,
                whatsappUrl
            });
        });

        app.MapPost("/api/loyalty/cards/{cardId}/block", async (
            string cardId,
            BlockCardRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager))
                return Results.Json(new { error = "Solo Administración o Gerencia puede bloquear tarjetas." }, statusCode: 403);

            var card = await db.LoyaltyCards.FirstOrDefaultAsync(c => c.Id == cardId);
            if (card is null) return Results.NotFound(new { error = "Tarjeta no encontrada." });

            card.Blocked = req.Blocked;
            card.BlockedReason = req.Blocked ? req.Reason?.Trim() ?? "Bloqueo administrativo" : null;
            card.UpdatedAt = DateTime.UtcNow;

            security.AddAudit(actor.Id, req.Blocked ? "loyalty.card.blocked" : "loyalty.card.unblocked", "LoyaltyCard", card.Id, new { card.QrToken, card.BlockedReason });
            await db.SaveChangesAsync();

            return Results.Ok(new { card });
        });

        app.MapPut("/api/loyalty/tiers/{tierId}", async (
            string tierId,
            UpdateTierRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role != Roles.Admin)
                return Results.Json(new { error = "Solo Administración puede modificar niveles mayoristas." }, statusCode: 403);

            var tier = await db.WholesaleTiers.FirstOrDefaultAsync(t => t.Id == tierId);
            if (tier is null) return Results.NotFound(new { error = "Nivel no encontrado." });

            tier.Name = req.Name.Trim();
            tier.MinLifetimeSpendCents = Math.Max(100, req.MinLifetimeSpendCents);
            tier.DiscountPercent = Math.Clamp(req.DiscountPercent, 1m, 80m);
            tier.BenefitValidityDays = Math.Clamp(req.BenefitValidityDays, 7, 365);

            security.AddAudit(actor.Id, "wholesale.tier.updated", "WholesaleTier", tier.Id, new { tier.Name, tier.MinLifetimeSpendCents, tier.DiscountPercent });
            await db.SaveChangesAsync();

            return Results.Ok(new { tier });
        });

        // ====================================================================
        // Dashboard administrativo y auditoría en tiempo real
        // ====================================================================
        app.MapGet("/api/dashboard/summary", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var todayUtc = DateTime.UtcNow.Date;
            var todaySales = await db.Sales
                .Where(s => s.CreatedAt >= todayUtc)
                .Include(s => s.Lines)
                .ToListAsync();

            var salesTodayCents = todaySales.Sum(s => s.TotalCents);
            var unitsSoldToday = todaySales.Sum(s => s.Lines.Sum(l => l.Quantity));
            var essenceGramsToday = todaySales.Sum(s => s.Lines.Sum(l => l.EssenceGramsUsed));
            var perfumolGramsToday = todaySales.Sum(s => s.Lines.Sum(l => l.PerfumolGramsUsed));
            var customersCount = await db.Customers.CountAsync(c => c.Active);
            var lowRawMaterials = await db.RawMaterials
                .Where(m => m.Active && m.StockOnHand <= m.MinStock)
                .Select(m => new { m.Id, m.InternalCode, m.Name, m.MaterialType, m.StockOnHand, m.MinStock, m.UnitOfMeasure })
                .ToListAsync();
            var lowProducts = await db.Products
                .Where(p => p.Active && p.StockOnHand <= p.LowStockAt)
                .Select(p => new { p.Id, p.Sku, p.Name, p.StockOnHand, p.LowStockAt })
                .ToListAsync();

            return Results.Ok(new
            {
                salesTodayCents,
                salesCountToday = todaySales.Count,
                unitsSoldToday,
                essenceGramsToday,
                perfumolGramsToday,
                customersCount,
                alertsCount = lowRawMaterials.Count + lowProducts.Count,
                lowRawMaterials,
                lowProducts
            });
        });

        app.MapGet("/api/dashboard/executive", async (string? range, PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var nowUtc = DateTime.UtcNow;
            var todayStart = nowUtc.Date;
            DateTime? fromUtc = (range ?? "all").ToLowerInvariant() switch
            {
                "today" => todayStart,
                "7d" => todayStart.AddDays(-6),
                "30d" => todayStart.AddDays(-29),
                _ => null
            };

            var salesQuery = db.Sales.Include(s => s.Lines).AsQueryable();
            if (fromUtc.HasValue) salesQuery = salesQuery.Where(s => s.CreatedAt >= fromUtc.Value);
            var sales = await salesQuery.ToListAsync();

            var todaySalesCents = await db.Sales
                .Where(s => s.CreatedAt >= todayStart)
                .SumAsync(s => (long)s.TotalCents);

            var expensesQuery = db.CashMovements.Where(m => m.MovementType == "EXPENSE");
            if (fromUtc.HasValue) expensesQuery = expensesQuery.Where(m => m.CreatedAt >= fromUtc.Value);
            var cashExpensesCents = await expensesQuery.SumAsync(m => (long)m.AmountCents);

            var regsQuery = db.CashRegisters.AsQueryable();
            if (fromUtc.HasValue) regsQuery = regsQuery.Where(r => r.OpenedAt >= fromUtc.Value);
            var refundsCents = await regsQuery.SumAsync(r => (long)r.RefundCents);

            var netSalesCents = sales.Sum(s => (long)s.TotalCents) - refundsCents;
            var salesCount = sales.Count;
            var avgTicketCents = salesCount > 0 ? sales.Sum(s => (long)s.TotalCents) / salesCount : 0;
            var productionCostCents = sales.Sum(s => s.Lines.Sum(l => (long)l.ProductionCostCents));
            var estimatedGrossProfitCents = netSalesCents - productionCostCents - cashExpensesCents;
            var essenceGramsUsed = sales.Sum(s => s.Lines.Sum(l => l.EssenceGramsUsed));
            var perfumolGramsUsed = sales.Sum(s => s.Lines.Sum(l => l.PerfumolGramsUsed));

            var cashSalesCents = sales.Sum(s => (long)s.CashPaidCents);
            var cardSalesCents = sales.Sum(s => (long)s.CardPaidCents);
            var transferSalesCents = sales.Sum(s => (long)s.TransferPaidCents);

            // Valuación del inventario y alertas de stock
            var products = await db.Products.Where(p => p.Active).ToListAsync();
            var materials = await db.RawMaterials.Where(m => m.Active).ToListAsync();

            var productsValCents = products.Sum(p => (long)p.StockOnHand * p.CostCents);
            var materialsValCents = materials.Sum(m => (long)Math.Round(m.StockOnHand * m.CostPerUnitCents, MidpointRounding.AwayFromZero));
            var inventoryValuationCents = productsValCents + materialsValCents;

            var marginProducts = products.Where(p => p.PriceCents > 0).ToList();
            var avgMarginPercent = marginProducts.Count > 0
                ? (int)Math.Round(marginProducts.Average(p => (double)(p.PriceCents - p.CostCents) / p.PriceCents * 100.0))
                : 0;

            var urgentItems = new List<object>();
            var outOfStockCount = 0;
            var criticalCount = 0;

            foreach (var p in products.Where(p => p.StockOnHand <= p.LowStockAt))
            {
                if (p.StockOnHand <= 0) outOfStockCount++;
                else criticalCount++;
                urgentItems.Add(new { id = p.Id, name = p.Name, category = "Perfume", stock = (decimal)p.StockOnHand, minStock = (decimal)p.LowStockAt, unit = "pz", urgent = p.StockOnHand <= 0 });
            }
            foreach (var m in materials.Where(m => m.StockOnHand <= m.MinStock))
            {
                if (m.StockOnHand <= 0) outOfStockCount++;
                else criticalCount++;
                urgentItems.Add(new { id = m.Id, name = m.Name, category = m.MaterialType, stock = m.StockOnHand, minStock = m.MinStock, unit = m.UnitOfMeasure == "GRAM" ? "g" : "pz", urgent = m.StockOnHand <= 0 });
            }

            // Resumen de Lealtad
            var customers = await db.Customers.Where(c => c.Active).ToListAsync();
            var pointsCirculating = customers.Sum(c => c.PointsBalance);
            var pointsRedeemed = await db.Sales.SumAsync(s => s.PointsRedeemed);
            var recurringCustomers = await db.Sales
                .Where(s => s.CustomerId != null)
                .GroupBy(s => s.CustomerId)
                .CountAsync(g => g.Count() >= 2);

            var pendingOrdersCount = await db.WebOrders.CountAsync(o => o.Status == "PENDING_PAYMENT");

            // Tendencia de ventas por día (últimos 7 días con operación)
            var salesTrend = sales
                .GroupBy(s => s.CreatedAt.Date)
                .OrderBy(g => g.Key)
                .TakeLast(7)
                .Select(g => new
                {
                    dateLabel = g.Key.ToString("dd-MMM"),
                    totalCents = g.Sum(x => (long)x.TotalCents),
                    salesCount = g.Count()
                })
                .ToList();

            return Results.Ok(new
            {
                range = range ?? "all",
                updatedAt = nowUtc,
                netSalesCents,
                salesCount,
                avgTicketCents,
                todaySalesCents,
                refundsCents,
                productionCostCents,
                cashExpensesCents,
                estimatedGrossProfitCents,
                essenceGramsUsed,
                perfumolGramsUsed,
                inventoryValuationCents,
                inventoryPiecesCount = products.Sum(p => p.StockOnHand),
                avgMarginPercent,
                outOfStockCount,
                criticalCount,
                urgentItems = urgentItems.Take(8),
                pendingOrdersCount,
                loyalty = new
                {
                    enrolledCustomers = customers.Count,
                    pointsCirculating,
                    pointsRedeemed,
                    recurringCustomers
                },
                paymentBreakdown = new
                {
                    cashCents = cashSalesCents,
                    cardCents = cardSalesCents,
                    transferCents = transferSalesCents
                },
                salesTrend
            });
        });

        // ====================================================================
        // Reportes exportables a Excel (CSV UTF-8 con BOM) y Respaldo Admin
        // ====================================================================
        app.MapGet("/api/reports/sales.csv", async (string? range, PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Auditor))
                return Results.Json(new { error = "Solo Administración, Gerencia o Auditoría puede descargar reportes." }, statusCode: 403);

            var todayStart = DateTime.UtcNow.Date;
            DateTime? fromUtc = (range ?? "all").ToLowerInvariant() switch
            {
                "today" => todayStart,
                "7d" => todayStart.AddDays(-6),
                "30d" => todayStart.AddDays(-29),
                _ => null
            };

            var q = db.Sales.Include(s => s.Lines).ThenInclude(l => l.Product).AsQueryable();
            if (fromUtc.HasValue) q = q.Where(s => s.CreatedAt >= fromUtc.Value);
            var sales = await q.OrderByDescending(s => s.CreatedAt).ToListAsync();

            var sb = new System.Text.StringBuilder();
            sb.Append('\uFEFF'); // BOM UTF-8 para que Excel muestre acentos correctamente
            sb.AppendLine("Ticket,Fecha,MetodoPago,SubtotalMXN,DescuentoMXN,TotalMXN,CostoEstimadoMXN,UtilidadEstimadaMXN,Articulos");
            foreach (var s in sales)
            {
                var cost = s.Lines.Sum(l => l.ProductionCostCents);
                var profit = s.TotalCents - cost;
                var items = string.Join(" | ", s.Lines.Select(l => $"{l.Quantity}x {(l.ItemLabel ?? l.Product?.Name ?? "Perfume")}")).Replace("\"", "'");
                sb.AppendLine($"{s.ReceiptNumber},{s.CreatedAt:yyyy-MM-dd HH:mm},{s.PaymentMethod},{(s.SubtotalCents / 100m):F2},{(s.DiscountCents / 100m):F2},{(s.TotalCents / 100m):F2},{(cost / 100m):F2},{(profit / 100m):F2},\"{items}\"");
            }

            return Results.File(System.Text.Encoding.UTF8.GetBytes(sb.ToString()), "text/csv; charset=utf-8", $"reporte-ventas-{DateTime.UtcNow:yyyyMMdd}.csv");
        });

        app.MapGet("/api/reports/inventory.csv", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Auditor or Roles.Warehouse))
                return Results.Json(new { error = "Sin permiso para descargar el inventario." }, statusCode: 403);

            var products = await db.Products.Where(p => p.Active).OrderBy(p => p.Name).ToListAsync();
            var materials = await db.RawMaterials.Where(m => m.Active).OrderBy(m => m.MaterialType).ThenBy(m => m.Name).ToListAsync();

            var sb = new System.Text.StringBuilder();
            sb.Append('\uFEFF');
            sb.AppendLine("Categoria,Codigo,Nombre,Unidad,Existencia,Minimo,CostoUnitarioMXN,PrecioVentaMXN,ValorInventarioMXN");
            foreach (var p in products)
            {
                var val = p.StockOnHand * p.CostCents / 100m;
                sb.AppendLine($"Perfume,\"{p.Sku}\",\"{p.Name.Replace("\"", "'")}\",pz,{p.StockOnHand},{p.LowStockAt},{(p.CostCents / 100m):F2},{(p.PriceCents / 100m):F2},{val:F2}");
            }
            foreach (var m in materials)
            {
                var val = m.StockOnHand * m.CostPerUnitCents / 100m;
                sb.AppendLine($"{m.MaterialType},\"{m.Barcode ?? m.InternalCode}\",\"{m.Name.Replace("\"", "'")}\",{m.UnitOfMeasure},{m.StockOnHand},{m.MinStock},{(m.CostPerUnitCents / 100m):F2},0.00,{val:F2}");
            }

            return Results.File(System.Text.Encoding.UTF8.GetBytes(sb.ToString()), "text/csv; charset=utf-8", $"reporte-inventario-{DateTime.UtcNow:yyyyMMdd}.csv");
        });

        app.MapGet("/api/admin/backup", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role != Roles.Admin)
                return Results.Json(new { error = "Solo Administración puede descargar respaldos." }, statusCode: 403);

            var backup = new
            {
                exportedAtUtc = DateTime.UtcNow,
                exportedBy = actor.Email,
                products = await db.Products.ToListAsync(),
                rawMaterials = await db.RawMaterials.ToListAsync(),
                formulas = await db.ProductFormulas.ToListAsync(),
                customers = await db.Customers.ToListAsync(),
                wholesaleTiers = await db.WholesaleTiers.ToListAsync(),
                sales = await db.Sales.Include(s => s.Lines).OrderByDescending(s => s.CreatedAt).Take(1000).ToListAsync(),
                cashRegisters = await db.CashRegisters.OrderByDescending(r => r.OpenedAt).Take(200).ToListAsync()
            };

            security.AddAudit(actor.Id, "system.backup.downloaded", "System", null, new { actorName = actor.Name });
            await db.SaveChangesAsync();

            var json = System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(backup, new System.Text.Json.JsonSerializerOptions { WriteIndented = true });
            return Results.File(json, "application/json", $"respaldo-perfumeria-{DateTime.UtcNow:yyyyMMdd-HHmm}.json");
        });

        // ====================================================================
        // Tienda en línea pública (conectada al mismo catálogo e inventario)
        // ====================================================================
        app.MapGet("/api/store/products", async (PerfumariaDbContext db) =>
        {
            var products = await db.Products
                .Where(p => p.Active)
                .OrderBy(p => p.Name)
                .Select(p => new
                {
                    p.Id, p.Sku, p.Name, p.Brand, p.Fragrance, p.Presentation,
                    p.VolumeMl, p.Description, p.ImageUrl, p.PriceCents,
                    p.AllowsRefill, p.RefillPriceCents, p.ContainsAlcohol, p.StockOnHand
                })
                .ToListAsync();

            return Results.Ok(new { products });
        });

        app.MapGet("/api/store/card/{qrToken}", async (string qrToken, PerfumariaDbContext db) =>
        {
            // Consulta pública segura por token aleatorio: nunca requiere ni expone teléfono/correo
            var card = await db.LoyaltyCards
                .Include(c => c.Customer)
                    .ThenInclude(cust => cust!.WholesaleBenefits.Where(b => b.Status == "AVAILABLE" && b.ExpiresAt > DateTime.UtcNow))
                        .ThenInclude(b => b.Tier)
                .FirstOrDefaultAsync(c => c.QrToken == qrToken.Trim().ToUpperInvariant());

            if (card?.Customer is null) return Results.NotFound(new { error = "Tarjeta no encontrada." });

            var tiers = await db.WholesaleTiers.Where(t => t.Active).OrderBy(t => t.MinLifetimeSpendCents).ToListAsync();
            var nextTier = tiers.FirstOrDefault(t => t.MinLifetimeSpendCents > card.Customer.LifetimeSpendCents);

            return Results.Ok(new
            {
                cardType = card.CardType,
                blocked = card.Blocked,
                qrToken = card.QrToken,
                customerFirstName = card.Customer.FullName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "Cliente",
                pointsBalance = card.Customer.PointsBalance,
                lifetimeSpendCents = card.Customer.LifetimeSpendCents,
                nextTier = nextTier is null ? null : new
                {
                    nextTier.Name,
                    nextTier.DiscountPercent,
                    remainingCents = Math.Max(0, nextTier.MinLifetimeSpendCents - card.Customer.LifetimeSpendCents)
                },
                availableBenefits = card.Customer.WholesaleBenefits.Select(b => new
                {
                    b.Id, b.DiscountPercent, b.ExpiresAt, tierName = b.Tier?.Name
                })
            });
        });
    }
}
