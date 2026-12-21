//! S3 adapter against a real SeaweedFS (the same image as the local cluster). Needs Docker.

mod common;

use bytes::Bytes;
use sensepath_media::pipeline::BlobStore;

#[tokio::test]
async fn puts_gets_and_deletes_objects() {
    let storage = common::seaweedfs().await;
    let store = storage.store().await;

    assert_eq!(store.get("datasets/d1/missing").await.unwrap(), None);

    store
        .put(
            "datasets/d1/i1.thumb",
            Bytes::from_static(b"jpeg bytes"),
            "image/jpeg",
        )
        .await
        .unwrap();
    assert_eq!(
        store.get("datasets/d1/i1.thumb").await.unwrap().unwrap(),
        Bytes::from_static(b"jpeg bytes")
    );
    assert_eq!(
        storage.content_type("datasets/d1/i1.thumb").await,
        "image/jpeg"
    );

    store.delete("datasets/d1/i1.thumb").await.unwrap();
    assert_eq!(store.get("datasets/d1/i1.thumb").await.unwrap(), None);
    // Deleting again is fine: a retried event may do it twice.
    store.delete("datasets/d1/i1.thumb").await.unwrap();
}

#[tokio::test]
async fn readiness_check_sees_whether_the_bucket_is_reachable() {
    let storage = common::seaweedfs().await;
    assert!(storage.store().await.check().await.is_ok());

    let wrong_bucket = sensepath_media::config::StorageConfig {
        bucket: "no-such-bucket".into(),
        ..storage.config()
    };
    let wrong = sensepath_media::storage::S3Store::connect(&wrong_bucket).unwrap();
    assert!(wrong.check().await.is_err());
}
