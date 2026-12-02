using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Domain;
using Perfumaria.Api.Security;

namespace Perfumaria.Api.Data;

public static class DatabaseSeeder
{
    public static async Task SeedAsync(IServiceProvider services, IConfiguration config)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<PerfumariaDbContext>();

        // 1. Crear usuario administrador inicial si ADMIN_EMAIL y ADMIN_PASSWORD están configurados
        var adminEmail = config["ADMIN_EMAIL"]?.Trim().ToLowerInvariant();
        var adminPassword = config["ADMIN_PASSWORD"];
        if (!string.IsNullOrWhiteSpace(adminEmail) && !string.IsNullOrWhiteSpace(adminPassword) && adminPassword.Length >= 12)
        {
            var exists = await db.Users.AnyAsync(u => u.Email.ToLower() == adminEmail);
            if (!exists)
            {
                db.Users.Add(new User
                {
                    Email = adminEmail,
                    Name = "Administrador Principal",
                    PasswordHash = SecurityService.HashPassword(adminPassword),
                    Role = Roles.Admin
                });
                await db.SaveChangesAsync();
            }
        }

        // 2. Datos de demostración opcionales (solo cuando SEED_DEMO_DATA=true y no haya materias primas)
        if (!string.Equals(config["SEED_DEMO_DATA"], "true", StringComparison.OrdinalIgnoreCase))
            return;

        if (await db.RawMaterials.AnyAsync())
            return;

        var esenciaSauvage = new RawMaterial
        {
            InternalCode = "ESE-000001",
            Barcode = "ESE-000001",
            Name = "Esencia Inspiración Sauvage (Demo)",
            MaterialType = "ESSENCE",
            UnitOfMeasure = "GRAM",
            DensityGPerMl = 0.9200m,
            CostPerUnitCents = 450,
            StockOnHand = 1500m,
            MinStock = 200m,
            SupplierName = "Casa Aromática Demo"
        };

        var perfumol = new RawMaterial
        {
            InternalCode = "MAT-000002",
            Barcode = "MAT-000002",
            Name = "Perfumol Base Fijadora (Demo)",
            MaterialType = "PERFUMOL",
            UnitOfMeasure = "GRAM",
            DensityGPerMl = 0.8500m,
            CostPerUnitCents = 80,
            StockOnHand = 5000m,
            MinStock = 500m,
            SupplierName = "Química Base Demo"
        };

        var envase100 = new RawMaterial
        {
            InternalCode = "ENV-000003",
            Barcode = "ENV-000003",
            Name = "Envase Vidrio 100 ml con Atomizador (Demo)",
            MaterialType = "CONTAINER",
            UnitOfMeasure = "PIECE",
            DensityGPerMl = 1.0000m,
            CostPerUnitCents = 3500,
            StockOnHand = 80m,
            MinStock = 15m,
            SupplierName = "Vidriería Demo"
        };

        db.RawMaterials.AddRange(esenciaSauvage, perfumol, envase100);
        await db.SaveChangesAsync();

        var perfume = await db.Products.FirstOrDefaultAsync(p => p.Sku == "DEMO-SAU-100");
        if (perfume is null)
        {
            perfume = new Product
            {
                Sku = "DEMO-SAU-100",
                Name = "Perfume Sauvage Atelier 100 ml (Demo)",
                Brand = "Atelier",
                Fragrance = "Amaderada Cítrica",
                Presentation = "100 ml",
                VolumeMl = 100,
                PriceCents = 38000,
                RefillPriceCents = 31000,
                CostCents = 14000,
                StockOnHand = 25,
                LowStockAt = 5,
                ContainsAlcohol = true,
                AllowsRefill = true,
                EssenceGramsDefault = 30m,
                PerfumolGramsDefault = 70m
            };
            db.Products.Add(perfume);
            await db.SaveChangesAsync();

            db.ProductFormulas.Add(new ProductFormula
            {
                ProductId = perfume.Id,
                Version = 1,
                BaseVolumeMl = 100,
                EssenceMaterialId = esenciaSauvage.Id,
                EssenceGrams = 30m,
                PerfumolMaterialId = perfumol.Id,
                PerfumolGrams = 70m,
                ContainerMaterialId = envase100.Id,
                TolerancePercent = 2.00m,
                Active = true
            });
            await db.SaveChangesAsync();
        }
    }
}
