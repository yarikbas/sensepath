import datetime

from google.protobuf import timestamp_pb2 as _timestamp_pb2
from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Mapping as _Mapping
from typing import ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class RejectionReason(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    REJECTION_REASON_UNSPECIFIED: _ClassVar[RejectionReason]
    REJECTION_REASON_UNREADABLE: _ClassVar[RejectionReason]
    REJECTION_REASON_TOO_SMALL: _ClassVar[RejectionReason]
    REJECTION_REASON_TOO_LARGE: _ClassVar[RejectionReason]
REJECTION_REASON_UNSPECIFIED: RejectionReason
REJECTION_REASON_UNREADABLE: RejectionReason
REJECTION_REASON_TOO_SMALL: RejectionReason
REJECTION_REASON_TOO_LARGE: RejectionReason

class ImageProcessed(_message.Message):
    __slots__ = ("image_id", "dataset_id", "owner_id", "object_key", "content_type", "size_bytes", "width", "height", "thumbnail_key", "perceptual_hash", "faces_blurred", "processed_at")
    IMAGE_ID_FIELD_NUMBER: _ClassVar[int]
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    OBJECT_KEY_FIELD_NUMBER: _ClassVar[int]
    CONTENT_TYPE_FIELD_NUMBER: _ClassVar[int]
    SIZE_BYTES_FIELD_NUMBER: _ClassVar[int]
    WIDTH_FIELD_NUMBER: _ClassVar[int]
    HEIGHT_FIELD_NUMBER: _ClassVar[int]
    THUMBNAIL_KEY_FIELD_NUMBER: _ClassVar[int]
    PERCEPTUAL_HASH_FIELD_NUMBER: _ClassVar[int]
    FACES_BLURRED_FIELD_NUMBER: _ClassVar[int]
    PROCESSED_AT_FIELD_NUMBER: _ClassVar[int]
    image_id: str
    dataset_id: str
    owner_id: str
    object_key: str
    content_type: str
    size_bytes: int
    width: int
    height: int
    thumbnail_key: str
    perceptual_hash: int
    faces_blurred: int
    processed_at: _timestamp_pb2.Timestamp
    def __init__(self, image_id: _Optional[str] = ..., dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., object_key: _Optional[str] = ..., content_type: _Optional[str] = ..., size_bytes: _Optional[int] = ..., width: _Optional[int] = ..., height: _Optional[int] = ..., thumbnail_key: _Optional[str] = ..., perceptual_hash: _Optional[int] = ..., faces_blurred: _Optional[int] = ..., processed_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...

class ImageRejected(_message.Message):
    __slots__ = ("image_id", "dataset_id", "owner_id", "object_key", "reason", "processed_at")
    IMAGE_ID_FIELD_NUMBER: _ClassVar[int]
    DATASET_ID_FIELD_NUMBER: _ClassVar[int]
    OWNER_ID_FIELD_NUMBER: _ClassVar[int]
    OBJECT_KEY_FIELD_NUMBER: _ClassVar[int]
    REASON_FIELD_NUMBER: _ClassVar[int]
    PROCESSED_AT_FIELD_NUMBER: _ClassVar[int]
    image_id: str
    dataset_id: str
    owner_id: str
    object_key: str
    reason: RejectionReason
    processed_at: _timestamp_pb2.Timestamp
    def __init__(self, image_id: _Optional[str] = ..., dataset_id: _Optional[str] = ..., owner_id: _Optional[str] = ..., object_key: _Optional[str] = ..., reason: _Optional[_Union[RejectionReason, str]] = ..., processed_at: _Optional[_Union[datetime.datetime, _timestamp_pb2.Timestamp, _Mapping]] = ...) -> None: ...
