using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Domain;
using Perfumaria.Api.Security;

namespace Perfumaria.Api.Endpoints;

public record LoginRequest(string Email, string Password);
public record CreateStaffRequest(string Name, string Email, string Password, string Role);
public record UpdateStaffRequest(string? Name, string? Email, string Role, bool Disabled, string? Password);

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this WebApplication app)
    {
        app.MapPost("/api/auth/login", async (
            LoginRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            BruteForceGuard guard,
            HttpContext http) =>
        {
            var email = (req.Email ?? "").Trim().ToLowerInvariant();
            var ip = http.Connection.RemoteIpAddress?.ToString() ?? "unknown";
            var guardKey = $"{email}|{ip}";

            if (guard.IsLockedOut(guardKey, out var remaining))
            {
                await security.LogSecurityEventAsync("LOGIN_LOCKED", email, null, http, new { remainingSeconds = (int)remaining.TotalSeconds });
                return Results.Json(new { error = $"Cuenta bloqueada temporalmente por intentos fallidos. Intenta en {Math.Ceiling(remaining.TotalMinutes)} min." }, statusCode: 429);
            }

            var user = await db.Users.FirstOrDefaultAsync(u => u.Email.ToLower() == email);
            if (user is null || user.Disabled || !SecurityService.VerifyPassword(req.Password ?? "", user.PasswordHash))
            {
                var locked = guard.RegisterFailure(guardKey);
                await security.LogSecurityEventAsync(locked ? "LOGIN_LOCKED" : "LOGIN_FAILED", email, user?.Id, http, new { locked });
                return Results.Json(new { error = "Correo o contraseña incorrectos." }, statusCode: 401);
            }

            guard.Reset(guardKey);
            await security.CreateSessionAsync(user, http);
            await security.LogSecurityEventAsync("LOGIN_SUCCESS", email, user.Id, http, new { role = user.Role });

            return Results.Ok(new { user = new { user.Id, user.Name, user.Email, user.Role } });
        });

        app.MapPost("/api/auth/logout", async (SecurityService security, HttpContext http) =>
        {
            await security.RevokeCurrentSessionAsync(http);
            return Results.Ok(new { ok = true });
        });

        app.MapGet("/api/auth/me", async (SecurityService security, HttpContext http) =>
        {
            var user = await security.GetAuthenticatedUserAsync(http);
            return Results.Ok(new
            {
                user = user is null ? null : new { user.Id, user.Name, user.Email, user.Role }
            });
        });

        app.MapGet("/api/admin/staff", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role != Roles.Admin)
                return Results.Json(new { error = "Solo Administración puede consultar usuarios." }, statusCode: 403);

            var users = await db.Users
                .OrderBy(u => u.CreatedAt)
                .Select(u => new { u.Id, u.Name, u.Email, u.Role, u.Disabled, u.CreatedAt })
                .ToListAsync();
            return Results.Ok(new { users });
        });

        app.MapPut("/api/admin/staff/{id}", async (
            string id,
            UpdateStaffRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role != Roles.Admin)
                return Results.Json(new { error = "Solo Administración puede modificar roles y usuarios." }, statusCode: 403);

            if (!Roles.All.Contains(req.Role))
                return Results.BadRequest(new { error = "Rol no válido." });

            if (id == actor.Id && req.Disabled)
                return Results.Conflict(new { error = "No puedes desactivar tu propia cuenta." });

            var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
            if (target is null) return Results.NotFound(new { error = "Usuario no encontrado." });

            if (!string.IsNullOrWhiteSpace(req.Name)) target.Name = req.Name.Trim();
            if (!string.IsNullOrWhiteSpace(req.Email)) target.Email = req.Email.Trim().ToLowerInvariant();
            target.Role = req.Role;
            target.Disabled = req.Disabled;
            if (!string.IsNullOrWhiteSpace(req.Password) && req.Password.Length >= 8 && req.Password.Length <= 12)
                target.PasswordHash = SecurityService.HashPassword(req.Password);

            security.AddAudit(actor.Id, "staff.updated", "User", target.Id, new { actorName = actor.Name, target.Role, target.Disabled });
            await db.SaveChangesAsync();
            return Results.Ok(new { ok = true });
        });

        app.MapDelete("/api/admin/staff/{id}", async (
            string id,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role != Roles.Admin)
                return Results.Json(new { error = "Solo Administración puede eliminar usuarios." }, statusCode: 403);

            if (id == actor.Id)
                return Results.Conflict(new { error = "No puedes eliminar tu propia cuenta de administrador." });

            var target = await db.Users.FirstOrDefaultAsync(u => u.Id == id);
            if (target is null) return Results.NotFound(new { error = "Usuario no encontrado." });

            try
            {
                db.Users.Remove(target);
                security.AddAudit(actor.Id, "staff.deleted", "User", id, new { actorName = actor.Name, target.Email });
                await db.SaveChangesAsync();
                return Results.Ok(new { ok = true, deleted = true });
            }
            catch
            {
                target.Disabled = true;
                await db.SaveChangesAsync();
                return Results.Ok(new { ok = true, deleted = false, message = "El usuario tiene historial y fue desactivado." });
            }
        });

        app.MapPost("/api/admin/staff", async (
            CreateStaffRequest req,
            PerfumariaDbContext db,
            SecurityService security,
            HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || actor.Role != Roles.Admin)
                return Results.Json(new { error = "Solo Administración puede crear accesos." }, statusCode: 403);

            if (string.IsNullOrWhiteSpace(req.Password) || req.Password.Length < 8 || req.Password.Length > 12)
                return Results.BadRequest(new { error = "La contraseña debe tener entre 8 y 12 caracteres." });

            if (!Roles.All.Contains(req.Role))
                return Results.BadRequest(new { error = "Rol no válido." });

            var normalizedEmail = req.Email.Trim().ToLowerInvariant();
            if (await db.Users.AnyAsync(u => u.Email.ToLower() == normalizedEmail))
                return Results.Conflict(new { error = "Ya existe un usuario con ese correo." });

            var created = new User
            {
                Name = req.Name.Trim(),
                Email = normalizedEmail,
                PasswordHash = SecurityService.HashPassword(req.Password),
                Role = req.Role
            };
            db.Users.Add(created);
            security.AddAudit(actor.Id, "staff.created", "User", created.Id, new { created.Email, created.Role });
            await db.SaveChangesAsync();

            return Results.Created($"/api/admin/staff/{created.Id}", new
            {
                user = new { created.Id, created.Name, created.Email, created.Role }
            });
        });

        app.MapGet("/api/security/events", async (PerfumariaDbContext db, SecurityService security, HttpContext http) =>
        {
            var actor = await security.GetAuthenticatedUserAsync(http);
            if (actor is null || (actor.Role != Roles.Admin && actor.Role != Roles.Auditor))
                return Results.Json(new { error = "Acceso restringido a Administración y Auditoría." }, statusCode: 403);

            var events = await db.SecurityEvents.OrderByDescending(e => e.CreatedAt).Take(100).ToListAsync();
            var audits = await db.AuditEvents.OrderByDescending(a => a.CreatedAt).Take(100).ToListAsync();
            return Results.Ok(new { securityEvents = events, auditEvents = audits });
        });
    }
}
