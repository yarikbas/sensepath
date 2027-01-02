using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Billing.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class RefundsAndChecks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_contributions",
                table: "contributions");

            migrationBuilder.AddColumn<string>(
                name: "ProviderReference",
                table: "payments",
                type: "character varying(250)",
                maxLength: 250,
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "RefundedCents",
                table: "payments",
                type: "bigint",
                nullable: false,
                defaultValue: 0L);

            migrationBuilder.AddPrimaryKey(
                name: "PK_contributions",
                table: "contributions",
                columns: new[] { "DatasetId", "UserId", "Kind", "EarnedAt" });

            migrationBuilder.CreateTable(
                name: "deleted_people",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_deleted_people", x => x.UserId);
                });

            migrationBuilder.Sql(
                """
                UPDATE payments SET "RefundedCents" = "AmountCents" WHERE "Status" = 'Refunded';
                UPDATE payments SET "FailureReason" = CASE
                    WHEN "FailureReason" LIKE 'charged %' THEN 'wrongSum'
                    WHEN "FailureReason" = 'the payment page did not open' THEN 'pageFailed'
                    WHEN "FailureReason" IN ('not paid within a day', 'nobody paid on the Stripe page') THEN 'notPaid'
                    ELSE 'declined' END
                WHERE "FailureReason" IS NOT NULL;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "deleted_people");

            migrationBuilder.DropPrimaryKey(
                name: "PK_contributions",
                table: "contributions");

            migrationBuilder.DropColumn(
                name: "ProviderReference",
                table: "payments");

            migrationBuilder.DropColumn(
                name: "RefundedCents",
                table: "payments");

            migrationBuilder.AddPrimaryKey(
                name: "PK_contributions",
                table: "contributions",
                columns: new[] { "DatasetId", "UserId", "Kind" });
        }
    }
}
