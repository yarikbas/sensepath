using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace SensePath.Messaging;

public static class MessagingServiceCollectionExtensions
{
    /// <summary>
    /// Transactional outbox for <typeparamref name="TDb"/>: <see cref="IEventOutbox"/> (scoped),
    /// the Kafka publisher and the background relay. Configuration sections: <c>Outbox</c>, <c>Kafka</c>.
    /// </summary>
    public static IServiceCollection AddEventOutbox<TDb>(this IServiceCollection services, IConfiguration configuration)
        where TDb : DbContext
    {
        services.Configure<OutboxOptions>(configuration.GetSection(OutboxOptions.SectionName));
        services.Configure<KafkaOptions>(configuration.GetSection(KafkaOptions.SectionName));
        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<IEventOutbox>(sp => new EventOutbox(sp.GetRequiredService<TDb>(), sp.GetRequiredService<TimeProvider>()));
        services.TryAddSingleton<IMessagePublisher, KafkaMessagePublisher>();
        services.AddHostedService<OutboxRelayService<TDb>>();
        services.AddMessageCleanup<TDb>();
        return services;
    }

    /// <summary>
    /// Idempotent Kafka consumer for <typeparamref name="TDb"/> (which must call <c>modelBuilder.AddInbox()</c>).
    /// Configuration sections: <c>Inbox</c>, <c>Kafka</c>. Register handlers on the returned builder.
    /// </summary>
    public static EventInboxBuilder AddEventInbox<TDb>(this IServiceCollection services, IConfiguration configuration)
        where TDb : DbContext
    {
        services.Configure<InboxOptions>(configuration.GetSection(InboxOptions.SectionName));
        services.Configure<KafkaOptions>(configuration.GetSection(KafkaOptions.SectionName));
        services.TryAddSingleton(TimeProvider.System);
        var registry = new EventHandlerRegistry();
        services.AddSingleton(registry);
        services.AddHostedService<KafkaEventConsumer<TDb>>();
        services.AddMessageCleanup<TDb>();
        return new EventInboxBuilder(services, registry);
    }

    /// <summary>A service with an outbox and an inbox asks for it twice; it runs once.</summary>
    private static void AddMessageCleanup<TDb>(this IServiceCollection services)
        where TDb : DbContext =>
        services.AddPeriodicJob<MessageCleanup<TDb>>(MessageCleanup<TDb>.Interval, (cleanup, ct) => cleanup.CleanAsync(ct));
}

public sealed class EventInboxBuilder(IServiceCollection services, EventHandlerRegistry registry)
{
    /// <summary>Handle <typeparamref name="TEvent"/> with <typeparamref name="THandler"/> (scoped).</summary>
    public EventInboxBuilder Handle<TEvent, THandler>()
        where TEvent : class, Google.Protobuf.IMessage<TEvent>, new()
        where THandler : class, IHandleEvent<TEvent>
    {
        services.AddScoped<IHandleEvent<TEvent>, THandler>();
        registry.Add<TEvent>();
        return this;
    }
}
