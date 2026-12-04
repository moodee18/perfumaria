using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace Perfumaria.Api.Domain;

public static class Roles
{
    public const string Admin = "ADMIN";
    public const string Manager = "MANAGER";
    public const string Cashier = "CASHIER";
    public const string Warehouse = "WAREHOUSE";
    public const string Formulator = "FORMULATOR";
    public const string Auditor = "AUDITOR";

    public static readonly string[] All = [Admin, Manager, Cashier, Warehouse, Formulator, Auditor];
}

[Table("User")]
public class User
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("email")] public string Email { get; set; } = string.Empty;
    [Column("name")] public string Name { get; set; } = string.Empty;
    [Column("passwordHash")] public string PasswordHash { get; set; } = string.Empty;
    [Column("role")] public string Role { get; set; } = Roles.Cashier;
    [Column("disabled")] public bool Disabled { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

[Table("UserSession")]
public class UserSession
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("userId")] public string UserId { get; set; } = string.Empty;
    [Column("tokenHash")] public string TokenHash { get; set; } = string.Empty;
    [Column("ipAddress")] public string? IpAddress { get; set; }
    [Column("userAgent")] public string? UserAgent { get; set; }
    [Column("lastActivityAt")] public DateTime LastActivityAt { get; set; } = DateTime.UtcNow;
    [Column("expiresAt")] public DateTime ExpiresAt { get; set; }
    [Column("revokedAt")] public DateTime? RevokedAt { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public User? User { get; set; }
}

[Table("SecurityEvent")]
public class SecurityEvent
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("eventType")] public string EventType { get; set; } = string.Empty;
    [Column("email")] public string? Email { get; set; }
    [Column("actorId")] public string? ActorId { get; set; }
    [Column("ipAddress")] public string? IpAddress { get; set; }
    [Column("details", TypeName = "jsonb")] public string DetailsJson { get; set; } = "{}";
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

[Table("Product")]
public class Product
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("sku")] public string Sku { get; set; } = string.Empty;
    [Column("barcode")] public string? Barcode { get; set; }
    [Column("name")] public string Name { get; set; } = string.Empty;
    [Column("brand")] public string Brand { get; set; } = string.Empty;
    [Column("fragrance")] public string Fragrance { get; set; } = string.Empty;
    [Column("presentation")] public string Presentation { get; set; } = string.Empty;
    [Column("volumeMl")] public int? VolumeMl { get; set; }
    [Column("description")] public string Description { get; set; } = string.Empty;
    [Column("imageUrl")] public string? ImageUrl { get; set; }
    [Column("priceCents")] public int PriceCents { get; set; }
    [Column("costCents")] public int CostCents { get; set; }
    [Column("stockOnHand")] public int StockOnHand { get; set; }
    [Column("lowStockAt")] public int LowStockAt { get; set; } = 2;
    [Column("containsAlcohol")] public bool ContainsAlcohol { get; set; }
    [Column("active")] public bool Active { get; set; } = true;
    [Column("itemCategory")] public string ItemCategory { get; set; } = "FINISHED_PERFUME";
    [Column("allowsRefill")] public bool AllowsRefill { get; set; } = true;
    [Column("refillPriceCents")] public int? RefillPriceCents { get; set; }
    [Column("essenceGramsDefault")] public decimal? EssenceGramsDefault { get; set; }
    [Column("perfumolGramsDefault")] public decimal? PerfumolGramsDefault { get; set; }
    [Column("packageWeightGrams")] public int? PackageWeightGrams { get; set; }
    [Column("packageLengthCm")] public int? PackageLengthCm { get; set; }
    [Column("packageWidthCm")] public int? PackageWidthCm { get; set; }
    [Column("packageHeightCm")] public int? PackageHeightCm { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    [Column("updatedAt")] public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public List<ProductFormula> Formulas { get; set; } = [];
}

[Table("ProductBarcodeRegistry")]
public class ProductBarcodeRegistry
{
    [Key, Column("barcode")] public string Barcode { get; set; } = string.Empty;
    [Column("productId")] public string ProductId { get; set; } = string.Empty;
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

[Table("RawMaterial")]
public class RawMaterial
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("internalCode")] public string InternalCode { get; set; } = string.Empty;
    [Column("barcode")] public string? Barcode { get; set; }
    [Column("name")] public string Name { get; set; } = string.Empty;
    [Column("description")] public string Description { get; set; } = string.Empty;
    [Column("materialType")] public string MaterialType { get; set; } = "ESSENCE";
    [Column("unitOfMeasure")] public string UnitOfMeasure { get; set; } = "GRAM";
    [Column("densityGPerMl")] public decimal DensityGPerMl { get; set; } = 0.9000m;
    [Column("costPerUnitCents")] public int CostPerUnitCents { get; set; }
    [Column("stockOnHand")] public decimal StockOnHand { get; set; }
    [Column("minStock")] public decimal MinStock { get; set; }
    [Column("maxStock")] public decimal? MaxStock { get; set; }
    [Column("supplierName")] public string SupplierName { get; set; } = string.Empty;
    [Column("active")] public bool Active { get; set; } = true;
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    [Column("updatedAt")] public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public List<RawMaterialLot> Lots { get; set; } = [];
}

[Table("RawMaterialBarcodeRegistry")]
public class RawMaterialBarcodeRegistry
{
    [Key, Column("barcode")] public string Barcode { get; set; } = string.Empty;
    [Column("rawMaterialId")] public string RawMaterialId { get; set; } = string.Empty;
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

[Table("RawMaterialLot")]
public class RawMaterialLot
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("rawMaterialId")] public string RawMaterialId { get; set; } = string.Empty;
    [Column("lotCode")] public string LotCode { get; set; } = string.Empty;
    [Column("supplierName")] public string SupplierName { get; set; } = string.Empty;
    [Column("unitCostCents")] public int UnitCostCents { get; set; }
    [Column("initialQty")] public decimal InitialQty { get; set; }
    [Column("remainingQty")] public decimal RemainingQty { get; set; }
    [Column("receivedAt")] public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    [Column("expiresAt")] public DateTime? ExpiresAt { get; set; }
    [Column("notes")] public string Notes { get; set; } = string.Empty;

    public RawMaterial? RawMaterial { get; set; }
}

[Table("RawMaterialMovement")]
public class RawMaterialMovement
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("rawMaterialId")] public string RawMaterialId { get; set; } = string.Empty;
    [Column("lotId")] public string? LotId { get; set; }
    [Column("actorId")] public string? ActorId { get; set; }
    [Column("movementType")] public string MovementType { get; set; } = string.Empty;
    [Column("previousStock")] public decimal PreviousStock { get; set; }
    [Column("quantityDelta")] public decimal QuantityDelta { get; set; }
    [Column("resultingStock")] public decimal ResultingStock { get; set; }
    [Column("referenceType")] public string? ReferenceType { get; set; }
    [Column("referenceId")] public string? ReferenceId { get; set; }
    [Column("note")] public string Note { get; set; } = string.Empty;
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public RawMaterial? RawMaterial { get; set; }
    public User? Actor { get; set; }
}

[Table("ProductFormula")]
public class ProductFormula
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("productId")] public string ProductId { get; set; } = string.Empty;
    [Column("version")] public int Version { get; set; } = 1;
    [Column("baseVolumeMl")] public int BaseVolumeMl { get; set; }
    [Column("essenceMaterialId")] public string EssenceMaterialId { get; set; } = string.Empty;
    [Column("essenceGrams")] public decimal EssenceGrams { get; set; }
    [Column("perfumolMaterialId")] public string PerfumolMaterialId { get; set; } = string.Empty;
    [Column("perfumolGrams")] public decimal PerfumolGrams { get; set; }
    [Column("containerMaterialId")] public string? ContainerMaterialId { get; set; }
    [Column("atomizerMaterialId")] public string? AtomizerMaterialId { get; set; }
    [Column("capMaterialId")] public string? CapMaterialId { get; set; }
    [Column("tolerancePercent")] public decimal TolerancePercent { get; set; } = 2.00m;
    [Column("active")] public bool Active { get; set; } = true;
    [Column("createdById")] public string? CreatedById { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public Product? Product { get; set; }
    public RawMaterial? EssenceMaterial { get; set; }
    public RawMaterial? PerfumolMaterial { get; set; }
    public RawMaterial? ContainerMaterial { get; set; }
    public RawMaterial? AtomizerMaterial { get; set; }
    public RawMaterial? CapMaterial { get; set; }
}

[Table("Customer")]
public class Customer
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("customerType")] public string CustomerType { get; set; } = "RETAIL";
    [Column("fullName")] public string FullName { get; set; } = string.Empty;
    [Column("phone")] public string Phone { get; set; } = string.Empty;
    [Column("email")] public string? Email { get; set; }
    [Column("rfc")] public string? Rfc { get; set; }
    [Column("businessName")] public string? BusinessName { get; set; }
    [Column("lifetimeSpendCents")] public long LifetimeSpendCents { get; set; }
    [Column("pointsBalance")] public int PointsBalance { get; set; }
    [Column("active")] public bool Active { get; set; } = true;
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    [Column("updatedAt")] public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public LoyaltyCard? LoyaltyCard { get; set; }
    public List<WholesaleBenefit> WholesaleBenefits { get; set; } = [];
}

[Table("LoyaltyCard")]
public class LoyaltyCard
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("customerId")] public string CustomerId { get; set; } = string.Empty;
    [Column("qrToken")] public string QrToken { get; set; } = string.Empty;
    [Column("cardType")] public string CardType { get; set; } = "RETAIL";
    [Column("blocked")] public bool Blocked { get; set; }
    [Column("blockedReason")] public string? BlockedReason { get; set; }
    [Column("issuedAt")] public DateTime IssuedAt { get; set; } = DateTime.UtcNow;
    [Column("updatedAt")] public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public Customer? Customer { get; set; }
}

[Table("LoyaltyPointMovement")]
public class LoyaltyPointMovement
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("customerId")] public string CustomerId { get; set; } = string.Empty;
    [Column("saleId")] public string? SaleId { get; set; }
    [Column("actorId")] public string? ActorId { get; set; }
    [Column("movementType")] public string MovementType { get; set; } = string.Empty;
    [Column("pointsDelta")] public int PointsDelta { get; set; }
    [Column("balanceAfter")] public int BalanceAfter { get; set; }
    [Column("note")] public string Note { get; set; } = string.Empty;
    [Column("idempotencyKey")] public string? IdempotencyKey { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

[Table("WholesaleTier")]
public class WholesaleTier
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("name")] public string Name { get; set; } = string.Empty;
    [Column("minLifetimeSpendCents")] public long MinLifetimeSpendCents { get; set; }
    [Column("discountPercent")] public decimal DiscountPercent { get; set; }
    [Column("benefitValidityDays")] public int BenefitValidityDays { get; set; } = 90;
    [Column("sortOrder")] public int SortOrder { get; set; }
    [Column("active")] public bool Active { get; set; } = true;
}

[Table("WholesaleBenefit")]
public class WholesaleBenefit
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("customerId")] public string CustomerId { get; set; } = string.Empty;
    [Column("tierId")] public string TierId { get; set; } = string.Empty;
    [Column("discountPercent")] public decimal DiscountPercent { get; set; }
    [Column("status")] public string Status { get; set; } = "AVAILABLE";
    [Column("unlockedBySaleId")] public string? UnlockedBySaleId { get; set; }
    [Column("usedInSaleId")] public string? UsedInSaleId { get; set; }
    [Column("expiresAt")] public DateTime ExpiresAt { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    [Column("usedAt")] public DateTime? UsedAt { get; set; }

    public WholesaleTier? Tier { get; set; }
}

[Table("CashRegister")]
public class CashRegister
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("openingCents")] public int OpeningCents { get; set; }
    [Column("closingCents")] public int? ClosingCents { get; set; }
    [Column("refundCents")] public int RefundCents { get; set; }
    [Column("openedAt")] public DateTime OpenedAt { get; set; } = DateTime.UtcNow;
    [Column("closedAt")] public DateTime? ClosedAt { get; set; }
    [Column("openedById")] public string OpenedById { get; set; } = string.Empty;
    [Column("closedById")] public string? ClosedById { get; set; }

    public User? OpenedBy { get; set; }
    public User? ClosedBy { get; set; }
}

[Table("Sale")]
public class Sale
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("idempotencyKey")] public string IdempotencyKey { get; set; } = string.Empty;
    [Column("receiptNumber"), DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public int ReceiptNumber { get; set; }
    [Column("cashierId")] public string CashierId { get; set; } = string.Empty;
    [Column("registerId")] public string RegisterId { get; set; } = string.Empty;
    [Column("customerId")] public string? CustomerId { get; set; }
    [Column("subtotalCents")] public int SubtotalCents { get; set; }
    [Column("discountCents")] public int DiscountCents { get; set; }
    [Column("totalCents")] public int TotalCents { get; set; }
    [Column("pointsEarned")] public int PointsEarned { get; set; }
    [Column("pointsRedeemed")] public int PointsRedeemed { get; set; }
    [Column("wholesaleBenefitId")] public string? WholesaleBenefitId { get; set; }
    [Column("paymentMethod")] public string PaymentMethod { get; set; } = "CASH";
    [Column("cashPaidCents")] public int CashPaidCents { get; set; }
    [Column("cardPaidCents")] public int CardPaidCents { get; set; }
    [Column("transferPaidCents")] public int TransferPaidCents { get; set; }
    [Column("cashReceivedCents")] public int CashReceivedCents { get; set; }
    [Column("changeGivenCents")] public int ChangeGivenCents { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public List<SaleLine> Lines { get; set; } = [];
}

[Table("CashMovement")]
public class CashMovement
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("registerId")] public string RegisterId { get; set; } = string.Empty;
    [Column("actorId")] public string ActorId { get; set; } = string.Empty;
    [Column("movementType")] public string MovementType { get; set; } = "EXPENSE";
    [Column("amountCents")] public int AmountCents { get; set; }
    [Column("reason")] public string Reason { get; set; } = string.Empty;
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public User? Actor { get; set; }
}

[Table("SaleLine")]
public class SaleLine
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("saleId")] public string SaleId { get; set; } = string.Empty;
    [Column("productId")] public string? ProductId { get; set; }
    [Column("itemLabel")] public string? ItemLabel { get; set; }
    [Column("essenceMaterialId")] public string? EssenceMaterialId { get; set; }
    [Column("containerMaterialId")] public string? ContainerMaterialId { get; set; }
    [Column("quantity")] public int Quantity { get; set; }
    [Column("unitPriceCents")] public int UnitPriceCents { get; set; }
    [Column("lineTotalCents")] public int LineTotalCents { get; set; }
    [Column("returnedQuantity")] public int ReturnedQuantity { get; set; }
    [Column("serviceMode")] public string ServiceMode { get; set; } = "WITH_CONTAINER";
    [Column("volumeMl")] public int? VolumeMl { get; set; }
    [Column("essenceGramsUsed")] public decimal EssenceGramsUsed { get; set; }
    [Column("perfumolGramsUsed")] public decimal PerfumolGramsUsed { get; set; }
    [Column("productionCostCents")] public int ProductionCostCents { get; set; }

    public Product? Product { get; set; }
}

[Table("StockMovement")]
public class StockMovement
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("productId")] public string ProductId { get; set; } = string.Empty;
    [Column("actorId")] public string? ActorId { get; set; }
    [Column("type")] public string Type { get; set; } = string.Empty;
    [Column("quantity")] public int Quantity { get; set; }
    [Column("note")] public string Note { get; set; } = string.Empty;
    [Column("referenceId")] public string? ReferenceId { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public Product? Product { get; set; }
    public User? Actor { get; set; }
}

[Table("Order")]
public class WebOrder
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("idempotencyKey")] public string IdempotencyKey { get; set; } = string.Empty;
    [Column("customerName")] public string CustomerName { get; set; } = string.Empty;
    [Column("customerEmail")] public string CustomerEmail { get; set; } = string.Empty;
    [Column("customerPhone")] public string CustomerPhone { get; set; } = string.Empty;
    [Column("shippingAddress")] public string ShippingAddress { get; set; } = string.Empty;
    [Column("shippingPostalCode")] public string ShippingPostalCode { get; set; } = string.Empty;
    [Column("privacyNoticeVersion")] public string PrivacyNoticeVersion { get; set; } = string.Empty;
    [Column("privacyAcceptedAt")] public DateTime PrivacyAcceptedAt { get; set; } = DateTime.UtcNow;
    [Column("subtotalCents")] public int SubtotalCents { get; set; }
    [Column("totalCents")] public int TotalCents { get; set; }
    [Column("status")] public string Status { get; set; } = "PENDING_PAYMENT";
    [Column("paymentStatus")] public string PaymentStatus { get; set; } = "UNPAID";
    [Column("expiresAt")] public DateTime ExpiresAt { get; set; }
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    [Column("updatedAt")] public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

[Table("AuditEvent")]
public class AuditEvent
{
    [Key, Column("id")] public string Id { get; set; } = Guid.NewGuid().ToString("N");
    [Column("actorId")] public string? ActorId { get; set; }
    [Column("action")] public string Action { get; set; } = string.Empty;
    [Column("entityType")] public string EntityType { get; set; } = string.Empty;
    [Column("entityId")] public string? EntityId { get; set; }
    [Column("details", TypeName = "jsonb")] public string DetailsJson { get; set; } = "{}";
    [Column("createdAt")] public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}
