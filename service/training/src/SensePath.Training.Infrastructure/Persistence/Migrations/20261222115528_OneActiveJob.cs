using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Training.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class OneActiveJob : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Of trainings started twice before this rule only the first goes on, or the index could not be created.
            migrationBuilder.Sql("""
                UPDATE training_jobs AS later SET "Status" = 'Cancelled', "FinishedAt" = now()
                WHERE later."Status" IN ('Queued', 'Running') AND EXISTS (
                    SELECT 1 FROM training_jobs AS first
                    WHERE first."DatasetId" = later."DatasetId" AND first."Status" IN ('Queued', 'Running')
                      AND (first."CreatedAt", first."Id") < (later."CreatedAt", later."Id"));
                """);

            migrationBuilder.CreateIndex(
                name: "IX_training_jobs_one_active",
                table: "training_jobs",
                column: "DatasetId",
                unique: true,
                filter: "\"Status\" IN ('Queued', 'Running')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_training_jobs_one_active",
                table: "training_jobs");
        }
    }
}
