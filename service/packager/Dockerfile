# syntax=docker/dockerfile:1
# Build context: service/ (the packager needs the Python contracts package).
#   docker build -f service/packager/Dockerfile service
FROM python:3.13-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /bin/uv
# The venv is built where it will run: its scripts start with an absolute path to its python.
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_PROJECT_ENVIRONMENT=/app/.venv
WORKDIR /src
COPY building-blocks/python/contracts/ building-blocks/python/contracts/
COPY packager/pyproject.toml packager/uv.lock packager/README.md packager/
COPY packager/src/ packager/src/
RUN cd packager && uv sync --locked --no-dev --no-editable

FROM python:3.13-slim AS runtime
RUN useradd --uid 10001 --no-create-home packager
COPY --from=build /app/.venv /app/.venv
ENV PATH=/app/.venv/bin:$PATH PYTHONUNBUFFERED=1 PORT=8080
EXPOSE 8080
USER 10001
ENTRYPOINT ["packager"]
