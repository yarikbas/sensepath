"""S3 storage adapter (SeaweedFS locally, any S3-compatible store in the cloud)."""

from __future__ import annotations

from collections.abc import Iterator
from typing import BinaryIO

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError

from .builder import StorageError

_PIECE = 1 << 20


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

    def read(self, bucket: str, key: str) -> Iterator[bytes]:
        try:
            yield from self._client.get_object(Bucket=bucket, Key=key)["Body"].iter_chunks(_PIECE)
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") in ("NoSuchKey", "404", "NoSuchBucket"):
                raise FileNotFoundError(f"{bucket}/{key}") from error
            raise StorageError(str(error)) from error
        except BotoCoreError as error:
            raise StorageError(str(error)) from error

    def put(self, bucket: str, key: str, data: bytes | BinaryIO, content_type: str) -> None:
        try:
            self._client.put_object(Bucket=bucket, Key=key, Body=data, ContentType=content_type)
        except (BotoCoreError, ClientError) as error:
            raise StorageError(str(error)) from error

    def ensure_bucket(self, bucket: str) -> None:
        try:
            self._client.head_bucket(Bucket=bucket)
        except ClientError:
            self._client.create_bucket(Bucket=bucket)
