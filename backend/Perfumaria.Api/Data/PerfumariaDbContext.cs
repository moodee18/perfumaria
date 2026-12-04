using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Domain;

namespace Perfumaria.Api.Data;

public class PerfumariaDbContext(DbContextOptions<PerfumariaDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<UserSession> UserSessions => Set<UserSession>();
    public DbSet<SecurityEvent> SecurityEvents => Set<SecurityEvent>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<ProductBarcodeRegistry> ProductBarcodeRegistries => Set<ProductBarcodeRegistry>();
    public DbSet<RawMaterial> RawMaterials => Set<RawMaterial>();
    public DbSet<RawMaterialBarcodeRegistry> RawMaterialBarcodeRegistries => Set<RawMaterialBarcodeRegistry>();
    public DbSet<RawMaterialLot> RawMaterialLots => Set<RawMaterialLot>();
    public DbSet<RawMaterialMovement> RawMaterialMovements => Set<RawMaterialMovement>();
    public DbSet<ProductFormula> ProductFormulas => Set<ProductFormula>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<LoyaltyCard> LoyaltyCards => Set<LoyaltyCard>();
    public DbSet<LoyaltyPointMovement> LoyaltyPointMovements => Set<LoyaltyPointMovement>();
    public DbSet<WholesaleTier> WholesaleTiers => Set<WholesaleTier>();
    public DbSet<WholesaleBenefit> WholesaleBenefits => Set<WholesaleBenefit>();
    public DbSet<CashRegister> CashRegisters => Set<CashRegister>();
    public DbSet<CashMovement> CashMovements => Set<CashMovement>();
    public DbSet<Sale> Sales => Set<Sale>();
    public DbSet<SaleLine> SaleLines => Set<SaleLine>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<WebOrder> WebOrders => Set<WebOrder>();
    public DbSet<AuditEvent> AuditEvents => Set<AuditEvent>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>().HasIndex(x => x.Email).IsUnique();
        modelBuilder.Entity<Product>().HasIndex(x => x.Sku).IsUnique();
        modelBuilder.Entity<Product>().HasIndex(x => x.Barcode).IsUnique();
        modelBuilder.Entity<RawMaterial>().HasIndex(x => x.InternalCode).IsUnique();
        modelBuilder.Entity<RawMaterial>().HasIndex(x => x.Barcode).IsUnique();
        modelBuilder.Entity<RawMaterialLot>().HasIndex(x => x.LotCode).IsUnique();
        modelBuilder.Entity<LoyaltyCard>().HasIndex(x => x.QrToken).IsUnique();
        modelBuilder.Entity<LoyaltyCard>().HasIndex(x => x.CustomerId).IsUnique();
        modelBuilder.Entity<Sale>().HasIndex(x => x.IdempotencyKey).IsUnique();

        modelBuilder.Entity<ProductFormula>()
            .HasOne(f => f.Product)
            .WithMany(p => p.Formulas)
            .HasForeignKey(f => f.ProductId);

        modelBuilder.Entity<ProductFormula>()
            .HasOne(f => f.EssenceMaterial)
            .WithMany()
            .HasForeignKey(f => f.EssenceMaterialId);

        modelBuilder.Entity<ProductFormula>()
            .HasOne(f => f.PerfumolMaterial)
            .WithMany()
            .HasForeignKey(f => f.PerfumolMaterialId);

        modelBuilder.Entity<ProductFormula>()
            .HasOne(f => f.ContainerMaterial)
            .WithMany()
            .HasForeignKey(f => f.ContainerMaterialId);

        modelBuilder.Entity<ProductFormula>()
            .HasOne(f => f.AtomizerMaterial)
            .WithMany()
            .HasForeignKey(f => f.AtomizerMaterialId);

        modelBuilder.Entity<ProductFormula>()
            .HasOne(f => f.CapMaterial)
            .WithMany()
            .HasForeignKey(f => f.CapMaterialId);

        modelBuilder.Entity<Customer>()
            .HasOne(c => c.LoyaltyCard)
            .WithOne(lc => lc.Customer)
            .HasForeignKey<LoyaltyCard>(lc => lc.CustomerId);
    }
}
