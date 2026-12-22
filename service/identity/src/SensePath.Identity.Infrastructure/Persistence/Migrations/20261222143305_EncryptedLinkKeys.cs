using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Identity.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class EncryptedLinkKeys : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Keys made by older versions are readable, and one would stay in use for up to 90 days. Without them
            // the service makes an encrypted one; links from letters already sent stop working once.
            migrationBuilder.Sql("DELETE FROM identity.data_protection_keys;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The deleted keys are not needed: an older version makes a new one.
        }
    }
}
