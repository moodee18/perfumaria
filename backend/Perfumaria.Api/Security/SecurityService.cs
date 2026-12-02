using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Perfumaria.Api.Data;
using Perfumaria.Api.Domain;

namespace Perfumaria.Api.Security;

public class BruteForceGuard
{
    private const int MaxAttempts = 5;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);

    private sealed class AttemptState
    {
        public int Count;
        public DateTime FirstAttemptUtc;
        public DateTime? LockedUntilUtc;
    }

    private readonly ConcurrentDictionary<string, AttemptState> _attempts = new();

    public bool IsLockedOut(string key, out TimeSpan remaining)
    {
        remaining = TimeSpan.Zero;
        if (!_attempts.TryGetValue(key, out var state)) return false;

        lock (state)
        {
            if (state.LockedUntilUtc is { } until && until > DateTime.UtcNow)
            {
                remaining = until - DateTime.UtcNow;
                return true;
            }
            return false;
        }
    }

    public bool RegisterFailure(string key)
    {
        var now = DateTime.UtcNow;
        var state = _attempts.GetOrAdd(key, _ => new AttemptState { FirstAttemptUtc = now });
        lock (state)
        {
            if (now - state.FirstAttemptUtc > Window)
            {
                state.Count = 0;
                state.FirstAttemptUtc = now;
                state.LockedUntilUtc = null;
            }
            state.Count++;
            if (state.Count >= MaxAttempts)
            {
                state.LockedUntilUtc = now + LockoutDuration;
                return true;
            }
            return false;
        }
    }

    public void Reset(string key) => _attempts.TryRemove(key, out _);
}

public class SecurityService(PerfumariaDbContext db, IHostEnvironment env)
{
    public const string SessionCookieName = "perfumaria_session";
    private static readonly TimeSpan SessionLifetime = TimeSpan.FromHours(8);
    private static readonly TimeSpan InactivityTimeout = TimeSpan.FromMinutes(45);

    public static string GenerateSecureToken(int byteLength = 32)
    {
        var bytes = RandomNumberGenerator.GetBytes(byteLength);
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    public static string GenerateQrToken()
    {
        // Token criptográfico aleatorio: nunca expone nombre, teléfono ni datos personales en el QR.
        var bytes = RandomNumberGenerator.GetBytes(18);
        return "QRP-" + Convert.ToHexString(bytes).ToUpperInvariant();
    }

    public static string HashToken(string rawToken)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public static string HashPassword(string password) =>
        BCrypt.Net.BCrypt.HashPassword(password, workFactor: 12);

    public static bool VerifyPassword(string password, string hash) =>
        BCrypt.Net.BCrypt.Verify(password, hash);

    public async Task<string> CreateSessionAsync(User user, HttpContext http)
    {
        var rawToken = GenerateSecureToken();
        var tokenHash = HashToken(rawToken);
        var now = DateTime.UtcNow;

        db.UserSessions.Add(new UserSession
        {
            UserId = user.Id,
            TokenHash = tokenHash,
            IpAddress = http.Connection.RemoteIpAddress?.ToString(),
            UserAgent = http.Request.Headers.UserAgent.ToString()[..Math.Min(http.Request.Headers.UserAgent.ToString().Length, 250)],
            LastActivityAt = now,
            ExpiresAt = now + SessionLifetime,
            CreatedAt = now
        });
        await db.SaveChangesAsync();

        var isSecure = env.IsProduction() || http.Request.IsHttps;
        http.Response.Cookies.Append(SessionCookieName, rawToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = isSecure,
            SameSite = SameSiteMode.Strict,
            Path = "/",
            Expires = now + SessionLifetime
        });

        return rawToken;
    }

    public async Task<User?> GetAuthenticatedUserAsync(HttpContext http)
    {
        if (!http.Request.Cookies.TryGetValue(SessionCookieName, out var rawToken) || string.IsNullOrWhiteSpace(rawToken))
            return null;

        var tokenHash = HashToken(rawToken);
        var now = DateTime.UtcNow;

        var session = await db.UserSessions
            .Include(s => s.User)
            .FirstOrDefaultAsync(s => s.TokenHash == tokenHash && s.RevokedAt == null);

        if (session?.User is null || session.User.Disabled)
            return null;

        var expiresUtc = DateTime.SpecifyKind(session.ExpiresAt, DateTimeKind.Utc);
        var lastActivityUtc = DateTime.SpecifyKind(session.LastActivityAt, DateTimeKind.Utc);

        if (expiresUtc <= now)
            return null;

        if (now - lastActivityUtc > InactivityTimeout)
        {
            session.RevokedAt = now;
            await db.SaveChangesAsync();
            http.Response.Cookies.Delete(SessionCookieName);
            return null;
        }

        session.LastActivityAt = now;
        await db.SaveChangesAsync();
        return session.User;
    }

    public async Task RevokeCurrentSessionAsync(HttpContext http)
    {
        if (http.Request.Cookies.TryGetValue(SessionCookieName, out var rawToken) && !string.IsNullOrWhiteSpace(rawToken))
        {
            var tokenHash = HashToken(rawToken);
            var session = await db.UserSessions.FirstOrDefaultAsync(s => s.TokenHash == tokenHash && s.RevokedAt == null);
            if (session is not null)
            {
                session.RevokedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
            }
        }
        http.Response.Cookies.Delete(SessionCookieName);
    }

    public async Task LogSecurityEventAsync(string eventType, string? email, string? actorId, HttpContext http, object details)
    {
        db.SecurityEvents.Add(new SecurityEvent
        {
            EventType = eventType,
            Email = email,
            ActorId = actorId,
            IpAddress = http.Connection.RemoteIpAddress?.ToString(),
            DetailsJson = JsonSerializer.Serialize(details),
            CreatedAt = DateTime.UtcNow
        });
        await db.SaveChangesAsync();
    }

    public void AddAudit(string? actorId, string action, string entityType, string? entityId, object details)
    {
        db.AuditEvents.Add(new AuditEvent
        {
            ActorId = actorId,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            DetailsJson = JsonSerializer.Serialize(details),
            CreatedAt = DateTime.UtcNow
        });
    }
}
