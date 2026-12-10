"""S3 storage adapter (SeaweedFS locally, any S3-compatible store in the cloud)."""

from __future__ import annotations

from pathlib import Path

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError


class S3Storage:
    def __init__(self, url: str, access_key: str, secret_key: str, region: str = "us-east-1") -> None:
        self._client = boto3.client(
            "s3",
            endpoint_url=url,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            region_name=region,
            config=BotoConfig(s3={"addressing_style": "path"}, retries={"max_attempts": 5, "mode": "standard"}),
        )

    def get(self, bucket: str, key: str) -> bytes:
        try:
            return self._client.get_object(Bucket=bucket, Key=key)["Body"].read()
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") in ("NoSuchKey", "404", "NoSuchBucket"):
                raise FileNotFoundError(f"{bucket}/{key}") from error
            raise

    def put_file(self, bucket: str, key: str, path: Path, content_type: str) -> None:
        self._client.upload_file(str(path), bucket, key, ExtraArgs={"ContentType": content_type})

    def ensure_bucket(self, bucket: str) -> None:
        try:
            self._client.head_bucket(Bucket=bucket)
        except ClientError:
            self._client.create_bucket(Bucket=bucket)
