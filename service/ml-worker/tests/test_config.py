import pytest

from sensepath_ml_worker.config import Config

REQUIRED = {
    "Kafka__BootstrapServers": "kafka:9092",
    "Storage__ServiceUrl": "http://seaweedfs:8333",
    "Storage__AccessKey": "key",
    "Storage__SecretKey": "secret",
}


def test_reads_the_same_setting_names_as_the_other_services_with_sensible_defaults():
    config = Config.from_env(REQUIRED)

    assert config.kafka_brokers == "kafka:9092"
    assert config.kafka_group == "ml-worker"
    assert config.storage_url == "http://seaweedfs:8333"
    assert (config.access_key, config.secret_key) == ("key", "secret")
    assert config.artifact_bucket == "training-artifacts"
    assert config.trainer == "yolox"
    assert config.compile_blob is True
    assert config.port == 8080
    assert config.worker_name  # defaults to the host name
    assert config.pretrained_weights is None


def test_overrides():
    config = Config.from_env(
        {
            **REQUIRED,
            "Worker__Name": "local-gtx1050",
            "Worker__Trainer": "fake",
            "Worker__CompileBlob": "false",
            "Training__ArtifactBucket": "models",
        }
    )

    assert (config.worker_name, config.trainer, config.compile_blob, config.artifact_bucket) == (
        "local-gtx1050",
        "fake",
        False,
        "models",
    )


def test_names_the_missing_setting():
    env = {k: v for k, v in REQUIRED.items() if k != "Storage__SecretKey"}

    with pytest.raises(ValueError, match="Storage__SecretKey"):
        Config.from_env(env)


def test_unknown_trainer_is_refused():
    with pytest.raises(ValueError, match="Worker__Trainer"):
        Config.from_env({**REQUIRED, "Worker__Trainer": "magic"})


def test_a_connected_computer_needs_only_the_site_and_its_key():
    config = Config.from_env({"Site__Url": "https://sensepath.example.com", "Site__Key": "k", "Worker__Device": "cpu"})

    assert (config.site_url, config.site_key, config.device) == ("https://sensepath.example.com", "k", "cpu")
    with pytest.raises(ValueError, match="Site__Key"):
        Config.from_env({"Site__Url": "https://sensepath.example.com"})


def test_uses_the_gpu_when_there_is_one_unless_told_otherwise():
    assert Config.from_env(REQUIRED).device == "auto"
    with pytest.raises(ValueError, match="Worker__Device"):
        Config.from_env({**REQUIRED, "Worker__Device": "tpu"})
