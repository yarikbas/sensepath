using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace SensePath.Gateway;

/// <summary>
/// When identity rotates its signing key, the first token signed with the new key would fail
/// against cached keys. This retries validation once with freshly downloaded keys, so users never
/// see a spurious 401 after a rotation.
/// </summary>
internal static class KeyRotation
{
    public static async Task RetryWithFreshKeysAsync(AuthenticationFailedContext context)
    {
        if (context.Exception is not SecurityTokenSignatureKeyNotFoundException || context.Options.ConfigurationManager is null)
        {
            return;
        }

        var header = context.Request.Headers.Authorization.ToString();
        if (!header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        // Let the shared cache catch up in the background, and validate this request with keys fetched now.
        context.Options.ConfigurationManager.RequestRefresh();
        var keys = await context.HttpContext.RequestServices.GetRequiredService<FreshSigningKeys>()
            .GetAsync(context.HttpContext.RequestAborted);

        var parameters = context.Options.TokenValidationParameters.Clone();
        parameters.IssuerSigningKeys = keys;
        var result = await new JsonWebTokenHandler().ValidateTokenAsync(header["Bearer ".Length..].Trim(), parameters);
        if (result.IsValid)
        {
            context.Principal = new System.Security.Claims.ClaimsPrincipal(result.ClaimsIdentity);
            context.Success();
        }
    }
}
