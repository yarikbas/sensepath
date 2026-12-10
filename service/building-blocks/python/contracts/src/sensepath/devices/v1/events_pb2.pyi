import datetime

from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class PackageRequested(_message.Message):
    __slots__ = ("package_id", "owner_id", "model", "config_json", "config_version", "requested_at")
    PACKAGE_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    MODEL_FIELD_NUMBER: _ClassVar[int]
    CONFIG_JSON_FIELD_NUMBER: _ClassVar[int]
    CONFIG_VERSION_FIELD_NUMBER: _ClassVar[int]
    REQUESTED_AT_FIELD_NUMBER: _ClassVar[int]
    package_id: str
    owner_id: str
    model: PackagedModel
    config_json: str
    config_version: int
    requested_at: _timestamp_pb2.Timestamp
    def __init__(self, package_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., model: _Optional[_Union[PackagedModel, _Mapping]] = ..., config_json: _Optional[str] = ..., config_version: _Optional[int] = ..., requested_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class PackagedModel(_message.Message):
    __slots__ = ("model_id", "version", "labels", "bucket", "onnx_key", "blob_key")
    MODEL_ID_FIELD_NUMBER: _ClassVar[int]
    VERSION_FIELD_NUMBER: _ClassVar[int]
    LABELS_FIELD_NUMBER: _ClassVar[int]
    BUCKET_FIELD_NUMBER: _ClassVar[int]
    ONNX_KEY_FIELD_NUMBER: _ClassVar[int]
    BLOB_KEY_FIELD_NUMBER: _ClassVar[int]
    model_id: str
    version: int
    labels: _containers.RepeatedScalarFieldContainer[str]
    bucket: str
    onnx_key: str
    blob_key: str
    def __init__(self, model_id: _Optional[str] = ..., version: _Optional[int] = ..., labels: _Optional[_Iterable[str]] = ..., bucket: _Optional[str] = ..., onnx_key: _Optional[str] = ..., blob_key: _Optional[str] = ...) -> None: ...
