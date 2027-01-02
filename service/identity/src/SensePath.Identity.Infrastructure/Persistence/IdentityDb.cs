using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Users;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Identity.Infrastructure.Persistence;

public sealed class IdentityDb(DbContextOptions<IdentityDb> options)
    : IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>(options), IDataProtectionKeyContext
{
    public DbSet<RefreshToken> RefreshTokens => Set<RefreshToken>();

    public DbSet<SignInCode> SignInCodes => Set<SignInCode>();

    /// <summary>
    /// Keys of ASP.NET Core data protection, which guards the change of a password. Stored in the database so that
    /// every replica (and every restart) has the same ones.
    /// </summary>
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);
        builder.HasDefaultSchema("identity");

        builder.Entity<ApplicationUser>(user =>
        {
            user.Property(u => u.DisplayName).HasMaxLength(100).IsRequired();
            user.Property(u => u.PreferredLanguage).HasMaxLength(16).IsRequired();
            user.Property(u => u.AnnotatorRequest).HasConversion<string>().HasMaxLength(20);
        });

        builder.Entity<DataProtectionKey>().ToTable("data_protection_keys");
        builder.AddOutbox();
        builder.AddInbox();
        builder.AddAdminJournal();

        builder.Entity<SignInCode>(code =>
        {
            code.ToTable("sign_in_codes");
            code.HasKey(c => c.Id);
            code.Property(c => c.Id).ValueGeneratedNever();
            code.Property(c => c.CodeHash).HasMaxLength(256).IsRequired();
            code.Property(c => c.Purpose).HasConversion<string>().HasMaxLength(20);
            code.Property(c => c.PasswordHash).HasMaxLength(256);
            code.Property(c => c.DisplayName).HasMaxLength(100);
            code.Property(c => c.PreferredLanguage).HasMaxLength(16);
            code.HasIndex(c => c.ExpiresAt);
            code.HasOne<ApplicationUser>().WithMany().HasForeignKey(c => c.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<RefreshToken>(token =>
        {
            token.ToTable("refresh_tokens");
            token.HasKey(t => t.Id);
            token.Property(t => t.TokenHash).HasMaxLength(64).IsRequired();
            // Only one of several simultaneous requests may rotate a token.
            token.Property(t => t.RevokedAt).IsConcurrencyToken();
            token.HasIndex(t => t.TokenHash).IsUnique();
            token.HasIndex(t => t.FamilyId);
            token.HasIndex(t => t.UserId);
            token.HasOne<ApplicationUser>().WithMany().HasForeignKey(t => t.UserId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
