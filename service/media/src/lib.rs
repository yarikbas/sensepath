//! `media`: turns an uploaded photo into one that is safe to keep and to train on.
pub mod config;
pub mod events;
pub mod faces;
pub mod health;
pub mod photo;
pub mod pipeline;
pub mod storage;
pub mod telemetry;
pub mod worker;
