//! The whole cleaning step against in-memory storage and a stand-in face detector.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use bytes::Bytes;
use image::RgbImage;
use sensepath_contracts::catalog::v1::ImageUploaded;
use sensepath_contracts::media::v1::RejectionReason;
use sensepath_media::faces::{DetectError, FaceDetector};
use sensepath_media::photo::{Limits, Rect};
use sensepath_media::pipeline::{BlobStore, Outcome, Processor, StorageError};

#[derive(Default, Clone)]
struct MemoryStore(Arc<Mutex<HashMap<String, (Bytes, String)>>>);

impl MemoryStore {
    fn with(key: &str, bytes: Vec<u8>, content_type: &str) -> Self {
        let store = Self::default();
        store
            .0
            .lock()
            .unwrap()
            .insert(key.into(), (bytes.into(), content_type.into()));
        store
    }
    fn keys(&self) -> Vec<String> {
        let mut keys: Vec<_> = self.0.lock().unwrap().keys().cloned().collect();
        keys.sort();
        keys
    }
    fn file(&self, key: &str) -> (Bytes, String) {
        self.0.lock().unwrap()[key].clone()
    }
}

impl BlobStore for MemoryStore {
    async fn get(&self, key: &str) -> Result<Option<Bytes>, StorageError> {
        Ok(self.0.lock().unwrap().get(key).map(|(b, _)| b.clone()))
    }
    async fn put(&self, key: &str, bytes: Bytes, content_type: &str) -> Result<(), StorageError> {
        self.0
            .lock()
            .unwrap()
            .insert(key.into(), (bytes, content_type.into()));
        Ok(())
    }
    async fn delete(&self, key: &str) -> Result<(), StorageError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

/// Reports one face at a fixed place, or fails when asked to.
struct StubDetector(Result<Vec<Rect>, ()>);

impl FaceDetector for StubDetector {
    fn detect(&self, _: &RgbImage) -> Result<Vec<Rect>, DetectError> {
        self.0
            .clone()
            .map_err(|_| DetectError("model missing".into()))
    }
}

const KEY: &str = "datasets/d1/i1";
const FACE: Rect = Rect {
    x: 178,
    y: 62,
    width: 91,
    height: 112,
};

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/tests/fixtures/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap()
}

fn uploaded() -> ImageUploaded {
    ImageUploaded {
        image_id: "i1".into(),
        dataset_id: "d1".into(),
        owner_id: "u1".into(),
        object_key: KEY.into(),
        content_type: "image/jpeg".into(),
        size_bytes: 1,
        uploaded_at: None,
    }
}

fn processor(
    store: &MemoryStore,
    faces: Result<Vec<Rect>, ()>,
) -> Processor<MemoryStore, StubDetector> {
    Processor::new(
        store.clone(),
        Arc::new(StubDetector(faces)),
        Limits::default(),
    )
}

#[tokio::test]
async fn stores_a_clean_copy_and_a_thumbnail_and_describes_them() {
    let store = MemoryStore::with(KEY, fixture("astronaut.jpg"), "image/jpeg");

    let Outcome::Processed(done) = processor(&store, Ok(vec![FACE]))
        .process(&uploaded())
        .await
        .unwrap()
    else {
        panic!("expected a processed photo");
    };

    assert_eq!(done.image_id, "i1");
    assert_eq!(done.dataset_id, "d1");
    assert_eq!(done.owner_id, "u1");
    assert_eq!(done.object_key, "datasets/d1/i1.clean");
    assert_eq!(done.thumbnail_key, "datasets/d1/i1.thumb");
    assert_eq!(done.content_type, "image/jpeg");
    assert_eq!((done.width, done.height), (512, 512));
    assert_eq!(done.faces_blurred, 1);
    assert_ne!(done.perceptual_hash, 0);
    assert!(done.processed_at.is_some());

    let (clean, clean_type) = store.file("datasets/d1/i1.clean");
    assert_eq!(clean_type, "image/jpeg");
    assert_eq!(done.size_bytes, clean.len() as i64);
    let (thumb, thumb_type) = store.file("datasets/d1/i1.thumb");
    assert_eq!(thumb_type, "image/jpeg");
    let preview = image::load_from_memory(&thumb).unwrap();
    assert_eq!((preview.width(), preview.height()), (256, 256));

    // The face area in the stored copy is coarse blocks now.
    let stored = image::load_from_memory(&clean).unwrap().into_rgb8();
    let original = image::load_from_memory(&fixture("astronaut.jpg"))
        .unwrap()
        .into_rgb8();
    let changed = |x, y| {
        stored
            .get_pixel(x, y)
            .0
            .iter()
            .zip(original.get_pixel(x, y).0)
            .any(|(a, b)| a.abs_diff(b) > 40)
    };
    assert!(
        (FACE.x..FACE.x + FACE.width)
            .step_by(7)
            .any(|x| changed(x, FACE.y + 50))
    );
}

#[tokio::test]
async fn the_original_with_its_metadata_is_removed_only_when_finished() {
    let store = MemoryStore::with(KEY, fixture("gps-rotated.jpg"), "image/jpeg");
    let p = processor(&store, Ok(vec![]));

    p.process(&uploaded()).await.unwrap();
    assert!(
        store.keys().contains(&KEY.to_string()),
        "kept until the event is out"
    );

    p.finish(&uploaded()).await.unwrap();
    assert_eq!(
        store.keys(),
        ["datasets/d1/i1.clean", "datasets/d1/i1.thumb"]
    );
}

#[tokio::test]
async fn processing_again_gives_the_same_result_even_after_the_original_is_gone() {
    // Kafka may deliver the same event twice, e.g. after a crash right after `finish`.
    let store = MemoryStore::with(KEY, fixture("gps-rotated.jpg"), "image/jpeg");
    let p = processor(&store, Ok(vec![]));
    let Outcome::Processed(first) = p.process(&uploaded()).await.unwrap() else {
        panic!()
    };
    p.finish(&uploaded()).await.unwrap();

    let Outcome::Processed(second) = p.process(&uploaded()).await.unwrap() else {
        panic!("the clean copy should be reused");
    };
    assert_eq!((second.width, second.height), (first.width, first.height));
    assert_eq!(second.perceptual_hash, first.perceptual_hash);
    assert_eq!(second.object_key, first.object_key);
}

#[tokio::test]
async fn rejects_a_file_that_is_not_a_picture() {
    let store = MemoryStore::with(KEY, fixture("not-an-image.jpg"), "image/jpeg");
    let p = processor(&store, Ok(vec![]));

    let Outcome::Rejected(rejected) = p.process(&uploaded()).await.unwrap() else {
        panic!()
    };
    assert_eq!(rejected.reason(), RejectionReason::Unreadable);
    assert_eq!(rejected.image_id, "i1");
    assert_eq!(rejected.object_key, KEY);

    p.finish(&uploaded()).await.unwrap();
    assert!(store.keys().is_empty());
}

#[tokio::test]
async fn rejects_a_picture_that_is_too_small() {
    let store = MemoryStore::with(KEY, fixture("tiny.png"), "image/png");
    let Outcome::Rejected(r) = processor(&store, Ok(vec![]))
        .process(&uploaded())
        .await
        .unwrap()
    else {
        panic!()
    };
    assert_eq!(r.reason(), RejectionReason::TooSmall);
}

#[tokio::test]
async fn nothing_to_do_when_the_photo_was_deleted_meanwhile() {
    let store = MemoryStore::default();
    let outcome = processor(&store, Ok(vec![]))
        .process(&uploaded())
        .await
        .unwrap();
    assert!(matches!(outcome, Outcome::Gone));
}

#[tokio::test]
async fn never_keeps_a_photo_when_faces_could_not_be_checked() {
    let store = MemoryStore::with(KEY, fixture("astronaut.jpg"), "image/jpeg");
    let outcome = processor(&store, Err(())).process(&uploaded()).await;

    // Trying the same photo again would end the same way and hold up everyone else's photos.
    let Ok(Outcome::Rejected(rejected)) = outcome else {
        panic!()
    };
    assert_eq!(rejected.reason(), RejectionReason::Unreadable);
    assert_eq!(store.keys(), [KEY], "no clean copy without a face check");
}

#[tokio::test]
async fn rejects_a_photo_that_breaks_the_program() {
    struct Panics;
    impl FaceDetector for Panics {
        fn detect(&self, _: &RgbImage) -> Result<Vec<Rect>, DetectError> {
            panic!("a bug that only this photo finds")
        }
    }
    let store = MemoryStore::with(KEY, fixture("astronaut.jpg"), "image/jpeg");

    let outcome = Processor::new(store, Arc::new(Panics), Limits::default())
        .process(&uploaded())
        .await;

    assert!(matches!(outcome, Ok(Outcome::Rejected(_))));
}
