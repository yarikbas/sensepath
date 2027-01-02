using Microsoft.Extensions.Options;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;

namespace SensePath.Devices.Infrastructure.Training;

public sealed class TrainingOptions
{
    public const string SectionName = "Training";

    /// <summary>How long the pretended training takes.</summary>
    public TimeSpan PretendFor { get; set; } = TimeSpan.FromMinutes(2);
}

/// <summary>Stands in until there is a training server: teaches nothing and is ready after a while.</summary>
internal sealed class PretendTrainer(IOptions<TrainingOptions> options, TimeProvider clock) : IModelTrainer
{
    public bool IsDemo => true;

    public Task<DateTimeOffset> StartAsync(Configuration configuration, IReadOnlyList<string> things, CancellationToken cancellationToken) =>
        Task.FromResult(clock.GetUtcNow() + options.Value.PretendFor);
}
