namespace SensePath.Identity.Application.Abstractions;

public sealed record UserPage(IReadOnlyList<UserAccount> Items, int Total, int Page, int PageSize);

/// <summary>User numbers for the admin dashboard.</summary>
public sealed record UserStats(int Users, int Confirmed, IReadOnlyDictionary<string, int> ByRole, IReadOnlyList<DateTimeOffset> RegisteredSince, int Blocked = 0, int AnnotatorRequests = 0, int FailedEvents = 0);

public enum SetRolesOutcome
{
    Updated,
    UserNotFound,
    UnknownRole,

    /// <summary>The person would be left without any role.</summary>
    NoRole,

    /// <summary>The one who asks is not an admin any more, whatever their token still says.</summary>
    NotAdmin,

    /// <summary>The account was being changed at the same moment.</summary>
    Conflict,
}

/// <summary>Administrative access to users (admin and support screens).</summary>
public interface IUserDirectory
{
    /// <param name="search">Part of the e-mail or the name.</param>
    /// <param name="role">Only people with this role.</param>
    /// <param name="annotatorRequests">Only people who wait for an answer to their request to become an annotator.</param>
    Task<UserPage> ListAsync(string? search, string? role, bool annotatorRequests, int page, int pageSize, CancellationToken cancellationToken);

    /// <summary>What these people are called, by id. Who is not there any more is left out.</summary>
    Task<IReadOnlyDictionary<Guid, string>> NamesAsync(IReadOnlyCollection<Guid> ids, CancellationToken cancellationToken);

    /// <summary>Replaces the roles and writes the difference into the admin journal. The role of an annotator answers the request for it.</summary>
    Task<SetRolesOutcome> SetRolesAsync(Guid adminId, Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken);

    /// <summary>Says no to a request to become an annotator. False when the person does not wait for an answer.</summary>
    Task<bool> DeclineAnnotatorAsync(Guid adminId, Guid userId, CancellationToken cancellationToken);

    /// <summary>
    /// The person's own choice among <c>Roles.SelfChosen</c>. Roles given by an admin are neither added nor taken away.
    /// </summary>
    Task<SetRolesOutcome> ChooseRolesAsync(Guid userId, IReadOnlyCollection<string> roles, CancellationToken cancellationToken);

    /// <summary>Counts, users per role and the registration times at or after <paramref name="since"/>.</summary>
    Task<UserStats> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}
