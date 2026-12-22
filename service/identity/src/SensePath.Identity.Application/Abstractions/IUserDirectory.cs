namespace SensePath.Identity.Application.Abstractions;

public sealed record UserPage(IReadOnlyList<UserAccount> Items, int Total, int Page, int PageSize);

/// <summary>User numbers for the admin dashboard.</summary>
public sealed record UserStats(int Users, int Confirmed, IReadOnlyDictionary<string, int> ByRole, IReadOnlyList<DateTimeOffset> RegisteredSince);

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

    /// <summary>Counts, users per role and the registration times at or after <paramref name="since"/>.</summary>
    Task<UserStats> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}
