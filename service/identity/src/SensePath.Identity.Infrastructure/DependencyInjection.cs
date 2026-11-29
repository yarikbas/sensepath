using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Identity.Infrastructure.Tokens;
using SensePath.Identity.Infrastructure.Users;

namespace SensePath.Identity.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddIdentityInfrastructure(this IServiceCollection services, IConfiguration configuration)
    {
        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.SectionName));
        services.Configure<AuthOptions>(configuration.GetSection(AuthOptions.SectionName));
        services.AddSingleton(TimeProvider.System);

        services.AddDbContext<IdentityDb>(options =>
            options.UseNpgsql(configuration.GetConnectionString("IdentityDb")));

        services
            .AddIdentityCore<ApplicationUser>(options =>
            {
                options.User.RequireUniqueEmail = true;
                options.Password.RequiredLength = 8;
                options.Password.RequireNonAlphanumeric = false;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);
            })
            .AddRoles<IdentityRole<Guid>>()
            .AddEntityFrameworkStores<IdentityDb>();

        services.AddSingleton<SigningKeys>();
        services.AddSingleton<IAccessTokenIssuer, JwtAccessTokenIssuer>();
        services.AddSingleton<IRefreshTokenSecrets, RefreshTokenSecrets>();
        services.AddScoped<IRefreshTokenRepository, RefreshTokenRepository>();
        services.AddScoped<IUserAccounts, UserAccounts>();
        services.AddScoped<IUserDirectory, UserDirectory>();
        services.AddScoped<AuthService>();
        services.AddHostedService<DatabaseInitializer>();
        return services;
    }
}
