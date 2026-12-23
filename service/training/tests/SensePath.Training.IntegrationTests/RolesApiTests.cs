using System.Net;

namespace SensePath.Training.IntegrationTests;

/// <summary>Helpers train models, admins publish them; nobody else has anything to do here.</summary>
public sealed class RolesApiTests(TrainingApiFactory factory)
{
    [Theory]
    [InlineData("GET", "/datasets", "helper", "admin")]
    [InlineData("GET", "/jobs", "helper", "admin")]
    [InlineData("GET", "/models", "helper", "admin")]
    [InlineData("GET", "/preferences", "helper", "admin")]
    [InlineData("GET", "/computers", "helper", "admin")]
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
