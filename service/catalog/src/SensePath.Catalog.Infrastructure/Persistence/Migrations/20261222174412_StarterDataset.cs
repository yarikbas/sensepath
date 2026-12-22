using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// A library class now comes only with photos: the ready-made dataset adds its classes when it is imported.
    /// The class names seeded before it, which never had photos, go, unless somebody's dataset already uses them.
    /// </summary>
    public partial class StarterDataset : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "SharesFiles",
                table: "dataset_images",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.Sql("""
                DELETE FROM object_classes c
                WHERE c."OwnerId" IS NULL AND NOT EXISTS (SELECT 1 FROM dataset_classes d WHERE d."ClassId" = c."Id");
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SharesFiles",
                table: "dataset_images");
        }
    }
}
