using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.ServiceDefaults;

namespace SensePath.Identity.Infrastructure.Users;

internal sealed class UserAccounts(UserManager<ApplicationUser> userManager, IdentityDb db, TimeProvider clock) : IUserAccounts
{
    public async Task<AccountResult> RegisterAsync(NewUser user, string initialRole, CancellationToken cancellationToken)
    {
        var entity = new ApplicationUser
        {
            Id = Guid.CreateVersion7(),
            UserName = user.Email,
            Email = user.Email,
            DisplayName = user.DisplayName,
            PreferredLanguage = user.PreferredLanguage,
            RegisteredAt = clock.GetUtcNow(),
        };

        var created = await userManager.CreateAsync(entity, user.Password);
        if (!created.Succeeded)
        {
            return AccountResult.Failure([.. created.Errors.Select(e => e.Code)]);
        }

        var role = await userManager.AddToRoleAsync(entity, initialRole);
        if (!role.Succeeded)
        {
            await userManager.DeleteAsync(entity);
            return AccountResult.Failure([.. role.Errors.Select(e => e.Code)]);
        }

        return AccountResult.Success(await ToAccountAsync(entity));
    }

    public async Task<UserAccount?> FindByCredentialsAsync(string email, string password, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByEmailAsync(email);
        if (user?.PasswordHash is null)
        {
            // The same slow work as a real check: the time of the answer must not tell which addresses exist.
            userManager.PasswordHasher.HashPassword(new ApplicationUser(), password);
            return null;
        }

        // Guesses are limited by ILoginAttempts, not by a lockout of the account: anybody could lock the owner out.
        return await userManager.CheckPasswordAsync(user, password) ? await ToAccountAsync(user) : null;
    }

    public async Task<UserAccount?> FindByIdAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByIdAsync(userId.ToString());
        return user is null ? null : await ToAccountAsync(user);
    }

    public async Task<UserAccount?> FindByEmailAsync(string email, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByEmailAsync(email);
        return user is null ? null : await ToAccountAsync(user);
    }

    public async Task<UserAccount?> ConfirmEmailAsync(Guid userId, CancellationToken cancellationToken)
    {
        // One statement: saving the whole user would fail when the person signs in elsewhere at the same moment.
        await userManager.Users.Where(u => u.Id == userId && !u.EmailConfirmed)
            .ExecuteUpdateAsync(update => update.SetProperty(u => u.EmailConfirmed, true), cancellationToken);
        return await FindByIdAsync(userId, cancellationToken);
    }

    public async Task<bool> SetLanguageAsync(Guid userId, string language, CancellationToken cancellationToken) =>
        await userManager.Users.Where(u => u.Id == userId)
            .ExecuteUpdateAsync(update => update.SetProperty(u => u.PreferredLanguage, language), cancellationToken) == 1;

    public async Task<IReadOnlyList<string>> BrokenPasswordRulesAsync(string password, CancellationToken cancellationToken)
    {
        var broken = new List<string>();
        foreach (var validator in userManager.PasswordValidators)
        {
            broken.AddRange((await validator.ValidateAsync(userManager, new ApplicationUser(), password)).Errors.Select(e => e.Code));
        }

        return broken;
    }

    public async Task<UserAccount?> SetPasswordAsync(Guid userId, string password, CancellationToken cancellationToken)
    {
        if (await userManager.FindByIdAsync(userId.ToString()) is not { } user)
        {
            return null;
        }

        // ResetPasswordAsync saves these changes together with the new password.
        user.EmailConfirmed = true;
        var result = await userManager.ResetPasswordAsync(user, await userManager.GeneratePasswordResetTokenAsync(user), password);
        if (!result.Succeeded)
        {
            throw new InvalidOperationException($"The password of user {userId} was not set: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
        }

        await db.SignInCodes.Where(c => c.UserId == userId).ExecuteDeleteAsync(cancellationToken);
        return await ToAccountAsync(user);
    }

    public async Task<UserAccount?> AcceptRegistrationAsync(Guid userId, TypedRegistration registration, CancellationToken cancellationToken)
    {
        var stamp = Guid.NewGuid().ToString("N");
        var updated = await userManager.Users.Where(u => u.Id == userId)
            .ExecuteUpdateAsync(
                update => update
                    .SetProperty(u => u.PasswordHash, registration.PasswordHash)
                    .SetProperty(u => u.DisplayName, u => registration.DisplayName ?? u.DisplayName)
                    .SetProperty(u => u.PreferredLanguage, u => registration.PreferredLanguage ?? u.PreferredLanguage)
                    .SetProperty(u => u.SecurityStamp, stamp)
                    .SetProperty(u => u.EmailConfirmed, true),
                cancellationToken);
        await db.SignInCodes.Where(c => c.UserId == userId).ExecuteDeleteAsync(cancellationToken);
        return updated == 1 ? await FindByIdAsync(userId, cancellationToken) : null;
    }

    public async Task<bool> LockForTransitionAsync(Guid userId, CancellationToken cancellationToken) =>
        // SELECT ... FOR UPDATE on the account row, inside the caller's transaction, so a concurrent block/unblock
        // waits here until this one commits. ToListAsync runs the SQL as written (no LIMIT or EXISTS wrapper that
        // would make Postgres reject FOR UPDATE inside a subquery); one row means the account exists. db is the
        // same scoped context UserManager writes through, so the lock is held for the whole transaction.
        (await db.Users.FromSql($"""SELECT * FROM identity."AspNetUsers" WHERE "Id" = {userId} FOR UPDATE""").ToListAsync(cancellationToken)).Count > 0;

    public Task<bool> LockAsAdminAsync(Guid userId, CancellationToken cancellationToken) => db.LockAsAdminAsync(userId, cancellationToken);

    public async Task<bool> SetBlockedAsync(Guid userId, DateTimeOffset? since, CancellationToken cancellationToken) =>
        // One statement: saving the whole user would fail when the person signs in at the same moment.
        await userManager.Users.Where(u => u.Id == userId)
            .ExecuteUpdateAsync(update => update.SetProperty(u => u.BlockedAt, since), cancellationToken) == 1;

    public async Task DeleteAsync(Guid userId, CancellationToken cancellationToken)
    {
        // The journal names people by their address, so it must forget them too.
        await db.Set<AdminAction>().Where(a => db.Users.Any(u => u.Id == userId && u.Email == a.Subject)).ExecuteDeleteAsync(cancellationToken);
        if (await userManager.FindByIdAsync(userId.ToString()) is { } user && await userManager.DeleteAsync(user) is { Succeeded: false } result)
        {
            throw new InvalidOperationException($"User {userId} was not deleted: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
        }
    }

    public async Task<bool> RequestAnnotatorAsync(Guid userId, bool wanted, CancellationToken cancellationToken)
    {
        if (await FindByIdAsync(userId, cancellationToken) is not { } account)
        {
            return false;
        }

        if (!account.Roles.Contains(Roles.Annotator))
        {
            await userManager.Users.Where(u => u.Id == userId)
                .ExecuteUpdateAsync(update => update.SetProperty(u => u.AnnotatorRequest, wanted ? AnnotatorRequest.Waiting : null), cancellationToken);
        }

        return true;
    }

    public async Task RecordAsync(Guid adminId, string kind, Guid userId, CancellationToken cancellationToken)
    {
        var email = await userManager.Users.Where(u => u.Id == userId).Select(u => u.Email!).SingleAsync(cancellationToken);
        db.Add(AdminAction.Now(clock, adminId, kind, email));
    }

    private async Task<UserAccount> ToAccountAsync(ApplicationUser user) =>
        new(
            user.Id,
            user.Email!,
            user.DisplayName,
            user.PreferredLanguage,
            [.. await userManager.GetRolesAsync(user)],
            user.EmailConfirmed,
            user.BlockedAt is not null,
            user.RegisteredAt,
            user.AnnotatorRequest);
}
