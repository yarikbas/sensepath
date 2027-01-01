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
    private readonly InMemorySignInCodes _codes = new();
    private readonly RecordingEmailSender _email = new();
    private readonly IRecordedVoice _voice = Substitute.For<IRecordedVoice>();
    private readonly ILetterQuota _letterQuota = Substitute.For<ILetterQuota>();
    private readonly ILoginAttempts _attempts = Substitute.For<ILoginAttempts>();
    private readonly FakeUnitOfWork _unitOfWork = new();
    private readonly RecordingIdentityEvents _events = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero));
    private readonly AuthService _sut;

    public AuthServiceTests()
    {
        _accessTokens.Issue(Arg.Any<UserAccount>())
            .Returns(call => new AccessToken($"jwt-for-{call.Arg<UserAccount>().Id}", _clock.GetUtcNow().AddMinutes(15)));
        _letterQuota.TryTake(Arg.Any<Guid>(), Arg.Any<LetterPurpose>()).Returns(true);
        _letterQuota.TryTakeForAddress(Arg.Any<string>()).Returns(true);
        _attempts.TryStart(Arg.Any<string>(), Arg.Any<string>()).Returns(true);
        _users.BrokenPasswordRulesAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns([]);
        _users.FindByIdAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns(Alice);
        _users.FindByIdAsync(Bob.Id, Arg.Any<CancellationToken>()).Returns(Bob);
        _users.FindByEmailAsync(Alice.Email, Arg.Any<CancellationToken>()).Returns(Alice);
        _users.FindByEmailAsync(Bob.Email, Arg.Any<CancellationToken>()).Returns(Bob);
        _users.ConfirmEmailAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns(Alice);
        _users.ConfirmEmailAsync(Bob.Id, Arg.Any<CancellationToken>()).Returns(Bob with { EmailConfirmed = true });
        _users.BrokenPasswordRulesAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns([]);
        _sut = new AuthService(
            _users,
            _accessTokens,
            new SequentialSecrets(),
            _refreshTokens,
            _codes,
            _email,
            _voice,
            _letterQuota,
            _attempts,
            _unitOfWork,
            _events,
            _clock,
            Options.Create(new AuthOptions
            {
                RefreshTokenLifetime = TimeSpan.FromDays(30),
                AdminEmails = { "Owner@Example.com" },
            }),
            NullLogger<AuthService>.Instance);
    }

    [Fact]
    public async Task Register_assigns_user_role_sends_the_letter_and_issues_no_tokens()
    {
        var newUser = new NewUser("bob@example.com", "Bob", "en", "Secret#123");
        _users.RegisterAsync(newUser, Roles.User, Arg.Any<CancellationToken>()).Returns(AccountResult.Success(Bob));

        var result = await _sut.RegisterAsync(newUser, CancellationToken.None);

        result.Succeeded.ShouldBeTrue();
        _refreshTokens.Items.ShouldBeEmpty();
        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.To.ShouldBe("bob@example.com");
        _codes.Items[result.CodeId].ShouldBe((Bob.Id, SpokenCode.Normalize(WordsIn(letter))));
    }

    [Fact]
    public async Task An_email_from_the_admin_list_registers_as_admin_so_a_new_site_has_its_first_admin()
    {
        var owner = new NewUser("owner@example.com", "Owner", "uk", "Secret#123");
        _users.RegisterAsync(owner, Roles.Admin, Arg.Any<CancellationToken>()).Returns(AccountResult.Success(Bob));

        (await _sut.RegisterAsync(owner, CancellationToken.None)).Succeeded.ShouldBeTrue();

        await _users.Received(1).RegisterAsync(owner, Roles.Admin, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Registration_publishes_UserRegistered_in_the_same_committed_transaction()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Roles.User, Arg.Any<CancellationToken>()).Returns(AccountResult.Success(Bob));

        await _sut.RegisterAsync(new NewUser("bob@example.com", "Bob", "en", "Secret#123"), CancellationToken.None);

        _events.Registered.ShouldBe([Bob]);
        _unitOfWork.Log.ShouldBe(["begin", "save", "commit"]);
    }

    [Fact]
    public async Task Failed_registration_publishes_nothing_and_commits_nothing()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(AccountResult.Failure("DuplicateEmail"));

        await _sut.RegisterAsync(new NewUser("a@b.c", "A", "uk", "Secret#123"), CancellationToken.None);

        _events.Registered.ShouldBeEmpty();
        _unitOfWork.Log.ShouldBe(["begin", "rollback"]);
    }

    [Fact]
    public async Task The_letter_is_written_in_the_users_language()
    {
        var ukrainian = Bob with { PreferredLanguage = "uk" };
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(AccountResult.Success(ukrainian));

        await _sut.RegisterAsync(new NewUser("bob@example.com", "Bob", "uk", "Secret#123"), CancellationToken.None);

        _email.Sent.Single().Subject.ShouldStartWith("Голосовий пароль SensePath: ");
    }

    [Fact]
    public async Task The_letter_repeats_nothing_that_the_person_who_registered_typed()
    {
        // Otherwise anyone could send their own text to a stranger from the SensePath address.
        var spam = Bob with { DisplayName = "You won, visit evil.example" };
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns(AccountResult.Success(spam));

        await _sut.RegisterAsync(new NewUser("bob@example.com", spam.DisplayName, "en", "Secret#123"), CancellationToken.None);

        var letter = _email.Sent.ShouldHaveSingleItem();
        $"{letter.Subject}{letter.TextBody}{letter.HtmlBody}".ShouldNotContain("evil.example");
    }

    [Fact]
    public async Task Registering_a_taken_address_looks_the_same_and_sends_its_owner_a_letter()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(AccountResult.Failure("DuplicateEmail"));

        var result = await _sut.RegisterAsync(new NewUser(Alice.Email, "Stranger", "uk", "Secret#123"), CancellationToken.None);

        result.Succeeded.ShouldBeTrue();
        _email.Sent.ShouldHaveSingleItem().To.ShouldBe(Alice.Email);
        _events.Registered.ShouldBeEmpty();
    }

    [Fact]
    public async Task Register_failure_is_reported_with_details()
    {
        _users.RegisterAsync(Arg.Any<NewUser>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(AccountResult.Failure("InvalidUserName"));

        var result = await _sut.RegisterAsync(new NewUser("a@b.c", "A", "uk", "Secret#123"), CancellationToken.None);

        result.Succeeded.ShouldBeFalse();
        result.Errors.ShouldBe(["InvalidUserName"]);
        _email.Sent.ShouldBeEmpty();
    }

    [Fact]
    public async Task Login_requires_a_letter_before_any_tokens_are_issued()
    {
        var (id, words) = await StartLoginAsync(Alice);
        _refreshTokens.Items.ShouldBeEmpty();
        (await _sut.ConfirmAsync(id, words, CancellationToken.None)).Succeeded.ShouldBeTrue();
    }

    [Fact]
    public async Task Recovery_letters_cannot_sign_in_or_be_exchanged_for_login_letters()
    {
        var (id, words) = await AskForCodeAsync(Alice.Email);
        (await _sut.ConfirmAsync(id, words, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
        (await _sut.ResendLoginAsync(id, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
        _refreshTokens.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Resending_replaces_the_login_letter_and_requires_no_password_storage()
    {
        var (id, words) = await StartLoginAsync(Alice);
        var next = await _sut.ResendLoginAsync(id, CancellationToken.None);
        (await _sut.ConfirmAsync(id, words, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
        (await _sut.ConfirmAsync(next.CodeId, WordsIn(_email.Sent[^1]), CancellationToken.None)).Succeeded.ShouldBeTrue();
    }

    [Fact]
    public async Task The_words_of_the_letter_sign_in_the_browser_that_asked_for_them()
    {
        var (id, words) = await StartLoginAsync(Bob);

        var result = await _sut.ConfirmAsync(id, words, CancellationToken.None);

        result.Tokens!.AccessToken.ShouldBe($"jwt-for-{Bob.Id}");
        await _users.Received(1).ConfirmEmailAsync(Bob.Id, Arg.Any<CancellationToken>());
        (await _sut.ConfirmAsync(id, words, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
    }

    [Fact]
    public async Task The_words_are_useless_in_another_browser()
    {
        var (_, words) = await StartLoginAsync(Alice);
        var (other, _) = await StartLoginAsync(Bob);

        (await _sut.ConfirmAsync(other, words, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
        (await _sut.ConfirmAsync(Guid.NewGuid(), words, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
        _refreshTokens.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Signing_in_with_the_words_leaves_other_devices_signed_in()
    {
        var old = await LoginAliceAsync();
        var (id, words) = await StartLoginAsync(Alice);

        (await _sut.ConfirmAsync(id, words, CancellationToken.None)).Succeeded.ShouldBeTrue();

        (await _sut.RefreshAsync(old.RefreshToken, CancellationToken.None)).Succeeded.ShouldBeTrue();
    }

    [Fact]
    public async Task The_letter_has_no_link()
    {
        await AskForCodeAsync(Alice.Email);

        var letter = _email.Sent.ShouldHaveSingleItem();
        letter.TextBody.ShouldNotContain("http");
        letter.HtmlBody.ShouldNotContain("href");
    }

    [Fact]
    public async Task Setting_a_password_ends_every_older_session_without_signing_in()
    {
        var old = await LoginAliceAsync();
        var (id, words) = await AskForCodeAsync(Alice.Email);
        _users.SetPasswordAsync(Alice.Id, "New-Secret1", Arg.Any<CancellationToken>()).Returns(Alice);

        var result = await _sut.SetPasswordAsync(id, words, "New-Secret1", CancellationToken.None);

        result.Error.ShouldBe(AuthError.None);
        _refreshTokens.Items.ShouldHaveSingleItem();
        (await _sut.RefreshAsync(old.RefreshToken, CancellationToken.None)).Succeeded.ShouldBeFalse();
    }

    [Fact]
    public async Task A_wrong_code_and_a_weak_password_are_told_apart_and_end_no_session()
    {
        await LoginAliceAsync();
        var (id, words) = await AskForCodeAsync(Alice.Email);
        _users.BrokenPasswordRulesAsync("weak", Arg.Any<CancellationToken>()).Returns(["PasswordTooShort"]);

        var weak = await _sut.SetPasswordAsync(id, words, "weak", CancellationToken.None);
        var wrong = await _sut.SetPasswordAsync(id, "зовсім інше", "New-Secret1", CancellationToken.None);

        weak.Error.ShouldBe(AuthError.PasswordRejected);
        weak.Details.ShouldBe(["PasswordTooShort"]);
        wrong.Error.ShouldBe(AuthError.InvalidCode);
        _codes.Items.ShouldContainKey(id, "a weak password does not use up the code");
        _refreshTokens.Items.ShouldAllBe(t => !t.IsRevoked);
    }

    [Theory]
    [InlineData("alice@example.com")] // has a password: forgot it or is locked out
    [InlineData("bob@example.com")] // never finished the registration
    public async Task Anyone_with_an_account_can_ask_for_a_code(string email)
    {
        await _sut.SendCodeAsync(email, CancellationToken.None);

        _email.Sent.ShouldHaveSingleItem().To.ShouldBe(email);
    }

    [Fact]
    public async Task Asking_for_a_code_to_an_unknown_address_looks_the_same_and_sends_nothing()
    {
        var id = (await _sut.SendCodeAsync("nobody@example.com", CancellationToken.None)).CodeId;

        id.ShouldNotBe(Guid.Empty);
        _codes.Items[id].User.ShouldBeNull();
        _email.Sent.ShouldBeEmpty();
    }

    [Fact]
    public async Task A_mailbox_cannot_be_flooded_with_letters()
    {
        _letterQuota.TryTake(Alice.Id, LetterPurpose.Password).Returns(false);

        await _sut.SendCodeAsync(Alice.Email, CancellationToken.None);

        _email.Sent.ShouldBeEmpty();
        _codes.Items.Values.ShouldAllBe(c => c.User == null);
    }

    [Fact]
    public async Task Login_with_wrong_credentials_fails()
    {
        var result = await _sut.LoginAsync("alice@example.com", "wrong", "here", CancellationToken.None);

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
        var second = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);
        var third = await _sut.RefreshAsync(second.Tokens!.RefreshToken, CancellationToken.None);

        var reuse = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        reuse.Error.ShouldBe(AuthError.RefreshTokenReused, "the answer arrived: its token was used");
        _refreshTokens.Items.ShouldAllBe(t => t.IsRevoked);
        (await _sut.RefreshAsync(third.Tokens!.RefreshToken, CancellationToken.None))
            .Error.ShouldBe(AuthError.RefreshTokenReused);
    }

    [Fact]
    public async Task A_page_reloaded_before_the_answer_came_goes_on_with_the_old_token()
    {
        var login = await LoginAliceAsync();
        await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None); // never reaches the page
        _clock.Advance(TimeSpan.FromSeconds(10));
        await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None); // neither does this one
        _clock.Advance(TimeSpan.FromSeconds(10));

        var again = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        again.Succeeded.ShouldBeTrue();
        _refreshTokens.Items.Count(t => t.IsActive(_clock.GetUtcNow())).ShouldBe(1, "the lost answers open nothing");
        (await _sut.RefreshAsync(again.Tokens!.RefreshToken, CancellationToken.None)).Succeeded.ShouldBeTrue();
    }

    [Fact]
    public async Task A_rotated_token_is_theft_once_the_answer_had_time_to_come()
    {
        var login = await LoginAliceAsync();
        await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);
        _clock.Advance(TimeSpan.FromSeconds(61));

        (await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None)).Error.ShouldBe(AuthError.RefreshTokenReused);

        _refreshTokens.Items.ShouldAllBe(t => t.IsRevoked);
    }

    [Fact]
    public async Task A_rotated_token_does_not_bring_back_a_session_that_was_signed_out()
    {
        var login = await LoginAliceAsync();
        var refreshed = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);
        await _sut.LogoutAsync(refreshed.Tokens!.RefreshToken, CancellationToken.None);

        (await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None)).Succeeded.ShouldBeFalse();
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
    public async Task Refresh_that_another_one_overtakes_between_two_reads_ends_no_session()
    {
        var login = await LoginAliceAsync();
        await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);
        RefreshToken? newest = null;
        _refreshTokens.BeforeSuccessorIsRead = unused =>
        {
            newest = _refreshTokens.Items[0].RotateAgain(unused, "newest", _clock.GetUtcNow(), TimeSpan.FromDays(1));
            _refreshTokens.Items.Add(newest);
        };

        var result = await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None);

        result.Error.ShouldBe(AuthError.RefreshInProgress);
        newest!.IsRevoked.ShouldBeFalse();
    }

    [Fact]
    public async Task Letter_brings_a_sound_that_says_its_words()
    {
        byte[] sound = [1, 2, 3];
        IReadOnlyList<string>? said = null;
        _voice.SayPassword("uk", Arg.Do<IReadOnlyList<string>>(words => said = words)).Returns(sound);

        var (_, words) = await AskForCodeAsync(Alice.Email);

        var letter = _email.Sent[^1];
        letter.Attachment.ShouldBe(new EmailAttachment("Послухати слова.mp3", "audio/mpeg", sound));
        string.Join(' ', said!).ShouldBe(words.Trim());
        letter.TextBody.ShouldContain("файл «Послухати слова»");
        letter.HtmlBody.ShouldContain("Послухати слова");
    }

    [Fact]
    public async Task Letter_without_a_voice_for_its_language_promises_no_sound()
    {
        _voice.SayPassword("en", Arg.Any<IReadOnlyList<string>>()).Returns((byte[]?)null);

        await _sut.SendCodeAsync(Bob.Email, CancellationToken.None);

        var letter = _email.Sent[^1];
        letter.Attachment.ShouldBeNull();
        letter.TextBody.ShouldNotContain("Listen to the words");
        letter.HtmlBody.ShouldNotContain("Listen to the words");
    }

    [Fact]
    public async Task Refresh_for_deleted_user_is_rejected_and_family_revoked()
    {
        var login = await LoginAliceAsync();
        _letterQuota.TryTake(Arg.Any<Guid>(), Arg.Any<LetterPurpose>()).Returns(true);
        _letterQuota.TryTakeForAddress(Arg.Any<string>()).Returns(true);
        _attempts.TryStart(Arg.Any<string>(), Arg.Any<string>()).Returns(true);
        _users.BrokenPasswordRulesAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns([]);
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

    /// <summary>The words as a person says them: without the commas of the letter.</summary>
    private static string WordsIn(EmailMessage letter) => letter.Subject[(letter.Subject.IndexOf(':', StringComparison.Ordinal) + 1)..].Replace(",", "", StringComparison.Ordinal);

    private async Task<(Guid Id, string Words)> AskForCodeAsync(string address)
    {
        var id = (await _sut.SendCodeAsync(address, CancellationToken.None)).CodeId;
        return (id, WordsIn(_email.Sent[^1]));
    }

    private async Task<(Guid Id, string Words)> AskForDeletionAsync(UserAccount account)
    {
        var sent = await _sut.SendDeletionCodeAsync(account.Id, CancellationToken.None);
        return (sent.CodeId, WordsIn(_email.Sent[^1]));
    }

    private async Task<(Guid Id, string Words)> StartLoginAsync(UserAccount account)
    {
        _users.FindByCredentialsAsync(account.Email, "Secret#123", Arg.Any<CancellationToken>()).Returns(account);
        var result = await _sut.LoginAsync(account.Email, "Secret#123", "here", CancellationToken.None);
        return (result.CodeId, WordsIn(_email.Sent[^1]));
    }

    private async Task<TokenPair> LoginAliceAsync()
    {
        var (id, words) = await StartLoginAsync(Alice);
        return (await _sut.ConfirmAsync(id, words, CancellationToken.None)).Tokens!;
    }

    [Fact]
    public async Task Deleting_an_account_removes_it_and_records_the_event_in_one_transaction()
    {
        var (id, words) = await AskForDeletionAsync(Alice);

        (await _sut.DeleteAccountAsync(Alice.Id, id, words, CancellationToken.None)).ShouldBe(AuthError.None);

        await _users.Received(1).DeleteAsync(Alice.Id, Arg.Any<CancellationToken>());
        _events.Deleted.ShouldBe([Alice.Id]);
        _unitOfWork.Log.ShouldBe(["begin", "save", "commit"]);
    }

    [Fact]
    public async Task A_letter_for_a_new_password_does_not_delete_the_account()
    {
        var (id, words) = await AskForCodeAsync(Alice.Email);

        (await _sut.DeleteAccountAsync(Alice.Id, id, words, CancellationToken.None)).ShouldBe(AuthError.InvalidCode);

        await _users.DidNotReceive().DeleteAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task The_code_of_another_person_does_not_delete_an_account()
    {
        var (id, words) = await AskForDeletionAsync(Bob);

        (await _sut.DeleteAccountAsync(Alice.Id, id, words, CancellationToken.None)).ShouldBe(AuthError.InvalidCode);

        await _users.DidNotReceive().DeleteAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    private static readonly UserAccount Mallory = new(Guid.NewGuid(), "mallory@example.com", "Mallory", "uk", [Roles.User], EmailConfirmed: true, Blocked: true);

    [Fact]
    public async Task Blocking_an_account_ends_its_sessions_and_unblocking_starts_none()
    {
        _users.FindByCredentialsAsync("alice@example.com", "pw", Arg.Any<CancellationToken>()).Returns(Alice);
        _users.LockAsAdminAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(true);
        _users.LockForTransitionAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns(true);
        _users.SetBlockedAsync(Alice.Id, Arg.Any<DateTimeOffset?>(), Arg.Any<CancellationToken>()).Returns(true);
        await LoginAliceAsync();

        (await _sut.BlockAsync(Bob.Id, Alice.Id, CancellationToken.None)).ShouldBe(AuthError.None);

        await _users.Received(1).SetBlockedAsync(Alice.Id, _clock.GetUtcNow(), Arg.Any<CancellationToken>());
        _refreshTokens.Items.ShouldHaveSingleItem().IsRevoked.ShouldBeTrue();
        // Services holding the person's long-lived credentials (devices, computers) are told to stop.
        _events.Blocked.ShouldHaveSingleItem().ShouldBe(Alice.Id);

        (await _sut.UnblockAsync(Guid.NewGuid(), Alice.Id, CancellationToken.None)).ShouldBe(AuthError.None);

        await _users.Received(1).SetBlockedAsync(Alice.Id, null, Arg.Any<CancellationToken>());
        _refreshTokens.Items.ShouldHaveSingleItem().IsRevoked.ShouldBeTrue();
        _events.Unblocked.ShouldHaveSingleItem().ShouldBe(Alice.Id);
    }

    [Fact]
    public async Task Admin_cannot_block_the_own_account_so_the_site_always_has_an_admin()
    {
        (await _sut.BlockAsync(Alice.Id, Alice.Id, CancellationToken.None)).ShouldBe(AuthError.OwnAccount);

        await _users.DidNotReceive().SetBlockedAsync(Arg.Any<Guid>(), Arg.Any<DateTimeOffset?>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Blocking_an_unknown_account_is_reported()
    {
        _users.LockAsAdminAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(true);
        // LockForTransitionAsync is left returning false (no such row), so the transition stops before it changes
        // anything or emits an event: the clock is read and the state written only once the row is locked.
        (await _sut.BlockAsync(Alice.Id, Guid.NewGuid(), CancellationToken.None)).ShouldBe(AuthError.AccountNotFound);
        (await _sut.UnblockAsync(Guid.NewGuid(), Guid.NewGuid(), CancellationToken.None)).ShouldBe(AuthError.AccountNotFound);

        await _users.DidNotReceive().SetBlockedAsync(Arg.Any<Guid>(), Arg.Any<DateTimeOffset?>(), Arg.Any<CancellationToken>());
        _events.Blocked.ShouldBeEmpty();
        _events.Unblocked.ShouldBeEmpty();
    }

    [Fact]
    public async Task Blocked_person_is_told_so_only_after_the_right_password()
    {
        _users.FindByCredentialsAsync(Mallory.Email, "pw", Arg.Any<CancellationToken>()).Returns(Mallory);

        (await _sut.LoginAsync(Mallory.Email, "pw", "here", CancellationToken.None)).Error.ShouldBe(AuthError.AccountBlocked);
        (await _sut.LoginAsync(Mallory.Email, "wrong", "here", CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCredentials);
        _refreshTokens.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Blocked_person_cannot_get_back_in_through_a_letter()
    {
        _users.FindByIdAsync(Mallory.Id, Arg.Any<CancellationToken>()).Returns(Mallory);
        _users.FindByEmailAsync(Mallory.Email, Arg.Any<CancellationToken>()).Returns(Mallory);

        await _sut.SendCodeAsync(Mallory.Email, CancellationToken.None);
        var before = await _codes.KeepAsync(Mallory.Id, SpokenCode.Normalize("яблуко книга річка"), LetterPurpose.SignIn, null, CancellationToken.None);

        _email.Sent.ShouldBeEmpty();
        (await _sut.ConfirmAsync(before, "яблуко книга річка", CancellationToken.None)).Error.ShouldBe(AuthError.InvalidCode);
        _refreshTokens.Items.ShouldBeEmpty();
    }

    [Fact]
    public async Task Session_that_slipped_through_the_block_ends_at_the_next_refresh()
    {
        _users.FindByCredentialsAsync("alice@example.com", "pw", Arg.Any<CancellationToken>()).Returns(Alice);
        var login = await LoginAliceAsync();
        _users.FindByIdAsync(Alice.Id, Arg.Any<CancellationToken>()).Returns(Alice with { Blocked = true });

        (await _sut.RefreshAsync(login.RefreshToken, CancellationToken.None)).Error.ShouldBe(AuthError.InvalidRefreshToken);

        _refreshTokens.Items.ShouldHaveSingleItem().IsRevoked.ShouldBeTrue();
    }
}
