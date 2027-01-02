using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Identity.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class LetterPurpose : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ForLogin",
                schema: "identity",
                table: "sign_in_codes");

            migrationBuilder.AddColumn<string>(
                name: "PasswordHash",
                schema: "identity",
                table: "sign_in_codes",
                type: "character varying(256)",
                maxLength: 256,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Purpose",
                schema: "identity",
                table: "sign_in_codes",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Password");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PasswordHash",
                schema: "identity",
                table: "sign_in_codes");

            migrationBuilder.DropColumn(
                name: "Purpose",
                schema: "identity",
                table: "sign_in_codes");

            migrationBuilder.AddColumn<bool>(
                name: "ForLogin",
                schema: "identity",
                table: "sign_in_codes",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }
    }
}
