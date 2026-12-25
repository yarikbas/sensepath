using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Devices.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class PackageItemTimes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset[]>(
                name: "PersonalItemTimes",
                table: "packages",
                type: "timestamp with time zone[]",
                nullable: false,
                defaultValue: new DateTimeOffset[0]);

            // Packages requested before: an item that has not changed since is inside as it is now. One that has
            // gets a time that no state of it had.
            migrationBuilder.Sql(
                """
                UPDATE packages p SET "PersonalItemTimes" = ARRAY(
                    SELECT CASE WHEN i."ChangedAt" <= p."RequestedAt" THEN i."ChangedAt" ELSE p."RequestedAt" END
                    FROM unnest(p."PersonalItemIds") WITH ORDINALITY AS packed(id, n)
                    LEFT JOIN personal_items i ON i."ItemId" = packed.id
                    ORDER BY packed.n)
                WHERE cardinality(p."PersonalItemIds") > 0;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PersonalItemTimes",
                table: "packages");
        }
    }
}
