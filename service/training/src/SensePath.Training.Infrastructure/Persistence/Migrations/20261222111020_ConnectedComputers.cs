using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Training.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ConnectedComputers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "ComputerId",
                table: "training_jobs",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Place",
                table: "training_jobs",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "RemoteServer");

            migrationBuilder.AddColumn<bool>(
                name: "WaitsForComputer",
                table: "training_jobs",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "training_computers",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    Place = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    KeyHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ConnectedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    LastSeenAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    DisconnectedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_training_computers", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "training_preferences",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Place = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_training_preferences", x => x.UserId);
                });

            migrationBuilder.CreateIndex(
                name: "IX_training_jobs_ComputerId",
                table: "training_jobs",
                column: "ComputerId");

            migrationBuilder.CreateIndex(
                name: "IX_training_computers_KeyHash",
                table: "training_computers",
                column: "KeyHash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_training_computers_OwnerId",
                table: "training_computers",
                column: "OwnerId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "training_computers");

            migrationBuilder.DropTable(
                name: "training_preferences");

            migrationBuilder.DropIndex(
                name: "IX_training_jobs_ComputerId",
                table: "training_jobs");

            migrationBuilder.DropColumn(
                name: "ComputerId",
                table: "training_jobs");

            migrationBuilder.DropColumn(
                name: "Place",
                table: "training_jobs");

            migrationBuilder.DropColumn(
                name: "WaitsForComputer",
                table: "training_jobs");
        }
    }
}
