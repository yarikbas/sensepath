use std::collections::HashMap;
use std::time::Duration;

use sensepath_media::config::Config;

fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    let map: HashMap<String, String> = pairs
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
    move |name| map.get(name).cloned()
}

const REQUIRED: [(&str, &str); 4] = [
    ("Kafka__BootstrapServers", "kafka:9092"),
    ("Storage__ServiceUrl", "http://seaweedfs:8333"),
    ("Storage__AccessKey", "key"),
    ("Storage__SecretKey", "secret"),
];

#[test]
fn reads_the_same_setting_names_as_the_csharp_services_with_sensible_defaults() {
    let config = Config::from_lookup(lookup(&REQUIRED)).unwrap();
    assert_eq!(config.kafka_brokers, "kafka:9092");
    assert_eq!(config.kafka_group, "media");
    assert_eq!(config.storage.service_url, "http://seaweedfs:8333");
    assert_eq!(config.storage.bucket, "catalog-images");
    assert_eq!(config.port, 8080);
    assert_eq!(config.retry_delay, Duration::from_secs(5));
}

#[test]
fn names_the_missing_setting() {
    let without_secret: Vec<_> = REQUIRED
        .into_iter()
        .filter(|(k, _)| *k != "Storage__SecretKey")
        .collect();
    let err = Config::from_lookup(lookup(&without_secret)).unwrap_err();
    assert_eq!(err.to_string(), "missing setting Storage__SecretKey");
}
