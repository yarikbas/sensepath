//! Containers shared by the integration tests.
#![allow(dead_code)]

use std::time::Duration;

use object_store::aws::{AmazonS3, AmazonS3Builder};
use object_store::{ObjectStore, ObjectStoreExt};
use sensepath_media::config::StorageConfig;
use sensepath_media::storage::S3Store;
use testcontainers::core::{IntoContainerPort, WaitFor};
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage, ImageExt};

// SeaweedFS started without identities accepts any key pair.
pub const ACCESS_KEY: &str = "test-access";
pub const SECRET_KEY: &str = "test-secret-key";
pub const BUCKET: &str = "catalog-images";

pub struct SeaweedFs {
    _container: ContainerAsync<GenericImage>,
    url: String,
}

pub async fn seaweedfs() -> SeaweedFs {
    let container = GenericImage::new("chrislusf/seaweedfs", "4.54")
        .with_exposed_port(8333.tcp())
        .with_wait_for(WaitFor::Nothing)
        .with_cmd(["server", "-s3", "-dir=/data"])
        .start()
        .await
        .expect("Docker must be running for integration tests");
    let port = container.get_host_port_ipv4(8333).await.unwrap();
    let storage = SeaweedFs {
        _container: container,
        url: format!("http://127.0.0.1:{port}"),
    };
    storage.create_bucket().await;
    storage
}

impl SeaweedFs {
    pub fn config(&self) -> StorageConfig {
        StorageConfig {
            service_url: self.url.clone(),
            bucket: BUCKET.into(),
            access_key: ACCESS_KEY.into(),
            secret_key: SECRET_KEY.into(),
            region: "us-east-1".into(),
        }
    }

    pub async fn store(&self) -> S3Store {
        S3Store::connect(&self.config()).unwrap()
    }

    /// catalog creates the bucket in the real system; here the test does (plain S3 "PUT /bucket").
    async fn create_bucket(&self) {
        let address = self.url.trim_start_matches("http://").to_string();
        for _ in 0..120 {
            let request = format!(
                "PUT /{BUCKET} HTTP/1.1\r\nHost: {address}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            let answer = tokio::task::spawn_blocking({
                let address = address.clone();
                move || -> std::io::Result<String> {
                    use std::io::{Read, Write};
                    let mut stream = std::net::TcpStream::connect(address)?;
                    stream.write_all(request.as_bytes())?;
                    let mut text = String::new();
                    stream.read_to_string(&mut text)?;
                    Ok(text)
                }
            })
            .await
            .unwrap();
            if answer.is_ok_and(|a| a.starts_with("HTTP/1.1 200")) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        panic!("SeaweedFS did not start");
    }

    fn client(&self) -> AmazonS3 {
        AmazonS3Builder::new()
            .with_endpoint(&self.url)
            .with_bucket_name(BUCKET)
            .with_access_key_id(ACCESS_KEY)
            .with_secret_access_key(SECRET_KEY)
            .with_region("us-east-1")
            .with_allow_http(true)
            .build()
            .unwrap()
    }

    pub async fn content_type(&self, key: &str) -> String {
        let got = self.client().get(&key.into()).await.unwrap();
        got.attributes
            .get(&object_store::Attribute::ContentType)
            .unwrap()
            .to_string()
    }

    pub async fn put(&self, key: &str, bytes: Vec<u8>) {
        self.client().put(&key.into(), bytes.into()).await.unwrap();
    }

    pub async fn get(&self, key: &str) -> Option<Vec<u8>> {
        match self.client().get(&key.into()).await {
            Ok(r) => Some(r.bytes().await.unwrap().to_vec()),
            Err(object_store::Error::NotFound { .. }) => None,
            Err(e) => panic!("{e}"),
        }
    }

    pub async fn keys(&self) -> Vec<String> {
        use futures::TryStreamExt;
        let mut keys: Vec<String> = self
            .client()
            .list(None)
            .map_ok(|m| m.location.to_string())
            .try_collect()
            .await
            .unwrap();
        keys.sort();
        keys
    }
}
