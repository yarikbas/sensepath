using System.Net;
using System.Text;
using Microsoft.Extensions.Options;
using SensePath.Catalog.Infrastructure.Labeling;
using SensePath.Catalog.Infrastructure.Storage;

namespace SensePath.Catalog.IntegrationTests.LabelStudio;

public sealed class LabelStudioStorageKeyTests
{
    /// <summary>Answers every call like Label Studio does when it creates something, and keeps what was sent.</summary>
    private sealed class Recorder : HttpMessageHandler
    {
        public Dictionary<string, string> Sent { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Sent[request.RequestUri!.AbsolutePath] = await request.Content!.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.Created) { Content = new StringContent("""{"id":7}""", Encoding.UTF8, "application/json") };
        }
    }

    [Fact]
    public async Task A_project_gets_the_read_only_storage_key_and_never_the_main_one()
    {
        using var recorder = new Recorder();
        using var http = new HttpClient(recorder);
        var tool = new LabelStudioTool(
            http,
            Options.Create(new LabelStudioOptions { Url = "http://label-studio", StorageAccessKey = "read-id", StorageSecretKey = "read-secret" }),
            Options.Create(new StorageOptions { AccessKey = "main-id", SecretKey = "main-secret" }));

        await tool.CreateProjectAsync("Kitchen", [], TestContext.Current.CancellationToken);

        var sent = recorder.Sent["/api/storages/s3"];
        sent.ShouldContain("\"read-id\"");
        sent.ShouldContain("\"read-secret\"");
        sent.ShouldNotContain("main-");
    }
}
