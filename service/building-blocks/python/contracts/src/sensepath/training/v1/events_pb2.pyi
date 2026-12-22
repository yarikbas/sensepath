import datetime

from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class TrainingRequested(_message.Message):
    __slots__ = ("job_id", "dataset_id", "owner_id", "bucket", "manifest_key", "labels", "epochs", "requested_at", "artifact_prefix")
    JOB_ID_FIELD_NUMBER: _ClassVar[int]
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    BUCKET_FIELD_NUMBER: _ClassVar[int]
    MANIFEST_KEY_FIELD_NUMBER: _ClassVar[int]
    LABELS_FIELD_NUMBER: _ClassVar[int]
    EPOCHS_FIELD_NUMBER: _ClassVar[int]
    REQUESTED_AT_FIELD_NUMBER: _ClassVar[int]
    ARTIFACT_PREFIX_FIELD_NUMBER: _ClassVar[int]
    job_id: str
    dataset_id: str
    owner_id: str
    bucket: str
    manifest_key: str
    labels: _containers.RepeatedScalarFieldContainer[str]
    epochs: int
    requested_at: _timestamp_pb2.Timestamp
    artifact_prefix: str
    def __init__(self, job_id: _Optional[str] = ..., dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., bucket: _Optional[str] = ..., manifest_key: _Optional[str] = ..., labels: _Optional[_Iterable[str]] = ..., epochs: _Optional[int] = ..., requested_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., artifact_prefix: _Optional[str] = ...) -> None: ...

class TrainingCancelled(_message.Message):
    __slots__ = ("job_id", "cancelled_at")
    JOB_ID_FIELD_NUMBER: _ClassVar[int]
    CANCELLED_AT_FIELD_NUMBER: _ClassVar[int]
    job_id: str
    cancelled_at: _timestamp_pb2.Timestamp
    def __init__(self, job_id: _Optional[str] = ..., cancelled_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class TrainingStarted(_message.Message):
    __slots__ = ("job_id", "worker", "started_at")
    JOB_ID_FIELD_NUMBER: _ClassVar[int]
    WORKER_FIELD_NUMBER: _ClassVar[int]
    STARTED_AT_FIELD_NUMBER: _ClassVar[int]
    job_id: str
    worker: str
    started_at: _timestamp_pb2.Timestamp
    def __init__(self, job_id: _Optional[str] = ..., worker: _Optional[str] = ..., started_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class TrainingProgress(_message.Message):
    __slots__ = ("job_id", "epoch", "epochs", "loss", "map50", "reported_at")
    JOB_ID_FIELD_NUMBER: _ClassVar[int]
    EPOCH_FIELD_NUMBER: _ClassVar[int]
    EPOCHS_FIELD_NUMBER: _ClassVar[int]
    LOSS_FIELD_NUMBER: _ClassVar[int]
    MAP50_FIELD_NUMBER: _ClassVar[int]
    REPORTED_AT_FIELD_NUMBER: _ClassVar[int]
    job_id: str
    epoch: int
    epochs: int
    loss: float
    map50: float
    reported_at: _timestamp_pb2.Timestamp
    def __init__(self, job_id: _Optional[str] = ..., epoch: _Optional[int] = ..., epochs: _Optional[int] = ..., loss: _Optional[float] = ..., map50: _Optional[float] = ..., reported_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class TrainingSucceeded(_message.Message):
    __slots__ = ("job_id", "metrics", "onnx_key", "blob_key", "finished_at")
    JOB_ID_FIELD_NUMBER: _ClassVar[int]
    METRICS_FIELD_NUMBER: _ClassVar[int]
    ONNX_KEY_FIELD_NUMBER: _ClassVar[int]
    BLOB_KEY_FIELD_NUMBER: _ClassVar[int]
    FINISHED_AT_FIELD_NUMBER: _ClassVar[int]
    job_id: str
    metrics: ModelMetrics
    onnx_key: str
    blob_key: str
    finished_at: _timestamp_pb2.Timestamp
    def __init__(self, job_id: _Optional[str] = ..., metrics: _Optional[_Union[ModelMetrics, _Mapping]] = ..., onnx_key: _Optional[str] = ..., blob_key: _Optional[str] = ..., finished_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class TrainingFailed(_message.Message):
    __slots__ = ("job_id", "reason", "failed_at")
    JOB_ID_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    FAILED_AT_FIELD_NUMBER: _ClassVar[int]
    job_id: str
    reason: str
    failed_at: _timestamp_pb2.Timestamp
    def __init__(self, job_id: _Optional[str] = ..., reason: _Optional[str] = ..., failed_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class ModelMetrics(_message.Message):
    __slots__ = ("map50", "map50_95", "precision", "recall")
    MAP50_FIELD_NUMBER: _ClassVar[int]
    MAP50_95_FIELD_NUMBER: _ClassVar[int]
    PRECISION_FIELD_NUMBER: _ClassVar[int]
    RECALL_FIELD_NUMBER: _ClassVar[int]
    map50: float
    map50_95: float
    precision: float
    recall: float
    def __init__(self, map50: _Optional[float] = ..., map50_95: _Optional[float] = ..., precision: _Optional[float] = ..., recall: _Optional[float] = ...) -> None: ...

class ModelPublished(_message.Message):
    __slots__ = ("model_id", "dataset_id", "owner_id", "version", "labels", "onnx_key", "blob_key", "metrics", "published_at", "shared", "starter")
    MODEL_ID_FIELD_NUMBER: _ClassVar[int]
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    VERSION_FIELD_NUMBER: _ClassVar[int]
    LABELS_FIELD_NUMBER: _ClassVar[int]
    ONNX_KEY_FIELD_NUMBER: _ClassVar[int]
    BLOB_KEY_FIELD_NUMBER: _ClassVar[int]
    METRICS_FIELD_NUMBER: _ClassVar[int]
    PUBLISHED_AT_FIELD_NUMBER: _ClassVar[int]
    SHARED_FIELD_NUMBER: _ClassVar[int]
    STARTER_FIELD_NUMBER: _ClassVar[int]
    model_id: str
    dataset_id: str
    owner_id: str
    version: int
    labels: _containers.RepeatedScalarFieldContainer[str]
    onnx_key: str
    blob_key: str
    metrics: ModelMetrics
    published_at: _timestamp_pb2.Timestamp
    shared: bool
    starter: bool
    def __init__(self, model_id: _Optional[str] = ..., dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., version: _Optional[int] = ..., labels: _Optional[_Iterable[str]] = ..., onnx_key: _Optional[str] = ..., blob_key: _Optional[str] = ..., metrics: _Optional[_Union[ModelMetrics, _Mapping]] = ..., published_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., shared: _Optional[bool] = ..., starter: _Optional[bool] = ...) -> None: ...

class ModelUnpublished(_message.Message):
    __slots__ = ("model_id", "unpublished_at")
    MODEL_ID_FIELD_NUMBER: _ClassVar[int]
    UNPUBLISHED_AT_FIELD_NUMBER: _ClassVar[int]
    model_id: str
    unpublished_at: _timestamp_pb2.Timestamp
    def __init__(self, model_id: _Optional[str] = ..., unpublished_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...
