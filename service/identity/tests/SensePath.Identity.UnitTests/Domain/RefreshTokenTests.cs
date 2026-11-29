using SensePath.Identity.Domain;

namespace SensePath.Identity.UnitTests.Domain;

public class RefreshTokenTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);
    private static readonly Guid UserId = Guid.NewGuid();

    [Fact]
    public void Issue_creates_active_token_in_new_family()
    {
        var token = RefreshToken.Issue(UserId, "hash", Now, TimeSpan.FromDays(30));

        token.UserId.ShouldBe(UserId);
        token.FamilyId.ShouldNotBe(Guid.Empty);
        token.ExpiresAt.ShouldBe(Now.AddDays(30));
        token.IsActive(Now).ShouldBeTrue();
    }

    [Fact]
    public void Token_is_inactive_after_expiry()
    {
        var token = RefreshToken.Issue(UserId, "hash", Now, TimeSpan.FromDays(1));

        token.IsActive(Now.AddDays(1)).ShouldBeFalse();
    }

    [Fact]
    public void Rotate_revokes_current_and_returns_successor_in_same_family()
    {
        var token = RefreshToken.Issue(UserId, "hash-1", Now, TimeSpan.FromDays(30));

        var next = token.Rotate("hash-2", Now.AddMinutes(5), TimeSpan.FromDays(30));

        token.IsActive(Now.AddMinutes(5)).ShouldBeFalse();
        token.ReplacedById.ShouldBe(next.Id);
        next.FamilyId.ShouldBe(token.FamilyId);
        next.IsActive(Now.AddMinutes(5)).ShouldBeTrue();
    }

    [Fact]
    public void Rotating_a_revoked_token_is_rejected()
    {
        var token = RefreshToken.Issue(UserId, "hash-1", Now, TimeSpan.FromDays(30));
        token.Revoke(Now);

        Should.Throw<InvalidOperationException>(() => token.Rotate("hash-2", Now, TimeSpan.FromDays(30)));
    }

    [Fact]
    public void Revoke_is_idempotent_and_keeps_first_revocation_time()
    {
        var token = RefreshToken.Issue(UserId, "hash", Now, TimeSpan.FromDays(30));

        token.Revoke(Now);
        token.Revoke(Now.AddHours(1));

        token.RevokedAt.ShouldBe(Now);
    }
}
