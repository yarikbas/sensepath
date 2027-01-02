using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.Options;
using SensePath.Contracts.Devices.V1;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;
using SensePath.Messaging;

namespace SensePath.Devices.Infrastructure.Events;

public sealed class PackagingOptions
{
    public const string SectionName = "Packaging";

    /// <summary>Bucket where ml-worker puts model files (keys come from ModelPublished).</summary>
    public string ModelBucket { get; set; } = "training-artifacts";

    /// <summary>Bucket where the packager puts packages and its public keys (<c>keys/&lt;key id&gt;.pem</c>).</summary>
    public string PackageBucket { get; set; } = "device-packages";
}

/// <summary>Announces through the outbox: requests to the packager and models that have learned new things.</summary>
internal sealed class DeviceEvents(IEventOutbox outbox, IOptions<PackagingOptions> options) : IDeviceEvents
{
    public const string PackageTopic = "devices.package-requested";
    public const string ConfigurationTopic = "devices.configuration-events";

    private static readonly System.Text.Json.JsonSerializerOptions Json = new(System.Text.Json.JsonSerializerDefaults.Web)
    {
        Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter(System.Text.Json.JsonNamingPolicy.CamelCase) },
    };

    public void PackageRequested(DevicePackage package, PublishedModel model, DeviceSettings settings, IReadOnlyDictionary<string, string> classNames, IReadOnlyList<Domain.PersonalItem> items)
    {
        ArgumentNullException.ThrowIfNull(classNames);
        ArgumentNullException.ThrowIfNull(items);
        ArgumentNullException.ThrowIfNull(package);
        ArgumentNullException.ThrowIfNull(model);
        ArgumentNullException.ThrowIfNull(settings);
        var packaged = new PackagedModel
        {
            ModelId = model.ModelId.ToString(),
            Version = model.Version,
            Bucket = options.Value.ModelBucket,
            OnnxKey = model.OnnxKey,
            BlobKey = model.BlobKey ?? string.Empty,
        };
        packaged.Labels.AddRange(model.Labels);
        packaged.ClassNames.Add(classNames.ToDictionary());
        var request = new PackageRequested
        {
            PackageId = package.Id.ToString(),
            OwnerId = package.OwnerId.ToString(),
            Model = packaged,
            ConfigJson = System.Text.Json.JsonSerializer.Serialize(settings, Json),
            ConfigVersion = package.ConfigVersion,
            RequestedAt = Timestamp.FromDateTimeOffset(package.RequestedAt),
        };
        foreach (var item in items)
        {
            var personal = new SensePath.Contracts.Devices.V1.PersonalItem
            {
                ItemId = item.ItemId.ToString(),
                Name = item.Name,
                ClassKey = item.ClassKey,
                Bucket = item.Bucket,
            };
            personal.PhotoKeys.AddRange(item.PhotoKeys);
            request.PersonalItems.Add(personal);
        }

        outbox.Add(PackageTopic, package.Id.ToString(), request);
    }

    public void ConfigurationTrained(Configuration configuration, DateTimeOffset at, bool demo)
    {
        ArgumentNullException.ThrowIfNull(configuration);
        outbox.Add(ConfigurationTopic, configuration.Id.ToString(), new ConfigurationTrained
        {
            ConfigurationId = configuration.Id.ToString(),
            OwnerId = configuration.OwnerId.ToString(),
            Name = configuration.Name,
            TrainedAt = Timestamp.FromDateTimeOffset(at),
            Demo = demo,
        });
    }
}
