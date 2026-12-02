using Google.Protobuf;
using Google.Protobuf.WellKnownTypes;
using Microsoft.Extensions.DependencyInjection;

namespace SensePath.Messaging;

/// <summary>Metadata of the event being handled (from its <c>EventEnvelope</c>).</summary>
public sealed record EventContext(string EventId, string AggregateId, DateTimeOffset OccurredAt);

/// <summary>
/// Application-layer handler for one event type. It runs inside the inbox transaction: whatever it
/// writes through the service's DbContext commits together with the "already handled" mark.
/// </summary>
public interface IHandleEvent<in TEvent>
    where TEvent : IMessage
{
    Task HandleAsync(TEvent message, EventContext context, CancellationToken cancellationToken);
}

/// <summary>Maps an event type name (<c>sensepath.identity.v1.UserRegistered</c>) to its handler.</summary>
public sealed class EventHandlerRegistry
{
    internal delegate Task Dispatch(IServiceProvider services, Any payload, EventContext context, CancellationToken cancellationToken);

    private readonly Dictionary<string, Dispatch> _handlers = new(StringComparer.Ordinal);

    public IReadOnlyCollection<string> EventTypes => _handlers.Keys;

    /// <summary>Handle <typeparamref name="TEvent"/> with the <see cref="IHandleEvent{TEvent}"/> registered in DI.</summary>
    public EventHandlerRegistry Add<TEvent>()
        where TEvent : class, IMessage<TEvent>, new()
    {
        _handlers[new TEvent().Descriptor.FullName] = (services, payload, context, ct) =>
            services.GetRequiredService<IHandleEvent<TEvent>>().HandleAsync(payload.Unpack<TEvent>(), context, ct);
        return this;
    }

    internal bool TryGet(string eventType, out Dispatch dispatch) => _handlers.TryGetValue(eventType, out dispatch!);
}
