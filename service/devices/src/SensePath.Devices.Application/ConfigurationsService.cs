using SensePath.Devices.Domain;

namespace SensePath.Devices.Application;

/// <summary>What a person asks to save as a configuration.</summary>
/// <param name="ChangedFrom">
/// <see cref="Configuration.UpdatedAt"/> of what the person was changing, so that a change made meanwhile in another
/// window is not lost; <c>null</c> for a new one.
/// </param>
public sealed record ConfigurationDraft(string Name, Guid ModelId, IReadOnlyList<string> Things, IReadOnlyList<ConfigurationItem> Items, DateTimeOffset? ChangedFrom = null);

/// <summary>A configuration and its ready model; <c>null</c> when the model is no longer there.</summary>
public sealed record ConfigurationWithModel(Configuration Configuration, PublishedModel? Model);

/// <summary>The configurations of a person. What the model of one does not know, it learns in the cloud.</summary>
public sealed class ConfigurationsService(IDevicesStore store, IModelTrainer trainer, IDeviceEvents events, IEntitlements entitlements, TimeProvider clock)
{
    public async Task<IReadOnlyList<ConfigurationWithModel>> ListAsync(Caller caller, CancellationToken ct)
    {
        var configurations = await store.ConfigurationsAsync(caller.UserId, ct);
        var models = (await store.PublishedModelsAsync(caller.UserId, ct)).ToDictionary(m => m.ModelId);
        return [.. configurations.Select(c => new ConfigurationWithModel(c, models.GetValueOrDefault(c.ModelId)))];
    }

    public async Task<ConfigurationWithModel> CreateAsync(Caller caller, ConfigurationDraft draft, CancellationToken ct)
    {
        await entitlements.RequireAsync(caller.UserId, ct);
        var model = await store.VisibleModelAsync(draft.ModelId, caller.UserId, ct);
        return await store.InTurnAsync(caller.UserId, async () =>
        {
            var configuration = Configuration.Create(caller.UserId, draft.Name, model, draft.Things, draft.Items, clock.GetUtcNow());
            await RequireFreeNameAsync(configuration, ct);
            await RequireNobodyElsesAsync(configuration, ct);
            store.Add(configuration);
            return await TeachAndSaveAsync(configuration, model, ct);
        }, ct);
    }

    public async Task<ConfigurationWithModel> ChangeAsync(Caller caller, Guid id, ConfigurationDraft draft, CancellationToken ct)
    {
        await entitlements.RequireAsync(caller.UserId, ct);
        return await store.InTurnAsync(caller.UserId, async () =>
        {
            var configuration = await store.OwnConfigurationAsync(id, caller.UserId, ct);
            if (draft.ChangedFrom is { } seen && seen != configuration.UpdatedAt)
            {
                throw new DomainException("ConfigurationChanged", "Somebody has changed the configuration meanwhile.");
            }

            var model = await store.VisibleModelAsync(draft.ModelId, caller.UserId, ct);
            configuration.Change(draft.Name, model, draft.Things, draft.Items, clock.GetUtcNow());
            await RequireFreeNameAsync(configuration, ct);
            await RequireNobodyElsesAsync(configuration, ct);
            return await TeachAndSaveAsync(configuration, model, ct);
        }, ct);
    }

    /// <summary>The device keeps what it has.</summary>
    public async Task DeleteAsync(Caller caller, Guid id, CancellationToken ct)
    {
        store.Remove(await store.OwnConfigurationAsync(id, caller.UserId, ct));
        await store.SaveAsync(ct);
    }

    /// <summary>Announces the models that have learned everything. Another copy of the service may do the same at this moment.</summary>
    public async Task FinishTrainingsAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        foreach (var configuration in await store.TrainedByAsync(now, ct))
        {
            if (configuration.FinishTraining(now))
            {
                events.ConfigurationTrained(configuration, now, trainer.IsDemo);
            }
        }

        await store.TrySaveAsync(ct);
    }

    private async Task<ConfigurationWithModel> TeachAndSaveAsync(Configuration configuration, PublishedModel model, CancellationToken ct)
    {
        if (configuration.ToLearn(model) is { Count: > 0 } things)
        {
            configuration.StartTraining(things, await trainer.StartAsync(configuration, things, ct));
        }

        await store.SaveAsync(ct);
        return new ConfigurationWithModel(configuration, model);
    }

    /// <summary>A person who listens tells configurations apart by the name alone.</summary>
    private async Task RequireFreeNameAsync(Configuration configuration, CancellationToken ct)
    {
        var others = await store.ConfigurationsAsync(configuration.OwnerId, ct);
        if (others.Any(c => c.Id != configuration.Id && string.Equals(c.Name, configuration.Name, StringComparison.OrdinalIgnoreCase)))
        {
            throw new DomainException("ConfigurationNameTaken", "The person has a configuration with this name.");
        }
    }

    /// <summary>A thing that has no photos yet is not known here, so only things known to be of other people are refused.</summary>
    private async Task RequireNobodyElsesAsync(Configuration configuration, CancellationToken ct)
    {
        if (await store.AnyOfOthersAsync([.. configuration.Items.Select(i => i.ItemId)], configuration.OwnerId, ct))
        {
            throw new NotFoundException("One of the things does not exist.");
        }
    }
}
