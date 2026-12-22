using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using NSubstitute;
using SensePath.Identity.Application.Abstractions;
using SensePath.Identity.Application.Auth;
using SensePath.Identity.Domain;

namespace SensePath.Identity.UnitTests.Auth;

public class AuthServiceTests
{
    private static readonly UserAccount Alice = new(Guid.NewGuid(), "alice@example.com", "Alice", "uk", [Roles.User], EmailConfirmed: true);
    private static readonly UserAccount Bob = new(Guid.NewGuid(), "bob@example.com", "Bob", "en", [Roles.User], EmailConfirmed: false);

    private readonly IUserAccounts _users = Substitute.For<IUserAccounts>();
    private readonly IAccessTokenIssuer _accessTokens = Substitute.For<IAccessTokenIssuer>();
    private readonly InMemoryRefreshTokens _refreshTokens = new();
    private readonly RecordingEmailSender _email = new();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly RecordingIdentityEvents _events = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero));
    private readonly AuthService _sut;

    public AuthServiceTests()
    {
        _accessTokens.Issue(Arg.Any<UserAccount>())
            .Returns(call => new AccessToken($"jwt-for-{call.Arg<UserAccount>().Id}", _clock.GetUtcNow().AddMinutes(15)));
        _users.FindByIdAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns(Alice);
        _users.CreateEmailConfirmationTokenAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns("tok+en/1");
        _sut = new AuthService(
            _users,
            _accessTokens,
            new SequentialSecrets(),
            _refreshTokens,
            _email,
            _unitOfWork,
            _events,
            _clock,
            Options.Create(new AuthOptions
            {
                RefreshTokenLifetime = TimeSpan.FromDays(30),
                ConfirmEmailUrl = new Uri("https://app.example/confirm-email"),
                AdminEmails = { "Owner@Example.com" },
            }),
            NullLogger<AuthService>.Instance);
    }

    [Fact]
    public async Task Register_assigns_user_role_sends_confirmation_letter_and_issues_no_tokens()
    {
        var newUser = new NewUser("bob@example.com", "Secret#123", "Bob", "en");
        _users.RegisterAsync(newUser, Roles.User, Arg.Any<CancellationToken>()).Returns(RegistrationResult.Success(Bob));

        var result = await _sut.RegisterAsync(newUser, CancellationToken.None);

        result.Succeeded.ShouldBeTrue();
        _refreshTokens.Items.ShouldBeEmpty();
        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.To.ShouldBe("bob@example.com");
        letter.TextBody.ShouldContain($"https://app.example/confirm-email?userId={Bob.Id}&token=tok%2Ben%2F1");
    }

    [Fact]
    public async Task An_email_from_the_admin_list_registers_as_admin_so_a_new_site_has_its_first_admin()
    {
        var owner = new NewUser("owner@example.com", "Secret#123", "Owner", "uk");
        _users.RegisterAsync(owner, Roles.Admin, Arg.Any<CancellationToken>()).Returns(RegistrationResult.Success(Bob));

        (await _sut.RegisterAsync(owner, CancellationToken.None)).Succeeded.ShouldBeTrue();

        await _users.Received(1).RegisterAsync(owner, Roles.Admin, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Registration_publishes_UserRegistered_in_the_same_committed_transaction()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Roles.User, Arg.Any<CancellationToken>()).Returns(RegistrationResult.Success(Bob));

        await _sut.RegisterAsync(new NewUser("bob@example.com", "Secret#123", "Bob", "en"), CancellationToken.None);

        _events.Registered.ShouldBe([Bob]);
        _unitOfWork.Log.ShouldBe(["begin", "save", "commit"]);
    }

    [Fact]
    public async Task Failed_registration_publishes_nothing_and_commits_nothing()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(RegistrationResult.Failure("DuplicateEmail"));

        await _sut.RegisterAsync(new NewUser("a@b.c", "x", "A", "uk"), CancellationToken.None);

        _events.Registered.ShouldBeEmpty();
        _unitOfWork.Log.ShouldBe(["begin", "rollback"]);
    }

    [Fact]
    public async Task Confirmation_letter_is_written_in_the_users_language()
    {
        var ukrainian = Bob with { PreferredLanguage = "uk" };
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(RegistrationResult.Success(ukrainian));

        await _sut.RegisterAsync(new NewUser("bob@example.com", "Secret#123", "Bob", "uk"), CancellationToken.None);

        _email.Sent.Single().Subject.ShouldContain("Підтвердіть");
    }

    [Fact]
    public async Task Registration_still_succeeds_when_the_letter_cannot_be_sent()
    {
        _email.Fail = true;
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(RegistrationResult.Success(Bob));

        var result = await _sut.RegisterAsync(new NewUser("bob@example.com", "Secret#123", "Bob", "en"), CancellationToken.None);

        result.Succeeded.ShouldBeTrue(); // the person can ask to resend the letter
    }

    [Fact]
    public async Task Register_failure_is_reported_with_details()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(RegistrationResult.Failure("DuplicateEmail"));

        var result = await _sut.RegisterAsync(new NewUser("a@b.c", "x", "A", "uk"), CancellationToken.None);

        result.Succeeded.ShouldBeFalse();
        result.Errors.ShouldBe(["DuplicateEmail"]);
        _email.Sent.ShouldBeEmpty();
    }

    [Fact]
    public async Task Login_with_unconfirmed_email_is_rejected_without_tokens()
    {
        _users.FindByCredentialsAsync(Bob.Email, "Secret#123", Arg.Any<CancellationToken>()).Returns(Bob);

        var result = await _sut.LoginAsync(Bob.Email, "Secret#123", CancellationToken.None);

        result.Error.ShouldBe(AuthError.EmailNotConfirmed);
        _refreshTokens.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Confirming_the_email_signs_the_person_in()
    {
        _users.ConfirmEmailAsync(Bob.Id, "tok+en/1", Arg.Any<CancellationToken>()).Returns(Bob with { EmailConfirmed = true });

        var result = await _sut.ConfirmEmailAsync(Bob.Id, "tok+en/1", CancellationToken.None);

        result.Succeeded.ShouldBeTrue();
        _refreshTokens.Items.ShouldHaveSingleItem();
    }

    [Fact]
    public async Task Invalid_confirmation_token_is_rejected()
    {
        var result = await _sut.ConfirmEmailAsync(Bob.Id, "forged", CancellationToken.None);

        result.Error.ShouldBe(AuthError.InvalidConfirmationToken);
    }

    [Fact]
    public async Task Resend_sends_a_new_letter_to_an_unconfirmed_account()
    {
        _users.FindByEmailAsync(Bob.Email, Arg.Any<CancellationToken>()).Returns(Bob);

        await _sut.ResendConfirmationAsync(Bob.Email, CancellationToken.None);

        _email.Sent.ShouldHaveSingleItem().To.ShouldBe(Bob.Email);
    }

    [Theory]
    [InlineData("alice@example.com")] // already confirmed
    [InlineData("nobody@example.com")] // unknown: answer looks the same, nothing is sent
    public async Task Resend_does_nothing_for_confirmed_or_unknown_accounts(string email)
    {
        _users.FindByEmailAsync(Alice.Email, Arg.Any<CancellationToken>()).Returns(Alice);

        await _sut.ResendConfirmationAsync(email, CancellationToken.None);

        _email.Sent.ShouldBeEmpty();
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
    public async Task Refresh_that_lost_a_race_is_told_apart_from_theft()
    {
        var login = await LoginAliceAsync();
        _refreshTokens.LoseTheRace = true;

        var result = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        result.Error.ShouldBe(AuthError.RefreshInProgress);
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
