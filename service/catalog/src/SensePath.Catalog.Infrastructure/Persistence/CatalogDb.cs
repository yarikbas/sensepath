using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SensePath.Catalog.Domain;
using SensePath.Messaging;

namespace SensePath.Catalog.Infrastructure.Persistence;

public sealed class CatalogDb(DbContextOptions<CatalogDb> options) : DbContext(options)
{
    /// <summary>ICU collation: Ukrainian alphabetical order and case-insensitive search for names.</summary>
    public const string UkrainianCollation = "uk-x-icu";

    public DbSet<ObjectClass> Classes => Set<ObjectClass>();

    public DbSet<Dataset> Datasets => Set<Dataset>();

    public DbSet<PhotoConsent> PhotoConsents => Set<PhotoConsent>();

    public DbSet<RewardedPhoto> RewardedPhotos => Set<RewardedPhoto>();

    public DbSet<Leftover> Leftovers => Set<Leftover>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ObjectClass>(c =>
        {
            c.ToTable("object_classes");
            c.HasKey(x => x.Id);
            c.Property(x => x.Key).HasMaxLength(50);
            c.Property(x => x.Name).HasMaxLength(ObjectClass.MaxNameLength).UseCollation(UkrainianCollation);
            c.Ignore(x => x.IsLibrary);
            c.HasIndex(x => new { x.OwnerId, x.Key }).IsUnique().AreNullsDistinct(false);
        });

        modelBuilder.Entity<Dataset>(d =>
        {
            d.ToTable("datasets");
            d.HasKey(x => x.Id);
            d.Property(x => x.Name).HasMaxLength(Dataset.MaxNameLength).UseCollation(UkrainianCollation);
            d.Property(x => x.Description).HasMaxLength(Dataset.MaxDescriptionLength);
            // Of two simultaneous steps (send twice, finish and return) only the first is saved.
            d.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsConcurrencyToken();
            d.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20).HasDefaultValue(DatasetKind.Training);
            d.Ignore(x => x.ClassIds);
            d.Ignore(x => x.IsStarter);
            d.HasMany(x => x.Classes).WithOne().HasForeignKey(x => x.DatasetId).OnDelete(DeleteBehavior.Cascade);
            d.Navigation(x => x.Classes).HasField("_classes").UsePropertyAccessMode(PropertyAccessMode.Field).AutoInclude();
            d.Property(x => x.LabelingProjectId).HasMaxLength(50);
            d.Property(x => x.ReviewNote).HasMaxLength(Dataset.MaxReviewNoteLength);
            d.HasIndex(x => new { x.OwnerId, x.UpdatedAt });
            d.HasIndex(x => new { x.Status, x.UpdatedAt });
        });

        modelBuilder.Entity<DatasetImage>(i =>
        {
            i.ToTable("dataset_images");
            i.HasKey(x => x.Id);
            i.Property(x => x.ObjectKey).HasMaxLength(200);
            i.Property(x => x.ContentType).HasMaxLength(50);
            i.Property(x => x.FileName).HasMaxLength(DatasetImage.MaxFileNameLength);
            // Finished twice at once, or cleaned and given up at once: only the first is saved.
            i.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsConcurrencyToken();
            i.Property(x => x.Check).HasConversion<string>().HasMaxLength(20).HasDefaultValue(PhotoCheck.Waiting);
            i.Property(x => x.Refusal).HasConversion<string>().HasMaxLength(20);
            i.Property(x => x.RefusalNote).HasMaxLength(DatasetImage.MaxRefusalNoteLength);
            i.Ignore(x => x.IsUsable);
            i.Ignore(x => x.IsInCatalogue);
            i.Property(x => x.CleanKey).HasMaxLength(220);
            i.Property(x => x.ThumbnailKey).HasMaxLength(220);
            i.Property(x => x.Rejection).HasConversion<string>().HasMaxLength(20);
            // PostgreSQL has no unsigned 64-bit type: keep the same bits in a bigint.
            i.Property(x => x.PerceptualHash).HasConversion(h => h.HasValue ? (long?)unchecked((long)h.Value) : null, v => v.HasValue ? (ulong?)unchecked((ulong)v.Value) : null);
            i.Property(x => x.Credit).HasColumnType("jsonb").HasConversion(
                c => JsonSerializer.Serialize(c, JsonSerializerOptions.Web),
                json => JsonSerializer.Deserialize<PhotoCredit>(json, JsonSerializerOptions.Web)!);
            i.HasOne<Dataset>().WithMany().HasForeignKey(x => x.DatasetId).OnDelete(DeleteBehavior.Cascade);
            i.HasIndex(x => new { x.DatasetId, x.CreatedAt });
            i.HasIndex(x => new { x.CheckedById, x.CheckedAt });
            i.HasIndex(x => x.PublishedAt).HasFilter("\"PublishedAt\" IS NOT NULL");
        });

        modelBuilder.Entity<PhotoConsent>(c =>
        {
            c.ToTable("photo_consents");
            c.HasKey(x => x.UserId);
            c.Property(x => x.UserId).ValueGeneratedNever();
        });

        modelBuilder.Entity<RewardedPhoto>(p =>
        {
            p.ToTable("rewarded_photos");
            p.HasKey(x => new { x.OwnerId, x.Hash });
            p.Property(x => x.OwnerId).ValueGeneratedNever();
            p.Property(x => x.Hash).ValueGeneratedNever().HasConversion(h => unchecked((long)h), v => unchecked((ulong)v));
        });

        modelBuilder.Entity<Leftover>(l =>
        {
            l.ToTable("leftovers");
            l.HasKey(x => x.Id);
            l.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20);
            l.Property(x => x.Target).HasMaxLength(Leftover.MaxTargetLength);
            l.HasIndex(x => x.NextTryAt);
        });

        modelBuilder.AddOutbox();
        modelBuilder.AddInbox();

        modelBuilder.Entity<Annotation>(a =>
        {
            a.ToTable("annotations");
            a.HasKey(x => x.Id);
            a.HasOne<Dataset>().WithMany().HasForeignKey(x => x.DatasetId).OnDelete(DeleteBehavior.Cascade);
            a.HasOne<DatasetImage>().WithMany().HasForeignKey(x => x.ImageId).OnDelete(DeleteBehavior.Cascade);
            a.HasOne<ObjectClass>().WithMany().HasForeignKey(x => x.ClassId).OnDelete(DeleteBehavior.Restrict);
            a.HasIndex(x => new { x.DatasetId, x.ImageId });
        });

        modelBuilder.Entity<DatasetClass>(dc =>
        {
            dc.ToTable("dataset_classes");
            dc.HasKey(x => new { x.DatasetId, x.ClassId });
            dc.HasOne<ObjectClass>().WithMany().HasForeignKey(x => x.ClassId).OnDelete(DeleteBehavior.Restrict);
        });
    }
}
