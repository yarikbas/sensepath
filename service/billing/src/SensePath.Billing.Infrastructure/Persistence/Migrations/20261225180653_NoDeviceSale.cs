using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class NoDeviceSale : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DeviceCents",
                table: "settings");

            migrationBuilder.DropColumn(
                name: "OwnsDevice",
                table: "accounts");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<long>(
                name: "DeviceCents",
                table: "settings",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.AddColumn<bool>(
                name: "OwnsDevice",
                table: "accounts",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }
    }
}
