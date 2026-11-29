namespace SensePath.Identity.Infrastructure.Tokens;

public sealed class JwtOptions
{
    public const string SectionName = "Jwt";

    public string Issuer { get; set; } = "sensepath-identity";

    public string Audience { get; set; } = "sensepath";

    public TimeSpan AccessTokenLifetime { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>PKCS#8 PEM of the RSA signing key. When empty, an ephemeral key is generated (development only).</summary>
    public string? SigningKeyPem { get; set; }
}
