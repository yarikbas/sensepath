using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.UnitTests.Auth;

internal sealed class InMemoryRefreshTokens : IRefreshTokenRepository
{
    public List<RefreshToken> Items { get; } = [];

    public Task AddAsync(RefreshToken token, CancellationToken cancellationToken)
    {
        Items.Add(token);
        return Task.CompletedTask;
    }

    public Task<RefreshToken?> FindByHashAsync(string tokenHash, CancellationToken cancellationToken) =>
        Task.FromResult(Items.SingleOrDefault(t => t.TokenHash == tokenHash));

    /// <summary>What another request does after this one has read the used token and before it reads the successor.</summary>
    public Action<RefreshToken>? BeforeSuccessorIsRead { get; set; }

    public Task<RefreshToken?> FindByIdAsync(Guid id, CancellationToken cancellationToken)
    {
        var token = Items.SingleOrDefault(t => t.Id == id);
        if (token is not null)
        {
            BeforeSuccessorIsRead?.Invoke(token);
        }

        return Task.FromResult(token);
    }

    public Task<bool> IsFamilyActiveAsync(Guid familyId, DateTimeOffset now, CancellationToken cancellationToken) =>
        Task.FromResult(Items.Any(t => t.FamilyId == familyId && t.IsActive(now)));

    /// <summary>Another request has just used the same token.</summary>
    public bool LoseTheRace { get; set; }

    public Task RevokeFamilyAsync(Guid familyId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        Items.Where(t => t.FamilyId == familyId).ToList().ForEach(t => t.Revoke(now));
        return Task.CompletedTask;
    }

    public Task RevokeAllAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        Items.Where(t => t.UserId == userId).ToList().ForEach(t => t.Revoke(now));
        return Task.CompletedTask;
    }

    public Task SaveChangesAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public Task<bool> TrySaveRotationAsync(CancellationToken cancellationToken) => Task.FromResult(!LoseTheRace);
}

internal sealed class SequentialSecrets : IRefreshTokenSecrets
{
    private int _counter;

    public GeneratedSecret Generate()
    {
        var value = $"secret-{++_counter}";
        return new GeneratedSecret(value, Hash(value));
    }

    public string Hash(string value) => $"hash({value})";
}

internal sealed class RecordingEmailSender : IEmailSender
{
    public List<EmailMessage> Sent { get; } = [];

    public Task SendAsync(EmailMessage message, CancellationToken cancellationToken)
    {
        Sent.Add(message);
        return Task.CompletedTask;
    }
}

internal sealed class FakeUnitOfWork : IUnitOfWork
{
    public List<string> Log { get; } = [];

    public Task<ITransaction> BeginTransactionAsync(CancellationToken cancellationToken)
    {
        Log.Add("begin");
        return Task.FromResult<ITransaction>(new Transaction(Log));
    }

    public Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        Log.Add("save");
        return Task.CompletedTask;
    }

    private sealed class Transaction(List<string> log) : ITransaction
    {
        private bool _committed;

        public Task CommitAsync(CancellationToken cancellationToken)
        {
            _committed = true;
            log.Add("commit");
            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync()
        {
            if (!_committed)
            {
                log.Add("rollback");
            }

            return ValueTask.CompletedTask;
        }
    }
}

internal sealed class RecordingIdentityEvents : IIdentityEvents
{
    public List<UserAccount> Registered { get; } = [];

    public List<Guid> Deleted { get; } = [];

    public List<Guid> Blocked { get; } = [];

    public List<Guid> Unblocked { get; } = [];

    public void UserRegistered(UserAccount account) => Registered.Add(account);

    public void UserRolesChanged(Guid userId, IReadOnlyCollection<string> roles)
    {
    }

    public void UserDeleted(Guid userId) => Deleted.Add(userId);

    public void UserBlocked(Guid userId, DateTimeOffset blockedAt) => Blocked.Add(userId);

    public void UserUnblocked(Guid userId, DateTimeOffset unblockedAt) => Unblocked.Add(userId);
}

/// <summary>Keeps codes as they are; every code works once.</summary>
internal sealed class InMemorySignInCodes : ISignInCodes
{
    public Dictionary<Guid, (Guid? User, string Code)> Items { get; } = [];

    private readonly Dictionary<Guid, (LetterPurpose Purpose, TypedRegistration? Registration)> _about = [];

    public Task<Guid> KeepAsync(Guid? userId, string code, LetterPurpose purpose, TypedRegistration? registration, CancellationToken cancellationToken)
    {
        var id = Guid.NewGuid();
        Items[id] = (userId, code);
        _about[id] = (purpose, registration);
        return Task.FromResult(id);
    }

    public string HashPassword(string password) => $"hash({password})";

    public Task<LetterOwner?> FindSignInAsync(Guid id, CancellationToken cancellationToken) =>
        Task.FromResult(Find(id, LetterPurpose.SignIn));

    public Task RetireAsync(Guid id, CancellationToken cancellationToken)
    {
        Items.Remove(id);
        return Task.CompletedTask;
    }

    public Task<LetterOwner?> TakeAsync(Guid id, string code, LetterPurpose purpose, CancellationToken cancellationToken)
    {
        var owner = Items.TryGetValue(id, out var kept) && kept.Code == code ? Find(id, purpose) : null;
        if (owner is not null)
        {
            Items.Remove(id);
        }

        return Task.FromResult(owner);
    }

    private LetterOwner? Find(Guid id, LetterPurpose purpose) =>
        Items.TryGetValue(id, out var kept) && kept.User is { } user && _about[id].Purpose == purpose
            ? new LetterOwner(user, _about[id].Registration)
            : null;
}
