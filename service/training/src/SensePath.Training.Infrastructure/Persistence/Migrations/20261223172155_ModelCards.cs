using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Training.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ModelCards : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ModelName",
                table: "training_jobs",
                type: "character varying(60)",
                maxLength: 60,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Purpose",
                table: "training_jobs",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "General");

            migrationBuilder.AddColumn<string>(
                name: "Author",
                table: "model_versions",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Evaluation",
                table: "model_versions",
                type: "jsonb",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Name",
                table: "model_versions",
                type: "character varying(60)",
                maxLength: 60,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Purpose",
                table: "model_versions",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "General");

            // xmin, the concurrency token of a model, is a column PostgreSQL has anyway.

            // So far models were called after their datasets.
            migrationBuilder.Sql("""UPDATE model_versions SET "Name" = rtrim(left("DatasetName", 60));""");
            migrationBuilder.Sql("""UPDATE training_jobs SET "ModelName" = rtrim(left("DatasetName", 60));""");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ModelName",
                table: "training_jobs");

            migrationBuilder.DropColumn(
                name: "Purpose",
                table: "training_jobs");

            migrationBuilder.DropColumn(
                name: "Author",
                table: "model_versions");

            migrationBuilder.DropColumn(
                name: "Evaluation",
                table: "model_versions");

            migrationBuilder.DropColumn(
                name: "Name",
                table: "model_versions");

            migrationBuilder.DropColumn(
                name: "Purpose",
                table: "model_versions");
        }
    }
}
