using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PhotoChecks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Check",
                table: "dataset_images",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Waiting");

            migrationBuilder.AddColumn<Guid>(
                name: "ClassId",
                table: "dataset_images",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Refusal",
                table: "dataset_images",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            // Photos of finished datasets were checked in the labeling tool.
            migrationBuilder.Sql("""
                UPDATE dataset_images SET "Check" = 'Accepted'
                WHERE "DatasetId" IN (SELECT "Id" FROM datasets WHERE "Kind" = 'Training' AND "Status" = 'Ready');
                """);

            // With one class in the dataset it is clear what a photo shows.
            migrationBuilder.Sql("""
                UPDATE dataset_images i SET "ClassId" = c."ClassId"
                FROM dataset_classes c JOIN datasets d ON d."Id" = c."DatasetId"
                WHERE i."DatasetId" = c."DatasetId" AND d."Kind" = 'Training' AND d."Status" <> 'Ready'
                  AND (SELECT count(*) FROM dataset_classes o WHERE o."DatasetId" = c."DatasetId") = 1;
                """);

            // The review by an admin is gone: what waited for it goes to an annotator with its boxes.
            migrationBuilder.Sql("""UPDATE datasets SET "Status" = 'Labeling' WHERE "Status" = 'InReview';""");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Check",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "ClassId",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "Refusal",
                table: "dataset_images");
        }
    }
}
