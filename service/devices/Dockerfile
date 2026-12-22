# syntax=docker/dockerfile:1
# Build context: service/ (devices needs building-blocks).
#   docker build -f service/devices/Dockerfile service
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/dotnet/ building-blocks/dotnet/
COPY devices/global.json devices/Directory.Build.props devices/Directory.Packages.props devices/.editorconfig devices/
COPY devices/src/ devices/src/
RUN dotnet publish devices/src/SensePath.Devices.Api/SensePath.Devices.Api.csproj -c Release -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "SensePath.Devices.Api.dll"]
