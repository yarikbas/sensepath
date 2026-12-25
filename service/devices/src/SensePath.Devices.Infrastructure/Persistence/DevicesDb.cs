using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using SensePath.Devices.Domain;
using SensePath.Messaging;

namespace SensePath.Devices.Infrastructure.Persistence;

public sealed class DevicesDb(DbContextOptions<DevicesDb> options) : DbContext(options)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public DbSet<ConfigVersion> Configs => Set<ConfigVersion>();

    public DbSet<PairingCode> PairingCodes => Set<PairingCode>();

    public DbSet<VisibleDevice> VisibleDevices => Set<VisibleDevice>();

    public DbSet<Device> Devices => Set<Device>();

    public DbSet<PublishedModel> Models => Set<PublishedModel>();

    public DbSet<PersonalItem> PersonalItems => Set<PersonalItem>();

    public DbSet<DatasetClassNames> ClassNames => Set<DatasetClassNames>();

    public DbSet<DevicePackage> Packages => Set<DevicePackage>();

    public DbSet<Delivery> Deliveries => Set<Delivery>();

    public DbSet<BlockedOwner> BlockedOwners => Set<BlockedOwner>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ConfigVersion>(c =>
        {
            c.ToTable("config_versions");
            c.HasKey(x => x.Id);
            // Settings are always read and written whole, so one jsonb column (immutable value).
            c.Property(x => x.Settings)
                .HasColumnType("jsonb")
                .HasConversion(
                    s => JsonSerializer.Serialize(s, Json),
                    s => JsonSerializer.Deserialize<DeviceSettings>(s, Json)!,
                    new ValueComparer<DeviceSettings>((a, b) => ReferenceEquals(a, b), s => s.GetHashCode(), s => s));
            c.HasIndex(x => new { x.OwnerId, x.Version }).IsUnique();
        });

        modelBuilder.Entity<PairingCode>(p =>
        {
            p.ToTable("pairing_codes");
            p.HasKey(x => x.Code);
            p.Property(x => x.Code).HasMaxLength(6);
            // Two devices may enter the same code at the same moment: only one of them is paired.
            p.Property(x => x.UsedAt).IsConcurrencyToken();
        });

        modelBuilder.Entity<VisibleDevice>(v =>
        {
            v.ToTable("visible_devices");
            v.HasKey(x => x.Id);
            v.Property(x => x.Name).HasMaxLength(Device.MaxNameLength);
            v.Property(x => x.Network).HasMaxLength(64);
            v.Property(x => x.TokenHash).HasMaxLength(64);
            v.HasIndex(x => x.TokenHash).IsUnique();
            v.HasIndex(x => new { x.Network, x.VisibleUntil });
            // Two people in one network may take it at the same moment: only one of them gets it.
            v.Property(x => x.DeviceId).IsConcurrencyToken();
        });

        modelBuilder.Entity<Device>(d =>
        {
            d.ToTable("devices");
            d.HasKey(x => x.Id);
            d.Property(x => x.Name).HasMaxLength(Device.MaxNameLength);
            d.Property(x => x.TokenHash).HasMaxLength(64);
            d.HasIndex(x => x.TokenHash).IsUnique();
            d.HasIndex(x => x.OwnerId);
            d.Ignore(x => x.IsActive);
        });

        modelBuilder.Entity<PublishedModel>(m =>
        {
            m.ToTable("published_models");
            m.HasKey(x => x.ModelId);
            m.Property(x => x.ModelId).ValueGeneratedNever();
            m.Property(x => x.OnnxKey).HasMaxLength(200);
            m.Property(x => x.BlobKey).HasMaxLength(200);
            m.PrimitiveCollection(x => x.Labels);
            m.Property(x => x.Name).HasMaxLength(60);
            m.Property(x => x.Purpose).HasMaxLength(20).HasDefaultValue("General");
            m.Property(x => x.Author).HasMaxLength(50);
            // Always read and written whole (immutable value).
            m.Property(x => x.Quality).HasColumnType("jsonb").HasConversion(
                q => JsonSerializer.Serialize(q, Json),
                q => JsonSerializer.Deserialize<ModelQuality>(q, Json));
            m.Ignore(x => x.DisplayName);
        });

        modelBuilder.Entity<PersonalItem>(i =>
        {
            i.ToTable("personal_items");
            i.HasKey(x => x.ItemId);
            i.Property(x => x.ItemId).ValueGeneratedNever();
            i.Property(x => x.Name).HasMaxLength(200);
            i.Property(x => x.ClassKey).HasMaxLength(100);
            i.Property(x => x.Bucket).HasMaxLength(100);
            i.PrimitiveCollection(x => x.PhotoKeys);
            i.HasIndex(x => x.OwnerId);
            i.Ignore(x => x.IsActive);
        });

        modelBuilder.Entity<DatasetClassNames>(c =>
        {
            c.ToTable("class_names");
            c.HasKey(x => x.DatasetId);
            c.Property(x => x.DatasetId).ValueGeneratedNever();
            // Always read and written whole (immutable value).
            c.Property(x => x.Names)
                .HasColumnType("jsonb")
                .HasConversion(
                    n => JsonSerializer.Serialize(n, Json),
                    n => JsonSerializer.Deserialize<Dictionary<string, string>>(n, Json)!,
                    new ValueComparer<IReadOnlyDictionary<string, string>>((a, b) => ReferenceEquals(a, b), n => n.GetHashCode(), n => n));
            c.HasIndex(x => x.OwnerId);
        });

        modelBuilder.Entity<BlockedOwner>(b =>
        {
            b.ToTable("blocked_owners");
            b.HasKey(x => x.UserId);
            b.Property(x => x.UserId).ValueGeneratedNever();
        });

        modelBuilder.Entity<DevicePackage>(p =>
        {
            p.ToTable("packages");
            p.HasKey(x => x.Id);
            p.Property(x => x.ModelName).HasMaxLength(200);
            // A package may be built, given up and removed at the same moment: whoever comes second looks again.
            p.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsConcurrencyToken();
            p.Property(x => x.Bucket).HasMaxLength(100);
            p.Property(x => x.Key).HasMaxLength(200);
            p.Property(x => x.Sha256).HasMaxLength(64);
            p.Property(x => x.Error).HasMaxLength(DevicePackage.MaxErrorLength);
            p.PrimitiveCollection(x => x.PersonalItemIds);
            p.PrimitiveCollection(x => x.PersonalItemTimes);
            p.HasIndex(x => new { x.OwnerId, x.RequestedAt });
        });

        modelBuilder.Entity<Delivery>(d =>
        {
            d.ToTable("deliveries");
            d.HasKey(x => x.Id);
            d.Property(x => x.Kind).HasConversion<string>().HasMaxLength(20);
            d.Property(x => x.Detail).HasMaxLength(Delivery.MaxDetailLength);
            d.HasIndex(x => new { x.DeviceId, x.At });
        });

        modelBuilder.AddOutbox();
        modelBuilder.AddInbox();
    }
}
