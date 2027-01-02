import datetime

from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class ImageUploaded(_message.Message):
    __slots__ = ("image_id", "dataset_id", "owner_id", "object_key", "content_type", "size_bytes", "uploaded_at")
    IMAGE_ID_FIELD_NUMBER: _ClassVar[int]
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    OBJECT_KEY_FIELD_NUMBER: _ClassVar[int]
    CONTENT_TYPE_FIELD_NUMBER: _ClassVar[int]
    SIZE_BYTES_FIELD_NUMBER: _ClassVar[int]
    UPLOADED_AT_FIELD_NUMBER: _ClassVar[int]
    image_id: str
    dataset_id: str
    owner_id: str
    object_key: str
    content_type: str
    size_bytes: int
    uploaded_at: _timestamp_pb2.Timestamp
    def __init__(self, image_id: _Optional[str] = ..., dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., object_key: _Optional[str] = ..., content_type: _Optional[str] = ..., size_bytes: _Optional[int] = ..., uploaded_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class DatasetReady(_message.Message):
    __slots__ = ("dataset_id", "owner_id", "name", "classes", "image_count", "annotation_count", "approved_at", "manifest_key", "bucket", "approved_by", "labeled_image_count", "starter", "checked_by", "checks_announced")
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    CLASSES_FIELD_NUMBER: _ClassVar[int]
    IMAGE_COUNT_FIELD_NUMBER: _ClassVar[int]
    ANNOTATION_COUNT_FIELD_NUMBER: _ClassVar[int]
    APPROVED_AT_FIELD_NUMBER: _ClassVar[int]
    MANIFEST_KEY_FIELD_NUMBER: _ClassVar[int]
    BUCKET_FIELD_NUMBER: _ClassVar[int]
    APPROVED_BY_FIELD_NUMBER: _ClassVar[int]
    LABELED_IMAGE_COUNT_FIELD_NUMBER: _ClassVar[int]
    STARTER_FIELD_NUMBER: _ClassVar[int]
    CHECKED_BY_FIELD_NUMBER: _ClassVar[int]
    CHECKS_ANNOUNCED_FIELD_NUMBER: _ClassVar[int]
    dataset_id: str
    owner_id: str
    name: str
    classes: _containers.RepeatedCompositeFieldContainer[DatasetClass]
    image_count: int
    annotation_count: int
    approved_at: _timestamp_pb2.Timestamp
    manifest_key: str
    bucket: str
    approved_by: str
    labeled_image_count: int
    starter: bool
    checked_by: _containers.RepeatedCompositeFieldContainer[CheckedBoxes]
    checks_announced: bool
    def __init__(self, dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., name: _Optional[str] = ..., classes: _Optional[_Iterable[_Union[DatasetClass, _Mapping]]] = ..., image_count: _Optional[int] = ..., annotation_count: _Optional[int] = ..., approved_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ..., manifest_key: _Optional[str] = ..., bucket: _Optional[str] = ..., approved_by: _Optional[str] = ..., labeled_image_count: _Optional[int] = ..., starter: _Optional[bool] = ..., checked_by: _Optional[_Iterable[_Union[CheckedBoxes, _Mapping]]] = ..., checks_announced: _Optional[bool] = ...) -> None: ...

class CheckedBoxes(_message.Message):
    __slots__ = ("annotator_id", "box_count")
    ANNOTATOR_ID_FIELD_NUMBER: _ClassVar[int]
    BOX_COUNT_FIELD_NUMBER: _ClassVar[int]
    annotator_id: str
    box_count: int
    def __init__(self, annotator_id: _Optional[str] = ..., box_count: _Optional[int] = ...) -> None: ...

class PhotosChecked(_message.Message):
    __slots__ = ("dataset_id", "checked_by", "checked_at")
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    CHECKED_BY_FIELD_NUMBER: _ClassVar[int]
    CHECKED_AT_FIELD_NUMBER: _ClassVar[int]
    dataset_id: str
    checked_by: _containers.RepeatedCompositeFieldContainer[CheckedBoxes]
    checked_at: _timestamp_pb2.Timestamp
    def __init__(self, dataset_id: _Optional[str] = ..., checked_by: _Optional[_Iterable[_Union[CheckedBoxes, _Mapping]]] = ..., checked_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class WantedThingCollected(_message.Message):
    __slots__ = ("item_id", "owner_id", "class_key", "collected_at")
    ITEM_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    CLASS_KEY_FIELD_NUMBER: _ClassVar[int]
    COLLECTED_AT_FIELD_NUMBER: _ClassVar[int]
    item_id: str
    owner_id: str
    class_key: str
    collected_at: _timestamp_pb2.Timestamp
    def __init__(self, item_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., class_key: _Optional[str] = ..., collected_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class DatasetClass(_message.Message):
    __slots__ = ("class_id", "key", "name")
    CLASS_ID_FIELD_NUMBER: _ClassVar[int]
    KEY_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    class_id: str
    key: str
    name: str
    def __init__(self, class_id: _Optional[str] = ..., key: _Optional[str] = ..., name: _Optional[str] = ...) -> None: ...

class PersonalItemReady(_message.Message):
    __slots__ = ("item_id", "owner_id", "name", "class_key", "bucket", "photo_keys", "ready_at")
    ITEM_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    CLASS_KEY_FIELD_NUMBER: _ClassVar[int]
    BUCKET_FIELD_NUMBER: _ClassVar[int]
    PHOTO_KEYS_FIELD_NUMBER: _ClassVar[int]
    READY_AT_FIELD_NUMBER: _ClassVar[int]
    item_id: str
    owner_id: str
    name: str
    class_key: str
    bucket: str
    photo_keys: _containers.RepeatedScalarFieldContainer[str]
    ready_at: _timestamp_pb2.Timestamp
    def __init__(self, item_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., name: _Optional[str] = ..., class_key: _Optional[str] = ..., bucket: _Optional[str] = ..., photo_keys: _Optional[_Iterable[str]] = ..., ready_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class PersonalItemRemoved(_message.Message):
    __slots__ = ("item_id", "owner_id", "removed_at")
    ITEM_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    REMOVED_AT_FIELD_NUMBER: _ClassVar[int]
    item_id: str
    owner_id: str
    removed_at: _timestamp_pb2.Timestamp
    def __init__(self, item_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., removed_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class DatasetDeleted(_message.Message):
    __slots__ = ("dataset_id", "owner_id", "deleted_at")
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    DELETED_AT_FIELD_NUMBER: _ClassVar[int]
    dataset_id: str
    owner_id: str
    deleted_at: _timestamp_pb2.Timestamp
    def __init__(self, dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., deleted_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...
