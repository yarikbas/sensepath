using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SensePath.Messaging;
using SensePath.ServiceDefaults;
using SensePath.Training.Domain;

namespace SensePath.Training.Infrastructure.Persistence;

public sealed class TrainingDb(DbContextOptions<TrainingDb> options) : DbContext(options)
{
    public DbSet<TrainableDataset> Datasets => Set<TrainableDataset>();

    public DbSet<TrainingJob> Jobs => Set<TrainingJob>();

    public DbSet<ModelVersion> Models => Set<ModelVersion>();

    public DbSet<TrainingComputer> Computers => Set<TrainingComputer>();

    public DbSet<TrainingPreference> Preferences => Set<TrainingPreference>();

    public DbSet<BlockedOwner> BlockedOwners => Set<BlockedOwner>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<TrainableDataset>(d =>
        {
            d.ToTable("trainable_datasets");
            d.HasKey(x => x.DatasetId);
            d.Property(x => x.Name).HasMaxLength(100);
            d.Property(x => x.Bucket).HasMaxLength(100);
            d.Property(x => x.ManifestKey).HasMaxLength(200);
            d.PrimitiveCollection(x => x.Labels);
            d.HasIndex(x => new { x.OwnerId, x.ReadyAt });
        });

        modelBuilder.Entity<TrainingJob>(j =>
        {
            j.ToTable("training_jobs");
            j.HasKey(x => x.Id);
            j.Property(x => x.DatasetName).HasMaxLength(100);
            j.Property(x => x.ManifestKey).HasMaxLength(200);
            // Of a cancel and a worker report at the same moment only the first is saved.
            j.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsConcurrencyToken();
            j.Property(x => x.ModelName).HasMaxLength(ModelCard.MaxNameLength);
            j.Property(x => x.Purpose).HasConversion<string>().HasMaxLength(20).HasDefaultValue(ModelPurpose.General);
            j.Property(x => x.Worker).HasMaxLength(100);
            j.Property(x => x.Place).HasConversion<string>().HasMaxLength(20).HasDefaultValue(TrainingPlace.RemoteServer);
            j.Property(x => x.Error).HasMaxLength(TrainingJob.MaxErrorLength);
            j.PrimitiveCollection(x => x.Labels);
            j.OwnsOne(x => x.Metrics, m => m.ToJson());
            // The per-epoch curve is read and written with its job, never queried on its own.
            j.OwnsMany(x => x.History, h => h.ToJson());
            j.Navigation(x => x.History).HasField("_history").UsePropertyAccessMode(PropertyAccessMode.Field);
            j.Ignore(x => x.IsActive);
            j.Ignore(x => x.ProgressFraction);
            j.Ignore(x => x.ArtifactPrefix);
            j.HasIndex(x => new { x.OwnerId, x.CreatedAt });
            j.HasIndex(x => new { x.DatasetId, x.Status });
            j.HasIndex(x => x.ComputerId);
            // One active job per dataset, also when the button is pressed twice at once.
            j.HasIndex(x => x.DatasetId, TrainingStore.OneActiveJobIndex).IsUnique().HasFilter($"\"Status\" IN ('{nameof(JobStatus.Queued)}', '{nameof(JobStatus.Running)}')");
        });

        modelBuilder.Entity<TrainingComputer>(c =>
        {
            c.ToTable("training_computers");
            c.HasKey(x => x.Id);
            c.Property(x => x.Name).HasMaxLength(TrainingComputer.MaxNameLength);
            c.Property(x => x.Place).HasConversion<string>().HasMaxLength(20);
            c.Property(x => x.KeyHash).HasMaxLength(64);
            c.Ignore(x => x.IsActive);
            c.HasIndex(x => x.KeyHash).IsUnique();
            c.HasIndex(x => x.OwnerId);
        });

        modelBuilder.Entity<TrainingPreference>(p =>
        {
            p.ToTable("training_preferences");
            p.HasKey(x => x.UserId);
            p.Property(x => x.Place).HasConversion<string>().HasMaxLength(20);
        });

        modelBuilder.Entity<ModelVersion>(m =>
        {
            m.ToTable("model_versions");
            m.HasKey(x => x.Id);
            m.Property(x => x.DatasetName).HasMaxLength(100);
            m.Property(x => x.Name).HasMaxLength(ModelCard.MaxNameLength);
            m.Property(x => x.Purpose).HasConversion<string>().HasMaxLength(20).HasDefaultValue(ModelPurpose.General);
            m.Property(x => x.Author).HasMaxLength(ModelCard.MaxAuthorLength);
            m.Property(x => x.TakenDownReason).HasMaxLength(ModelVersion.MaxReasonLength);
            m.Property(x => x.OnnxKey).HasMaxLength(200);
            m.Property(x => x.BlobKey).HasMaxLength(200);
            m.PrimitiveCollection(x => x.Labels);
            m.OwnsOne(x => x.Metrics, x => x.ToJson());
            // Written once and read whole, never queried on its own.
            m.Property(x => x.Evaluation).HasColumnType("jsonb").HasConversion(
                e => JsonSerializer.Serialize(e, JsonSerializerOptions.Web),
                json => JsonSerializer.Deserialize<ModelEvaluation>(json, JsonSerializerOptions.Web));
            // Of two changes at the same moment only the first is saved; otherwise the news about the second could say
            // that a model its owner has just stopped sharing is still for everyone.
            m.Property<uint>("xmin").IsRowVersion();
            m.Ignore(x => x.IsPublished);
            m.Ignore(x => x.IsShared);
            m.Ignore(x => x.IsGoodEnough);
            m.Ignore(x => x.ConcernsAdmin);
            m.HasIndex(x => new { x.DatasetId, x.Version }).IsUnique();
            m.HasIndex(x => new { x.OwnerId, x.CreatedAt });
        });

        modelBuilder.Entity<BlockedOwner>(b =>
        {
            b.ToTable("blocked_owners");
            b.HasKey(x => x.UserId);
            b.Property(x => x.UserId).ValueGeneratedNever();
        });

        modelBuilder.AddOutbox();
        modelBuilder.AddAdminJournal();
        modelBuilder.AddDeletedPeople();
        modelBuilder.AddInbox();
    }
}
