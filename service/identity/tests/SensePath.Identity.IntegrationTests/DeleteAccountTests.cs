using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SensePath.Contracts.Common.V1;
using SensePath.Contracts.Identity.V1;
using SensePath.Identity.Api.Endpoints;
using SensePath.Identity.Infrastructure.Persistence;
using SensePath.Messaging;

namespace SensePath.Identity.IntegrationTests;

public sealed class DeleteAccountTests(IdentityApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private async Task<(HttpClient Client, TokenResponse Tokens, string Email, Guid Id)> SignedInAsync()
    {
        var client = factory.CreateClient();
        var email = $"leaving-{Guid.NewGuid():N}@example.com";
        var tokens = await factory.RegisterAsync(client, email);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tokens.AccessToken);
        return (client, tokens, email, (await client.GetFromJsonAsync<UserResponse>("/users/me", Ct))!.Id);
    }

    private static Task<HttpResponseMessage> DeleteAsync(HttpClient client, Guid codeId = default, string? code = null) =>
        client.PostAsJsonAsync("/users/me/delete", new DeleteAccountRequest(codeId, code), Ct);

    private async Task<int> DeletionsAnnouncedAsync(Guid user)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var rows = await scope.ServiceProvider.GetRequiredService<IdentityDb>().Set<OutboxMessage>()
            .Where(m => m.Topic == "identity.user-events" && m.Key == user.ToString()).ToListAsync(Ct);
        return rows.Count(m => EventEnvelope.Parser.ParseFrom(m.Payload).Payload.TryUnpack<UserDeleted>(out var deleted) && deleted.UserId == user.ToString());
    }

    [Fact]
    public async Task Person_deletes_the_account_with_the_words_of_a_letter_and_every_service_is_told()
    {
        var (client, tokens, email, id) = await SignedInAsync();

        var (codeId, words) = await factory.AskForDeletionAsync(client, email);

        (await DeleteAsync(client, codeId, words)).StatusCode.ShouldBe(HttpStatusCode.NoContent);

        (await DeletionsAnnouncedAsync(id)).ShouldBe(1);
        (await client.GetAsync("/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
        (await client.PostAsJsonAsync("/auth/refresh", new RefreshRequest(tokens.RefreshToken), Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
        (await client.PostAsJsonAsync("/auth/login", new LoginRequest(email, "Password123"), Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);

        // The address is free again and gets a new, empty account.
        await factory.RegisterAsync(factory.CreateClient(), email);
    }

    [Theory]
    [InlineData("зовсім інші слова")]
    [InlineData(null)]
    public async Task Open_session_without_the_words_is_not_enough(string? code)
    {
        var (client, _, email, id) = await SignedInAsync();
        var (codeId, _) = await factory.AskForDeletionAsync(client, email);

        var answer = await DeleteAsync(client, codeId, code);

        answer.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await answer.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidCode");
        (await DeletionsAnnouncedAsync(id)).ShouldBe(0);
        (await client.GetAsync("/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Admin_hands_the_role_over_first()
    {
        var admin = await factory.CreateClientWithRoleAsync("admin");

        var answer = await DeleteAsync(admin);

        answer.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await answer.Content.ReadAsStringAsync(Ct)).ShouldContain("OwnAdminRole");
        (await admin.GetAsync("/users/me", Ct)).StatusCode.ShouldBe(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Anonymous_caller_deletes_nothing() =>
        (await DeleteAsync(factory.CreateClient())).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
}
