using System.Data;
using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Domain;
using Perfumaria.Api.Security;

namespace Perfumaria.Api.Endpoints;

public record CreateFormulaRequest(
    string ProductId,
    int BaseVolumeMl,
    string EssenceMaterialId,
    decimal EssenceGrams,
    string PerfumolMaterialId,
    decimal PerfumolGrams,
    string? ContainerMaterialId,
    string? AtomizerMaterialId,
    string? CapMaterialId,
    decimal TolerancePercent
);

public record PosSaleLineRequest(
    string? ProductId,
    int Quantity,
    string ServiceMode, // WITH_CONTAINER | REFILL | PURE_ESSENCE
    int? CustomVolumeMl,
    string? EssenceMaterialId,
    decimal? EssenceGrams,
    string? PerfumolMaterialId,
    decimal? PerfumolGrams,
    string? ContainerMaterialId,
    int? UnitPriceCents,
    string? ItemLabel
);

public record CreatePosSaleRequest(
    string IdempotencyKey,
    List<PosSaleLineRequest> Lines,
    string? LoyaltyQrToken,
    int PointsToRedeem,
    bool ApplyWholesaleBenefit
);

public record RegisterActionRequest(
    string Action,
    int AmountCents,
    Dictionary<string, int>? Denominations,
    string? Notes
);

public static class FormulaAndPosEndpoints
{
    private const int PointsPerHundredPesos = 10; // $100 MXN = 10 pts (configurable)
    private const int CentsPerPointRedeemed = 100; // 1 punto = $1.00 MXN en canje

    public static void MapFormulaAndPosEndpoints(this WebApplication app)
    {
        // ====================================================================
        // Fórmulas en gramos (Esencia + Perfumol + Envase/Atomizador/Tapa)
        // ====================================================================
        app.MapGet("/api/formulas", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var formulas = await db.ProductFormulas
                .Where(f => f.Active)
                .Include(f => f.Product)
                .Include(f => f.EssenceMaterial)
                .Include(f => f.PerfumolMaterial)
                .Include(f => f.ContainerMaterial)
                .Include(f => f.AtomizerMaterial)
                .Include(f => f.CapMaterial)
                .OrderBy(f => f.Product!.Name)
                .ToListAsync();

            return Results.Ok(new { formulas });
        });

        app.MapPost("/api/formulas", async (
            CreateFormulaRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Formulator))
                return Results.Json(new { error = "Solo Administración, Gerencia o Preparador puede editar fórmulas." }, statusCode: 403);

            if (req.BaseVolumeMl <= 0 || req.EssenceGrams <= 0 || req.PerfumolGrams < 0)
                return Results.BadRequest(new { error = "Verifica el volumen en ml y los gramos de esencia y perfumol." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

            var product = await db.Products.FirstOrDefaultAsync(p => p.Id == req.ProductId);
            if (product is null) return Results.NotFound(new { error = "Producto no encontrado." });

            var currentActive = await db.ProductFormulas
                .Where(f => f.ProductId == req.ProductId && f.Active)
                .ToListAsync();
            var nextVersion = currentActive.Count > 0 ? currentActive.Max(f => f.Version) + 1 : 1;
            foreach (var old in currentActive) old.Active = false;

            var formula = new ProductFormula
            {
                ProductId = req.ProductId,
                Version = nextVersion,
                BaseVolumeMl = req.BaseVolumeMl,
                EssenceMaterialId = req.EssenceMaterialId,
                EssenceGrams = req.EssenceGrams,
                PerfumolMaterialId = req.PerfumolMaterialId,
                PerfumolGrams = req.PerfumolGrams,
                ContainerMaterialId = string.IsNullOrWhiteSpace(req.ContainerMaterialId) ? null : req.ContainerMaterialId,
                AtomizerMaterialId = string.IsNullOrWhiteSpace(req.AtomizerMaterialId) ? null : req.AtomizerMaterialId,
                CapMaterialId = string.IsNullOrWhiteSpace(req.CapMaterialId) ? null : req.CapMaterialId,
                TolerancePercent = req.TolerancePercent > 0 ? req.TolerancePercent : 2.00m,
                Active = true,
                CreatedById = actor.Id
            };

            product.EssenceGramsDefault = req.EssenceGrams;
            product.PerfumolGramsDefault = req.PerfumolGrams;
            product.UpdatedAt = DateTime.UtcNow;

            db.ProductFormulas.Add(formula);
            security.AddAudit(actor.Id, "formula.version.created", "ProductFormula", formula.Id, new
            {
                product.Sku,
                formula.Version,
                formula.BaseVolumeMl,
                formula.EssenceGrams,
                formula.PerfumolGrams
            });

            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Created($"/api/formulas/{formula.Id}", new { formula });
        });

        // ====================================================================
        // Escáner unificado USB (Producto EAN-13, Esencia ESE-..., Tarjeta QR)
        // ====================================================================
        app.MapGet("/api/pos/scan/{code}", async (string code, PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var normalized = code.Trim();

            // 1. ¿Es tarjeta QR de lealtad?
            if (normalized.StartsWith("QRP-", StringComparison.OrdinalIgnoreCase))
            {
                var card = await db.LoyaltyCards
                    .Include(c => c.Customer)
                        .ThenInclude(cust => cust!.WholesaleBenefits.Where(b => b.Status == "AVAILABLE" && b.ExpiresAt > DateTime.UtcNow))
                            .ThenInclude(b => b.Tier)
                    .FirstOrDefaultAsync(c => c.QrToken == normalized.ToUpperInvariant());

                if (card is null) return Results.NotFound(new { error = $"No se encontró ninguna tarjeta QR con el código {normalized}." });
                if (card.Blocked) return Results.Conflict(new { error = "Esta tarjeta de lealtad está bloqueada." });

                return Results.Ok(new { matchType = "LOYALTY_CARD", card });
            }

            // 2. ¿Es código de barras de producto?
            var product = await db.Products
                .Include(p => p.Formulas.Where(f => f.Active))
                .FirstOrDefaultAsync(p => p.Barcode == normalized && p.Active);
            if (product is not null)
                return Results.Ok(new { matchType = "PRODUCT", product });

            // 3. ¿Es código de barras de esencia? (permite agregar rellenado rápido)
            var essence = await db.RawMaterials
                .FirstOrDefaultAsync(m => (m.Barcode == normalized || m.InternalCode == normalized) && m.Active);
            if (essence is not null)
            {
                var linkedProduct = await db.ProductFormulas
                    .Where(f => f.Active && f.EssenceMaterialId == essence.Id)
                    .Select(f => f.Product)
                    .FirstOrDefaultAsync();
                return Results.Ok(new { matchType = "ESSENCE", essence, linkedProduct });
            }

            return Results.NotFound(new { error = $"No se encontró ningún perfume, esencia o tarjeta QR con el código {normalized}." });
        });

        // ====================================================================
        // Catálogo POS + Caja
        // ====================================================================
        app.MapGet("/api/pos/catalog", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var products = await db.Products
                .Where(p => p.Active)
                .Include(p => p.Formulas.Where(f => f.Active))
                    .ThenInclude(f => f.EssenceMaterial)
                .Include(p => p.Formulas.Where(f => f.Active))
                    .ThenInclude(f => f.PerfumolMaterial)
                .Include(p => p.Formulas.Where(f => f.Active))
                    .ThenInclude(f => f.ContainerMaterial)
                .OrderBy(p => p.Name)
                .ToListAsync();

            var register = await db.CashRegisters
                .Include(r => r.OpenedBy)
                .FirstOrDefaultAsync(r => r.ClosedAt == null);

            return Results.Ok(new { products, register });
        });

        app.MapGet("/api/pos/register/summary", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null) return Results.Unauthorized();

            var openReg = await db.CashRegisters
                .Include(r => r.OpenedBy)
                .FirstOrDefaultAsync(r => r.ClosedAt == null);

            object? currentSummary = null;
            if (openReg is not null)
            {
                var regSales = await db.Sales
                    .Where(s => s.RegisterId == openReg.Id)
                    .ToListAsync();

                var salesTotal = regSales.Sum(s => s.TotalCents);
                var discountsTotal = regSales.Sum(s => s.DiscountCents);
                var expectedCash = openReg.OpeningCents + salesTotal - openReg.RefundCents;

                currentSummary = new
                {
                    openReg.Id,
                    openReg.OpeningCents,
                    openReg.RefundCents,
                    openReg.OpenedAt,
                    openedByName = openReg.OpenedBy?.Name ?? "Personal",
                    salesCount = regSales.Count,
                    salesTotalCents = salesTotal,
                    discountsTotalCents = discountsTotal,
                    expectedCashCents = expectedCash
                };
            }

            var closedRegs = await db.CashRegisters
                .Where(r => r.ClosedAt != null)
                .Include(r => r.OpenedBy)
                .Include(r => r.ClosedBy)
                .OrderByDescending(r => r.ClosedAt)
                .Take(20)
                .ToListAsync();

            var closedIds = closedRegs.Select(r => r.Id).ToList();
            var salesByReg = await db.Sales
                .Where(s => closedIds.Contains(s.RegisterId))
                .GroupBy(s => s.RegisterId)
                .Select(g => new { RegisterId = g.Key, Total = g.Sum(x => x.TotalCents), Count = g.Count() })
                .ToDictionaryAsync(x => x.RegisterId);

            var history = closedRegs.Select(r =>
            {
                var regSalesTotal = salesByReg.TryGetValue(r.Id, out var s) ? s.Total : 0;
                var regSalesCount = salesByReg.TryGetValue(r.Id, out var sc) ? sc.Count : 0;
                var expected = r.OpeningCents + regSalesTotal - r.RefundCents;
                var counted = r.ClosingCents ?? 0;
                return new
                {
                    r.Id,
                    r.OpenedAt,
                    r.ClosedAt,
                    openedByName = r.OpenedBy?.Name ?? "Personal",
                    closedByName = r.ClosedBy?.Name ?? "Personal",
                    r.OpeningCents,
                    salesCount = regSalesCount,
                    salesTotalCents = regSalesTotal,
                    r.RefundCents,
                    expectedCashCents = expected,
                    countedCashCents = counted,
                    differenceCents = counted - expected
                };
            }).ToList();

            return Results.Ok(new { current = currentSummary, history });
        });

        app.MapPost("/api/pos/register", async (
            RegisterActionRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Cashier))
                return Results.Json(new { error = "Sin permiso para operar la caja." }, statusCode: 403);

            var openRegister = await db.CashRegisters.FirstOrDefaultAsync(r => r.ClosedAt == null);
            if (req.Action == "open")
            {
                if (openRegister is not null) return Results.Conflict(new { error = "Ya existe una caja abierta." });
                var created = new CashRegister { OpeningCents = Math.Max(0, req.AmountCents), OpenedById = actor.Id };
                db.CashRegisters.Add(created);
                security.AddAudit(actor.Id, "register.opened", "CashRegister", created.Id, new { actorName = actor.Name, created.OpeningCents });
                await db.SaveChangesAsync();
                return Results.Created("/api/pos/register", new { register = created });
            }

            if (req.Action == "close")
            {
                if (openRegister is null) return Results.Conflict(new { error = "No hay una caja abierta." });

                var regSalesTotal = await db.Sales
                    .Where(s => s.RegisterId == openRegister.Id)
                    .SumAsync(s => s.TotalCents);
                var expectedCents = openRegister.OpeningCents + regSalesTotal - openRegister.RefundCents;
                var countedCents = Math.Max(0, req.AmountCents);
                var differenceCents = countedCents - expectedCents;

                openRegister.ClosingCents = countedCents;
                openRegister.ClosedAt = DateTime.UtcNow;
                openRegister.ClosedById = actor.Id;

                security.AddAudit(actor.Id, "register.closed.arqueo", "CashRegister", openRegister.Id, new
                {
                    closedByName = actor.Name,
                    openingCents = openRegister.OpeningCents,
                    salesTotalCents = regSalesTotal,
                    refundCents = openRegister.RefundCents,
                    expectedCents,
                    countedCents,
                    differenceCents,
                    denominations = req.Denominations ?? new Dictionary<string, int>(),
                    notes = req.Notes?.Trim() ?? ""
                });

                await db.SaveChangesAsync();
                return Results.Ok(new
                {
                    register = openRegister,
                    cut = new { expectedCents, countedCents, differenceCents, closedByName = actor.Name }
                });
            }

            return Results.BadRequest(new { error = "Acción de caja inválida." });
        });

        // ====================================================================
        // Venta POS preparada al momento (Con envase o Rellenado + Lealtad/Mayorista)
        // ====================================================================
        app.MapPost("/api/pos/sales", async (
            CreatePosSaleRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role is not (Roles.Admin or Roles.Manager or Roles.Cashier))
                return Results.Json(new { error = "Sin permiso para registrar ventas." }, statusCode: 403);

            if (req.Lines is null || req.Lines.Count == 0)
                return Results.BadRequest(new { error = "Agrega al menos un producto al carrito." });

            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);

            var existing = await db.Sales.Include(s => s.Lines).FirstOrDefaultAsync(s => s.IdempotencyKey == req.IdempotencyKey);
            if (existing is not null) return Results.Ok(new { sale = existing });

            var register = await db.CashRegisters.FirstOrDefaultAsync(r => r.ClosedAt == null);
            if (register is null) return Results.Conflict(new { error = "Abre la caja antes de cobrar." });

            // Validar tarjeta de lealtad si se escaneó QR
            Customer? customer = null;
            WholesaleBenefit? appliedBenefit = null;
            if (!string.IsNullOrWhiteSpace(req.LoyaltyQrToken))
            {
                var card = await db.LoyaltyCards
                    .Include(c => c.Customer)
                        .ThenInclude(cust => cust!.WholesaleBenefits)
                    .FirstOrDefaultAsync(c => c.QrToken == req.LoyaltyQrToken.Trim().ToUpperInvariant());

                if (card?.Customer is null || card.Blocked)
                    return Results.Conflict(new { error = "La tarjeta QR no es válida o se encuentra bloqueada." });

                customer = card.Customer;
            }

            var sale = new Sale
            {
                IdempotencyKey = req.IdempotencyKey,
                CashierId = actor.Id,
                RegisterId = register.Id,
                CustomerId = customer?.Id,
                PaymentMethod = "CASH"
            };

            var subtotalCents = 0;

            foreach (var lineReq in req.Lines)
            {
                if (lineReq.Quantity <= 0) return Results.BadRequest(new { error = "Cantidad inválida." });

                // Modalidad directa: Esencia + tamaño/gramos + envase aparte (opcional)
                if (!string.IsNullOrWhiteSpace(lineReq.EssenceMaterialId))
                {
                    var essenceMat = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == lineReq.EssenceMaterialId && m.Active);
                    if (essenceMat is null) return Results.BadRequest(new { error = "La esencia seleccionada no está disponible." });

                    var essenceGramsTotal = Math.Round((lineReq.EssenceGrams ?? 0m) * lineReq.Quantity, 3);
                    if (essenceGramsTotal <= 0) return Results.BadRequest(new { error = "Indica los gramos de esencia." });

                    var essenceCost = await ConsumeMaterialFifoAsync(
                        db, essenceMat.Id, essenceGramsTotal, actor.Id,
                        string.IsNullOrWhiteSpace(lineReq.ContainerMaterialId) ? "REFILL_PREPARATION" : "SALE_PREPARATION",
                        sale.Id, $"Venta directa: {essenceMat.Name} ({lineReq.CustomVolumeMl ?? 0} ml)");
                    if (essenceCost < 0)
                        return Results.Conflict(new { error = $"No hay suficiente {essenceMat.Name} (se requieren {essenceGramsTotal} g)." });

                    var perfumolGramsTotal = Math.Round((lineReq.PerfumolGrams ?? 0m) * lineReq.Quantity, 3);
                    var perfumolCost = 0;
                    if (perfumolGramsTotal > 0)
                    {
                        var perfumolId = lineReq.PerfumolMaterialId;
                        if (string.IsNullOrWhiteSpace(perfumolId))
                        {
                            perfumolId = await db.RawMaterials
                                .Where(m => m.Active && m.MaterialType == "PERFUMOL")
                                .Select(m => m.Id)
                                .FirstOrDefaultAsync();
                        }
                        if (string.IsNullOrWhiteSpace(perfumolId))
                            return Results.Conflict(new { error = "No hay perfumol registrado en inventario." });

                        perfumolCost = await ConsumeMaterialFifoAsync(
                            db, perfumolId, perfumolGramsTotal, actor.Id,
                            string.IsNullOrWhiteSpace(lineReq.ContainerMaterialId) ? "REFILL_PREPARATION" : "SALE_PREPARATION",
                            sale.Id, $"Perfumol para {essenceMat.Name}");
                        if (perfumolCost < 0)
                            return Results.Conflict(new { error = $"No hay suficiente perfumol (se requieren {perfumolGramsTotal} g)." });
                    }

                    var containerCost = 0;
                    string? containerName = null;
                    if (!string.IsNullOrWhiteSpace(lineReq.ContainerMaterialId))
                    {
                        var container = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == lineReq.ContainerMaterialId && m.Active);
                        if (container is null) return Results.BadRequest(new { error = "El envase seleccionado no está disponible." });
                        containerCost = await ConsumeMaterialFifoAsync(
                            db, container.Id, lineReq.Quantity, actor.Id,
                            "SALE_PREPARATION", sale.Id, $"Envase para {essenceMat.Name}");
                        if (containerCost < 0)
                            return Results.Conflict(new { error = $"No hay suficientes envases ({container.Name})." });
                        containerName = container.Name;
                    }

                    var unitPrice = Math.Max(0, lineReq.UnitPriceCents ?? 0);
                    var lineTotalDirect = unitPrice * lineReq.Quantity;
                    subtotalCents += lineTotalDirect;

                    var label = !string.IsNullOrWhiteSpace(lineReq.ItemLabel)
                        ? lineReq.ItemLabel.Trim()
                        : containerName is not null
                            ? $"{essenceMat.Name} + {containerName}"
                            : $"{essenceMat.Name} (Sin envase)";

                    sale.Lines.Add(new SaleLine
                    {
                        ProductId = null,
                        ItemLabel = label,
                        EssenceMaterialId = essenceMat.Id,
                        ContainerMaterialId = lineReq.ContainerMaterialId,
                        Quantity = lineReq.Quantity,
                        UnitPriceCents = unitPrice,
                        LineTotalCents = lineTotalDirect,
                        ServiceMode = string.IsNullOrWhiteSpace(lineReq.ContainerMaterialId)
                            ? (perfumolGramsTotal == 0 ? "PURE_ESSENCE" : "REFILL")
                            : "WITH_CONTAINER",
                        VolumeMl = lineReq.CustomVolumeMl,
                        EssenceGramsUsed = essenceGramsTotal,
                        PerfumolGramsUsed = perfumolGramsTotal,
                        ProductionCostCents = essenceCost + perfumolCost + containerCost
                    });
                    continue;
                }

                var product = await db.Products
                    .Include(p => p.Formulas.Where(f => f.Active))
                    .FirstOrDefaultAsync(p => p.Id == lineReq.ProductId && p.Active);
                if (product is null) return Results.BadRequest(new { error = "Uno o más productos no están disponibles." });

                var isRefill = string.Equals(lineReq.ServiceMode, "REFILL", StringComparison.OrdinalIgnoreCase);
                if (isRefill && !product.AllowsRefill)
                    return Results.Conflict(new { error = $"{product.Name} no permite servicio de rellenado." });

                var formula = product.Formulas.FirstOrDefault();
                var requestedMl = lineReq.CustomVolumeMl ?? formula?.BaseVolumeMl ?? product.VolumeMl ?? 100;
                var scaleFactor = formula is not null ? (decimal)requestedMl / formula.BaseVolumeMl : 1m;

                decimal essenceNeeded = 0;
                decimal perfumolNeeded = 0;
                int productionCostCents = product.CostCents * lineReq.Quantity;

                if (formula is not null)
                {
                    // Preparación al momento: descuenta esencia + perfumol en gramos (proporcional a los ml)
                    essenceNeeded = Math.Round(formula.EssenceGrams * scaleFactor * lineReq.Quantity, 3);
                    perfumolNeeded = Math.Round(formula.PerfumolGrams * scaleFactor * lineReq.Quantity, 3);

                    var essenceCost = await ConsumeMaterialFifoAsync(
                        db, formula.EssenceMaterialId, essenceNeeded, actor.Id,
                        isRefill ? "REFILL_PREPARATION" : "SALE_PREPARATION",
                        sale.Id, $"Preparación {requestedMl}ml ({product.Name})");
                    if (essenceCost < 0)
                        return Results.Conflict(new { error = $"Esencia insuficiente para preparar {product.Name} (requiere {essenceNeeded} g)." });

                    var perfumolCost = await ConsumeMaterialFifoAsync(
                        db, formula.PerfumolMaterialId, perfumolNeeded, actor.Id,
                        isRefill ? "REFILL_PREPARATION" : "SALE_PREPARATION",
                        sale.Id, $"Perfumol para {requestedMl}ml ({product.Name})");
                    if (perfumolCost < 0)
                        return Results.Conflict(new { error = $"Perfumol insuficiente para preparar {product.Name} (requiere {perfumolNeeded} g)." });

                    var accessoriesCost = 0;
                    // Solo descuenta envase, atomizador y tapa cuando NO es rellenado de envase del cliente
                    if (!isRefill)
                    {
                        foreach (var accessoryId in new[] { formula.ContainerMaterialId, formula.AtomizerMaterialId, formula.CapMaterialId })
                        {
                            if (string.IsNullOrWhiteSpace(accessoryId)) continue;
                            var accCost = await ConsumeMaterialFifoAsync(
                                db, accessoryId, lineReq.Quantity, actor.Id,
                                "SALE_PREPARATION", sale.Id, $"Accesorio envase para {product.Name}");
                            if (accCost < 0)
                                return Results.Conflict(new { error = $"Envase o accesorio insuficiente para {product.Name}." });
                            accessoriesCost += accCost;
                        }
                    }

                    productionCostCents = essenceCost + perfumolCost + accessoriesCost;
                }
                else
                {
                    // Respaldo para productos terminados sin fórmula configurada aún
                    if (product.StockOnHand < lineReq.Quantity)
                        return Results.Conflict(new { error = $"Existencia insuficiente de {product.Name}." });
                    product.StockOnHand -= lineReq.Quantity;
                    db.StockMovements.Add(new StockMovement
                    {
                        ProductId = product.Id,
                        ActorId = actor.Id,
                        Type = "POS_SALE",
                        Quantity = -lineReq.Quantity,
                        ReferenceId = sale.Id,
                        Note = $"Venta de mostrador ({product.Sku})"
                    });
                }

                var baseUnitPrice = isRefill && product.RefillPriceCents.HasValue
                    ? product.RefillPriceCents.Value
                    : product.PriceCents;
                var scaledUnitPrice = (int)Math.Round(baseUnitPrice * scaleFactor, MidpointRounding.AwayFromZero);
                var lineTotal = scaledUnitPrice * lineReq.Quantity;
                subtotalCents += lineTotal;

                sale.Lines.Add(new SaleLine
                {
                    ProductId = product.Id,
                    Quantity = lineReq.Quantity,
                    UnitPriceCents = scaledUnitPrice,
                    LineTotalCents = lineTotal,
                    ServiceMode = isRefill ? "REFILL" : "WITH_CONTAINER",
                    VolumeMl = requestedMl,
                    EssenceGramsUsed = essenceNeeded,
                    PerfumolGramsUsed = perfumolNeeded,
                    ProductionCostCents = productionCostCents
                });
            }

            // Descuentos: Mayorista (beneficio ganado en compra previa) O Canje de puntos (sin apilar)
            var discountCents = 0;
            if (customer is not null && customer.CustomerType == "WHOLESALE" && req.ApplyWholesaleBenefit)
            {
                appliedBenefit = customer.WholesaleBenefits
                    .Where(b => b.Status == "AVAILABLE" && b.ExpiresAt > DateTime.UtcNow)
                    .OrderByDescending(b => b.DiscountPercent)
                    .FirstOrDefault();

                if (appliedBenefit is not null)
                {
                    discountCents = (int)Math.Round(subtotalCents * (appliedBenefit.DiscountPercent / 100m), MidpointRounding.AwayFromZero);
                    appliedBenefit.Status = "USED";
                    appliedBenefit.UsedInSaleId = sale.Id;
                    appliedBenefit.UsedAt = DateTime.UtcNow;
                    sale.WholesaleBenefitId = appliedBenefit.Id;
                }
            }
            else if (customer is not null && customer.CustomerType == "RETAIL" && req.PointsToRedeem > 0)
            {
                if (req.PointsToRedeem > customer.PointsBalance)
                    return Results.Conflict(new { error = "El cliente no tiene suficientes puntos para canjear." });

                discountCents = Math.Min(subtotalCents, req.PointsToRedeem * CentsPerPointRedeemed);
                var actualPointsRedeemed = discountCents / CentsPerPointRedeemed;
                customer.PointsBalance -= actualPointsRedeemed;
                sale.PointsRedeemed = actualPointsRedeemed;

                db.LoyaltyPointMovements.Add(new LoyaltyPointMovement
                {
                    CustomerId = customer.Id,
                    SaleId = sale.Id,
                    ActorId = actor.Id,
                    MovementType = "REDEEM",
                    PointsDelta = -actualPointsRedeemed,
                    BalanceAfter = customer.PointsBalance,
                    Note = $"Canje en venta POS",
                    IdempotencyKey = $"redeem-{req.IdempotencyKey}"
                });
            }

            sale.SubtotalCents = subtotalCents;
            sale.DiscountCents = discountCents;
            sale.TotalCents = Math.Max(0, subtotalCents - discountCents);

            db.Sales.Add(sale);
            await db.SaveChangesAsync();

            // Acumulación de puntos (minorista) o evaluación de historial total acumulado (mayorista)
            string? unlockedTierName = null;
            decimal? unlockedDiscountPercent = null;

            if (customer is not null)
            {
                var previousLifetime = customer.LifetimeSpendCents;
                customer.LifetimeSpendCents += sale.TotalCents;
                customer.UpdatedAt = DateTime.UtcNow;

                if (customer.CustomerType == "RETAIL" && sale.TotalCents >= 10000)
                {
                    var earned = (sale.TotalCents / 10000) * PointsPerHundredPesos;
                    customer.PointsBalance += earned;
                    sale.PointsEarned = earned;

                    db.LoyaltyPointMovements.Add(new LoyaltyPointMovement
                    {
                        CustomerId = customer.Id,
                        SaleId = sale.Id,
                        ActorId = actor.Id,
                        MovementType = "EARN",
                        PointsDelta = earned,
                        BalanceAfter = customer.PointsBalance,
                        Note = $"Acumulación por recibo #{sale.ReceiptNumber}",
                        IdempotencyKey = $"earn-{req.IdempotencyKey}"
                    });
                }
                else if (customer.CustomerType == "WHOLESALE")
                {
                    // Historial total acumulado: si cruza un nuevo nivel (ej. $10,000 -> 30%), habilita el beneficio para su siguiente compra
                    var newlyCrossedTiers = await db.WholesaleTiers
                        .Where(t => t.Active && t.MinLifetimeSpendCents > previousLifetime && t.MinLifetimeSpendCents <= customer.LifetimeSpendCents)
                        .OrderByDescending(t => t.DiscountPercent)
                        .ToListAsync();

                    var bestNewTier = newlyCrossedTiers.FirstOrDefault();
                    if (bestNewTier is not null)
                    {
                        db.WholesaleBenefits.Add(new WholesaleBenefit
                        {
                            CustomerId = customer.Id,
                            TierId = bestNewTier.Id,
                            DiscountPercent = bestNewTier.DiscountPercent,
                            Status = "AVAILABLE",
                            UnlockedBySaleId = sale.Id,
                            ExpiresAt = DateTime.UtcNow.AddDays(bestNewTier.BenefitValidityDays)
                        });
                        unlockedTierName = bestNewTier.Name;
                        unlockedDiscountPercent = bestNewTier.DiscountPercent;
                    }
                }
            }

            security.AddAudit(actor.Id, "pos.sale.completed", "Sale", sale.Id, new
            {
                sale.ReceiptNumber,
                sale.TotalCents,
                sale.DiscountCents,
                sale.PointsEarned,
                unlockedTierName
            });

            await db.SaveChangesAsync();
            await tx.CommitAsync();

            return Results.Created($"/api/pos/sales/{sale.Id}", new
            {
                sale,
                unlockedWholesaleBenefit = unlockedTierName is null ? null : new { tier = unlockedTierName, discountPercent = unlockedDiscountPercent }
            });
        });
    }

    private static async Task<int> ConsumeMaterialFifoAsync(
        PerfumariaDbContext db,
        string rawMaterialId,
        decimal requiredQty,
        string actorId,
        string movementType,
        string referenceId,
        string note)
    {
        if (requiredQty <= 0) return 0;

        var material = await db.RawMaterials.FirstOrDefaultAsync(m => m.Id == rawMaterialId && m.Active);
        if (material is null || material.StockOnHand < requiredQty) return -1;

        var lots = await db.RawMaterialLots
            .Where(l => l.RawMaterialId == rawMaterialId && l.RemainingQty > 0)
            .OrderBy(l => l.ReceivedAt)
            .ToListAsync();

        var remainingToDeduct = requiredQty;
        decimal totalCostCents = 0m;
        string? primaryLotId = null;

        foreach (var lot in lots)
        {
            if (remainingToDeduct <= 0) break;
            var take = Math.Min(lot.RemainingQty, remainingToDeduct);
            lot.RemainingQty -= take;
            remainingToDeduct -= take;
            totalCostCents += take * lot.UnitCostCents;
            primaryLotId ??= lot.Id;
        }

        if (remainingToDeduct > 0)
        {
            // Existencia registrada fuera de lote usa el costo base de la materia prima
            totalCostCents += remainingToDeduct * material.CostPerUnitCents;
        }

        var prev = material.StockOnHand;
        material.StockOnHand -= requiredQty;
        material.UpdatedAt = DateTime.UtcNow;

        db.RawMaterialMovements.Add(new RawMaterialMovement
        {
            RawMaterialId = material.Id,
            LotId = primaryLotId,
            ActorId = actorId,
            MovementType = movementType,
            PreviousStock = prev,
            QuantityDelta = -requiredQty,
            ResultingStock = material.StockOnHand,
            ReferenceType = "Sale",
            ReferenceId = referenceId,
            Note = note
        });

        return (int)Math.Round(totalCostCents, MidpointRounding.AwayFromZero);
    }
}
