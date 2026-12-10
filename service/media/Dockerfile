# syntax=docker/dockerfile:1
# Build context: service/ (media needs the Rust contracts crate and the .proto files).
#   docker build -f service/media/Dockerfile service
FROM rust:1.97-bookworm AS build
# cmake builds librdkafka (the Kafka client) from source.
RUN apt-get update && apt-get install -y --no-install-recommends cmake && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY contracts/proto/ contracts/proto/
COPY building-blocks/rust/contracts/ building-blocks/rust/contracts/
COPY media/Cargo.toml media/Cargo.lock media/
COPY media/src/ media/src/
RUN cargo build --release --locked --manifest-path media/Cargo.toml

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --no-create-home media
WORKDIR /app
COPY --from=build /src/media/target/release/sensepath-media /app/sensepath-media
COPY media/models/ /app/models/
ENV PORT=8080
EXPOSE 8080
# Numeric user, so Kubernetes can check runAsNonRoot.
USER 10001
ENTRYPOINT ["/app/sensepath-media"]
