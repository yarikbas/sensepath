using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using NSubstitute;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Domain;

namespace SensePath.Identity.UnitTests.Auth;

public class AuthServiceTests
{
    private static readonly UserAccount Alice = new(Guid.NewGuid(), "alice@example.com", "Alice", "uk", [Roles.User]);

    private readonly IUserAccounts _users = Substitute.For<IUserAccounts>();
    private readonly IAccessTokenIssuer _accessTokens = Substitute.For<IAccessTokenIssuer>();
    private readonly InMemoryRefreshTokens _refreshTokens = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero));
    private readonly AuthService _sut;

    public AuthServiceTests()
    {
        _accessTokens.Issue(Arg.Any<UserAccount>())
            .Returns(call => new AccessToken($"jwt-for-{call.Arg<UserAccount>().Id}", _clock.GetUtcNow().AddMinutes(15)));
        _users.FindByIdAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns(Alice);
        _sut = new AuthService(
            _users,
            _accessTokens,
            new SequentialSecrets(),
            _refreshTokens,
            _clock,
            Options.Create(new AuthOptions { RefreshTokenLifetime = TimeSpan.FromDays(30) }));
    }

    [Fact]
    public async Task Register_assigns_user_role_and_returns_tokens()
    {
        var newUser = new NewUser("alice@example.com", "Secret#123", "Alice", "uk");
        _users.RegisterAsync(newUser, Roles.User, Arg.Any<CancellationToken>()).Returns(RegistrationResult.Success(Alice));

        var result = await _sut.RegisterAsync(newUser, CancellationToken.None);

        result.Succeeded.ShouldBeTrue();
        result.Tokens!.AccessToken.ShouldBe($"jwt-for-{Alice.Id}");
        result.Tokens.RefreshToken.ShouldBe("secret-1");
        _refreshTokens.Items.ShouldHaveSingleItem().TokenHash.ShouldBe("hash(secret-1)");
    }

    [Fact]
    public async Task Register_failure_is_reported_with_details()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(RegistrationResult.Failure("DuplicateEmail"));

        var result = await _sut.RegisterAsync(new NewUser("a@b.c", "x", "A", "uk"), CancellationToken.None);

        result.Error.ShouldBe(AuthError.RegistrationFailed);
        result.Details.ShouldBe(["DuplicateEmail"]);
        _refreshTokens.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Login_with_wrong_credentials_fails()
    {
        var result = await _sut.LoginAsync("alice@example.com", "wrong", CancellationToken.None);

        result.Error.ShouldBe(AuthError.InvalidCredentials);
    }

    [Fact]
    public async Task Refresh_rotates_token()
    {
        var login = await LoginAliceAsync();

        var refreshed = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        refreshed.Succeeded.ShouldBeTrue();
        refreshed.Tokens!.RefreshToken.ShouldNotBe(login.RefreshToken);
        _refreshTokens.Items.Count.ShouldBe(2);
        _refreshTokens.Items[0].IsRevoked.ShouldBeTrue();
        _refreshTokens.Items[1].IsActive(_clock.GetUtcNow()).ShouldBeTrue();
    }

    [Fact]
    public async Task Reusing_a_rotated_token_revokes_the_whole_family()
    {
        var login = await LoginAliceAsync();
        var refreshed = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        var reuse = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        reuse.Error.ShouldBe(AuthError.RefreshTokenReused);
        _refreshTokens.Items.ShouldAllBe(t => t.IsRevoked);
        (await _sut.RefreshAsync(refreshed.Tokens!.RefreshToken, CancellationToken.None))
            .Error.ShouldBe(AuthError.RefreshTokenReused);
    }

    [Fact]
    public async Task Expired_refresh_token_is_rejected()
    {
        var login = await LoginAliceAsync();
        _clock.Advance(TimeSpan.FromDays(31));

        var result = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        result.Error.ShouldBe(AuthError.InvalidRefreshToken);
    }

    [Fact]
    public async Task Unknown_refresh_token_is_rejected()
    {
        var result = await _sut.RefreshAsync("does-not-exist", CancellationToken.None);

        result.Error.ShouldBe(AuthError.InvalidRefreshToken);
    }

    [Fact]
    public async Task Refresh_for_deleted_user_is_rejected_and_family_revoked()
    {
        var login = await LoginAliceAsync();
        _users.FindByIdAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns((UserAccount?)null);

        var result = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        result.Error.ShouldBe(AuthError.InvalidRefreshToken);
        _refreshTokens.Items.ShouldAllBe(t => t.IsRevoked);
    }

    [Fact]
    public async Task Logout_revokes_family()
    {
        var login = await LoginAliceAsync();

        await _sut.LogoutAsync(login.RefreshToken, CancellationToken.None);

        _refreshTokens.Items.ShouldAllBe(t => t.IsRevoked);
    }

    private async Task<TokenPair> LoginAliceAsync()
    {
        _users.FindByCredentialsAsync(Alice.Email, "Secret#123", Arg.Any<CancellationToken>()).Returns(Alice);
        var result = await _sut.LoginAsync(Alice.Email, "Secret#123", CancellationToken.None);
        return result.Tokens!;
    }
}
