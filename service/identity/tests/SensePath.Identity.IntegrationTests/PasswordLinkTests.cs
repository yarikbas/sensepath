using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Infrastructure.Users;

namespace SensePath.Identity.IntegrationTests;

/// <summary>The link in a letter is the only way to set a password: for a new account and for a forgotten one.</summary>
public class PasswordLinkTests(IdentityApiFactory factory)
{
    private const string Password = "Password123";

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static string NewEmail() => $"link-{Guid.NewGuid():N}@example.com";

    [Fact]
    public async Task Registration_returns_202_and_sends_a_letter_in_ukrainian()
    {
        var email = NewEmail();

        var response = await factory.RegisterOnlyAsync(factory.CreateClient(), email);

        response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        var letter = factory.Mailbox.LettersTo(email).ShouldHaveSingleItem();
        letter.Subject.ShouldBe("Посилання для входу в SensePath");
        letter.HtmlBody.ShouldContain("http://localhost:4200/set-password?userId=");
    }

    [Fact]
    public async Task A_password_sent_with_the_registration_does_not_open_the_account()
    {
        // The attack: register a stranger's address with a known password and wait until they open the letter.
        var client = factory.CreateClient();
        var email = NewEmail();
        (await client.PostAsJsonAsync("/auth/register", new { email, password = "Attacker123", displayName = "Victim" }, Ct)).EnsureSuccessStatusCode();
        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Unauthorized);

        await SetPasswordFromLetterAsync(client, email, Password);

        (await LoginAsync(client, email, "Attacker123")).ShouldBe(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task The_link_signs_in_once_and_then_login_works()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);
        var (userId, token) = factory.Mailbox.LastLink(email);

        var set = await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(userId, token, Password), Ct);
        set.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await set.Content.ReadFromJsonAsync<TokenResponse>(Ct))!.AccessToken.ShouldNotBeNullOrEmpty();

        var again = await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(userId, token, "Another123"), Ct);
        again.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await again.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidLink");

        (await LoginAsync(client, email, Password)).ShouldBe(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData("forged")]
    [InlineData("Zm9yZ2Vk")] // valid base64url, invalid token
    [InlineData(null)]
    public async Task Forged_links_are_rejected(string? token)
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);
        var (userId, _) = factory.Mailbox.LastLink(email);

        var response = await client.PostAsJsonAsync("/auth/set-password", new { userId, token, password = Password }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidLink");
    }

    [Fact]
    public async Task A_weak_password_is_explained_and_the_link_still_works()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);
        var (userId, token) = factory.Mailbox.LastLink(email);

        var weak = await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(userId, token, "пароль"), Ct);
        weak.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var body = await weak.Content.ReadAsStringAsync(Ct);
        foreach (var rule in new[] { "PasswordTooShort", "PasswordRequiresDigit", "PasswordRequiresLower", "PasswordRequiresUpper" })
        {
            body.ShouldContain(rule);
        }

        await SetPasswordFromLetterAsync(client, email, Password);
    }

    [Fact]
    public async Task A_forgotten_password_is_replaced_and_older_sessions_end()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        var old = await factory.RegisterAsync(client, email);

        (await AskForLinkAsync(client, email)).ShouldBe(HttpStatusCode.Accepted);
        await SetPasswordFromLetterAsync(client, email, "Brand-new1");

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

        await AskForLinkAsync(client, email);
        await SetPasswordFromLetterAsync(client, email, "Brand-new1");

        (await LoginAsync(client, email, "Brand-new1")).ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task At_most_three_letters_an_hour_go_to_one_address()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);

        for (var i = 0; i < 4; i++)
        {
            (await AskForLinkAsync(client, email)).ShouldBe(HttpStatusCode.Accepted);
        }

        factory.Mailbox.LettersTo(email).Count.ShouldBe(3);
    }

    [Fact]
    public async Task Asking_for_a_link_to_an_unknown_address_looks_the_same_and_sends_nothing()
    {
        var email = NewEmail();

        (await AskForLinkAsync(factory.CreateClient(), email)).ShouldBe(HttpStatusCode.Accepted);

        factory.Mailbox.LettersTo(email).ShouldBeEmpty();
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

    private static async Task<HttpStatusCode> AskForLinkAsync(HttpClient client, string email) =>
        (await client.PostAsJsonAsync("/auth/send-link", new SendLinkRequest(email), Ct)).StatusCode;

    private async Task SetPasswordFromLetterAsync(HttpClient client, string email, string password)
    {
        var (userId, token) = factory.Mailbox.LastLink(email);
        (await client.PostAsJsonAsync("/auth/set-password", new SetPasswordRequest(userId, token, password), Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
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
