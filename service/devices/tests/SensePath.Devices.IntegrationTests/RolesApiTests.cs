using System.Net;

namespace SensePath.Devices.IntegrationTests;

/// <summary>Only people who use a device have settings, devices and packages.</summary>
public sealed class RolesApiTests(DevicesApiFactory factory)
{
    [Theory]
    [InlineData("GET", "/config", "user")]
    [InlineData("GET", "/devices", "user")]
    [InlineData("GET", "/packages", "user")]
    [InlineData("GET", "/visible-devices", "user")]
    [InlineData("GET", "/support/people/11111111-1111-1111-1111-111111111111", "support", "admin")]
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
