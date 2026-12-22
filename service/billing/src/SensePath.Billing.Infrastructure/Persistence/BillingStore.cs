using Microsoft.EntityFrameworkCore;
using SensePath.Billing.Application;
using SensePath.Billing.Domain;

namespace SensePath.Billing.Infrastructure.Persistence;

internal sealed class BillingStore(BillingDb db) : IBillingStore
{
    private const int MaxRows = 200;

    public async Task<BillingSettings> SettingsAsync(CancellationToken cancellationToken)
    {
        var settings = await db.Settings.SingleOrDefaultAsync(cancellationToken);
        if (settings is null)
        {
            settings = BillingSettings.Default;
            db.Settings.Add(settings);
        }

        return settings;
    }

    public Task<Account?> FindAccountAsync(Guid userId, CancellationToken cancellationToken) =>
        db.Accounts.SingleOrDefaultAsync(a => a.UserId == userId, cancellationToken);

    public Task<Account?> FindAccountByEmailAsync(string email, CancellationToken cancellationToken) =>
        db.Accounts.FirstOrDefaultAsync(a => a.Email == email, cancellationToken);

    public void Add(Account account) => db.Accounts.Add(account);

    public Task<Payment?> FindPaymentAsync(Guid id, CancellationToken cancellationToken) =>
        db.Payments.SingleOrDefaultAsync(p => p.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Payment>> PaymentsAsync(Guid userId, CancellationToken cancellationToken) =>
        await db.Payments.Where(p => p.PayerId == userId || p.BeneficiaryId == userId)
            .OrderByDescending(p => p.CreatedAt).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(Payment payment) => db.Payments.Add(payment);

    public Task<bool> ContributionExistsAsync(Guid datasetId, Guid userId, ContributionKind kind, CancellationToken cancellationToken) =>
        db.Contributions.AnyAsync(c => c.DatasetId == datasetId && c.UserId == userId && c.Kind == kind, cancellationToken);

    public async Task<IReadOnlyList<Contribution>> ContributionsAsync(Guid userId, CancellationToken cancellationToken) =>
        await db.Contributions.Where(c => c.UserId == userId).OrderByDescending(c => c.EarnedAt).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(Contribution contribution) => db.Contributions.Add(contribution);

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        var paid = db.Payments.Where(p => p.Status == PaymentStatus.Succeeded);
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["accounts"] = await db.Accounts.CountAsync(cancellationToken),
            ["paying"] = await db.Accounts.CountAsync(a => a.PaidUntil > now, cancellationToken),
            ["onTrial"] = await db.Accounts.CountAsync(a => a.TrialEndsAt > now && (a.PaidUntil == null || a.PaidUntil <= now), cancellationToken),
            ["devicesSold"] = await db.Accounts.CountAsync(a => a.OwnsDevice, cancellationToken),
            ["revenueCents"] = await paid.SumAsync(p => p.AmountCents, cancellationToken),
            ["creditsEarnedCents"] = await db.Contributions.SumAsync(c => c.CreditCents, cancellationToken),
        };
        var revenue = await paid.Where(p => p.CompletedAt >= since).Select(p => new { At = p.CompletedAt!.Value, p.AmountCents }).ToListAsync(cancellationToken);
        var credits = await db.Contributions.Where(c => c.EarnedAt >= since).Select(c => new { c.EarnedAt, c.CreditCents }).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["revenueCents"] = [.. revenue.Select(r => (r.At, r.AmountCents))],
            ["creditsEarnedCents"] = [.. credits.Select(c => (c.EarnedAt, c.CreditCents))],
        });
    }
}
