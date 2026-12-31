using SensePath.Billing.Domain;

namespace SensePath.Billing.Application;

/// <summary>Numbers for the admin dashboard: named counters and timestamped values since a moment (the API sums them per day).</summary>
public sealed record StatsSnapshot(IReadOnlyDictionary<string, long> Counters, IReadOnlyDictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>> Events);

/// <summary>Persistence of the billing service.</summary>
public interface IBillingStore
{
    /// <summary>Remembers in the admin journal what an admin did.</summary>
    void Record(Guid adminId, string kind, string subject, string? details);

    /// <summary>The settings row, created with the defaults on first use.</summary>
    Task<BillingSettings> SettingsAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Whoever changes money first locks the accounts it belongs to, until <see cref="SaveAsync"/>. A second request
    /// or a payment notice waits its turn and then reads the new balance. Accounts and payments read earlier are read again.
    /// </summary>
    Task LockAccountsAsync(IReadOnlyCollection<Guid> userIds, CancellationToken cancellationToken);

    Task<Account?> FindAccountAsync(Guid userId, CancellationToken cancellationToken);

    Task<Guid?> FindUserIdByEmailAsync(string email, CancellationToken cancellationToken);

    void Add(Account account);

    /// <summary>Who pays and for whom (never changes, so it is safe to read before the lock); null when there is no such payment.</summary>
    Task<(Guid PayerId, Guid BeneficiaryId)?> FindPartiesAsync(Guid paymentId, CancellationToken cancellationToken);

    Task<Payment?> FindPaymentAsync(Guid id, CancellationToken cancellationToken);

    /// <summary>Checkouts started before <paramref name="startedBefore"/> that still have no result, the oldest first.</summary>
    /// <param name="payerId">Null: of everybody.</param>
    Task<IReadOnlyList<UnpaidCheckout>> UnpaidAsync(Guid? payerId, DateTimeOffset startedBefore, CancellationToken cancellationToken);

    /// <summary>What was paid for the person's subscription and not given back, the earliest first.</summary>
    Task<IReadOnlyList<Payment>> PaidForAsync(Guid beneficiaryId, CancellationToken cancellationToken);

    /// <summary>Payments the user made, and those that somebody else really paid for them; newest first.</summary>
    Task<IReadOnlyList<Payment>> PaymentsAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Payment payment);

    Task<bool> ContributionExistsAsync(Guid datasetId, Guid userId, ContributionKind kind, DateTimeOffset earnedAt, CancellationToken cancellationToken);

    Task<IReadOnlyList<Contribution>> ContributionsAsync(Guid userId, CancellationToken cancellationToken);

    void Add(Contribution contribution);

    /// <summary>Deletes the account, the contributions and the payments without money of the user, and remembers that the person is gone.</summary>
    Task DeleteUserAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>The person deleted their account not long ago.</summary>
    Task<bool> IsDeletedAsync(Guid userId, CancellationToken cancellationToken);

    Task SaveAsync(CancellationToken cancellationToken);

    /// <summary>Counters and the timestamped events at or after <paramref name="since"/> for the admin dashboard.</summary>
    Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken);
}

/// <summary>A checkout without a result.</summary>
/// <param name="Reference">See <see cref="Payment.ProviderReference"/>.</param>
public sealed record UnpaidCheckout(Guid PaymentId, Guid PayerId, Guid BeneficiaryId, string? Reference);

/// <summary>Where the browser goes to pay: a form posted to the provider's page, or a plain link when there are no fields.</summary>
/// <param name="Reference">The checkout as the provider calls it, if it can be asked about it later.</param>
public sealed record CheckoutForm(string Url, IReadOnlyDictionary<string, string> Fields, string? Reference = null);

public enum PaymentResult
{
    Processing,
    Succeeded,
    Failed,
    Refunded,

    /// <summary>A part of the money went back; <see cref="PaymentNotice.Charged"/> says how much so far.</summary>
    PartlyRefunded,
}

/// <summary>What the payer was really charged.</summary>
public sealed record Charge(long Cents, string Currency);

/// <summary>What the provider told us about a payment. <c>Charged</c> is null only when the provider does not report it.</summary>
/// <param name="Reason">One of <see cref="PaymentFailure"/>.</param>
public sealed record PaymentNotice(Guid PaymentId, PaymentResult Result, string? Reason, Charge? Charged);

/// <summary>What was posted to the callback address: a form (LiqPay, the test page) or any other body, untouched, because a signature covers it.</summary>
public sealed record ProviderCallback(IReadOnlyDictionary<string, string> Form, string Body, IReadOnlyDictionary<string, string> Headers);

/// <summary>A payment provider (Stripe or LiqPay in test mode, or a fake one for local runs and tests).</summary>
public interface IPaymentProvider
{
    string Name { get; }

    /// <summary>True when there is no provider to sign the result, so the signed-in payer reports it.</summary>
    bool PayerReports { get; }

    /// <summary>The smallest sum the provider charges; a discount never leaves less than this to pay.</summary>
    long MinimumCents { get; }

    /// <exception cref="PaymentProviderException">The provider does not answer or refuses.</exception>
    Task<CheckoutForm> CheckoutAsync(Payment payment, string description, CancellationToken cancellationToken);

    /// <summary>Reads the provider's server-to-server callback; null when it is not genuine.</summary>
    PaymentNotice? Read(ProviderCallback callback);

    /// <summary>
    /// Asks the provider about the checkout it calls <paramref name="reference"/>, for a payer who has just come back
    /// from its page. Null when it knows no such checkout, or when it tells the result only through the callback.
    /// </summary>
    /// <exception cref="PaymentProviderException">The provider does not answer or refuses.</exception>
    Task<PaymentNotice?> FindAsync(string reference, CancellationToken cancellationToken);

    /// <summary>
    /// Closes the page of the checkout, so that nobody can pay on it any more, and tells how it ended: maybe the money
    /// came a moment ago. Null when the provider cannot close it.
    /// </summary>
    /// <exception cref="PaymentProviderException">The provider does not answer or refuses.</exception>
    Task<PaymentNotice?> CloseAsync(string reference, CancellationToken cancellationToken);
}
