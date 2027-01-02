using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Persistence;

namespace SensePath.Identity.Infrastructure.Users;

/// <summary>Codes are hashed as slowly as passwords: three words from a known list are quick to guess in a stolen database.</summary>
internal sealed class SignInCodes(
    IdentityDb db,
    IPasswordHasher<ApplicationUser> hasher,
    TimeProvider clock,
    IOptions<AuthOptions> options) : ISignInCodes
{
    private static readonly ApplicationUser Nobody = new();

    public async Task<Guid> KeepAsync(Guid? userId, string code, LetterPurpose purpose, TypedRegistration? registration, CancellationToken cancellationToken)
    {
        var id = Guid.NewGuid();
        var hash = hasher.HashPassword(Nobody, code);
        var now = clock.GetUtcNow();
        await db.SignInCodes.Where(c => c.ExpiresAt < now).ExecuteDeleteAsync(cancellationToken);
        if (userId is { } owner)
        {
            db.SignInCodes.Add(SignInCode.Issue(id, owner, hash, now, options.Value.CodeLifetime, purpose, registration?.PasswordHash, registration?.DisplayName, registration?.PreferredLanguage));
            await db.SaveChangesAsync(cancellationToken);
        }

        return id;
    }

    public string HashPassword(string password) => hasher.HashPassword(Nobody, password);

    public async Task<LetterOwner?> FindSignInAsync(Guid id, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        return await db.SignInCodes
            .Where(c => c.Id == id && c.Purpose == LetterPurpose.SignIn && c.ExpiresAt > now)
            .Select(c => new LetterOwner(c.UserId, c.PasswordHash == null ? null : new TypedRegistration(c.PasswordHash, c.DisplayName, c.PreferredLanguage)))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public Task RetireAsync(Guid id, CancellationToken cancellationToken) =>
        db.SignInCodes.Where(c => c.Id == id).ExecuteDeleteAsync(cancellationToken);

    public async Task<LetterOwner?> TakeAsync(Guid id, string code, LetterPurpose purpose, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        // The try is counted before the code is looked at, so simultaneous guesses do not get around the limit.
        var counted = await db.SignInCodes
            .Where(c => c.Id == id && c.Purpose == purpose && c.ExpiresAt > now && c.Attempts < SignInCode.MaxAttempts)
            .ExecuteUpdateAsync(update => update.SetProperty(c => c.Attempts, c => c.Attempts + 1), cancellationToken);
        var kept = counted == 0 ? null : await db.SignInCodes.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, cancellationToken);
        if (kept is null || hasher.VerifyHashedPassword(Nobody, kept.CodeHash, code) == PasswordVerificationResult.Failed)
        {
            return null;
        }

        // Of two simultaneous requests with the right code only one deletes the row.
        return await db.SignInCodes.Where(c => c.Id == id).ExecuteDeleteAsync(cancellationToken) == 1
            ? new LetterOwner(kept.UserId, kept.PasswordHash is null ? null : new TypedRegistration(kept.PasswordHash, kept.DisplayName, kept.PreferredLanguage))
            : null;
    }
}
