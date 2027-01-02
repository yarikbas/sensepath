using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Billing.Infrastructure.Persistence;

internal sealed class BillingStore(BillingDb db) : IBillingStore
{
    private const int MaxRows = 200;

    private IDbContextTransaction? _ownTransaction;

    public void Record(Guid adminId, string kind, string subject, string? details) => db.Add(AdminAction.Now(TimeProvider.System, adminId, kind, subject, details));

    public async Task<BillingSettings> SettingsAsync(CancellationToken cancellationToken)
    {
        if (await db.Settings.SingleOrDefaultAsync(cancellationToken) is { } settings)
        {
            return settings;
        }

        // The first visitors may come at the same moment: one of them creates the row, the others read it.
        var defaults = BillingSettings.Default;
        await db.Database.ExecuteSqlAsync(
            $"""
            INSERT INTO settings ("Id", "MonthlyCents", "TrialDays", "Currency")
            VALUES ({defaults.Id}, {defaults.MonthlyCents}, {defaults.TrialDays}, {defaults.Currency})
            ON CONFLICT DO NOTHING
            """,
            cancellationToken);
        return await db.Settings.SingleAsync(cancellationToken);
    }

    public async Task LockAccountsAsync(IReadOnlyCollection<Guid> userIds, CancellationToken cancellationToken)
    {
        // The inbox already runs event handlers in its own transaction; only web requests start one here.
        if (db.Database.CurrentTransaction is null)
        {
            _ownTransaction = await db.Database.BeginTransactionAsync(cancellationToken);
        }

        // Always in the same order, so two people who pay for each other never wait for each other forever.
        var ids = userIds.Distinct().ToArray();
        await db.Database.ExecuteSqlAsync($"""SELECT 1 FROM accounts WHERE "UserId" = ANY({ids}) ORDER BY "UserId" FOR UPDATE""", cancellationToken);

        // Someone else may have changed what this request read before it got the lock.
        foreach (var entry in db.ChangeTracker.Entries().Where(e => e.State == EntityState.Unchanged && e.Entity is Account or Payment).ToList())
        {
            await entry.ReloadAsync(cancellationToken);
        }
    }

    public Task<Account?> FindAccountAsync(Guid userId, CancellationToken cancellationToken) =>
        db.Accounts.SingleOrDefaultAsync(a => a.UserId == userId, cancellationToken);

    public Task<Guid?> FindUserIdByEmailAsync(string email, CancellationToken cancellationToken) =>
        db.Accounts.Where(a => a.Email == email).Select(a => (Guid?)a.UserId).FirstOrDefaultAsync(cancellationToken);

    public void Add(Account account) => db.Accounts.Add(account);

    public async Task<(Guid PayerId, Guid BeneficiaryId)?> FindPartiesAsync(Guid paymentId, CancellationToken cancellationToken)
    {
        var parties = await db.Payments.Where(p => p.Id == paymentId).Select(p => new { p.PayerId, p.BeneficiaryId }).SingleOrDefaultAsync(cancellationToken);
        return parties is null ? null : (parties.PayerId, parties.BeneficiaryId);
    }

    public Task<Payment?> FindPaymentAsync(Guid id, CancellationToken cancellationToken) =>
        db.Payments.SingleOrDefaultAsync(p => p.Id == id, cancellationToken);

    public async Task<IReadOnlyList<UnpaidCheckout>> UnpaidAsync(Guid? payerId, DateTimeOffset startedBefore, CancellationToken cancellationToken) =>
        await db.Payments.Where(p => (payerId == null || p.PayerId == payerId) && p.CreatedAt < startedBefore && p.Status == PaymentStatus.Pending)
            .OrderBy(p => p.CreatedAt).Take(MaxRows)
            .Select(p => new UnpaidCheckout(p.Id, p.PayerId, p.BeneficiaryId, p.ProviderReference)).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Payment>> PaidForAsync(Guid beneficiaryId, CancellationToken cancellationToken) =>
        await db.Payments.Where(p => p.BeneficiaryId == beneficiaryId && p.Status == PaymentStatus.Succeeded && p.Kind == PaymentKind.Subscription)
            .OrderBy(p => p.CompletedAt).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<Payment>> PaymentsAsync(Guid userId, CancellationToken cancellationToken) =>
        await db.Payments.Where(p => p.PayerId == userId
                || (p.BeneficiaryId == userId && (p.Status == PaymentStatus.Succeeded || p.Status == PaymentStatus.Refunded)))
            .OrderByDescending(p => p.CreatedAt).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(Payment payment) => db.Payments.Add(payment);

    public Task<bool> ContributionExistsAsync(Guid datasetId, Guid userId, ContributionKind kind, DateTimeOffset earnedAt, CancellationToken cancellationToken) =>
        db.Contributions.AnyAsync(c => c.DatasetId == datasetId && c.UserId == userId && c.Kind == kind && c.EarnedAt == earnedAt, cancellationToken);

    public async Task<IReadOnlyList<Contribution>> ContributionsAsync(Guid userId, CancellationToken cancellationToken) =>
        await db.Contributions.Where(c => c.UserId == userId).OrderByDescending(c => c.EarnedAt).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(Contribution contribution) => db.Contributions.Add(contribution);

    public Task<bool> IsDeletedAsync(Guid userId, CancellationToken cancellationToken) => db.IsDeletedAsync(userId, cancellationToken);

    public async Task DeleteUserAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await db.RememberDeletedAsync(userId, now, cancellationToken);
        await db.Accounts.Where(a => a.UserId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Contributions.Where(c => c.UserId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Payments
            .Where(p => p.PayerId == userId && (p.Status == PaymentStatus.Pending || p.Status == PaymentStatus.Failed))
            .ExecuteDeleteAsync(cancellationToken);
    }

    public async Task SaveAsync(CancellationToken cancellationToken)
    {
        await db.SaveChangesAsync(cancellationToken);
        if (_ownTransaction is not null)
        {
            await _ownTransaction.CommitAsync(cancellationToken);
            await _ownTransaction.DisposeAsync();
            _ownTransaction = null;
        }
    }

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var paid = db.Payments.Where(p => p.Status == PaymentStatus.Succeeded);
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["accounts"] = await db.Accounts.CountAsync(cancellationToken),
            ["paying"] = await db.Accounts.CountAsync(a => a.PaidUntil > now, cancellationToken),
            ["onTrial"] = await db.Accounts.CountAsync(a => a.TrialEndsAt > now && (a.PaidUntil == null || a.PaidUntil <= now), cancellationToken),
            ["revenueCents"] = await paid.SumAsync(p => p.AmountCents - p.RefundedCents, cancellationToken),
            ["refundedCents"] = await db.Payments.SumAsync(p => p.RefundedCents, cancellationToken),
            ["creditsEarnedCents"] = await db.Contributions.SumAsync(c => c.CreditCents, cancellationToken),
            [DeadLetters.Counter] = await db.DeadLettersAsync(cancellationToken),
        };
        var revenue = await paid.Where(p => p.CompletedAt >= since).Select(p => new { At = p.CompletedAt!.Value, Cents = p.AmountCents - p.RefundedCents }).ToListAsync(cancellationToken);
        var credits = await db.Contributions.Where(c => c.EarnedAt >= since).Select(c => new { c.EarnedAt, c.CreditCents }).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["revenueCents"] = [.. revenue.Select(r => (r.At, r.Cents))],
            ["creditsEarnedCents"] = [.. credits.Select(c => (c.EarnedAt, c.CreditCents))],
        });
    }
}
