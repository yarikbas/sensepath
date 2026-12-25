using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class WithoutLabelStudio : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Projects of deleted datasets that Label Studio has not deleted yet: they are not files in our storage.
            migrationBuilder.Sql("""DELETE FROM leftovers WHERE "Kind" <> 'File';""");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "leftovers");

            migrationBuilder.DropColumn(
                name: "LabelingProjectId",
                table: "datasets");

            migrationBuilder.RenameColumn(
                name: "Target",
                table: "leftovers",
                newName: "Key");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "Key",
                table: "leftovers",
                newName: "Target");

            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "leftovers",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "File");

            migrationBuilder.AddColumn<string>(
                name: "LabelingProjectId",
                table: "datasets",
                type: "character varying(50)",
                maxLength: 50,
                nullable: true);
        }
    }
}
