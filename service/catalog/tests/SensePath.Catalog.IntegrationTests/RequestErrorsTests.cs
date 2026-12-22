using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using SensePath.Catalog.Api.Endpoints;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>A bad or late request gets a clear refusal, never a server error.</summary>
public sealed class RequestErrorsTests(CatalogApiFactory factory)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<string?> CodeOf(HttpResponseMessage response) =>
        (await response.Content.ReadFromJsonAsync<JsonElement>(Ct)).GetProperty("code").GetString();

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"name":null}""")]
    [InlineData("null")]
    [InlineData("not json")]
    public async Task A_missing_field_is_refused(string body)
    {
        using var content = new StringContent(body, System.Text.Encoding.UTF8, "application/json");

        var response = await factory.CreateClientFor().PostAsync("/datasets", content, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("POST", "/classes", "{bad json")]
    [InlineData("POST", "/classes", "")]
    public async Task A_body_that_cannot_be_read_gets_a_400_with_an_explanation(string method, string path, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };

        var response = await factory.CreateClientFor().SendAsync(request, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        (await response.Content.ReadAsStringAsync(Ct)).ShouldContain("InvalidRequest");
    }

    [Fact]
    public async Task Optional_fields_may_be_left_out()
    {
        var response = await factory.CreateClientFor().PostAsJsonAsync("/datasets", new { name = "Дім" }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.Created);
    }

    [Fact]
    public async Task Text_the_database_cannot_store_is_refused()
    {
        var response = await factory.CreateClientFor().PostAsJsonAsync("/datasets", new { name = "Дім\0" }, Ct);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        (await CodeOf(response)).ShouldBe("InvalidValue");
    }

    [Fact]
    public async Task A_page_number_beyond_every_page_is_empty()
    {
        var user = factory.CreateClientFor();
        await user.PostAsJsonAsync("/datasets", new { name = "Дім" }, Ct);

        var page = await user.GetFromJsonAsync<DatasetPage>($"/datasets?page={int.MaxValue}&pageSize=100", Ct);

        page!.Items.ShouldBeEmpty();
        page.Total.ShouldBe(1);
    }

    [Fact]
    public async Task The_same_class_added_many_times_at_once_is_created_once()
    {
        var user = factory.CreateClientFor();
        var request = new CreateClassRequest($"keys-{Guid.NewGuid():N}"[..20], "Ключі");

        var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => user.PostAsJsonAsync("/classes", request, Ct)));

        answers.Count(a => a.StatusCode == HttpStatusCode.Created).ShouldBe(1);
        answers.Count(a => a.StatusCode == HttpStatusCode.Conflict).ShouldBe(7);
    }
}
