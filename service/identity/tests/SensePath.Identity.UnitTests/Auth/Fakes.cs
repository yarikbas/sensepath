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

    public Task<IReadOnlyList<RefreshToken>> GetFamilyAsync(Guid familyId, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<RefreshToken>>(Items.Where(t => t.FamilyId == familyId).ToList());

    public Task SaveChangesAsync(CancellationToken cancellationToken) => Task.CompletedTask;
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

    public bool Fail { get; set; }

    public Task SendAsync(EmailMessage message, CancellationToken cancellationToken)
    {
        if (Fail)
        {
            throw new InvalidOperationException("SMTP is down");
        }

        Sent.Add(message);
        return Task.CompletedTask;
    }
}
