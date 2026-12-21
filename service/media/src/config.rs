//! Settings from environment variables. Names follow the C# services (`Section__Key`), so one
//! Helm values style fits every service.

use std::time::Duration;

#[derive(Debug, Clone)]
pub struct StorageConfig {
    /// S3 endpoint inside the cluster, e.g. `http://seaweedfs:8333`.
    pub service_url: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
    pub region: String,
}

#[derive(Debug, Clone)]
pub struct Config {
    pub port: u16,
    pub kafka_brokers: String,
    pub kafka_group: String,
    pub storage: StorageConfig,
    pub model_path: String,
    /// Pause before trying a failed photo again.
    pub retry_delay: Duration,
}

#[derive(Debug, thiserror::Error)]
#[error("missing setting {0}")]
pub struct MissingSetting(pub &'static str);

impl Config {
    pub fn from_env() -> Result<Self, MissingSetting> {
        Self::from_lookup(|name| std::env::var(name).ok())
    }

    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Self, MissingSetting> {
        let required = |name: &'static str| {
            get(name)
                .filter(|v| !v.is_empty())
                .ok_or(MissingSetting(name))
        };
        let or = |name: &str, default: &str| {
            get(name)
                .filter(|v| !v.is_empty())
                .unwrap_or_else(|| default.into())
        };
        Ok(Self {
            port: or("PORT", "8080")
                .parse()
                .map_err(|_| MissingSetting("PORT"))?,
            kafka_brokers: required("Kafka__BootstrapServers")?,
            kafka_group: or("Kafka__GroupId", "media"),
            storage: StorageConfig {
                service_url: required("Storage__ServiceUrl")?,
                bucket: or("Storage__Bucket", "catalog-images"),
                access_key: required("Storage__AccessKey")?,
                secret_key: required("Storage__SecretKey")?,
                region: or("Storage__Region", "us-east-1"),
            },
            model_path: or(
                "Media__FaceModel",
                "models/face_detection_yunet_2023mar.onnx",
            ),
            retry_delay: Duration::from_secs(
                or("Media__RetryDelaySeconds", "5")
                    .parse()
                    .map_err(|_| MissingSetting("Media__RetryDelaySeconds"))?,
            ),
        })
    }
}
