using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Devices.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class VisibleDevices : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "visible_devices",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: false),
                    Network = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    TokenHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    PreviousDeviceId = table.Column<Guid>(type: "uuid", nullable: true),
                    VisibleUntil = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    DeviceId = table.Column<Guid>(type: "uuid", nullable: true),
                    OwnerId = table.Column<Guid>(type: "uuid", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_visible_devices", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_visible_devices_Network_VisibleUntil",
                table: "visible_devices",
                columns: new[] { "Network", "VisibleUntil" });

            migrationBuilder.CreateIndex(
                name: "IX_visible_devices_TokenHash",
                table: "visible_devices",
                column: "TokenHash",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "visible_devices");
        }
    }
}
