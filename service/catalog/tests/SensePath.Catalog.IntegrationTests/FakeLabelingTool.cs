using System.Collections.Concurrent;
using SensePath.Catalog.Application;

namespace SensePath.Catalog.IntegrationTests;

/// <summary>In-memory labeling tool for API tests (the real adapter is tested against Label Studio).</summary>
public sealed class FakeLabelingTool : ILabelingTool
{
    private int _next;

    public ConcurrentDictionary<string, Project> Projects { get; } = new();

    public bool FailAdding { get; set; }

    public Task<string> CreateProjectAsync(string title, IReadOnlyList<LabelClass> classes, CancellationToken cancellationToken)
    {
        var id = $"p{Interlocked.Increment(ref _next)}";
        Projects[id] = new Project(title, classes);
        return Task.FromResult(id);
    }

    public Task AddImagesAsync(string projectId, IReadOnlyList<LabelingImage> images, CancellationToken cancellationToken)
    {
        if (FailAdding)
        {
            throw new LabelingUnavailableException("Labeling tool is down.");
        }

        foreach (var image in images)
        {
            Projects[projectId].Labels[image.ImageId] = new LabeledImage(image.ImageId, image.Boxes.Count > 0, image.Boxes);
            Projects[projectId].Keys[image.ImageId] = image.StorageKey;
        }

        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<LabeledImage>> GetLabelsAsync(string projectId, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<LabeledImage>>([.. Projects[projectId].Labels.Values]);

    public Uri ProjectUrl(string projectId) => new($"http://labeling.test/projects/{projectId}/data");

    public Task DeleteProjectAsync(string projectId, CancellationToken cancellationToken)
    {
        Projects.TryRemove(projectId, out _);
        return Task.CompletedTask;
    }

    /// <summary>What an annotator does: submit the photo with these boxes.</summary>
    public void Label(string projectId, Guid imageId, params LabelBox[] boxes) =>
        Projects[projectId].Labels[imageId] = new LabeledImage(imageId, true, boxes);

    public sealed record Project(string Title, IReadOnlyList<LabelClass> Classes)
    {
        public ConcurrentDictionary<Guid, LabeledImage> Labels { get; } = new();

        public ConcurrentDictionary<Guid, string> Keys { get; } = new();
    }
}
