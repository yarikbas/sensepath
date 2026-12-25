using System;
using Microsoft.EntityFrameworkCore.Migrations;
using SensePath.Support.Infrastructure.Starter;

#nullable disable

namespace SensePath.Support.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TeamAndKnowledge : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "AdminAnsweredAt",
                table: "tickets",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "AdminAskedAt",
                table: "tickets",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "AssignedAt",
                table: "tickets",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "AssigneeId",
                table: "tickets",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Helped",
                table: "tickets",
                type: "boolean",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Urgent",
                table: "tickets",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<uint>(
                name: "xmin",
                table: "tickets",
                type: "xid",
                rowVersion: true,
                nullable: false,
                defaultValue: 0u);

            migrationBuilder.AddColumn<bool>(
                name: "Internal",
                table: "ticket_messages",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "Spoken",
                table: "ticket_messages",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "colleagues",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    SeenAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_colleagues", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "frequent_questions",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Language = table.Column<string>(type: "character varying(5)", maxLength: 5, nullable: false),
                    Question = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Answer = table.Column<string>(type: "character varying(4000)", maxLength: 4000, nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_frequent_questions", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "quick_replies",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Title = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Text = table.Column<string>(type: "character varying(4000)", maxLength: 4000, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_quick_replies", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ticket_recordings",
                columns: table => new
                {
                    MessageId = table.Column<Guid>(type: "uuid", nullable: false),
                    ContentType = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    Data = table.Column<byte[]>(type: "bytea", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ticket_recordings", x => x.MessageId);
                    table.ForeignKey(
                        name: "FK_ticket_recordings_ticket_messages_MessageId",
                        column: x => x.MessageId,
                        principalTable: "ticket_messages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_tickets_AdminAskedAt",
                table: "tickets",
                column: "AdminAskedAt");

            migrationBuilder.CreateIndex(
                name: "IX_ticket_messages_AuthorId",
                table: "ticket_messages",
                column: "AuthorId");

            migrationBuilder.CreateIndex(
                name: "IX_frequent_questions_Language_CreatedAt",
                table: "frequent_questions",
                columns: new[] { "Language", "CreatedAt" });

            StarterQuestions.Insert(migrationBuilder);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "colleagues");

            migrationBuilder.DropTable(
                name: "frequent_questions");

            migrationBuilder.DropTable(
                name: "quick_replies");

            migrationBuilder.DropTable(
                name: "ticket_recordings");

            migrationBuilder.DropIndex(
                name: "IX_tickets_AdminAskedAt",
                table: "tickets");

            migrationBuilder.DropIndex(
                name: "IX_ticket_messages_AuthorId",
                table: "ticket_messages");

            migrationBuilder.DropColumn(
                name: "AdminAnsweredAt",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "AdminAskedAt",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "AssignedAt",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "AssigneeId",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "Helped",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "Urgent",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "xmin",
                table: "tickets");

            migrationBuilder.DropColumn(
                name: "Internal",
                table: "ticket_messages");

            migrationBuilder.DropColumn(
                name: "Spoken",
                table: "ticket_messages");
        }
    }
}
