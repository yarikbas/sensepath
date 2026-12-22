# syntax=docker/dockerfile:1
# Build context: service/ (billing needs building-blocks).
#   docker build -f service/billing/Dockerfile service
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/dotnet/ building-blocks/dotnet/
COPY billing/global.json billing/Directory.Build.props billing/Directory.Packages.props billing/.editorconfig billing/
COPY billing/src/ billing/src/
RUN dotnet publish billing/src/SensePath.Billing.Api/SensePath.Billing.Api.csproj -c Release -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
# Ports come from appsettings (Kestrel:Endpoints): 8080 HTTP/1.1 for REST, 8081 HTTP/2 for gRPC.
EXPOSE 8080 8081
USER $APP_UID
ENTRYPOINT ["dotnet", "SensePath.Billing.Api.dll"]
