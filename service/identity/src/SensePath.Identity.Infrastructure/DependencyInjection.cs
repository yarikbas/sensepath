using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Devices.V1;
using SensePath.Contracts.Support.V1;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Application.News;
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
        services.Configure<SiteOptions>(configuration.GetSection(SiteOptions.SectionName));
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

        services.AddLinkKeys(configuration);

        services.AddSingleton<SigningKeys>();
        services.AddSingleton<IAccessTokenIssuer, JwtAccessTokenIssuer>();
        services.AddSingleton<IRefreshTokenSecrets, RefreshTokenSecrets>();
        services.AddScoped<IRefreshTokenRepository, RefreshTokenRepository>();
        services.AddScoped<IUserAccounts, UserAccounts>();
        services.AddScoped<ISignInCodes, SignInCodes>();
        services.AddScoped<IUserDirectory, UserDirectory>();
        services.AddSingleton<SmtpEmailSender>();
        services.AddSingleton(sp => ActivatorUtilities.CreateInstance<EmailQueue>(sp, sp.GetRequiredService<SmtpEmailSender>()));
        services.AddSingleton<IEmailSender>(sp => sp.GetRequiredService<EmailQueue>());
        services.AddHostedService(sp => sp.GetRequiredService<EmailQueue>());
        services.AddSingleton<IRecordedVoice, RecordedVoice>();
        services.AddSingleton<ILetterQuota, LetterQuota>();
        services.AddScoped<IUnitOfWork, UnitOfWork>();
        services.AddScoped<IIdentityEvents, IdentityEvents>();
        services.AddScoped<BlockBackfill>();
        services.AddEventOutbox<IdentityDb>(configuration);
        services.AddEventInbox<IdentityDb>(configuration)
            .Handle<ConfigurationTrained, NewsHandler>()
            .Handle<TicketAnswered, NewsHandler>();
        services.AddScoped<AuthService>();
        services.AddScoped<NewsLetters>();
        services.AddSingleton<MigrationState>();
        services.AddHostedService<DatabaseInitializer>();
        services.AddHealthChecks().AddCheck<MigrationHealthCheck>("migrations", tags: ["ready"]);
        return services;
    }
}
