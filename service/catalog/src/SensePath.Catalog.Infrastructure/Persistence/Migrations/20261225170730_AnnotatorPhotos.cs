using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AnnotatorPhotos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "PublishesPhotos",
                table: "datasets",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "CheckedAt",
                table: "dataset_images",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "CheckedById",
                table: "dataset_images",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "HeldById",
                table: "dataset_images",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "HeldUntil",
                table: "dataset_images",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "PublishedAt",
                table: "dataset_images",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "RefusalNote",
                table: "dataset_images",
                type: "character varying(300)",
                maxLength: 300,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_dataset_images_CheckedById_CheckedAt",
                table: "dataset_images",
                columns: new[] { "CheckedById", "CheckedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_dataset_images_PublishedAt",
                table: "dataset_images",
                column: "PublishedAt",
                filter: "\"PublishedAt\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_dataset_images_CheckedById_CheckedAt",
                table: "dataset_images");

            migrationBuilder.DropIndex(
                name: "IX_dataset_images_PublishedAt",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "PublishesPhotos",
                table: "datasets");

            migrationBuilder.DropColumn(
                name: "CheckedAt",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "CheckedById",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "HeldById",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "HeldUntil",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "PublishedAt",
                table: "dataset_images");

            migrationBuilder.DropColumn(
                name: "RefusalNote",
                table: "dataset_images");
        }
    }
}
