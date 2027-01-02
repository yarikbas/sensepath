using System.Security.Cryptography;
using System.Text;
using SensePath.Training.Domain;

namespace SensePath.Training.Application;

/// <summary>A new computer and its key. The key is shown once; the service keeps only its hash.</summary>
public sealed record ConnectedComputer(TrainingComputer Computer, string Key);

/// <summary>What people do with their computers: choose where to train, connect and disconnect.</summary>
public sealed class ComputersService(ITrainingStore store, WaitingJobs waiting, TimeProvider clock)
{
    public const int MaxComputers = 10;

    public async Task<TrainingPlace> PlaceAsync(Caller caller, CancellationToken ct) =>
        (await store.FindPreferenceAsync(caller.UserId, ct))?.Place ?? TrainingPlace.RemoteServer;

    public async Task ChooseAsync(Caller caller, TrainingPlace place, CancellationToken ct)
    {
        var preference = await store.FindPreferenceAsync(caller.UserId, ct);
        if (preference is null)
        {
            store.Add(TrainingPreference.Create(caller.UserId, place));
        }
        else
        {
            preference.Choose(place);
        }

        await store.SaveChangesAsync(ct);
    }

    public Task<IReadOnlyList<TrainingComputer>> ComputersAsync(Caller caller, CancellationToken ct) =>
        store.ComputersOfAsync(caller.UserId, ct);

    /// <summary>A server computer sees every user's photos, so only an admin connects one.</summary>
    public async Task<ConnectedComputer> ConnectAsync(Caller caller, string? name, TrainingPlace place, CancellationToken ct)
    {
        if (place == TrainingPlace.RemoteServer && !caller.IsAdmin)
        {
            throw new ForbiddenException("Only an admin connects a server computer.");
        }

        if ((await store.ComputersOfAsync(caller.UserId, ct)).Count >= MaxComputers)
        {
            throw new DomainException("TooManyComputers", $"Up to {MaxComputers} computers can be connected.");
        }

        var key = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        var computer = TrainingComputer.Connect(caller.UserId, name, place, HashOf(key), clock.GetUtcNow());
        store.Add(computer);
        await store.SaveChangesAsync(ct);
        return new ConnectedComputer(computer, key);
    }

    /// <summary>The key stops working at once; a job the computer was running fails, because nobody will finish it. Jobs that waited for the last computer do not wait for nothing.</summary>
    public async Task DisconnectAsync(Caller caller, Guid id, CancellationToken ct)
    {
        var computer = await store.FindComputerAsync(id, ct);
        if (computer is not { IsActive: true } || computer.OwnerId != caller.UserId)
        {
            throw new NotFoundException("Computer not found.");
        }

        var now = clock.GetUtcNow();
        computer.Disconnect(now);
        foreach (var job in await store.RunningJobsOnAsync(id, ct))
        {
            job.Fail(FailureCodes.ComputerDisconnected, now);
        }

        await store.SaveChangesAsync(ct); // so that the questions below see the computer as gone
        if (computer.Place == TrainingPlace.RemoteServer)
        {
            await waiting.ServerGoneAsync(ct);
        }
        else
        {
            await waiting.OwnComputerGoneAsync(caller.UserId, ct);
        }

        await store.SaveChangesAsync(ct);
    }

    internal static string HashOf(string key) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)));
}
