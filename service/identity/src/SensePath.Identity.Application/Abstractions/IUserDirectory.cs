namespace SensePath.Identity.Application.Abstractions;

public sealed record UserPage(IReadOnlyList<UserAccount> Items, int Total, int Page, int PageSize);

public enum SetRolesOutcome
{
    Updated,
    UserNotFound,
    UnknownRole,
}

/// <summary>Administrative access to users (admin and support screens).</summary>
public interface IUserDirectory
{
    Task<UserPage> ListAsync(string? search, int page, int pageSize, CancellationToken cancellationToken);

    Task<SetRolesOutcome> SetRolesAsync(Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken);
}
