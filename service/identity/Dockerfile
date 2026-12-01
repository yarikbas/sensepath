# syntax=docker/dockerfile:1
# Build context: service/ (identity needs building-blocks and contracts).
#   docker build -f service/identity/Dockerfile service
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/dotnet/ building-blocks/dotnet/
COPY identity/global.json identity/Directory.Build.props identity/Directory.Packages.props identity/.editorconfig identity/
COPY identity/src/ identity/src/
RUN dotnet publish identity/src/SensePath.Identity.Api/SensePath.Identity.Api.csproj -c Release -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "SensePath.Identity.Api.dll"]
