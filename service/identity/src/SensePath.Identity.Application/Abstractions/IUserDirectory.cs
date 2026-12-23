namespace SensePath.Identity.Application.Abstractions;

public sealed record UserPage(IReadOnlyList<UserAccount> Items, int Total, int Page, int PageSize);

/// <summary>User numbers for the admin dashboard.</summary>
public sealed record UserStats(int Users, int Confirmed, IReadOnlyDictionary<string, int> ByRole, IReadOnlyList<DateTimeOffset> RegisteredSince);

public enum SetRolesOutcome
{
    Updated,
    UserNotFound,
    UnknownRole,

    /// <summary>The person would be left without any role.</summary>
    NoRole,

    /// <summary>The account was being changed at the same moment.</summary>
    Conflict,
}

/// <summary>Administrative access to users (admin and support screens).</summary>
public interface IUserDirectory
{
    Task<UserPage> ListAsync(string? search, int page, int pageSize, CancellationToken cancellationToken);

    Task<SetRolesOutcome> SetRolesAsync(Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken);

    /// <summary>
    /// The person's own choice among <c>Roles.SelfChosen</c>. Roles given by an admin are neither added nor taken away.
    /// </summary>
    Task<SetRolesOutcome> ChooseRolesAsync(Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken);

    /// <summary>Counts, users per role and the registration times at or after <paramref name="since"/>.</summary>
    Task<UserStats> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}
