using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Infrastructure.Email;
using SensePath.Identity.Infrastructure.Events;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Identity.Infrastructure.Tokens;
using SensePath.Identity.Infrastructure.Users;
using SensePath.Messaging;

namespace SensePath.Identity.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddIdentityInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.SectionName));
        services.Configure<AuthOptions>(configuration.GetSection(AuthOptions.SectionName));
        services.Configure<EmailOptions>(configuration.GetSection(EmailOptions.SectionName));
        services.AddSingleton(TimeProvider.System);

        // The history of migrations needs its schema named. In the cluster the database role is called "identity" like the
        // schema of the tables, so PostgreSQL would look for the history there as soon as that schema exists.
        services.AddDbContext<IdentityDb>(options =>
            options.UseNpgsql(
                configuration.GetConnectionString("IdentityDb"),
                postgres => postgres.MigrationsHistoryTable(HistoryRepository.DefaultTableName, "public")));

        services
            .AddIdentityCore<ApplicationUser>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.User.AllowedUserNameCharacters += "!#$%&'*/=?^`{|}~"; // the user name is the email: o'neil@…
                options.Password.RequiredLength = 8;
                options.Password.RequireNonAlphanumeric = false;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
            })
            .AddRoles<IdentityRole<Guid>>()
            .AddEntityFrameworkStores<IdentityDb>()
            .AddDefaultTokenProviders();

        // Links in letters stay valid for 2 days; they also die once a password is set.
        services.Configure<DataProtectionTokenProviderOptions>(o => o.TokenLifespan = TimeSpan.FromDays(2));
        services.AddDataProtection()
            .SetApplicationName("sensepath-identity")
            .PersistKeysToDbContext<IdentityDb>();

        services.AddSingleton<SigningKeys>();
        services.AddSingleton<IAccessTokenIssuer, JwtAccessTokenIssuer>();
        services.AddSingleton<IRefreshTokenSecrets, RefreshTokenSecrets>();
        services.AddScoped<IRefreshTokenRepository, RefreshTokenRepository>();
        services.AddScoped<IUserAccounts, UserAccounts>();
        services.AddScoped<IUserDirectory, UserDirectory>();
        services.AddSingleton<SmtpEmailSender>();
        services.AddSingleton(sp => ActivatorUtilities.CreateInstance<EmailQueue>(sp, sp.GetRequiredService<SmtpEmailSender>()));
        services.AddSingleton<IEmailSender>(sp => sp.GetRequiredService<EmailQueue>());
        services.AddHostedService(sp => sp.GetRequiredService<EmailQueue>());
        services.AddSingleton<ILetterQuota, LetterQuota>();
        services.AddScoped<IUnitOfWork, UnitOfWork>();
        services.AddScoped<IIdentityEvents, IdentityEvents>();
        services.AddEventOutbox<IdentityDb>(configuration);
        services.AddScoped<AuthService>();
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseInitializer>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
