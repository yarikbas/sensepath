using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MediaResults : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CleanKey",
                table: "dataset_images",
                type: "character varying(220)",
                maxLength: 220,
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "DuplicateOfId",
                table: "dataset_images",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "FacesBlurred",
                table: "dataset_images",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Height",
                table: "dataset_images",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "PerceptualHash",
                table: "dataset_images",
                type: "bigint",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "ProcessedAt",
                table: "dataset_images",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Rejection",
                table: "dataset_images",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ThumbnailKey",
                table: "dataset_images",
                type: "character varying(220)",
                maxLength: 220,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Width",
                table: "dataset_images",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "inbox_messages",
                columns: table => new
                {
                    Consumer = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    EventId = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    EventType = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    ProcessedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_inbox_messages", x => new { x.Consumer, x.EventId });
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "inbox_messages");

            migrationBuilder.DropColumn(
                name: "CleanKey",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "DuplicateOfId",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "FacesBlurred",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "Height",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "PerceptualHash",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "ProcessedAt",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "Rejection",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "ThumbnailKey",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "Width",
                table: "dataset_images");
        }
    }
}
