using Microsoft.EntityFrameworkCore;
using Npgsql;
using SensePath.Devices.Application;
using SensePath.Devices.Domain;
using SensePath.Messaging;
using SensePath.ServiceDefaults;

namespace SensePath.Devices.Infrastructure.Persistence;

internal sealed class DevicesStore(DevicesDb db) : IDevicesStore
{
    /// <summary>Of what grows by itself: only the newest is shown. What a person has made is listed whole.</summary>
    private const int MaxRows = 200;
    private const int MaxAttempts = 3;

    public Task<ConfigVersion?> LatestConfigAsync(Guid ownerId, CancellationToken cancellationToken) =>
        db.Configs.Where(c => c.OwnerId == ownerId).OrderByDescending(c => c.Version).FirstOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<ConfigVersion>> ConfigHistoryAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Configs.Where(c => c.OwnerId == ownerId).OrderByDescending(c => c.Version).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(ConfigVersion config) => db.Configs.Add(config);

    public async Task<IReadOnlyList<Configuration>> ConfigurationsAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Configurations.Where(c => c.OwnerId == ownerId).OrderBy(c => c.CreatedAt).ToListAsync(cancellationToken);

    public async Task<T> InTurnAsync<T>(Guid ownerId, Func<Task<T>> change, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(change);
        for (var attempt = 1; ; attempt++)
        {
            await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
            await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({ownerId.ToString()}, 0))", cancellationToken);
            try
            {
                var result = await change();
                await transaction.CommitAsync(cancellationToken);
                return result;
            }
            catch (DbUpdateConcurrencyException) when (attempt < MaxAttempts)
            {
                db.ChangeTracker.Clear();
            }
        }
    }

    public Task<Configuration?> FindConfigurationAsync(Guid id, CancellationToken cancellationToken) =>
        db.Configurations.SingleOrDefaultAsync(c => c.Id == id, cancellationToken);

    public async Task<IReadOnlyList<Configuration>> TrainedByAsync(DateTimeOffset now, CancellationToken cancellationToken) =>
        await db.Configurations.Where(c => c.TrainingDueAt <= now).OrderBy(c => c.TrainingDueAt).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(Configuration configuration) => db.Configurations.Add(configuration);

    public void Remove(Configuration configuration) => db.Configurations.Remove(configuration);

    public async Task<IReadOnlyList<VisibleDevice>> VisibleDevicesAsync(string network, DateTimeOffset now, CancellationToken cancellationToken) =>
        await db.VisibleDevices.AsNoTracking().Where(v => v.Network == network && v.DeviceId == null && v.VisibleUntil > now)
            .OrderBy(v => v.VisibleUntil).Take(MaxRows).ToListAsync(cancellationToken);

    public Task<VisibleDevice?> FindVisibleDeviceAsync(Guid id, CancellationToken cancellationToken) =>
        db.VisibleDevices.SingleOrDefaultAsync(v => v.Id == id, cancellationToken);

    public Task<VisibleDevice?> FindVisibleDeviceByTokenAsync(string tokenHash, CancellationToken cancellationToken) =>
        db.VisibleDevices.SingleOrDefaultAsync(v => v.TokenHash == tokenHash, cancellationToken);

    public void Add(VisibleDevice device) => db.VisibleDevices.Add(device);

    public void Remove(VisibleDevice device) => db.VisibleDevices.Remove(device);

    public Task DeleteVisibleDevicesAsync(DateTimeOffset before, CancellationToken cancellationToken) =>
        db.VisibleDevices.Where(v => v.VisibleUntil < before).ExecuteDeleteAsync(cancellationToken);

    public async Task<IReadOnlyList<Device>> DevicesAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Devices.Where(d => d.OwnerId == ownerId).OrderByDescending(d => d.PairedAt).ToListAsync(cancellationToken);

    public Task<Device?> FindDeviceAsync(Guid id, CancellationToken cancellationToken) =>
        db.Devices.SingleOrDefaultAsync(d => d.Id == id, cancellationToken);

    public Task<Device?> FindDeviceByTokenAsync(string tokenHash, CancellationToken cancellationToken) =>
        db.Devices.SingleOrDefaultAsync(d => d.TokenHash == tokenHash, cancellationToken);

    public void Add(Device device) => db.Devices.Add(device);

    public async Task<IReadOnlyList<PublishedModel>> PublishedModelsAsync(Guid userId, CancellationToken cancellationToken) =>
        await db.Models.Where(m => m.Shared || m.OwnerId == userId).OrderByDescending(m => m.Starter).ThenByDescending(m => m.PublishedAt).ToListAsync(cancellationToken);

    public Task<PublishedModel?> FindModelAsync(Guid modelId, CancellationToken cancellationToken) =>
        db.Models.SingleOrDefaultAsync(m => m.ModelId == modelId, cancellationToken);

    public void Upsert(PublishedModel model)
    {
        var tracked = db.Models.Local.FirstOrDefault(m => m.ModelId == model.ModelId)
            ?? db.Models.AsNoTracking().FirstOrDefault(m => m.ModelId == model.ModelId);
        if (tracked is null)
        {
            db.Models.Add(model);
        }
        else
        {
            db.Models.Update(model);
        }
    }

    public void Remove(PublishedModel model) => db.Models.Remove(model);

    public async Task<IReadOnlyList<PersonalItem>> PersonalItemsAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.PersonalItems.Where(i => i.OwnerId == ownerId && i.RemovedAt == null).OrderBy(i => i.Name).ToListAsync(cancellationToken);

    public Task<bool> AnyOfOthersAsync(IReadOnlyCollection<Guid> itemIds, Guid ownerId, CancellationToken cancellationToken) =>
        db.PersonalItems.AnyAsync(i => itemIds.Contains(i.ItemId) && i.OwnerId != ownerId, cancellationToken);

    public Task<PersonalItem?> FindPersonalItemAsync(Guid itemId, CancellationToken cancellationToken) =>
        db.PersonalItems.SingleOrDefaultAsync(i => i.ItemId == itemId, cancellationToken);

    public void Add(PersonalItem item) => db.PersonalItems.Add(item);

    public void Remove(PersonalItem item) => db.PersonalItems.Remove(item);

    public Task<DatasetClassNames?> FindClassNamesAsync(Guid datasetId, CancellationToken cancellationToken) =>
        db.ClassNames.SingleOrDefaultAsync(c => c.DatasetId == datasetId, cancellationToken);

    public async Task<IReadOnlyList<DatasetClassNames>> ClassNamesAsync(IReadOnlyCollection<Guid> datasetIds, CancellationToken cancellationToken) =>
        await db.ClassNames.AsNoTracking().Where(c => datasetIds.Contains(c.DatasetId)).ToListAsync(cancellationToken);

    public void Add(DatasetClassNames names) => db.ClassNames.Add(names);

    public void Remove(DatasetClassNames names) => db.ClassNames.Remove(names);

    public async Task<IReadOnlyList<DevicePackage>> PackagesAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Packages.Where(p => p.OwnerId == ownerId).OrderByDescending(p => p.RequestedAt).Take(MaxRows).ToListAsync(cancellationToken);

    public Task<DevicePackage?> FindPackageAsync(Guid id, CancellationToken cancellationToken) =>
        db.Packages.SingleOrDefaultAsync(p => p.Id == id, cancellationToken);

    public async Task<IReadOnlyList<DevicePackage>> UnansweredPackagesAsync(DateTimeOffset before, CancellationToken cancellationToken) =>
        await db.Packages.Where(p => p.Status == PackageStatus.Requested && p.RequestedAt < before).ToListAsync(cancellationToken);

    public Task<DevicePackage?> LatestFinishedPackageAsync(Guid ownerId, CancellationToken cancellationToken) =>
        db.Packages.Where(p => p.OwnerId == ownerId && (p.Status == PackageStatus.Ready || p.Status == PackageStatus.Removed))
            .OrderByDescending(p => p.RequestedAt).FirstOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<DevicePackage>> PackagesWithAsync(Guid itemId, CancellationToken cancellationToken) =>
        await db.Packages.Where(p => p.PersonalItemIds.Contains(itemId)).ToListAsync(cancellationToken);

    public async Task<IReadOnlyList<DevicePackage>> PackagesWithFileAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Packages.Where(p => p.OwnerId == ownerId && p.Key != null).ToListAsync(cancellationToken);

    public void Add(DevicePackage package) => db.Packages.Add(package);

    public async Task<IReadOnlyList<Delivery>> DeliveriesAsync(Guid ownerId, CancellationToken cancellationToken) =>
        await db.Deliveries
            .Where(d => db.Devices.Any(device => device.Id == d.DeviceId && device.OwnerId == ownerId))
            .OrderByDescending(d => d.At).Take(MaxRows).ToListAsync(cancellationToken);

    public void Add(Delivery delivery) => db.Deliveries.Add(delivery);

    public Task<bool> IsDeletedAsync(Guid userId, CancellationToken cancellationToken) => db.IsDeletedAsync(userId, cancellationToken);

    public async Task DeleteUserAsync(Guid userId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await db.RememberDeletedAsync(userId, now, cancellationToken);
        await db.Deliveries.Where(d => db.Devices.Any(device => device.Id == d.DeviceId && device.OwnerId == userId)).ExecuteDeleteAsync(cancellationToken);
        await db.Devices.Where(d => d.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.VisibleDevices.Where(v => v.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Packages.Where(p => p.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Configs.Where(c => c.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Configurations.Where(c => c.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.PersonalItems.Where(i => i.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.ClassNames.Where(c => c.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
        await db.Models.Where(m => m.OwnerId == userId).ExecuteDeleteAsync(cancellationToken);
    }

    public Task<bool> IsOwnerBlockedAsync(Guid ownerId, CancellationToken cancellationToken) =>
        db.BlockedOwners.AnyAsync(b => b.UserId == ownerId && b.Blocked, cancellationToken);

    public Task ApplyBlockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken) =>
        ApplyAsync(ownerId, blocked: true, at, cancellationToken);

    public Task ApplyUnblockAsync(Guid ownerId, DateTimeOffset at, CancellationToken cancellationToken) =>
        ApplyAsync(ownerId, blocked: false, at, cancellationToken);

    // A deleted account must leave nothing behind, so the block row goes too (like every other owner-scoped
    // row, it is hard-deleted). As with the personal-item tombstones, a late event delayed past the deletion
    // is not specially guarded: the account is gone from identity, so a resurrected row refuses nothing and
    // protects nothing.
    public Task MarkOwnerDeletedAsync(Guid ownerId, CancellationToken cancellationToken) =>
        db.BlockedOwners.Where(b => b.UserId == ownerId).ExecuteDeleteAsync(cancellationToken);

    // One row per owner, kept after an unblock, so a late out-of-order event cannot flip the state back.
    // The row is recorded even for an owner with no device yet: a block must still refuse a device paired
    // later (through a pairing code issued before the block). The caller's SaveChanges commits the change.
    private async Task ApplyAsync(Guid ownerId, bool blocked, DateTimeOffset at, CancellationToken cancellationToken)
    {
        var row = await db.BlockedOwners.SingleOrDefaultAsync(b => b.UserId == ownerId, cancellationToken);
        if (row is null)
        {
            db.BlockedOwners.Add(BlockedOwner.At(ownerId, blocked, at));
        }
        else
        {
            row.Apply(blocked, at);
        }
    }

    public Task SaveAsync(CancellationToken cancellationToken) => db.SaveChangesAsync(cancellationToken);

    public async Task<bool> TrySaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await db.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateException e) when (e is DbUpdateConcurrencyException || e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            db.ChangeTracker.Clear();
            return false;
        }
    }

    public async Task<StatsSnapshot> StatsAsync(DateTimeOffset since, CancellationToken cancellationToken)
    {
        var counters = new Dictionary<string, long>(StringComparer.Ordinal)
        {
            ["devices"] = await db.Devices.CountAsync(d => d.RevokedAt == null, cancellationToken),
            ["packages"] = await db.Packages.CountAsync(p => p.Status == PackageStatus.Ready, cancellationToken),
            ["failedPackages"] = await db.Packages.CountAsync(p => p.Status == PackageStatus.Failed, cancellationToken),
            ["configs"] = await db.Configs.Select(c => c.OwnerId).Distinct().CountAsync(cancellationToken),
            ["personalItems"] = await db.PersonalItems.CountAsync(i => i.RemovedAt == null, cancellationToken),
            [DeadLetters.Counter] = await db.DeadLettersAsync(cancellationToken),
        };
        var packages = await db.Packages.Where(p => p.RequestedAt >= since).Select(p => p.RequestedAt).ToListAsync(cancellationToken);
        return new StatsSnapshot(counters, new Dictionary<string, IReadOnlyList<(DateTimeOffset At, long Value)>>
        {
            ["packages"] = [.. packages.Select(p => (p, 1L))],
        });
    }
}
