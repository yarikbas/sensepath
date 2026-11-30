using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Infrastructure.Tokens;

namespace SensePath.Identity.UnitTests.Tokens;

public class TokenTests
{
    private static readonly UserAccount User = new(Guid.NewGuid(), "a@example.com", "Alice", "uk", ["user", "annotator"], EmailConfirmed: true);

    [Fact]
    public async Task Access_token_is_signed_and_carries_identity_and_roles()
    {
        var options = Options.Create(new JwtOptions { Issuer = "iss", Audience = "aud", AccessTokenLifetime = TimeSpan.FromMinutes(15) });
        using var keys = new SigningKeys(options);
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var issuer = new JwtAccessTokenIssuer(keys, options, clock);

        var token = issuer.Issue(User);

        token.ExpiresAt.ShouldBe(clock.GetUtcNow().AddMinutes(15));
        var validation = await new JsonWebTokenHandler().ValidateTokenAsync(token.Value, new TokenValidationParameters
        {
            ValidIssuer = "iss",
            ValidAudience = "aud",
            IssuerSigningKey = new JsonWebKey(System.Text.Json.JsonSerializer.Serialize(keys.PublicJwk)),
        });
        validation.IsValid.ShouldBeTrue(validation.Exception?.Message);
        var jwt = (JsonWebToken)validation.SecurityToken;
        jwt.Subject.ShouldBe(User.Id.ToString());
        jwt.GetClaim("lang").Value.ShouldBe("uk");
        jwt.Claims.Where(c => c.Type == "role").Select(c => c.Value).ShouldBe(["user", "annotator"], ignoreOrder: true);
    }

    [Fact]
    public void Refresh_secrets_are_random_and_hash_is_deterministic()
    {
        var secrets = new RefreshTokenSecrets();

        var a = secrets.Generate();
        var b = secrets.Generate();

        a.Value.ShouldNotBe(b.Value);
        a.Value.Length.ShouldBeGreaterThanOrEqualTo(43);
        secrets.Hash(a.Value).ShouldBe(a.Hash);
        a.Hash.ShouldNotContain(a.Value);
    }
}
