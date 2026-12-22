"""Settings from environment variables, named like the .NET services (``Section__Key``)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    kafka_brokers: str
    kafka_group: str
    storage_url: str
    access_key: str
    secret_key: str
    storage_region: str
    package_bucket: str
    private_key_pem: bytes
    port: int

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> Config:
        def required(name: str) -> str:
            value = env.get(name, "").strip()
            if not value:
                raise ValueError(f"missing setting {name}")
            return value

        return cls(
            kafka_brokers=required("Kafka__BootstrapServers"),
            kafka_group=env.get("Kafka__GroupId", "packager"),
            storage_url=required("Storage__ServiceUrl"),
            access_key=required("Storage__AccessKey"),
            secret_key=required("Storage__SecretKey"),
            storage_region=env.get("Storage__Region", "us-east-1"),
            package_bucket=env.get("Packaging__Bucket", "device-packages"),
            private_key_pem=(required("Signing__PrivateKey") + "\n").encode(),
            port=int(env.get("PORT", "8080")),
        )
