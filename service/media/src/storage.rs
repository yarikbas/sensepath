//! S3 adapter of the `BlobStore` port (SeaweedFS locally, any S3-compatible store elsewhere).

use bytes::Bytes;
use futures::{StreamExt, TryStreamExt};
use object_store::aws::{AmazonS3, AmazonS3Builder};
use object_store::path::Path;
use object_store::{Attribute, Attributes, GetOptions, ObjectStore, PutOptions};

use crate::config::StorageConfig;
use crate::pipeline::{BlobStore, StorageError};

pub struct S3Store {
    client: AmazonS3,
}

fn failed(e: object_store::Error) -> StorageError {
    StorageError(e.to_string())
}

impl S3Store {
    pub fn connect(config: &StorageConfig) -> Result<Self, StorageError> {
        let client = AmazonS3Builder::new()
            .with_endpoint(&config.service_url)
            .with_bucket_name(&config.bucket)
            .with_access_key_id(&config.access_key)
            .with_secret_access_key(&config.secret_key)
            .with_region(&config.region)
            // Inside the cluster the store speaks plain HTTP; TLS ends at the ingress.
            .with_allow_http(true)
            .with_virtual_hosted_style_request(false)
            .build()
            .map_err(failed)?;
        Ok(Self { client })
    }

    /// Readiness: the bucket answers a listing request.
    pub async fn check(&self) -> Result<(), StorageError> {
        self.client
            .list_with_delimiter(Some(&Path::from("readiness-probe")))
            .await
            .map(|_| ())
            .map_err(failed)
    }
}

impl BlobStore for S3Store {
    async fn get(&self, key: &str) -> Result<Option<Bytes>, StorageError> {
        match self
            .client
            .get_opts(&Path::from(key), GetOptions::default())
            .await
        {
            Ok(result) => result.bytes().await.map(Some).map_err(failed),
            Err(object_store::Error::NotFound { .. }) => Ok(None),
            Err(e) => Err(failed(e)),
        }
    }

    async fn put(&self, key: &str, bytes: Bytes, content_type: &str) -> Result<(), StorageError> {
        let attributes =
            Attributes::from_iter([(Attribute::ContentType, content_type.to_string())]);
        let options = PutOptions {
            attributes,
            ..Default::default()
        };
        self.client
            .put_opts(&Path::from(key), bytes.into(), options)
            .await
            .map(|_| ())
            .map_err(failed)
    }

    async fn delete(&self, key: &str) -> Result<(), StorageError> {
        let path = Path::from(key);
        let mut deleted = self
            .client
            .delete_stream(futures::stream::once(async move { Ok(path) }).boxed());
        match deleted.try_next().await {
            Ok(_) | Err(object_store::Error::NotFound { .. }) => Ok(()),
            Err(e) => Err(failed(e)),
        }
    }
}
