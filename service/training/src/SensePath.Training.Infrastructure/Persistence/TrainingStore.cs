using Microsoft.EntityFrameworkCore;
using Npgsql;
using SensePath.Messaging;
using SensePath.ServiceDefaults;
using SensePath.Training.Application;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Persistence;

internal sealed class TrainingStore(TrainingDb db) : ITrainingStore
{
    public void Record(Guid adminId, string kind, string subject, string? details) => db.Add(AdminAction.Now(TimeProvider.System, adminId, kind, subject, details));

    public const string OneActiveJobIndex = "IX_training_jobs_one_active";

    public Task<TrainableDataset?> FindDatasetAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.Datasets.SingleOrDefaultAsync(d => d.DatasetId == datasetId, cancellationToken);

    public async Task<IReadOnlyList<TrainableDataset>> DatasetsOfAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.OwnerId == ownerId).OrderByDescending(d => d.ReadyAt).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<TrainableDataset>> TrainableByAsync(Guid userId, bool isAdmin, CancellationToken cancellationToken) =>
        await db.Datasets.Where(d => d.OwnerId == userId || (isAdmin && d.IsStarter)).OrderByDescending(d => d.ReadyAt).ToListAsync(cancellationToken);

    public Task<TrainableDataset?> FindStarterAsync(CancellationToken cancellationToken) =>
        db.Datasets.FirstOrDefaultAsync(d => d.IsStarter, cancellationToken);

    public Task<TrainingJob?> FindJobAsync(Guid id, CancellationToken cancellationToken) =>
        db.Jobs.SingleOrDefaultAsync(j => j.Id == id, cancellationToken);

    public async Task<IReadOnlyList<TrainingJob>> JobsAsync(Guid? ownerId, CancellationToken cancellationToken) =>
        await db.Jobs.Where(j => ownerId == null || j.OwnerId == ownerId).OrderByDescending(j => j.CreatedAt).Take(200).ToListAsync(cancellationToken);

    public Task<bool> HasActiveJobAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.Jobs.AnyAsync(j => j.DatasetId == datasetId && (j.Status == JobStatus.Queued || j.Status == JobStatus.Running), cancellationToken);

    public async Task<IReadOnlyList<TrainingJob>> JobsOfDatasetAsync(Guid datasetId, CancellationToken cancellationToken) =>
        await db.Jobs.Where(j => j.DatasetId == datasetId).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<ModelVersion>> ModelsOfDatasetAsync(Guid datasetId, CancellationToken cancellationToken) =>
        await db.Models.Where(m => m.DatasetId == datasetId).ToListAsync(cancellationToken);

    public Task<ModelVersion?> FindModelAsync(Guid id, CancellationToken cancellationToken) =>
        db.Models.SingleOrDefaultAsync(m => m.Id == id, cancellationToken);

    public async Task<IReadOnlyList<ModelVersion>> ModelsAsync(Guid userId, bool admin, CancellationToken cancellationToken) =>
        await db.Models.Where(m => m.OwnerId == userId || (admin && (m.PublishedAt != null || m.IsStarter || m.TakenDownReason != null))).OrderByDescending(m => m.CreatedAt).ToListAsync(cancellationToken);

    public async Task<int> NextVersionAsync(Guid datasetId, CancellationToken cancellationToken) =>
        (await db.Models.Where(m => m.DatasetId == datasetId).MaxAsync(m => (int?)m.Version, cancellationToken) ?? 0) + 1;

    public Task<TrainingPreference?> FindPreferenceAsync(Guid userId, CancellationToken cancellationToken) =>
        db.Preferences.SingleOrDefaultAsync(p => p.UserId == userId, cancellationToken);

    public async Task<IReadOnlyList<TrainingComputer>> ComputersOfAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Computers.Where(c => c.OwnerId == ownerId && c.DisconnectedAt == null).OrderByDescending(c => c.ConnectedAt).ToListAsync(cancellationToken);

    public Task<TrainingComputer?> FindComputerAsync(Guid id, CancellationToken cancellationToken) =>
        db.Computers.SingleOrDefaultAsync(c => c.Id == id, cancellationToken);

    public Task<TrainingComputer?> FindComputerByKeyAsync(string keyHash, CancellationToken cancellationToken) =>
        db.Computers.SingleOrDefaultAsync(c => c.KeyHash == keyHash, cancellationToken);

    public Task<bool> IsOwnerBlockedAsync(Guid ownerId, CancellationToken cancellationToken) =>
        db.BlockedOwners.AnyAsync(b => b.UserId == ownerId && b.Blocked, cancellationToken);

    public Task<bool> ApplyBlockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken) =>
        ApplyAsync(ownerId, blocked: true, at, cancellationToken);

    public async Task ApplyUnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken) =>
        await ApplyAsync(ownerId, blocked: false, at, cancellationToken);

    // A deleted account must leave nothing behind, so the block row goes too (like every other owner-scoped
    // row, it is hard-deleted). Only the id is remembered for a while, so that an access token or an event that
    // outlives the account brings nothing back.
    public async Task MarkOwnerDeletedAsync(Guid ownerId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await db.BlockedOwners.Where(b => b.UserId == ownerId).ExecuteDeleteAsync(cancellationToken);
        await db.RememberDeletedAsync(ownerId, now, cancellationToken);
    }

    public Task<bool> IsDeletedAsync(Guid userId, CancellationToken cancellationToken) => db.IsDeletedAsync(userId, cancellationToken);

    // One row per owner, kept after an unblock, so a late out-of-order event cannot flip the state back.
    // The row is recorded even for an owner with no computer yet: a block must still refuse a computer
    // connected later (within the short window its access token stays valid). The caller's SaveChanges commits.
    // Returns the resulting blocked state (from the in-memory row, which a not-yet-saved query would not see).
    private async Task<bool> ApplyAsync(Guid ownerId, bool blocked, DateTimeOffset at, CancellationToken cancellationToken)
    {
        var row = await db.BlockedOwners.SingleOrDefaultAsync(b => b.UserId == ownerId, cancellationToken);
        if (row is null)
        {
            row = BlockedOwner.At(ownerId, blocked, at);
            db.BlockedOwners.Add(row);
        }
        else
        {
            row.Apply(blocked, at);
        }

        return row.Blocked;
    }

    public Task<bool> HasServerComputerAsync(CancellationToken cancellationToken) =>
        // A blocked owner's computer is refused at sign-in, so it must not count as available here: otherwise
        // routing would pin other users' remote jobs to a computer that never takes them.
        db.Computers.AnyAsync(
            c => c.Place == TrainingPlace.RemoteServer
                && c.DisconnectedAt == null
                && !db.BlockedOwners.Any(b => b.UserId == c.OwnerId && b.Blocked),
            cancellationToken);

    public Task<bool> HasOwnComputerAsync(Guid ownerId, CancellationToken cancellationToken) =>
        db.Computers.AnyAsync(c => c.Place == TrainingPlace.OwnComputer && c.OwnerId == ownerId && c.DisconnectedAt == null, cancellationToken);

    public async Task<TrainingJob?> TakeNextJobAsync(TrainingComputer computer, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);

        // Requests of one computer wait for each other here, so it never takes two jobs at once.
        await db.Database.ExecuteSqlAsync($"""SELECT 1 FROM training_computers WHERE "Id" = {computer.Id} FOR UPDATE""", cancellationToken);
        var place = computer.Place.ToString();
        var anyOwner = computer.Place == TrainingPlace.RemoteServer;
        var job = (await db.Jobs.FromSql($"""
            SELECT * FROM training_jobs
            WHERE "WaitsForComputer"
              AND (("Status" = 'Running' AND "ComputerId" = {computer.Id})
                OR ("Status" = 'Queued' AND "Place" = {place} AND ({anyOwner} OR "OwnerId" = {computer.OwnerId})))
            ORDER BY "Status" = 'Running' DESC, "CreatedAt"
            LIMIT 1
            FOR UPDATE SKIP LOCKED
            """).ToListAsync(cancellationToken)).SingleOrDefault();
        job?.TakenBy(computer, now);
        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return job;
    }

    public async Task<IReadOnlyList<TrainingJob>> RunningJobsOnAsync(Guid computerId, CancellationToken cancellationToken) =>
        await db.Jobs.Where(j => j.ComputerId == computerId && j.Status == JobStatus.Running).ToListAsync(cancellationToken);

    // Locks the rows FOR UPDATE SKIP LOCKED, the same way TakeNextJobAsync claims one, so a job is never both
    // rerouted to the cluster here and taken by a server computer that polled before the block became visible.
    // A row that computer already holds is skipped (it becomes its running job, and the quiet-job sweep is the
    // long-stop); every row this returns is locked until the caller's transaction commits.
    public async Task<IReadOnlyList<TrainingJob>> JobsWaitingForServerAsync(CancellationToken cancellationToken) =>
        await db.Jobs.FromSql($"""
            SELECT * FROM training_jobs
            WHERE "Status" = 'Queued' AND "WaitsForComputer" AND "Place" = 'RemoteServer'
            FOR UPDATE SKIP LOCKED
            """).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<TrainingJob>> JobsWaitingForOwnComputerAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Jobs.FromSql($"""
            SELECT * FROM training_jobs
            WHERE "Status" = 'Queued' AND "WaitsForComputer" AND "Place" = 'OwnComputer' AND "OwnerId" = {ownerId}
            FOR UPDATE SKIP LOCKED
            """).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<TrainingJob>> QuietJobsAsync(DateTimeOffset quietSince, DateTimeOffset waitingSince, CancellationToken cancellationToken) =>
        await db.Jobs
            .Where(j => (j.Status == JobStatus.Queued && j.CreatedAt < waitingSince)
                || (j.Status == JobStatus.Running
                    && (j.LastSignAt ?? j.StartedAt) < quietSince
                    // A blocked owner's computer keeps asking and is refused: that is no sign that it works on the job.
                    && !db.Computers.Any(c => c.Id == j.ComputerId && c.LastSeenAt >= quietSince
                        && !db.BlockedOwners.Any(b => b.UserId == c.OwnerId && b.Blocked))))
            .ToListAsync(cancellationToken);

    public void Add(TrainingPreference preference) => db.Preferences.Add(preference);

    public void Add(TrainingComputer computer) => db.Computers.Add(computer);

    public void Add(TrainableDataset dataset) => db.Datasets.Add(dataset);

    public void Add(TrainingJob job) => db.Jobs.Add(job);

    public void Add(ModelVersion model) => db.Models.Add(model);

    public void Remove(TrainableDataset dataset) => db.Datasets.Remove(dataset);

    public void Remove(TrainingJob job) => db.Jobs.Remove(job);

    public void Remove(ModelVersion model) => db.Models.Remove(model);

    public async Task DeleteComputersAndPreferenceAsync(Guid userId, CancellationToken cancellationToken)
    {
        await db.Computers.Where(c => c.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Preferences.Where(p => p.UserId == userId).ExecuteDeleteAsync(cancellationToken);
    }

    public async Task SaveChangesAsync(CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { ConstraintName: OneActiveJobIndex })
        {
            throw new DomainException("AlreadyTraining", "This dataset is already being trained.");
        }
    }

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["jobs"] = await db.Jobs.CountAsync(cancellationToken),
            ["succeededJobs"] = await db.Jobs.CountAsync(j => j.Status == JobStatus.Succeeded, cancellationToken),
            ["failedJobs"] = await db.Jobs.CountAsync(j => j.Status == JobStatus.Failed, cancellationToken),
            ["models"] = await db.Models.CountAsync(cancellationToken),
            ["publishedModels"] = await db.Models.CountAsync(m => m.PublishedAt != null, cancellationToken),
            [DeadLetters.Counter] = await db.DeadLettersAsync(cancellationToken),
        };
        var jobs = await db.Jobs.Where(j => j.CreatedAt >= since).Select(j => j.CreatedAt).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["jobs"] = [.. jobs.Select(j => (j, 1L))],
        });
    }
}
