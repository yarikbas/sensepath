"""Settings from environment variables, named like the .NET services (``Section__Key``)."""

from __future__ import annotations

import socket
import tempfile
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

TRAINERS = ("yolox", "fake")
DEVICES = ("auto", "cuda", "cpu")


@dataclass(frozen=True)
class Config:
    """Work comes either from the site (``site_url``, on a connected computer) or from Kafka (in the cluster)."""

    site_url: str
    site_key: str
    kafka_brokers: str
    kafka_group: str
    storage_url: str
    access_key: str
    secret_key: str
    storage_region: str
    artifact_bucket: str
    worker_name: str
    trainer: str
    device: str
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
        device = env.get("Worker__Device", "auto")
        if device not in DEVICES:
            raise ValueError(f"Worker__Device must be one of {', '.join(DEVICES)}, not '{device}'")

        site_url = env.get("Site__Url", "").strip()
        in_cluster = (lambda _name: "") if site_url else required
        return cls(
            site_url=site_url,
            site_key=required("Site__Key") if site_url else "",
            kafka_brokers=in_cluster("Kafka__BootstrapServers"),
            kafka_group=env.get("Kafka__GroupId", "ml-worker"),
            storage_url=in_cluster("Storage__ServiceUrl"),
            access_key=in_cluster("Storage__AccessKey"),
            secret_key=in_cluster("Storage__SecretKey"),
            storage_region=env.get("Storage__Region", "us-east-1"),
            artifact_bucket=env.get("Training__ArtifactBucket", "training-artifacts"),
            worker_name=env.get("Worker__Name") or socket.gethostname(),
            trainer=trainer,
            device=device,
            compile_blob=env.get("Worker__CompileBlob", "true").lower() not in ("false", "0", "no"),
            pretrained_weights=Path(env["Worker__PretrainedWeights"]) if env.get("Worker__PretrainedWeights") else None,
            work_root=Path(env.get("Worker__WorkDir") or Path(tempfile.gettempdir()) / "ml-worker"),
            port=int(env.get("PORT", "8080")),
            otel_endpoint=env.get("OTEL_EXPORTER_OTLP_ENDPOINT", ""),
        )
