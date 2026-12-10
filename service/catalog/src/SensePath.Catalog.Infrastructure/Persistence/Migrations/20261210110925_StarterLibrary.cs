using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace SensePath.Catalog.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// The starter class library every user can pick from: common household objects and all hryvnia
    /// banknotes in circulation. Ids are fixed (UUIDv5 of the key) so every environment shares them.
    /// Names are the Ukrainian words the device speaks; admins can add more in the app.
    /// A class an admin already created with the same key is kept as it is.
    /// </summary>
    public partial class StarterLibrary : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                INSERT INTO object_classes ("Id", "Key", "Name", "OwnerId", "CreatedAt") VALUES
                ('aa354e54-16fe-563b-8efc-2e01927b5a5a', 'uah-1', '1 гривня', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('bf0ae1a3-1469-5b80-aa1f-872366c9ed55', 'uah-2', '2 гривні', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('49d48a76-892f-5807-b0f1-661d12e508e4', 'uah-5', '5 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('e3111ef8-4944-5cd9-94b5-5045f2c54449', 'uah-10', '10 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('aeaac789-94d0-5d76-8cbb-ef1f14d78b71', 'uah-20', '20 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('51fbeebb-c81f-5712-a16a-c83757feaf71', 'uah-50', '50 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('fb150933-a39d-507d-8b52-c0fac6264a52', 'uah-100', '100 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('3f09fa92-bce7-5716-b103-a23d183e51a9', 'uah-200', '200 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('917373c0-78d2-564c-8cff-dace0b3144f9', 'uah-500', '500 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('1af51eba-825e-56ce-b79f-ed35b3f3eba1', 'uah-1000', '1000 гривень', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('8ed3a170-7e55-56a3-9881-8695aad05b32', 'keys', 'Ключі', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('5cb69232-bb79-56a1-bbac-d2e06f6a7149', 'wallet', 'Гаманець', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('807509e4-6d2c-5ae7-b212-b30cf6a1d343', 'phone', 'Телефон', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('12bd81e4-bf42-5ccb-9f8c-353defebf69f', 'glasses', 'Окуляри', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('4694dbc2-75f0-5b63-b4d1-40131f3201e9', 'bank-card', 'Банківська картка', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('ad994f9f-2b91-50ec-baef-e0f2272402e6', 'cup', 'Чашка', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('436a64ef-05a4-5586-bca6-de1404e908a2', 'plate', 'Тарілка', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('80c51142-4f2c-5659-8b9d-9d8bbd154744', 'bottle', 'Пляшка', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('0cd62a82-7cb4-5204-be66-910fd67bf1c1', 'remote-control', 'Пульт', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('c57dd5c1-e5b8-5cf3-8bcd-dd0008a16f1e', 'headphones', 'Навушники', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('2f26366a-7505-58d0-9be2-9290145773d7', 'bag', 'Сумка', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('131f5a87-884b-5ce1-8bde-57cd70b23bdb', 'door', 'Двері', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('ac6fc596-22ae-5c52-bcc2-8632c9119907', 'chair', 'Стілець', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00'),
                ('1efc67a5-63ef-5904-9de3-d2f6c574226b', 'table', 'Стіл', NULL, TIMESTAMPTZ '2026-12-10 00:00:00+00')
                ON CONFLICT DO NOTHING;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Classes already used in a dataset stay.
            migrationBuilder.Sql("""
                DELETE FROM object_classes c
                WHERE c."Id" IN (
                'aa354e54-16fe-563b-8efc-2e01927b5a5a',
                'bf0ae1a3-1469-5b80-aa1f-872366c9ed55',
                '49d48a76-892f-5807-b0f1-661d12e508e4',
                'e3111ef8-4944-5cd9-94b5-5045f2c54449',
                'aeaac789-94d0-5d76-8cbb-ef1f14d78b71',
                '51fbeebb-c81f-5712-a16a-c83757feaf71',
                'fb150933-a39d-507d-8b52-c0fac6264a52',
                '3f09fa92-bce7-5716-b103-a23d183e51a9',
                '917373c0-78d2-564c-8cff-dace0b3144f9',
                '1af51eba-825e-56ce-b79f-ed35b3f3eba1',
                '8ed3a170-7e55-56a3-9881-8695aad05b32',
                '5cb69232-bb79-56a1-bbac-d2e06f6a7149',
                '807509e4-6d2c-5ae7-b212-b30cf6a1d343',
                '12bd81e4-bf42-5ccb-9f8c-353defebf69f',
                '4694dbc2-75f0-5b63-b4d1-40131f3201e9',
                'ad994f9f-2b91-50ec-baef-e0f2272402e6',
                '436a64ef-05a4-5586-bca6-de1404e908a2',
                '80c51142-4f2c-5659-8b9d-9d8bbd154744',
                '0cd62a82-7cb4-5204-be66-910fd67bf1c1',
                'c57dd5c1-e5b8-5cf3-8bcd-dd0008a16f1e',
                '2f26366a-7505-58d0-9be2-9290145773d7',
                '131f5a87-884b-5ce1-8bde-57cd70b23bdb',
                'ac6fc596-22ae-5c52-bcc2-8632c9119907',
                '1efc67a5-63ef-5904-9de3-d2f6c574226b'
                )
                AND NOT EXISTS (SELECT 1 FROM dataset_classes d WHERE d."ClassId" = c."Id");
                """);
        }
    }
}
