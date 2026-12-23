using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Devices.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ModelCards : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Author",
                table: "published_models",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Name",
                table: "published_models",
                type: "character varying(60)",
                maxLength: 60,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Purpose",
                table: "published_models",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "General");

            migrationBuilder.AddColumn<string>(
                name: "Quality",
                table: "published_models",
                type: "jsonb",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Author",
                table: "published_models");

            migrationBuilder.DropColumn(
                name: "Name",
                table: "published_models");

            migrationBuilder.DropColumn(
                name: "Purpose",
                table: "published_models");

            migrationBuilder.DropColumn(
                name: "Quality",
                table: "published_models");
        }
    }
}
