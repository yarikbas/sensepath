using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Users;

internal sealed class UserAccounts(UserManager<ApplicationUser> userManager, TimeProvider clock) : IUserAccounts
{
    public async Task<RegistrationResult> RegisterAsync(NewUser user, string initialRole, CancellationToken cancellationToken)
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
            return RegistrationResult.Failure([.. created.Errors.Select(e => e.Code)]);
        }

        var role = await userManager.AddToRoleAsync(entity, initialRole);
        if (!role.Succeeded)
        {
            await userManager.DeleteAsync(entity);
            return RegistrationResult.Failure([.. role.Errors.Select(e => e.Code)]);
        }

        return RegistrationResult.Success(await ToAccountAsync(entity));
    }

    public async Task<UserAccount?> FindByCredentialsAsync(string email, string password, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByEmailAsync(email);
        if (user is null || await userManager.IsLockedOutAsync(user))
        {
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

    public async Task<string> CreateEmailConfirmationTokenAsync(Guid userId, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByIdAsync(userId.ToString())
            ?? throw new InvalidOperationException($"User {userId} does not exist.");
        var token = await userManager.GenerateEmailConfirmationTokenAsync(user);
        return WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(token));
    }

    public async Task<UserAccount?> ConfirmEmailAsync(Guid userId, string token, CancellationToken cancellationToken)
    {
        var user = await userManager.FindByIdAsync(userId.ToString());
        if (user is null)
        {
            return null;
        }

        if (user.EmailConfirmed)
        {
            // A second click on the same link: the token is no longer valid, but the person did own the address.
            return null;
        }

        string decoded;
        try
        {
            decoded = Encoding.UTF8.GetString(WebEncoders.Base64UrlDecode(token));
        }
        catch (FormatException)
        {
            return null;
        }

        var result = await userManager.ConfirmEmailAsync(user, decoded);
        return result.Succeeded ? await ToAccountAsync(user) : null;
    }

    private async Task<UserAccount> ToAccountAsync(ApplicationUser user) =>
        new(
            user.Id,
            user.Email!,
            user.DisplayName,
            user.PreferredLanguage,
            [.. await userManager.GetRolesAsync(user)],
            user.EmailConfirmed);
}
