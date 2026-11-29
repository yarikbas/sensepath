using Microsoft.EntityFrameworkCore;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Domain;

namespace SensePath.Identity.Infrastructure.Persistence;

internal sealed class RefreshTokenRepository(IdentityDb db) : IRefreshTokenRepository
{
    public async Task AddAsync(RefreshToken token, CancellationToken cancellationToken) =>
        await db.RefreshTokens.AddAsync(token, cancellationToken);

    public Task<RefreshToken?> FindByHashAsync(string tokenHash, CancellationToken cancellationToken) =>
        db.RefreshTokens.SingleOrDefaultAsync(t => t.TokenHash == tokenHash, cancellationToken);

    public async Task<IReadOnlyList<RefreshToken>> GetFamilyAsync(Guid familyId, CancellationToken cancellationToken) =>
        await db.RefreshTokens.Where(t => t.FamilyId == familyId).ToListAsync(cancellationToken);

    public Task SaveChangesAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);
}
