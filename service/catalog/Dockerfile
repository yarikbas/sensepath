# syntax=docker/dockerfile:1
# Build context: service/ (catalog needs building-blocks).
#   docker build -f service/catalog/Dockerfile service
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/dotnet/ building-blocks/dotnet/
COPY catalog/global.json catalog/Directory.Build.props catalog/Directory.Packages.props catalog/.editorconfig catalog/
COPY catalog/src/ catalog/src/
RUN dotnet publish catalog/src/SensePath.Catalog.Api/SensePath.Catalog.Api.csproj -c Release -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
# The ready-made dataset, imported into the database and storage at the first start.
COPY catalog/starter/ starter/
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "SensePath.Catalog.Api.dll"]
