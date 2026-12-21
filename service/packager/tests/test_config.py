import pytest

from sensepath_packager.config import Config

PEM = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n"
ENV = {
    "Kafka__BootstrapServers": "kafka:9092",
    "Storage__ServiceUrl": "http://seaweedfs:8333",
    "Storage__AccessKey": "a",
    "Storage__SecretKey": "s",
    "Signing__PrivateKey": PEM,
}


def test_defaults():
    config = Config.from_env(ENV)

    assert config.kafka_brokers == "kafka:9092"
    assert config.kafka_group == "packager"
    assert config.package_bucket == "device-packages"
    assert config.storage_region == "us-east-1"
    assert config.private_key_pem == PEM.encode()
    assert config.port == 8080


def test_overrides():
    config = Config.from_env(ENV | {"Kafka__GroupId": "g", "Packaging__Bucket": "pk", "PORT": "9000", "Storage__Region": "eu"})

    assert (config.kafka_group, config.package_bucket, config.port, config.storage_region) == ("g", "pk", 9000, "eu")


@pytest.mark.parametrize("name", sorted(ENV))
def test_required_settings(name):
    env = dict(ENV)
    del env[name]

    with pytest.raises(ValueError, match=name):
        Config.from_env(env)
