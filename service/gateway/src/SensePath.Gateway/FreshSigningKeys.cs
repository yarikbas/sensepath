using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Tokens;

namespace SensePath.Gateway;

/// <summary>
/// Downloads identity's JWKS on demand when a token carries an unknown key id.
/// The <see cref="ConfigurationManager{T}"/> cache refreshes in the background (it returns the old
/// keys while refreshing), so after a key rotation we fetch and wait here instead.
/// At most one download per <c>minInterval</c>: tokens with made-up key ids cannot flood identity.
/// </summary>
internal sealed class FreshSigningKeys(string jwksUrl, IDocumentRetriever documents, TimeProvider clock, TimeSpan minInterval) : IDisposable
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private ICollection<SecurityKey>? _keys;
    private DateTimeOffset _fetchedAt;

    public async Task<ICollection<SecurityKey>> GetAsync(CancellationToken cancellationToken)
    {
        await _gate.WaitAsync(cancellationToken);
        try
        {
            var now = clock.GetUtcNow();
            if (_keys is null || now - _fetchedAt >= minInterval)
            {
                var configuration = await new JwksConfigurationRetriever().GetConfigurationAsync(jwksUrl, documents, cancellationToken);
                _keys = configuration.SigningKeys;
                _fetchedAt = now;
            }

            return _keys;
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Dispose() => _gate.Dispose();
}
