"""Settings from environment variables, named like the .NET services (``Section__Key``)."""

from __future__ import annotations

import socket
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

TRAINERS = ("yolox", "fake")


@dataclass(frozen=True)
class Config:
    kafka_brokers: str
    kafka_group: str
    storage_url: str
    access_key: str
    secret_key: str
    storage_region: str
    artifact_bucket: str
    worker_name: str
    trainer: str
    compile_blob: bool
    pretrained_weights: Path | None
    work_root: Path
    port: int
    otel_endpoint: str

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> Config:
        def required(name: str) -> str:
            value = env.get(name, "").strip()
            if not value:
                raise ValueError(f"missing setting {name}")
            return value

        trainer = env.get("Worker__Trainer", "yolox")
        if trainer not in TRAINERS:
            raise ValueError(f"Worker__Trainer must be one of {', '.join(TRAINERS)}, not '{trainer}'")
        return cls(
            kafka_brokers=required("Kafka__BootstrapServers"),
            kafka_group=env.get("Kafka__GroupId", "ml-worker"),
            storage_url=required("Storage__ServiceUrl"),
            access_key=required("Storage__AccessKey"),
            secret_key=required("Storage__SecretKey"),
            storage_region=env.get("Storage__Region", "us-east-1"),
            artifact_bucket=env.get("Training__ArtifactBucket", "training-artifacts"),
            worker_name=env.get("Worker__Name") or socket.gethostname(),
            trainer=trainer,
            compile_blob=env.get("Worker__CompileBlob", "true").lower() not in ("false", "0", "no"),
            pretrained_weights=Path(env["Worker__PretrainedWeights"]) if env.get("Worker__PretrainedWeights") else None,
            work_root=Path(env.get("Worker__WorkDir", "/tmp/ml-worker")),
            port=int(env.get("PORT", "8080")),
            otel_endpoint=env.get("OTEL_EXPORTER_OTLP_ENDPOINT", ""),
        )
