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
        return services;
    }
}
