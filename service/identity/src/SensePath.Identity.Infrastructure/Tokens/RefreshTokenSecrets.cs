using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.WebUtilities;
using SensePath.Identity.Application.Abstractions;

namespace SensePath.Identity.Infrastructure.Tokens;

/// <summary>256-bit random refresh tokens; only their SHA-256 hash is stored.</summary>
public sealed class RefreshTokenSecrets : IRefreshTokenSecrets
{
    public GeneratedSecret Generate()
    {
        var value = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        return new GeneratedSecret(value, Hash(value));
    }

    public string Hash(string value) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
}
