using Microsoft.EntityFrameworkCore;
using SensePath.Messaging;
using SensePath.ServiceDefaults;
using SensePath.Support.Domain;

namespace SensePath.Support.Infrastructure.Persistence;

public sealed class SupportDb(DbContextOptions<SupportDb> options) : DbContext(options)
{
    public DbSet<Ticket> Tickets => Set<Ticket>();

    public DbSet<TicketMessage> Messages => Set<TicketMessage>();

    public DbSet<TicketRecording> Recordings => Set<TicketRecording>();

    public DbSet<Colleague> Colleagues => Set<Colleague>();

    public DbSet<FrequentQuestion> Questions => Set<FrequentQuestion>();

    public DbSet<QuickReply> QuickReplies => Set<QuickReply>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        modelBuilder.AddInbox();
        modelBuilder.AddOutbox();

        modelBuilder.Entity<Ticket>(t =>
        {
            t.ToTable("tickets");
            t.HasKey(x => x.Id);
            t.Property(x => x.Id).ValueGeneratedNever();
            t.Property(x => x.OwnerName).HasMaxLength(Ticket.MaxNameLength);
            t.Property(x => x.Subject).HasMaxLength(Ticket.MaxSubjectLength);
            t.Property(x => x.Status).HasConversion<string>().HasMaxLength(20);
            t.HasIndex(x => new { x.OwnerId, x.UpdatedAt });
            t.HasIndex(x => new { x.Status, x.UpdatedAt });
            t.HasIndex(x => x.AdminAskedAt);
            t.Ignore(x => x.WaitsForAdmin);
            // Two people of the team who take one ticket at the same moment: the second save fails.
            t.Property<uint>("xmin").IsRowVersion();
            t.HasMany(x => x.Messages).WithOne().HasForeignKey(m => m.TicketId).OnDelete(DeleteBehavior.Cascade);
            t.Navigation(x => x.Messages).HasField("_messages").UsePropertyAccessMode(PropertyAccessMode.Field);
        });

        modelBuilder.Entity<TicketMessage>(m =>
        {
            m.ToTable("ticket_messages");
            m.HasKey(x => x.Id);
            m.Property(x => x.Id).ValueGeneratedNever();
            m.Property(x => x.AuthorName).HasMaxLength(Ticket.MaxNameLength);
            m.Property(x => x.Text).HasMaxLength(Ticket.MaxTextLength);
            m.HasIndex(x => new { x.TicketId, x.SentAt });
            m.HasIndex(x => x.AuthorId);
        });

        modelBuilder.Entity<TicketRecording>(r =>
        {
            r.ToTable("ticket_recordings");
            r.HasKey(x => x.MessageId);
            r.Property(x => x.MessageId).ValueGeneratedNever();
            r.Property(x => x.ContentType).HasMaxLength(50);
            r.HasOne<TicketMessage>().WithOne().HasForeignKey<TicketRecording>(x => x.MessageId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Colleague>(c =>
        {
            c.ToTable("colleagues");
            c.HasKey(x => x.Id);
            c.Property(x => x.Id).ValueGeneratedNever();
            c.Property(x => x.Name).HasMaxLength(Ticket.MaxNameLength);
        });

        modelBuilder.Entity<FrequentQuestion>(q =>
        {
            q.ToTable("frequent_questions");
            q.HasKey(x => x.Id);
            q.Property(x => x.Id).ValueGeneratedNever();
            q.Property(x => x.Language).HasMaxLength(5);
            q.Property(x => x.Question).HasMaxLength(FrequentQuestion.MaxQuestionLength);
            q.Property(x => x.Answer).HasMaxLength(Ticket.MaxTextLength);
            q.HasIndex(x => new { x.Language, x.CreatedAt });
        });

        modelBuilder.Entity<QuickReply>(q =>
        {
            q.ToTable("quick_replies");
            q.HasKey(x => x.Id);
            q.Property(x => x.Id).ValueGeneratedNever();
            q.Property(x => x.Title).HasMaxLength(QuickReply.MaxTitleLength);
            q.Property(x => x.Text).HasMaxLength(Ticket.MaxTextLength);
        });

        modelBuilder.AddDeletedPeople();
    }
}
