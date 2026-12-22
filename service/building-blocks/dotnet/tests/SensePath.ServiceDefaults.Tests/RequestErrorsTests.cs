using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace SensePath.ServiceDefaults.Tests;

/// <summary>
/// ASP.NET answers a request it cannot read differently on a developer's computer (an exception, so a 500) and in the
/// cluster (an empty 400). Every service must say the same clear 400 in both.
/// </summary>
public sealed class RequestErrorsTests
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    internal enum Direction
    {
        Left,
        Right,
    }

    internal sealed record Order(string Name, Direction Direction = Direction.Left);

    private static async Task<HttpResponseMessage> SendAsync(string environment, HttpMethod method, string path, HttpContent? content = null)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { EnvironmentName = environment });
        builder.WebHost.UseTestServer();
        builder.Services.AddRequestErrors();
        builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)));
        await using var app = builder.Build();
        app.UseExceptionHandler();
        app.MapPost("/orders", (Order order) => Results.Ok(order));
        app.MapGet("/orders", (int page) => page);
        app.MapGet("/broken", string () => throw new InvalidOperationException("the password is 123"));
        app.MapGet("/too-large", string () => throw new BadHttpRequestException("Request body too large.", StatusCodes.Status413PayloadTooLarge));
        await app.StartAsync(Ct);

        using var request = new HttpRequestMessage(method, path) { Content = content };
        return await app.GetTestClient().SendAsync(request, Ct);
    }

    private static async Task<JsonElement> ProblemOf(HttpResponseMessage response)
    {
        response.Content.Headers.ContentType.ShouldNotBeNull().MediaType.ShouldBe("application/problem+json");
        return await response.Content.ReadFromJsonAsync<JsonElement>(Ct);
    }

    public static TheoryData<string, string> UnreadableBodies
    {
        get
        {
            string[] bodies = ["{bad json", "", "null", "{}", """{"name":"x","direction":"zzz"}""", """{"name":7}"""];
            return [.. bodies.SelectMany(b => new (string, string)[] { ("Development", b), ("Production", b) })];
        }
    }

    [Theory]
    [MemberData(nameof(UnreadableBodies))]
    public async Task A_body_that_cannot_be_read_is_the_callers_mistake(string environment, string body)
    {
        var response = await SendAsync(environment, HttpMethod.Post, "/orders", new StringContent(body, Encoding.UTF8, "application/json"));

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        var problem = await ProblemOf(response);
        problem.GetProperty("status").GetInt32().ShouldBe(400);
        problem.GetProperty("code").GetString().ShouldBe("InvalidRequest");
        var text = problem.GetRawText();
        text.ShouldNotContain("Exception");
        text.ShouldNotContain("Order", Case.Sensitive, "names from our code are not the caller's business");
    }

    [Theory]
    [InlineData("Development")]
    [InlineData("Production")]
    public async Task Other_mistakes_of_the_caller_keep_their_status(string environment)
    {
        var text = await SendAsync(environment, HttpMethod.Post, "/orders", new StringContent("name=x", Encoding.UTF8, "text/plain"));
        text.StatusCode.ShouldBe(HttpStatusCode.UnsupportedMediaType);

        var query = await SendAsync(environment, HttpMethod.Get, "/orders?page=first");
        query.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
        await ProblemOf(query);

        var large = await SendAsync(environment, HttpMethod.Get, "/too-large");
        large.StatusCode.ShouldBe(HttpStatusCode.RequestEntityTooLarge);
        await ProblemOf(large);
    }

    [Theory]
    [InlineData("Development")]
    [InlineData("Production")]
    public async Task Our_own_mistake_stays_a_500_and_tells_nothing(string environment)
    {
        var response = await SendAsync(environment, HttpMethod.Get, "/broken");

        response.StatusCode.ShouldBe(HttpStatusCode.InternalServerError);
        (await ProblemOf(response)).GetRawText().ShouldNotContain("password");
    }

    [Fact]
    public async Task A_good_request_is_not_touched()
    {
        var response = await SendAsync("Development", HttpMethod.Post, "/orders", JsonContent.Create(new { name = "x", direction = "right" }));

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
    }
}
