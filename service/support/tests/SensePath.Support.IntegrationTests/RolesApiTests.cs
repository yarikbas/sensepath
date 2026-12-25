using System.Net;

namespace SensePath.Support.IntegrationTests;

/// <summary>Staff answer tickets, everybody else writes them.</summary>
public sealed class RolesApiTests(SupportApiFactory factory)
{
    [Theory]
    [InlineData("GET", "/tickets", "user", "helper", "annotator")]
    [InlineData("POST", "/tickets", "user", "helper", "annotator")]
    [InlineData("GET", "/staff/tickets", "support")]
    [InlineData("GET", "/staff/tickets/history", "support")]
    [InlineData("GET", "/staff/tickets/for-admin", "admin")]
    [InlineData("GET", "/staff/colleagues", "support")]
    [InlineData("GET", "/staff/quick-replies", "support", "admin")]
    [InlineData("POST", "/staff/questions", "support", "admin")]
    [InlineData("GET", "/questions", "user", "helper", "annotator", "support", "admin")]
    [InlineData("GET", "/staff/stats", "support", "admin")]
    public async Task Only_the_people_a_page_is_for_get_an_answer(string method, string path, params string[] allowed)
    {
        foreach (var role in new[] { "user", "helper", "annotator", "support", "admin" })
        {
            using var request = new HttpRequestMessage(HttpMethod.Parse(method), path);

            var response = await factory.CreateClientFor(null, role).SendAsync(request, TestContext.Current.CancellationToken);

            (response.StatusCode != HttpStatusCode.Forbidden).ShouldBe(allowed.Contains(role), $"{role}: {method} {path}");
        }
    }
}
