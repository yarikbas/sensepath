using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Domain;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Identity.Infrastructure.Users;

namespace SensePath.Identity.IntegrationTests;

/// <summary>The words of a letter confirm the device; a password can be set only with them.</summary>
public class SpokenCodeFlowTests(IdentityApiFactory factory)
{
    private const string Password = "Password123";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static string NewEmail() => $"code-{Guid.NewGuid():N}@example.com";

    [Fact]
    public async Task Registration_returns_202_and_sends_a_letter_in_ukrainian_without_a_link()
    {
        var email = NewEmail();

        var response = await factory.RegisterOnlyAsync(factory.CreateClient(), email);

        response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        var letter = factory.Mailbox.LettersTo(email).ShouldHaveSingleItem();
        letter.Subject.ShouldStartWith("Голосовий пароль SensePath: ");
        letter.HtmlBody.ShouldNotContain("http");
    }

    [Fact]
    public async Task The_words_confirm_the_device_once_and_sign_in()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var codeId = await IdentityApiFactory.CodeIdAsync(await factory.RegisterOnlyAsync(client, email));
        var words = factory.Mailbox.LastCode(email).ToUpperInvariant() + "."; // as speech recognition writes them

        var confirmed = await ConfirmAsync(client, codeId, words);

        confirmed.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await confirmed.Content.ReadFromJsonAsync<TokenResponse>(Ct))!.AccessToken.ShouldNotBeNullOrEmpty();
        await ShouldBeRefusedAsync(await ConfirmAsync(client, codeId, words));
    }

    [Fact]
    public async Task The_words_work_only_where_they_were_asked_for()
    {
        var client = factory.CreateClient();
        var (email, stranger) = (NewEmail(), NewEmail());
        await factory.RegisterAsync(client, email);
        await factory.RegisterAsync(client, stranger);
        var (codeId, words) = await factory.StartLoginAsync(client, email);
        var (another, _) = await factory.StartLoginAsync(client, stranger);

        await ShouldBeRefusedAsync(await ConfirmAsync(client, another, words));
        await ShouldBeRefusedAsync(await ConfirmAsync(client, Guid.NewGuid(), words));

        (await ConfirmAsync(client, codeId, words)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task After_five_wrong_tries_even_the_right_words_are_refused()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        var (codeId, words) = await factory.StartLoginAsync(client, email);

        for (var i = 0; i < SignInCode.MaxAttempts; i++)
        {
            await ShouldBeRefusedAsync(await ConfirmAsync(client, codeId, "яблуко"));
        }

        await ShouldBeRefusedAsync(await ConfirmAsync(client, codeId, words));
    }

    [Fact]
    public async Task Of_simultaneous_requests_with_the_right_words_one_signs_in()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        var (codeId, words) = await factory.StartLoginAsync(client, email);

        var answers = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => ConfirmAsync(client, codeId, words)));

        answers.Count(a => a.StatusCode == HttpStatusCode.OK).ShouldBe(1);
    }

    [Fact]
    public async Task Old_words_are_refused()
    {
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(clock)));
        var client = app.CreateClient();
        var email = NewEmail();
        var codeId = await IdentityApiFactory.CodeIdAsync(await factory.RegisterOnlyAsync(client, email));

        clock.Advance(TimeSpan.FromMinutes(16));

        await ShouldBeRefusedAsync(await ConfirmAsync(client, codeId, factory.Mailbox.LastCode(email)));
    }

    [Fact]
    public async Task The_words_are_not_readable_in_the_database()
    {
        var email = NewEmail();
        var codeId = await IdentityApiFactory.CodeIdAsync(await factory.RegisterOnlyAsync(factory.CreateClient(), email));

        await using var scope = factory.Services.CreateAsyncScope();
        var kept = await scope.ServiceProvider.GetRequiredService<IdentityDb>().SignInCodes.SingleAsync(c => c.Id == codeId, Ct);

        foreach (var word in factory.Mailbox.LastCode(email).Split(", "))
        {
            kept.CodeHash.ShouldNotContain(word[..4]);
        }
    }

    [Fact]
    public async Task A_registration_password_alone_does_not_open_the_account()
    {
        // The attack: register a stranger's address with a known password and wait until they open the letter.
        var client = factory.CreateClient();
        var email = NewEmail();
        (await client.PostAsJsonAsync("/auth/register", new { email, password = "Attacker123", displayName = "Victim" }, Ct)).EnsureSuccessStatusCode();
        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Accepted);

        await SetPasswordAsync(client, email, Password);

        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task A_weak_password_is_explained_and_the_words_still_work()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);
        var (codeId, words) = await factory.AskForCodeAsync(client, email);

        var weak = await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(codeId, words, "пароль"), Ct);
        weak.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await weak.Content.ReadAsStringAsync(Ct);
        foreach (var rule in new[] { "PasswordTooShort", "PasswordRequiresDigit", "PasswordRequiresLower", "PasswordRequiresUpper" })
        {
            body.ShouldContain(rule);
        }

        (await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(codeId, words, Password), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task A_recovery_letter_cannot_log_in_and_a_reset_invalidates_pending_logins()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        var (login, loginWords) = await factory.StartLoginAsync(client, email);
        var (recovery, words) = await factory.AskForCodeAsync(client, email);
        await ShouldBeRefusedAsync(await ConfirmAsync(client, recovery, words));
        await ShouldBeRefusedAsync(await client.PostAsJsonAsync("/auth/login/resend", new ResendLoginRequest(recovery), Ct));
        await ShouldBeRefusedAsync(await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(login, loginWords, Password), Ct));

        var saved = await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(recovery, words, "Brand-new1"), Ct);
        saved.StatusCode.ShouldBe(HttpStatusCode.NoContent);
        await ShouldBeRefusedAsync(await ConfirmAsync(client, login, loginWords));
    }

    [Fact]
    public async Task A_forgotten_password_is_replaced_and_older_sessions_end()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var old = await factory.RegisterAsync(client, email);

        await SetPasswordAsync(client, email, "Brand-new1");

        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, "Brand-new1")).ShouldBe(HttpStatusCode.Accepted);
        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(old.RefreshToken), Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task The_owner_of_a_locked_account_gets_back_in_through_the_letter()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        for (var i = 0; i < 5; i++)
        {
            await LoginAsync(client, email, "Wrong-pass1");
        }

        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.TooManyRequests);

        await SetPasswordAsync(client, email, "Brand-new1");

        (await LoginAsync(client, email, "Brand-new1")).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task At_most_five_letters_an_hour_go_to_one_address()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);

        for (var i = 0; i < 6; i++)
        {
            await client.PostAsJsonAsync("/auth/code", new SendCodeRequest(email), Ct);
        }

        factory.Mailbox.LettersTo(email).Count.ShouldBe(5);
    }

    [Fact]
    public async Task Asking_for_too_many_letters_is_refused_alike_for_any_address_so_the_last_one_is_kept()
    {
        var client = factory.CreateClient();
        var known = NewEmail();
        await factory.RegisterOnlyAsync(client, known);

        foreach (var (email, allowed) in new[] { (known, 4), (NewEmail(), 5) })
        {
            for (var i = 0; i < allowed; i++)
            {
                (await client.PostAsJsonAsync("/auth/code", new SendCodeRequest(email), Ct)).StatusCode.ShouldBe(HttpStatusCode.Accepted);
            }

            var refused = await client.PostAsJsonAsync("/auth/code", new SendCodeRequest(email), Ct);
            refused.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
            (await refused.Content.ReadAsStringAsync(Ct)).ShouldContain("LetterLimit");
        }

        var registration = await factory.RegisterOnlyAsync(client, known);
        registration.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
    }

    [Fact]
    public async Task Registering_again_lifts_the_block_after_wrong_passwords()
    {
        var client = ClientAt("203.0.113.9");
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        for (var i = 0; i < 6; i++)
        {
            await LoginAsync(client, email, "Wrong-pass1");
        }

        await factory.RegisterAsync(client, email, "Second-pass1");

        (await LoginAsync(client, email, "Second-pass1")).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task Registering_again_replaces_a_lost_letter_and_the_new_password_works()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email, password: "First-pass1");

        await factory.RegisterAsync(client, email, "Second-pass1");

        (await LoginAsync(client, email, "First-pass1")).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, "Second-pass1")).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task Who_registers_again_before_reading_the_letter_gets_the_new_name_and_language()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email, "Olnea");

        var again = await IdentityApiFactory.CodeIdAsync(
            await client.PostAsJsonAsync("/auth/register", new RegisterRequest(email, "Olena", Password, "en"), Ct));
        var next = await IdentityApiFactory.CodeIdAsync(await client.PostAsJsonAsync("/auth/login/resend", new ResendLoginRequest(again), Ct));
        var confirmed = await ConfirmAsync(client, next, factory.Mailbox.LastCode(email));

        factory.Mailbox.LastCode(email).ShouldAllBe(c => c < 128, "the letter is in English");
        client.DefaultRequestHeaders.Authorization = new("Bearer", (await confirmed.Content.ReadFromJsonAsync<TokenResponse>(Ct))!.AccessToken);
        var me = (await client.GetFromJsonAsync<UserResponse>("/users/me", Ct))!;
        (me.DisplayName, me.PreferredLanguage).ShouldBe(("Olena", "en"));
    }

    [Fact]
    public async Task Letters_follow_the_language_of_the_site()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var tokens = await factory.RegisterAsync(client, email);
        (await client.PutAsJsonAsync("/users/me/language", new SetLanguageRequest("en"), Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.AccessToken);

        (await client.PutAsJsonAsync("/users/me/language", new SetLanguageRequest("en"), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await client.PutAsJsonAsync("/users/me/language", new SetLanguageRequest("de"), Ct)).StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await factory.AskForDeletionAsync(client, email)).Words.ShouldAllBe(c => c < 128);
    }

    [Fact]
    public async Task Registering_again_changes_nothing_until_the_words_are_said()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var owner = await factory.RegisterAsync(client, email);

        var stranger = await IdentityApiFactory.CodeIdAsync(await factory.RegisterOnlyAsync(client, email, password: "Attacker123"));
        await ShouldBeRefusedAsync(await ConfirmAsync(client, stranger, "яблуко"));

        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Accepted);
        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(owner.RefreshToken), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task The_owner_who_finishes_the_registration_puts_out_whoever_was_in()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var before = await factory.RegisterAsync(client, email);

        await factory.RegisterAsync(client, email, "Second-pass1");

        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(before.RefreshToken), Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Letters_asked_for_by_a_stranger_do_not_keep_the_owner_out()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        for (var i = 0; i < 6; i++)
        {
            await client.PostAsJsonAsync("/auth/code", new SendCodeRequest(email), Ct);
        }

        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task Wrong_passwords_from_another_place_do_not_lock_the_owner_out()
    {
        var (owner, stranger) = (ClientAt("203.0.113.1"), ClientAt("203.0.113.2"));
        var email = NewEmail();
        await factory.RegisterAsync(owner, email);
        for (var i = 0; i < 5; i++)
        {
            (await LoginAsync(stranger, email, "Wrong-pass1")).ShouldBe(HttpStatusCode.Unauthorized);
        }

        (await LoginAsync(stranger, email, Password)).ShouldBe(HttpStatusCode.TooManyRequests);
        (await LoginAsync(owner, email, Password)).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task Too_many_guesses_are_answered_the_same_for_an_unknown_address()
    {
        var client = ClientAt("203.0.113.3");
        var email = NewEmail();
        for (var i = 0; i < 5; i++)
        {
            (await LoginAsync(client, email, "Wrong-pass1")).ShouldBe(HttpStatusCode.Unauthorized);
        }

        var refused = await client.PostAsJsonAsync("/auth/login", new LoginRequest(email, "Wrong-pass1"), Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        (await refused.Content.ReadAsStringAsync(Ct)).ShouldContain("TooManyAttempts");
    }

    [Fact]
    public async Task When_no_more_letters_may_be_sent_the_last_words_still_work()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        var (id, words) = await factory.StartLoginAsync(client, email);
        for (var i = 0; i < 4; i++)
        {
            id = await IdentityApiFactory.CodeIdAsync(await client.PostAsJsonAsync("/auth/login/resend", new ResendLoginRequest(id), Ct));
            words = factory.Mailbox.LastCode(email);
        }

        var refused = await client.PostAsJsonAsync("/auth/login/resend", new ResendLoginRequest(id), Ct);

        refused.StatusCode.ShouldBe(HttpStatusCode.TooManyRequests);
        (await refused.Content.ReadAsStringAsync(Ct)).ShouldContain("LetterLimit");
        (await ConfirmAsync(client, id, words)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task A_registration_letter_sent_again_still_finishes_the_registration()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterAsync(client, email);
        var again = await IdentityApiFactory.CodeIdAsync(await factory.RegisterOnlyAsync(client, email, password: "Second-pass1"));

        var next = await IdentityApiFactory.CodeIdAsync(await client.PostAsJsonAsync("/auth/login/resend", new ResendLoginRequest(again), Ct));
        (await ConfirmAsync(client, next, factory.Mailbox.LastCode(email))).StatusCode.ShouldBe(HttpStatusCode.OK);

        (await LoginAsync(client, email, "Second-pass1")).ShouldBe(HttpStatusCode.Accepted);
    }

    [Fact]
    public async Task A_weak_password_does_not_tell_whether_the_address_is_taken()
    {
        var client = factory.CreateClient();
        var taken = NewEmail();
        await factory.RegisterAsync(client, taken);

        var answers = new List<string>();
        foreach (var address in new[] { taken, NewEmail() })
        {
            var answer = await factory.RegisterOnlyAsync(client, address, password: "weak");
            answer.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
            var body = await answer.Content.ReadAsStringAsync(Ct);
            answers.Add(body[body.IndexOf("errors", StringComparison.Ordinal)..].Split("traceId")[0]);
        }

        answers[0].ShouldBe(answers[1]);
        answers[0].ShouldContain("PasswordTooShort");
    }

    [Fact]
    public async Task Registration_does_the_same_slow_work_for_a_taken_address()
    {
        var hasher = new CountingHasher();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPasswordHasher<ApplicationUser>>(hasher)));
        var client = app.CreateClient();
        var email = NewEmail();

        await factory.RegisterOnlyAsync(client, email);
        var fresh = hasher.Calls;
        await factory.RegisterOnlyAsync(client, email);

        (hasher.Calls - fresh).ShouldBe(fresh);
    }

    [Fact]
    public async Task A_letter_says_what_its_words_do_and_they_do_nothing_else()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var tokens = await factory.RegisterAsync(client, email);
        factory.Mailbox.LettersTo(email)[^1].TextBody.ShouldContain("завершити реєстрацію");

        var (_, _) = await factory.StartLoginAsync(client, email);
        factory.Mailbox.LettersTo(email)[^1].TextBody.ShouldContain("увійти на сайт");

        var (password, words) = await factory.AskForCodeAsync(client, email);
        factory.Mailbox.LettersTo(email)[^1].TextBody.ShouldContain("задати новий пароль");

        client.DefaultRequestHeaders.Authorization = new("Bearer", tokens.AccessToken);
        await ShouldBeRefusedAsync(await client.PostAsJsonAsync("/users/me/delete", new DeleteAccountRequest(password, words), Ct));

        var (deletion, last) = await factory.AskForDeletionAsync(client, email);
        factory.Mailbox.LettersTo(email)[^1].Subject.ShouldStartWith("Видалення акаунта SensePath: ");
        factory.Mailbox.LettersTo(email)[^1].TextBody.ShouldContain("назавжди видалять");
        await ShouldBeRefusedAsync(await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(deletion, last, Password), Ct));
        await ShouldBeRefusedAsync(await ConfirmAsync(client, deletion, last));
    }

    private HttpClient ClientAt(string address)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add("X-Forwarded-For", address);
        return client;
    }

    [Fact]
    public async Task Asking_for_a_code_does_the_same_slow_work_for_an_unknown_address_and_sends_nothing()
    {
        var hasher = new CountingHasher();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPasswordHasher<ApplicationUser>>(hasher)));
        var client = app.CreateClient();
        var known = NewEmail();
        await factory.RegisterOnlyAsync(client, known);

        var unknown = NewEmail();
        foreach (var address in new[] { known, unknown })
        {
            var before = hasher.Calls;
            (await IdentityApiFactory.CodeIdAsync(await client.PostAsJsonAsync("/auth/code", new SendCodeRequest(address), Ct))).ShouldNotBe(Guid.Empty);
            (hasher.Calls - before).ShouldBe(1);
        }

        factory.Mailbox.LettersTo(unknown).ShouldBeEmpty();
    }

    [Fact]
    public async Task Login_does_the_same_slow_work_whether_or_not_the_account_exists()
    {
        // Otherwise the time of the answer tells which addresses are registered.
        var hasher = new CountingHasher();
        await using var app = factory.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IPasswordHasher<ApplicationUser>>(hasher)));
        var client = app.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email, password: "OtherPass123");

        foreach (var address in new[] { email, NewEmail() })
        {
            var before = hasher.Calls;
            (await LoginAsync(client, address, Password)).ShouldBe(HttpStatusCode.Unauthorized);
            (hasher.Calls - before).ShouldBe(1);
        }
    }

    private static async Task<HttpStatusCode> LoginAsync(HttpClient client, string email, string password) =>
        (await client.PostAsJsonAsync("/auth/login", new LoginRequest(email, password), Ct)).StatusCode;

    private static Task<HttpResponseMessage> ConfirmAsync(HttpClient client, Guid codeId, string words) =>
        client.PostAsJsonAsync("/auth/code/confirm", new ConfirmCodeRequest(codeId, words), Ct);

    private static async Task ShouldBeRefusedAsync(HttpResponseMessage answer)
    {
        answer.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await answer.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidCode");
    }

    private async Task SetPasswordAsync(HttpClient client, string email, string password)
    {
        var (codeId, words) = await factory.AskForCodeAsync(client, email);
        (await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(codeId, words, password), Ct)).StatusCode.ShouldBe(HttpStatusCode.NoContent);
    }

    private sealed class CountingHasher : PasswordHasher<ApplicationUser>
    {
        public int Calls { get; private set; }

        public override string HashPassword(ApplicationUser user, string password)
        {
            Calls++;
            return base.HashPassword(user, password);
        }

        public override PasswordVerificationResult VerifyHashedPassword(ApplicationUser user, string hashedPassword, string providedPassword)
        {
            Calls++;
            return base.VerifyHashedPassword(user, hashedPassword, providedPassword);
        }
    }
}
