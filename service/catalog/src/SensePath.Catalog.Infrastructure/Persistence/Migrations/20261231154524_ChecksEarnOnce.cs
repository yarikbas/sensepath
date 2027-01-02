using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ChecksEarnOnce : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "CheckSettled",
                table: "dataset_images",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            // Annotators have got the discount already for photos of datasets that are or have been ready.
            migrationBuilder.Sql(
                """
                UPDATE dataset_images i SET "CheckSettled" = true FROM datasets d
                WHERE d."Id" = i."DatasetId" AND i."CheckedById" IS NOT NULL
                    AND (d."Status" = 'Ready' OR EXISTS (SELECT 1 FROM rewarded_photos r WHERE r."OwnerId" = i."OwnerId" AND r."Hash" = i."PerceptualHash"))
                """);

            migrationBuilder.CreateTable(
                name: "deleted_people",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_deleted_people", x => x.UserId);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "deleted_people");

            migrationBuilder.DropColumn(
                name: "CheckSettled",
                table: "dataset_images");
        }
    }
}
