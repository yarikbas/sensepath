using System.Net;
using System.Net.Http.Json;
using SensePath.Identity.Api.Endpoints;

namespace SensePath.Identity.IntegrationTests;

public class EmailConfirmationTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static string NewEmail() => $"confirm-{Guid.NewGuid():N}@example.com";

    [Fact]
    public async Task Registration_returns_202_and_sends_a_letter_in_ukrainian()
    {
        var email = NewEmail();

        var response = await factory.RegisterOnlyAsync(factory.CreateClient(), email);

        response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        var letter = factory.Mailbox.LettersTo(email).ShouldHaveSingleItem();
        letter.Subject.ShouldBe("Підтвердіть пошту для SensePath");
        letter.HtmlBody.ShouldContain("http://localhost:4200/confirm-email?userId=");
    }

    [Fact]
    public async Task Login_before_confirmation_is_forbidden_with_a_machine_readable_code()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);

        var response = await client.PostAsJsonAsync("/auth/login", new LoginRequest(email, "Password123"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Forbidden);
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("\"code\":\"EmailNotConfirmed\"");
    }

    [Fact]
    public async Task Wrong_password_on_an_unconfirmed_account_is_just_unauthorized()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);

        var response = await client.PostAsJsonAsync("/auth/login", new LoginRequest(email, "Wrong-pass1"), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Confirmation_link_signs_in_once_and_then_login_works()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);
        var (userId, token) = factory.Mailbox.LastConfirmationLink(email);

        var confirmed = await client.PostAsJsonAsync("/auth/confirm-email", new ConfirmEmailRequest(userId, token), Ct);
        confirmed.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await confirmed.Content.ReadFromJsonAsync<TokenResponse>(Ct))!.AccessToken.ShouldNotBeNullOrEmpty();

        var again = await client.PostAsJsonAsync("/auth/confirm-email", new ConfirmEmailRequest(userId, token), Ct);
        again.StatusCode.ShouldBe(HttpStatusCode.BadRequest);

        var login = await client.PostAsJsonAsync("/auth/login", new LoginRequest(email, "Password123"), Ct);
        login.StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Theory]
    [InlineData("forged")]
    [InlineData("Zm9yZ2Vk")] // valid base64url, invalid token
    public async Task Forged_tokens_are_rejected(string token)
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);
        var (userId, _) = factory.Mailbox.LastConfirmationLink(email);

        var response = await client.PostAsJsonAsync("/auth/confirm-email", new ConfirmEmailRequest(userId, token), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Resend_sends_a_new_working_link()
    {
        var client = factory.CreateClient();
        var email = NewEmail();
        await factory.RegisterOnlyAsync(client, email);

        var resend = await client.PostAsJsonAsync("/auth/resend-confirmation", new ResendConfirmationRequest(email), Ct);

        resend.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        factory.Mailbox.LettersTo(email).Count.ShouldBe(2);
        var (userId, token) = factory.Mailbox.LastConfirmationLink(email);
        (await client.PostAsJsonAsync("/auth/confirm-email", new ConfirmEmailRequest(userId, token), Ct))
            .StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Resend_for_an_unknown_address_looks_the_same_and_sends_nothing()
    {
        var email = NewEmail();

        var response = await factory.CreateClient()
            .PostAsJsonAsync("/auth/resend-confirmation", new ResendConfirmationRequest(email), Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Accepted);
        factory.Mailbox.LettersTo(email).ShouldBeEmpty();
    }
}
