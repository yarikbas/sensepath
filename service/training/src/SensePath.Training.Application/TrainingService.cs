using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>Use cases of people: start and follow trainings, see, name and release models.</summary>
public sealed class TrainingService(ITrainingStore store, IComputeProvider compute, ITrainingEvents events, IEntitlements entitlements, TimeProvider clock)
{
    public const int DefaultEpochs = 100;

    public Task<IReadOnlyList<TrainableDataset>> DatasetsAsync(Caller caller, CancellationToken ct) =>
        store.TrainableByAsync(caller.UserId, caller.IsAdmin, ct);

    /// <summary>One active job per dataset: a second request while one runs is refused.</summary>
    public async Task<TrainingJob> RequestAsync(Caller caller, Guid datasetId, int? epochs, string? modelName, ModelPurpose purpose, CancellationToken ct)
    {
        var dataset = await store.FindDatasetAsync(datasetId, ct);
        if (dataset is null || (dataset.OwnerId != caller.UserId && !caller.IsAdmin))
        {
            throw new NotFoundException("Dataset not found or not reviewed yet.");
        }

        // Admins train for the project and have no subscription page.
        if (!caller.IsAdmin && !await entitlements.IsActiveAsync(caller.UserId, ct))
        {
            throw new DomainException("SubscriptionRequired", "The trial or subscription has ended.");
        }

        if (await store.HasActiveJobAsync(datasetId, ct))
        {
            throw new DomainException("AlreadyTraining", "This dataset is already being trained.");
        }

        var (place, waitsForComputer) = await RouteAsync(caller, dataset, ct);
        var job = TrainingJob.Queue(dataset, epochs ?? DefaultEpochs, clock.GetUtcNow(), place, waitsForComputer, modelName, purpose);
        store.Add(job);
        if (!job.WaitsForComputer)
        {
            compute.Submit(job, dataset);
        }

        await store.SaveChangesAsync(ct);
        return job;
    }

    public Task<IReadOnlyList<TrainingJob>> JobsAsync(Caller caller, CancellationToken ct) =>
        store.JobsAsync(caller.IsAdmin ? null : caller.UserId, ct);

    public async Task<TrainingJob> JobAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var job = await store.FindJobAsync(id, ct);
        return job is not null && (job.OwnerId == caller.UserId || caller.IsAdmin)
            ? job
            : throw new NotFoundException("Training not found.");
    }

    public async Task<TrainingJob> CancelAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var job = await JobAsync(caller, id, ct);
        job.Cancel(clock.GetUtcNow());
        if (!job.WaitsForComputer)
        {
            compute.Cancel(job);
        }

        await store.SaveChangesAsync(ct);
        return job;
    }

    public Task<IReadOnlyList<ModelVersion>> ModelsAsync(Caller caller, CancellationToken ct) =>
        store.ModelsAsync(caller.UserId, caller.IsAdmin, ct);

    public async Task<ModelVersion> ModelAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var model = await store.FindModelAsync(id, ct);
        // An admin looks after what everybody can use; a model nobody released is its owner's business.
        return model is not null && (model.OwnerId == caller.UserId || (caller.IsAdmin && model.ConcernsAdmin))
            ? model
            : throw new NotFoundException("Model not found.");
    }

    public async Task<ModelVersion> RenameAsync(Caller caller, Guid id, string? name, ModelPurpose purpose, CancellationToken ct)
    {
        var model = await OwnModelAsync(caller, id, ct);
        return await SaveAsync(model, model.Rename(name, purpose), ct);
    }

    public async Task<ModelVersion> PublishAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var model = await AdminModelAsync(caller, id, ct);
        if (model.Publish(clock.GetUtcNow()))
        {
            if (model.IsPublished)
            {
                events.ModelPublished(model);
            }

            store.Record(caller.UserId, "modelPublished", model.Name, null);
            await store.SaveChangesAsync(ct);
        }

        return model;
    }

    public async Task<ModelVersion> TakeDownAsync(Caller caller, Guid id, string? reason, CancellationToken ct)
    {
        var model = await AdminModelAsync(caller, id, ct);
        if (model.TakeDown(reason))
        {
            events.ModelUnpublished(model, clock.GetUtcNow());
            store.Record(caller.UserId, "modelTakenDown", model.Name, model.TakenDownReason);
            await store.SaveChangesAsync(ct);
        }

        return model;
    }

    /// <summary>The owner gives the model to everyone, or takes that back. Packages built before keep working.</summary>
    public async Task<ModelVersion> ReleaseAsync(Caller caller, Guid id, string? author, CancellationToken ct)
    {
        var model = await OwnModelAsync(caller, id, ct);
        return await SaveAsync(model, model.Release(author, clock.GetUtcNow()), ct);
    }

    public async Task<ModelVersion> WithdrawAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var model = await OwnModelAsync(caller, id, ct);
        var published = model.IsPublished;
        if (model.Withdraw())
        {
            if (published)
            {
                events.ModelUnpublished(model, clock.GetUtcNow());
            }

            await store.SaveChangesAsync(ct);
        }

        return model;
    }

    /// <summary>
    /// Trainings run on the remote server; only an admin may choose an own computer for an own dataset. On the remote server a connected computer (the GPU PC) goes first;
    /// without one the job goes to the workers' queue, if the cluster has workers. An admin who trains someone else's dataset always uses the
    /// server: other people's photos must not end up on the admin's laptop.
    /// </summary>
    private async Task<(TrainingPlace Place, bool WaitsForComputer)> RouteAsync(Caller caller, TrainableDataset dataset, CancellationToken ct)
    {
        var preference = caller.IsAdmin && dataset.OwnerId == caller.UserId ? await store.FindPreferenceAsync(caller.UserId, ct) : null;
        if (preference is not { Place: TrainingPlace.OwnComputer })
        {
            var hasServer = await store.HasServerComputerAsync(ct);
            return hasServer || compute.HasWorkers
                ? (TrainingPlace.RemoteServer, hasServer)
                : throw new DomainException("NoServer", "No server computer is connected, so nobody would train the model.");
        }

        return await store.HasOwnComputerAsync(caller.UserId, ct)
            ? (TrainingPlace.OwnComputer, true)
            : throw new DomainException("NoComputer", "Connect a computer before training on it.");
    }

    private async Task<ModelVersion> OwnModelAsync(Caller caller, Guid id, CancellationToken ct) =>
        await store.FindModelAsync(id, ct) is { } model && model.OwnerId == caller.UserId ? model : throw new NotFoundException("Model not found.");

    private async Task<ModelVersion> SaveAsync(ModelVersion model, bool changed, CancellationToken ct)
    {
        if (changed)
        {
            if (model.IsPublished)
            {
                events.ModelPublished(model); // devices replace what they know about the model
            }

            await store.SaveChangesAsync(ct);
        }

        return model;
    }

    private async Task<ModelVersion> AdminModelAsync(Caller caller, Guid id, CancellationToken ct)
    {
        if (!caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin publishes models.");
        }

        return await store.FindModelAsync(id, ct) ?? throw new NotFoundException("Model not found.");
    }
}
