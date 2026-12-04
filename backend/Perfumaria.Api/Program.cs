using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Endpoints;
using Perfumaria.Api.Security;

AppContext.SetSwitch("Npgsql.EnableLegacyTimestampBehavior", true);

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("Default")
    ?? builder.Configuration["DATABASE_URL"]
    ?? throw new InvalidOperationException("Configura ConnectionStrings__Default o DATABASE_URL.");

builder.Services.AddDbContext<PerfumariaDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddSingleton<BruteForceGuard>();
builder.Services.AddScoped<SecurityService>();
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
});

var allowedOrigin = builder.Configuration["APP_ORIGIN"] ?? "http://localhost:5173";
builder.Services.AddCors(options =>
{
    options.AddPolicy("FrontendPolicy", policy =>
    {
        policy.WithOrigins(allowedOrigin)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials();
    });
});

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
else
{
    app.UseHsts();
}

app.UseCors("FrontendPolicy");
app.UseMiddleware<SecurityHeadersMiddleware>();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", engine = "ASP.NET Core 8 + PostgreSQL" }));
app.MapAuthEndpoints();
app.MapBarcodeAndMaterialsEndpoints();
app.MapFormulaAndPosEndpoints();
app.MapLoyaltyAndStoreEndpoints();
app.MapCatalogReturnsOrdersEndpoints();

await DatabaseSeeder.SeedAsync(app.Services, app.Configuration);

app.Run();
