using Microsoft.AspNetCore.Identity;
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

    private async Task<UserAccount> ToAccountAsync(ApplicationUser user) =>
        new(user.Id, user.Email!, user.DisplayName, user.PreferredLanguage, [.. await userManager.GetRolesAsync(user)]);
}
