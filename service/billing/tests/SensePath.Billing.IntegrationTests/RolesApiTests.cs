using System.Net;

namespace SensePath.Billing.IntegrationTests;

/// <summary>A subscription is for device users and helpers, the device for its user, the discount for helpers, the prices for admins.</summary>
public sealed class RolesApiTests(BillingApiFactory factory)
{
    [Theory]
    [InlineData("GET", "/account", "user", "helper", "annotator")]
    [InlineData("GET", "/payments", "user", "helper")]
    [InlineData("GET", "/contributions", "helper", "annotator")]
    [InlineData("POST", "/device", "user")]
    [InlineData("PUT", "/admin/prices", "admin")]
    public async Task Only_the_people_a_page_is_for_get_an_answer(string method, string path, params string[] allowed)
    {
        foreach (var role in new[] { "user", "helper", "annotator", "support", "admin" })
        {
            using var request = new HttpRequestMessage(HttpMethod.Parse(method), path) { Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json") };

            var response = await factory.CreateClientFor(null, role).SendAsync(request, TestContext.Current.CancellationToken);

            (response.StatusCode != HttpStatusCode.Forbidden).ShouldBe(allowed.Contains(role), $"{role}: {method} {path}");
        }
    }
}
