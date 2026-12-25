using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Devices.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Configurations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ConfigurationId",
                table: "packages",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ConfigurationName",
                table: "packages",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ConfigurationRevision",
                table: "packages",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "configurations",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    ModelId = table.Column<Guid>(type: "uuid", nullable: false),
                    Things = table.Column<string[]>(type: "text[]", nullable: false),
                    Items = table.Column<string>(type: "jsonb", nullable: false),
                    Revision = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Training = table.Column<string>(type: "jsonb", nullable: true),
                    TrainingDueAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Learned = table.Column<string[]>(type: "text[]", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_configurations", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_configurations_OwnerId",
                table: "configurations",
                column: "OwnerId");

            migrationBuilder.CreateIndex(
                name: "IX_configurations_TrainingDueAt",
                table: "configurations",
                column: "TrainingDueAt");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "configurations");

            migrationBuilder.DropColumn(
                name: "ConfigurationId",
                table: "packages");

            migrationBuilder.DropColumn(
                name: "ConfigurationName",
                table: "packages");

            migrationBuilder.DropColumn(
                name: "ConfigurationRevision",
                table: "packages");
        }
    }
}
