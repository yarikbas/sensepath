using SensePath.Billing.Domain;

namespace SensePath.Billing.Application;

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Persistence of the billing service.</summary>
public interface IBillingStore
{
    /// <summary>The settings row, created with the defaults on first use.</summary>
    Task<BillingSettings> SettingsAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Whoever changes money first locks the accounts it belongs to, until <see cref="SaveAsync"/>. A second request
    /// or a payment notice waits its turn and then reads the new balance. Call it before reading the accounts or payments.
    /// </summary>
    Task LockAccountsAsync(IReadOnlyCollection<Guid> userIds, CancellationToken cancellationToken);

    Task<Account?> FindAccountAsync(Guid userId, CancellationToken cancellationToken);

    Task<Guid?> FindUserIdByEmailAsync(string email, CancellationToken cancellationToken);

    void Add(Account account);

    /// <summary>Who pays and for whom (never changes, so it is safe to read before the lock); null when there is no such payment.</summary>
    Task<(Guid PayerId, Guid BeneficiaryId)?> FindPartiesAsync(Guid paymentId, CancellationToken cancellationToken);

    Task<Payment?> FindPaymentAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>The payer's checkouts started before <paramref name="startedBefore"/> that still have no result.</summary>
    Task<IReadOnlyList<Payment>> UnpaidAsync(Guid payerId, DateTimeOffset startedBefore, CancellationToken cancellationToken);

    /// <summary>Payments the user made or that were made for them, newest first.</summary>
    Task<IReadOnlyList<Payment>> PaymentsAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Payment payment);

    Task<bool> ContributionExistsAsync(Guid datasetId, Guid userId, ContributionKind kind, CancellationToken cancellationToken);

    Task<IReadOnlyList<Contribution>> ContributionsAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Contribution contribution);

    /// <summary>Deletes the account, the contributions and the payments without money of the user.</summary>
    Task DeleteUserAsync(Guid userId, CancellationToken cancellationToken);

    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}

/// <summary>Where the browser goes to pay: a form posted to the provider's page.</summary>
public sealed record CheckoutForm(string Url, IReadOnlyDictionary<string, string> Fields);

public enum PaymentResult
{
    Processing,
    Succeeded,
    Failed,
    Refunded,
}

/// <summary>What the payer was really charged.</summary>
public sealed record Charge(long Cents, string Currency);

/// <summary>What the provider told us about a payment. <c>Charged</c> is null only when the provider does not report it.</summary>
public sealed record PaymentNotice(Guid PaymentId, PaymentResult Result, string? Reason, Charge? Charged);

/// <summary>A payment provider (LiqPay sandbox, or a fake one for local runs and tests).</summary>
public interface IPaymentProvider
{
    string Name { get; }

    /// <summary>True when there is no provider to sign the result, so the signed-in payer reports it.</summary>
    bool PayerReports { get; }

    CheckoutForm Checkout(Payment payment, string description);

    /// <summary>Reads the provider's server-to-server callback; null when it is not genuine.</summary>
    PaymentNotice? Read(IReadOnlyDictionary<string, string> form);
}
