# syntax=docker/dockerfile:1
# Build context: service/ (training needs building-blocks).
#   docker build -f service/training/Dockerfile service
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/dotnet/ building-blocks/dotnet/
COPY training/global.json training/Directory.Build.props training/Directory.Packages.props training/.editorconfig training/
COPY training/src/ training/src/
RUN dotnet publish training/src/SensePath.Training.Api/SensePath.Training.Api.csproj -c Release -o /app /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app .
# The model everyone starts with, published at the first start.
COPY training/starter/ starter/
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "SensePath.Training.Api.dll"]
