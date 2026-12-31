using Microsoft.EntityFrameworkCore;
using SensePath.Billing.Domain;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Billing.Infrastructure.Persistence;

public sealed class BillingDb(DbContextOptions<BillingDb> options) : DbContext(options)
{
    public DbSet<BillingSettings> Settings => Set<BillingSettings>();

    public DbSet<Account> Accounts => Set<Account>();

    public DbSet<Payment> Payments => Set<Payment>();

    public DbSet<Contribution> Contributions => Set<Contribution>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.AddInbox();
        modelBuilder.AddAdminJournal();
        modelBuilder.AddDeletedPeople();

        modelBuilder.Entity<BillingSettings>(s =>
        {
            s.ToTable("settings");
            s.HasKey(x => x.Id);
            s.Property(x => x.Id).ValueGeneratedNever();
            s.Property(x => x.Currency).HasMaxLength(3);
        });

        modelBuilder.Entity<Account>(a =>
        {
            a.ToTable("accounts");
            a.HasKey(x => x.UserId);
            a.Property(x => x.UserId).ValueGeneratedNever();
            a.Property(x => x.Email).HasMaxLength(320);
            a.HasIndex(x => x.Email);
            a.Ignore(x => x.ActiveUntil);
        });

        modelBuilder.Entity<Payment>(p =>
        {
            p.ToTable("payments");
            p.HasKey(x => x.Id);
            p.Property(x => x.Id).ValueGeneratedNever();
            p.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20);
            p.Property(x => x.Status).HasConversion<string>().HasMaxLength(20);
            p.Property(x => x.Currency).HasMaxLength(3);
            p.Property(x => x.FailureReason).HasMaxLength(Payment.MaxReasonLength);
            p.Property(x => x.ProviderReference).HasMaxLength(Payment.MaxReferenceLength);
            p.HasIndex(x => new { x.PayerId, x.CreatedAt });
            p.HasIndex(x => new { x.BeneficiaryId, x.CreatedAt });
            p.Ignore(x => x.IsSponsored);
        });

        modelBuilder.Entity<Contribution>(c =>
        {
            c.ToTable("contributions");
            c.HasKey(x => new { x.DatasetId, x.UserId, x.Kind, x.EarnedAt });
            c.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20);
            c.HasIndex(x => new { x.UserId, x.EarnedAt });
        });
    }
}
