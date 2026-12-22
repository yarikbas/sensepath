using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Users;

internal sealed class UserAccounts(UserManager<ApplicationUser> userManager, TimeProvider clock) : IUserAccounts
{
    public async Task<AccountResult> RegisterAsync(NewUser user, IReadOnlyCollection<string> roles, CancellationToken cancellationToken)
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

        var created = await userManager.CreateAsync(entity);
        if (!created.Succeeded)
        {
            return AccountResult.Failure([.. created.Errors.Select(e => e.Code)]);
        }

        var role = await userManager.AddToRolesAsync(entity, roles.Distinct());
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
        if (user?.PasswordHash is null || await userManager.IsLockedOutAsync(user))
        {
            // The same slow work as a real check: the time of the answer must not tell which addresses exist.
            userManager.PasswordHasher.HashPassword(new ApplicationUser(), password);
            return null;
        }

        if (!await userManager.CheckPasswordAsync(user, password))
        {
            await userManager.AccessFailedAsync(user);
            return null;
        }

        await userManager.ResetAccessFailedCountAsync(user);
        return await ToAccountAsync(user);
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

    public async Task<string> CreatePasswordTokenAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByIdAsync(userId.ToString())
            ?? throw new InvalidOperationException($"User {userId} does not exist.");
        var token = await userManager.GeneratePasswordResetTokenAsync(user);
        return WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(token));
    }

    public async Task<AccountResult> SetPasswordAsync(Guid userId, string token, string password, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByIdAsync(userId.ToString());
        if (user is null || !TryDecode(token, out var decoded))
        {
            return AccountResult.Failure();
        }

        // ResetPasswordAsync checks the token first and saves these changes together with the new password.
        user.EmailConfirmed = true;
        user.LockoutEnd = null;
        user.AccessFailedCount = 0;
        var result = await userManager.ResetPasswordAsync(user, decoded, password);
        return result.Succeeded
            ? AccountResult.Success(await ToAccountAsync(user))
            : AccountResult.Failure([.. result.Errors.Select(e => e.Code).Where(c => c.StartsWith("Password", StringComparison.Ordinal))]);
    }

    public async Task<bool> SetBlockedAsync(Guid userId, DateTimeOffset? since, CancellationToken cancellationToken) =>
        // One statement: saving the whole user would fail when the person signs in at the same moment.
        await userManager.Users.Where(u => u.Id == userId)
            .ExecuteUpdateAsync(update => update.SetProperty(u => u.BlockedAt, since), cancellationToken) == 1;

    public async Task DeleteAsync(Guid userId, CancellationToken cancellationToken)
    {
        if (await userManager.FindByIdAsync(userId.ToString()) is { } user && await userManager.DeleteAsync(user) is { Succeeded: false } result)
        {
            throw new InvalidOperationException($"User {userId} was not deleted: {string.Join(", ", result.Errors.Select(e => e.Code))}.");
        }
    }

    private static bool TryDecode(string token, out string decoded)
    {
        try
        {
            decoded = Encoding.UTF8.GetString(WebEncoders.Base64UrlDecode(token));
            return true;
        }
        catch (FormatException)
        {
            decoded = string.Empty;
            return false;
        }
    }

    private async Task<UserAccount> ToAccountAsync(ApplicationUser user) =>
        new(
            user.Id,
            user.Email!,
            user.DisplayName,
            user.PreferredLanguage,
            [.. await userManager.GetRolesAsync(user)],
            user.EmailConfirmed,
            user.BlockedAt is not null);
}
