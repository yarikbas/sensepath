# syntax=docker/dockerfile:1
# Build context: service/ (support needs building-blocks).
#   docker build -f service/support/Dockerfile service
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/dotnet/ building-blocks/dotnet/
COPY support/global.json support/Directory.Build.props support/Directory.Packages.props support/.editorconfig support/
COPY support/src/ support/src/
RUN dotnet publish support/src/SensePath.Support.Api/SensePath.Support.Api.csproj -c Release -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "SensePath.Support.Api.dll"]
