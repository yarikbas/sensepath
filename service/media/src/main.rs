use std::sync::Arc;

use anyhow::Context;
use sensepath_media::config::Config;
use sensepath_media::faces::YuNet;
use sensepath_media::health::Health;
use sensepath_media::photo::Limits;
use sensepath_media::pipeline::Processor;
use sensepath_media::storage::S3Store;
use sensepath_media::{telemetry, worker};
use tokio::signal::unix::{SignalKind, signal};
use tracing::{info, warn};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _telemetry = telemetry::init()?;
    let config = Config::from_env()?;
    let health = Health::default();

    // Probes answer from the first second; readiness turns green once everything below works.
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", config.port)).await?;
    let router = health.router();
    tokio::spawn(async move { axum::serve(listener, router).await });

    let model = YuNet::load(&config.model_path).context("face model")?;
    let store = S3Store::connect(&config.storage)?;
    // Storage may start after us (fresh cluster): wait rather than crash-loop.
    while let Err(e) = store.check().await {
        warn!(error = %e, "storage not reachable yet");
        tokio::time::sleep(config.retry_delay).await;
    }

    let processor = Processor::new(store, Arc::new(model), Limits::default());
    let worker = worker::Worker::new(
        processor,
        worker::consumer(&config.kafka_brokers, &config.kafka_group)?,
        worker::producer(&config.kafka_brokers)?,
        config.retry_delay,
        health,
    );
    info!("media started");
    worker.run(shutdown()).await;
    Ok(())
}

/// Kubernetes sends SIGTERM before stopping the pod.
async fn shutdown() {
    let mut term = signal(SignalKind::terminate()).expect("SIGTERM handler");
    tokio::select! {
        _ = term.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }
}
