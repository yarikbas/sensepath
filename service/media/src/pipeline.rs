//! The cleaning step for one uploaded photo. Storage and face detection are ports, so this
//! file knows nothing about S3, Kafka or ONNX.
//!
//! Order matters for privacy and for retries:
//! 1. `process` reads the upload (or, on a retry, the clean copy made last time), cleans it and
//!    stores the clean copy and a thumbnail next to it;
//! 2. the caller publishes the event;
//! 3. `finish` deletes the upload, which still has GPS and faces.
//!
//! A crash between any two steps only means the event arrives again and the same work is redone.

use std::future::Future;
use std::sync::Arc;
use std::time::SystemTime;

use bytes::Bytes;
use sensepath_contracts::catalog::v1::ImageUploaded;
use sensepath_contracts::media::v1::{ImageProcessed, ImageRejected, RejectionReason};

use crate::faces::{DetectError, FaceDetector};
use crate::photo::{Limits, Photo, Rejection};

/// Longer side of the preview the website shows in lists.
pub const THUMBNAIL_SIDE: u32 = 256;

#[derive(Debug, thiserror::Error)]
#[error("storage: {0}")]
pub struct StorageError(pub String);

/// Port: the bucket with the photos.
pub trait BlobStore: Send + Sync + 'static {
    /// `None` when there is no such object.
    fn get(&self, key: &str) -> impl Future<Output = Result<Option<Bytes>, StorageError>> + Send;
    fn put(
        &self,
        key: &str,
        bytes: Bytes,
        content_type: &str,
    ) -> impl Future<Output = Result<(), StorageError>> + Send;
    /// Deleting a missing object is not an error.
    fn delete(&self, key: &str) -> impl Future<Output = Result<(), StorageError>> + Send;
}

#[derive(Debug)]
pub enum Outcome {
    Processed(ImageProcessed),
    Rejected(ImageRejected),
    /// Neither the upload nor a clean copy exists: the photo was deleted in the meantime.
    Gone,
}

#[derive(Debug, thiserror::Error)]
pub enum ProcessError {
    #[error(transparent)]
    Storage(#[from] StorageError),
    #[error(transparent)]
    Faces(#[from] DetectError),
    #[error("encoding the clean copy failed: {0}")]
    Encode(String),
}

pub fn clean_key(upload_key: &str) -> String {
    format!("{upload_key}.clean")
}

pub fn thumbnail_key(upload_key: &str) -> String {
    format!("{upload_key}.thumb")
}

pub struct Processor<S, D> {
    store: S,
    faces: Arc<D>,
    limits: Limits,
}

struct Cleaned {
    photo: Photo,
    file: Vec<u8>,
    thumbnail: Vec<u8>,
    faces: usize,
}

impl<S: BlobStore, D: FaceDetector> Processor<S, D> {
    pub fn new(store: S, faces: Arc<D>, limits: Limits) -> Self {
        Self {
            store,
            faces,
            limits,
        }
    }

    pub async fn process(&self, event: &ImageUploaded) -> Result<Outcome, ProcessError> {
        let upload = &event.object_key;
        let source = match self.store.get(upload).await? {
            Some(bytes) => bytes,
            None => match self.store.get(&clean_key(upload)).await? {
                Some(bytes) => bytes,
                None => return Ok(Outcome::Gone),
            },
        };

        // Decoding, face detection and encoding take whole CPU seconds: keep them off the
        // async threads that serve Kafka and health checks.
        let (faces, limits) = (self.faces.clone(), self.limits);
        let cleaned = tokio::task::spawn_blocking(move || clean(&source, &limits, faces.as_ref()))
            .await
            .map_err(|e| ProcessError::Encode(e.to_string()))??;

        let cleaned = match cleaned {
            Ok(c) => c,
            Err(rejection) => return Ok(Outcome::Rejected(self.rejected(event, rejection))),
        };

        let content_type = cleaned.photo.content_type();
        let size = cleaned.file.len() as i64;
        self.store
            .put(&clean_key(upload), cleaned.file.into(), content_type)
            .await?;
        self.store
            .put(
                &thumbnail_key(upload),
                cleaned.thumbnail.into(),
                "image/jpeg",
            )
            .await?;

        Ok(Outcome::Processed(ImageProcessed {
            image_id: event.image_id.clone(),
            dataset_id: event.dataset_id.clone(),
            owner_id: event.owner_id.clone(),
            object_key: clean_key(upload),
            content_type: content_type.into(),
            size_bytes: size,
            width: cleaned.photo.width() as i32,
            height: cleaned.photo.height() as i32,
            thumbnail_key: thumbnail_key(upload),
            perceptual_hash: cleaned.photo.perceptual_hash(),
            faces_blurred: cleaned.faces as i32,
            processed_at: Some(now()),
        }))
    }

    /// Removes the upload (with its metadata and faces). Call after the event is published.
    pub async fn finish(&self, event: &ImageUploaded) -> Result<(), StorageError> {
        self.store.delete(&event.object_key).await
    }

    fn rejected(&self, event: &ImageUploaded, rejection: Rejection) -> ImageRejected {
        let reason = match rejection {
            Rejection::Unreadable => RejectionReason::Unreadable,
            Rejection::TooSmall => RejectionReason::TooSmall,
            Rejection::TooLarge => RejectionReason::TooLarge,
        };
        ImageRejected {
            image_id: event.image_id.clone(),
            dataset_id: event.dataset_id.clone(),
            owner_id: event.owner_id.clone(),
            object_key: event.object_key.clone(),
            reason: reason as i32,
            processed_at: Some(now()),
        }
    }
}

/// Outer error: try again later. Inner error: the file will never be a usable photo.
fn clean(
    source: &[u8],
    limits: &Limits,
    faces: &dyn FaceDetector,
) -> Result<Result<Cleaned, Rejection>, ProcessError> {
    let mut photo = match Photo::decode(source, limits) {
        Ok(p) => p,
        Err(rejection) => return Ok(Err(rejection)),
    };
    let found = faces.detect(photo.image())?;
    photo.obscure(&found);
    let encode =
        |r: image::ImageResult<Vec<u8>>| r.map_err(|e| ProcessError::Encode(e.to_string()));
    let file = encode(photo.encode())?;
    let thumbnail = encode(photo.thumbnail(THUMBNAIL_SIDE))?;
    Ok(Ok(Cleaned {
        photo,
        file,
        thumbnail,
        faces: found.len(),
    }))
}

fn now() -> prost_types::Timestamp {
    prost_types::Timestamp::from(SystemTime::now())
}
