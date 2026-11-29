using System.Security.Cryptography;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;

namespace SensePath.Identity.Infrastructure.Tokens;

/// <summary>Holds the RSA key used to sign access tokens and publishes its public part as a JWKS.</summary>
public sealed class SigningKeys : IDisposable
{
    private readonly RSA _rsa;

    public SigningKeys(IOptions<JwtOptions> options)
    {
        _rsa = RSA.Create(2048);
        if (!string.IsNullOrWhiteSpace(options.Value.SigningKeyPem))
        {
            _rsa.ImportFromPem(options.Value.SigningKeyPem);
        }

        var key = new RsaSecurityKey(_rsa);
        key.KeyId = Base64UrlEncoder.Encode(key.ComputeJwkThumbprint());
        SecurityKey = key;
        Credentials = new SigningCredentials(key, SecurityAlgorithms.RsaSha256);
        IsEphemeral = string.IsNullOrWhiteSpace(options.Value.SigningKeyPem);
    }

    public RsaSecurityKey SecurityKey { get; }

    public SigningCredentials Credentials { get; }

    public bool IsEphemeral { get; }

    public JsonWebKey PublicJwk
    {
        get
        {
            var parameters = _rsa.ExportParameters(includePrivateParameters: false);
            return new JsonWebKey
            {
                Kty = JsonWebAlgorithmsKeyTypes.RSA,
                Use = JsonWebKeyUseNames.Sig,
                Alg = SecurityAlgorithms.RsaSha256,
                Kid = SecurityKey.KeyId,
                N = Base64UrlEncoder.Encode(parameters.Modulus),
                E = Base64UrlEncoder.Encode(parameters.Exponent),
            };
        }
    }

    public void Dispose() => _rsa.Dispose();
}
