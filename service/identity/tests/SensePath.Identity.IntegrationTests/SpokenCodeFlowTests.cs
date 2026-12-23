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
        var (codeId, words) = await factory.AskForCodeAsync(client, email);
        var (another, _) = await factory.AskForCodeAsync(client, stranger);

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
        var (codeId, words) = await factory.AskForCodeAsync(client, email);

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
        var (codeId, words) = await factory.AskForCodeAsync(client, email);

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
    public async Task A_password_sent_with_the_registration_does_not_open_the_account()
    {
        // The attack: register a stranger's address with a known password and wait until they open the letter.
        var client = factory.CreateClient();
        var email = NewEmail();
        (await client.PostAsJsonAsync("/auth/register", new { email, password = "Attacker123", displayName = "Victim" }, Ct)).EnsureSuccessStatusCode();
        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Unauthorized);

        await SetPasswordAsync(client, email, Password);

        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task A_weak_password_is_explained_and_the_words_still_work()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var codeId = await IdentityApiFactory.CodeIdAsync(await factory.RegisterOnlyAsync(client, email));
        var words = factory.Mailbox.LastCode(email);

        var weak = await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(codeId, words, "пароль"), Ct);
        weak.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await weak.Content.ReadAsStringAsync(Ct);
        foreach (var rule in new[] { "PasswordTooShort", "PasswordRequiresDigit", "PasswordRequiresLower", "PasswordRequiresUpper" })
        {
            body.ShouldContain(rule);
        }

        (await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(codeId, words, Password), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task A_forgotten_password_is_replaced_and_older_sessions_end()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var old = await factory.RegisterAsync(client, email);

        await SetPasswordAsync(client, email, "Brand-new1");

        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, "Brand-new1")).ShouldBe(HttpStatusCode.OK);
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

        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.Unauthorized);

        await SetPasswordAsync(client, email, "Brand-new1");

        (await LoginAsync(client, email, "Brand-new1")).ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task At_most_five_letters_an_hour_go_to_one_address()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);

        for (var i = 0; i < 6; i++)
        {
            await factory.AskForCodeAsync(client, email);
        }

        factory.Mailbox.LettersTo(email).Count.ShouldBe(5);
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
        await factory.RegisterOnlyAsync(client, email); // no password yet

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
        (await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(codeId, words, password), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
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
