using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using SensePath.Catalog.Application;

namespace SensePath.Catalog.IntegrationTests.LabelStudio;

public sealed class LabelStudioToolTests(LabelStudioFixture ls) : IClassFixture<LabelStudioFixture>
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static readonly LabelClass[] Classes = [new("keys", "Ключі"), new("uah-500", "500 гривень")];

    private async Task<(string Project, Guid First, Guid Second)> ProjectWithTwoPhotosAsync()
    {
        var (first, second) = (Guid.NewGuid(), Guid.NewGuid());
        await ls.PutPhotoAsync($"datasets/d/{first}.clean");
        await ls.PutPhotoAsync($"datasets/d/{second}.clean");
        var project = await ls.Tool.CreateProjectAsync("Кухня", Classes, Ct);
        await ls.Tool.AddImagesAsync(project, [new(first, $"datasets/d/{first}.clean", 100, 100, []), new(second, $"datasets/d/{second}.clean", 100, 100, [])], Ct);
        return (project, first, second);
    }

    private async Task<JsonElement[]> TasksAsync(string project) =>
        (await ls.Api.GetFromJsonAsync<JsonElement>($"/api/tasks?project={project}&page_size=100", Ct)).GetProperty("tasks").EnumerateArray().ToArray();

    private async Task AnnotateAsync(JsonElement task, object[] result, bool cancelled = false)
    {
        // Buffered body: Label Studio's server does not read chunked requests.
        using var body = new StringContent(JsonSerializer.Serialize(new { result, was_cancelled = cancelled }), System.Text.Encoding.UTF8, "application/json");
        var response = await ls.Api.PostAsync($"/api/tasks/{task.GetProperty("id").GetInt32()}/annotations", body, Ct);
        response.EnsureSuccessStatusCode();
    }

    private static object Box(string label, double x, double y, double w, double h) => new
    {
        id = Guid.NewGuid().ToString("N")[..8],
        type = "rectanglelabels",
        from_name = "label",
        to_name = "image",
        original_width = 100,
        original_height = 100,
        value = new { x, y, width = w, height = h, rotation = 0, rectanglelabels = new[] { label } },
    };

    private static Guid ImageIdOf(JsonElement task) => Guid.Parse(task.GetProperty("data").GetProperty("image_id").GetString()!);

    [Fact]
    public async Task New_project_lists_every_photo_as_not_done()
    {
        var (project, first, second) = await ProjectWithTwoPhotosAsync();

        var labels = await ls.Tool.GetLabelsAsync(project, Ct);

        labels.Select(l => l.ImageId).ShouldBe([first, second], ignoreOrder: true);
        labels.ShouldAllBe(l => !l.Done && l.Boxes.Count == 0);
        ls.Tool.ProjectUrl(project).ToString().ShouldBe($"http://localhost:8090/projects/{project}/data");
    }

    [Fact]
    public async Task Project_offers_exactly_the_dataset_classes()
    {
        var (project, _, _) = await ProjectWithTwoPhotosAsync();

        var config = (await ls.Api.GetFromJsonAsync<JsonElement>($"/api/projects/{project}", Ct)).GetProperty("label_config").GetString()!;

        config.ShouldContain("value=\"keys\"");
        config.ShouldContain("value=\"uah-500\"");
        config.ShouldContain("500 гривень");
    }

    [Fact]
    public async Task Label_Studio_reads_the_photo_from_storage()
    {
        var (project, _, _) = await ProjectWithTwoPhotosAsync();
        var task = (await TasksAsync(project))[0];

        // Label Studio replaces the s3:// address with its own proxy link when it shows the task.
        var shown = await ls.Api.GetFromJsonAsync<JsonElement>($"/api/tasks/{task.GetProperty("id").GetInt32()}", Ct);
        var link = shown.GetProperty("data").GetProperty("image").GetString()!;
        var photo = await ls.Api.GetAsync(link, Ct);

        photo.StatusCode.ShouldBe(HttpStatusCode.OK);
        (await photo.Content.ReadAsByteArrayAsync(Ct))[..2].ShouldBe(new byte[] { 0xFF, 0xD8 });
    }

    [Fact]
    public async Task Submitted_boxes_come_back_in_fractions_and_skipped_photos_stay_not_done()
    {
        var (project, first, second) = await ProjectWithTwoPhotosAsync();
        var tasks = await TasksAsync(project);
        var firstTask = tasks.Single(t => ImageIdOf(t) == first);
        var secondTask = tasks.Single(t => ImageIdOf(t) == second);
        await AnnotateAsync(firstTask, [Box("keys", 10, 20, 30, 40), Box("uah-500", 50, 50, 25, 25)]);
        await AnnotateAsync(secondTask, [], cancelled: true);

        var labels = (await ls.Tool.GetLabelsAsync(project, Ct)).ToDictionary(l => l.ImageId);

        labels[first].Done.ShouldBeTrue();
        labels[first].Boxes.ShouldBe([new LabelBox("keys", 0.1, 0.2, 0.3, 0.4), new LabelBox("uah-500", 0.5, 0.5, 0.25, 0.25)], ignoreOrder: true);
        labels[second].Done.ShouldBeFalse();
    }

    [Fact]
    public async Task Photo_submitted_without_boxes_is_done()
    {
        var (project, first, _) = await ProjectWithTwoPhotosAsync();
        await AnnotateAsync((await TasksAsync(project)).Single(t => ImageIdOf(t) == first), []);

        var labels = await ls.Tool.GetLabelsAsync(project, Ct);

        labels.Single(l => l.ImageId == first).Done.ShouldBeTrue();
        labels.Single(l => l.ImageId == first).Boxes.ShouldBeEmpty();
    }

    [Fact]
    public async Task Boxes_sent_with_a_photo_are_its_submitted_labels_and_can_be_corrected()
    {
        var (first, second) = (Guid.NewGuid(), Guid.NewGuid());
        var project = await ls.Tool.CreateProjectAsync("Імпорт", Classes, Ct);
        LabelBox[] boxes = [new("keys", 0.1, 0.2, 0.3, 0.4), new("uah-500", 0.5, 0.5, 0.25, 0.25)];

        await ls.Tool.AddImagesAsync(project, [new(first, "datasets/d/1.clean", 640, 480, boxes), new(second, "datasets/d/2.clean", 640, 480, [])], Ct);

        var labels = (await ls.Tool.GetLabelsAsync(project, Ct)).ToDictionary(l => l.ImageId);
        labels[first].Done.ShouldBeTrue();
        labels[first].Boxes.ShouldBe(boxes, ignoreOrder: true);
        labels[second].Done.ShouldBeFalse();

        // Somebody opens the photo and submits it with other boxes: the later answer counts.
        await AnnotateAsync((await TasksAsync(project)).Single(t => ImageIdOf(t) == first), [Box("keys", 1, 2, 3, 4)]);
        (await ls.Tool.GetLabelsAsync(project, Ct)).Single(l => l.ImageId == first).Boxes.ShouldBe([new LabelBox("keys", 0.01, 0.02, 0.03, 0.04)]);
    }

    [Fact]
    public async Task Deleted_project_is_gone_and_deleting_again_is_fine()
    {
        var (project, _, _) = await ProjectWithTwoPhotosAsync();

        await ls.Tool.DeleteProjectAsync(project, Ct);
        await ls.Tool.DeleteProjectAsync(project, Ct);

        (await ls.Api.GetAsync($"/api/projects/{project}", Ct)).StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }
}
