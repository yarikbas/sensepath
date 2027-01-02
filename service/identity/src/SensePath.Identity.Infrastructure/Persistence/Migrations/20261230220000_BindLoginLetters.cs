using Microsoft.EntityFrameworkCore.Migrations;

namespace SensePath.Identity.Infrastructure.Persistence.Migrations;

public partial class BindLoginLetters : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.AddColumn<bool>(
            name: "ForLogin",
            schema: "identity",
            table: "sign_in_codes",
            type: "boolean",
            nullable: false,
            defaultValue: false);

    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.DropColumn(name: "ForLogin", schema: "identity", table: "sign_in_codes");
}
