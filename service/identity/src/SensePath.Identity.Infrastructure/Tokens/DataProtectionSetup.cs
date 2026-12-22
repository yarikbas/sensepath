using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using SensePath.Identity.Infrastructure.Persistence;

namespace SensePath.Identity.Infrastructure.Tokens;

/// <summary>
/// The keys behind the links in letters. They live in the database, so a link works after a restart, and are encrypted
/// with a certificate that is not there: a stolen copy of the database is not enough to make a link.
/// </summary>
public static class DataProtectionSetup
{
    /// <summary>PEM of the certificate, and of its private key. Without them the keys are stored readable (development only).</summary>
    public const string CertificateSetting = "DataProtection:CertificatePem";
    private const string KeySetting = "DataProtection:KeyPem";

    internal static void AddLinkKeys(this IServiceCollection services, IConfiguration configuration)
    {
        var protection = services.AddDataProtection()
            .SetApplicationName("sensepath-identity")
            .PersistKeysToDbContext<IdentityDb>();
        if (configuration[CertificateSetting] is { Length: > 0 } certificate)
        {
            protection.ProtectKeysWithCertificate(X509Certificate2.CreateFromPem(certificate, configuration[KeySetting]));
        }
    }

    /// <summary>
    /// The framework reads the keys while the host starts: before migrations have made the table, or have deleted readable
    /// keys. DatabaseInitializer reads them after the migrations instead. Call it last: every AddAuthentication and
    /// AddDataProtection registers the early reader again.
    /// </summary>
    public static void ReadLinkKeysAfterMigrations(this IServiceCollection services)
    {
        ArgumentNullException.ThrowIfNull(services);
        foreach (var early in services.Where(s => s.ServiceType == typeof(IHostedService) && s.ImplementationType?.Assembly == typeof(DataProtectionOptions).Assembly).ToList())
        {
            services.Remove(early);
        }
    }
}
