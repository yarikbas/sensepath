using SensePath.Billing.Domain;

namespace SensePath.Billing.Application;

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Persistence of the billing service.</summary>
public interface IBillingStore
{
    /// <summary>The settings row, created with the defaults on first use.</summary>
    Task<BillingSettings> SettingsAsync(CancellationToken cancellationToken);

    Task<Account?> FindAccountAsync(Guid userId, CancellationToken cancellationToken);

    Task<Account?> FindAccountByEmailAsync(string email, CancellationToken cancellationToken);

    void Add(Account account);

    Task<Payment?> FindPaymentAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Payments the user made or that were made for them, newest first.</summary>
    Task<IReadOnlyList<Payment>> PaymentsAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Payment payment);

    Task<bool> ContributionExistsAsync(Guid datasetId, Guid userId, ContributionKind kind, CancellationToken cancellationToken);

    Task<IReadOnlyList<Contribution>> ContributionsAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Contribution contribution);

    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}

/// <summary>Where the browser goes to pay: a form posted to the provider's page.</summary>
public sealed record CheckoutForm(string Url, IReadOnlyDictionary<string, string> Fields);

/// <summary>What the provider told us about a payment. <c>Succeeded</c> is null while it is still processing.</summary>
public sealed record PaymentNotice(Guid PaymentId, bool? Succeeded, string? Reason);

/// <summary>A payment provider (LiqPay sandbox, or a fake one for local runs and tests).</summary>
public interface IPaymentProvider
{
    string Name { get; }

    CheckoutForm Checkout(Payment payment, string description);

    /// <summary>Reads the provider's server-to-server callback; null when it is not genuine.</summary>
    PaymentNotice? Read(IReadOnlyDictionary<string, string> form);
}
