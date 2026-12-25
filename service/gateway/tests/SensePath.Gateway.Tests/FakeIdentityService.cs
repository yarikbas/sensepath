using System.Collections.Concurrent;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace SensePath.Gateway.Tests;

public sealed record RecordedRequest(string Path, string? Authorization, string? ForwardedFor);

/// <summary>A real HTTP server standing in for the identity service: echoes requests and publishes a JWKS.</summary>
public sealed class FakeIdentityService : IAsyncDisposable
{
    public const string Issuer = "sensepath-identity";
    public const string Audience = "sensepath";

    private readonly WebApplication _app;
    private RsaSecurityKey _activeKey = NewKey();

    public FakeIdentityService()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        _app = builder.Build();
        _app.MapGet("/.well-known/jwks.json", () =>
        {
            JwksRequests++;
            var jwk = JsonWebKeyConverter.ConvertFromRSASecurityKey(new RsaSecurityKey(_activeKey.Rsa.ExportParameters(false)) { KeyId = _activeKey.KeyId });
            jwk.Use = "sig";
            jwk.Alg = SecurityAlgorithms.RsaSha256;
            return Results.Text(System.Text.Json.JsonSerializer.Serialize(new { keys = new[] { jwk } }), "application/json");
        });
        _app.MapGet("/admin/stats", (HttpContext ctx) =>
        {
            Requests.Add(new RecordedRequest(ctx.Request.Path, ctx.Request.Headers.Authorization.FirstOrDefault(), ctx.Request.Headers["X-Forwarded-For"]));
            return ctx.Request.Query["from"] == "tomorrow" ? Results.BadRequest() : Results.Ok(new { path = ctx.Request.Path.Value, query = ctx.Request.QueryString.Value });
        });
        _app.Map("/{**path}", (HttpContext ctx) =>
        {
            Requests.Add(new RecordedRequest(ctx.Request.Path, ctx.Request.Headers.Authorization.FirstOrDefault(), ctx.Request.Headers["X-Forwarded-For"]));
            return Results.Ok(new { path = ctx.Request.Path.Value });
        });
    }

    public ConcurrentBag<RecordedRequest> Requests { get; } = [];

    public int JwksRequests { get; private set; }

    public string BaseAddress { get; private set; } = string.Empty;

    public async Task StartAsync()
    {
        await _app.StartAsync();
        BaseAddress = _app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
    }

    public void RotateKey() => _activeKey = NewKey();

    public string IssueToken(params string[] roles) => IssueToken(_activeKey, roles);

    public static string IssueTokenWithForeignKey() => IssueToken(NewKey(), "user");

    public ValueTask DisposeAsync() => _app.DisposeAsync();

    private static string IssueToken(RsaSecurityKey key, params string[] roles)
    {
        var claims = new List<Claim> { new("sub", Guid.NewGuid().ToString()) };
        claims.AddRange(roles.Select(r => new Claim("role", r)));
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = Audience,
            Subject = new ClaimsIdentity(claims),
            Expires = DateTime.UtcNow.AddMinutes(5),
            SigningCredentials = new SigningCredentials(key, SecurityAlgorithms.RsaSha256),
        });
    }

    private static RsaSecurityKey NewKey() => new(RSA.Create(2048)) { KeyId = Guid.NewGuid().ToString("N") };
}
