import pytest

from sensepath_packager.signing import Signer, generate_private_key_pem, verify


def test_a_signature_verifies_with_the_public_key():
    signer = Signer.from_pem(generate_private_key_pem())

    signature = signer.sign(b"manifest")

    assert verify(signer.public_key_b64, b"manifest", signature)


def test_changed_data_does_not_verify():
    signer = Signer.from_pem(generate_private_key_pem())

    assert not verify(signer.public_key_b64, b"manifest!", signer.sign(b"manifest"))


def test_another_key_does_not_verify():
    signer, other = Signer.from_pem(generate_private_key_pem()), Signer.from_pem(generate_private_key_pem())

    assert not verify(other.public_key_b64, b"manifest", signer.sign(b"manifest"))


def test_key_id_is_short_stable_and_differs_between_keys():
    pem = generate_private_key_pem()

    first, again, other = Signer.from_pem(pem), Signer.from_pem(pem), Signer.from_pem(generate_private_key_pem())

    assert len(first.key_id) == 16
    assert first.key_id == again.key_id
    assert first.key_id != other.key_id


def test_public_key_pem_is_published_form():
    signer = Signer.from_pem(generate_private_key_pem())

    assert signer.public_key_pem.startswith(b"-----BEGIN PUBLIC KEY-----")


@pytest.mark.parametrize("pem", [b"", b"not a key", b"-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n"])
def test_bad_keys_are_rejected(pem):
    with pytest.raises(ValueError):
        Signer.from_pem(pem)


def test_only_ed25519_keys_are_accepted():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    pem = ec.generate_private_key(ec.SECP256R1()).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )

    with pytest.raises(ValueError, match="Ed25519"):
        Signer.from_pem(pem)


def test_garbage_signature_does_not_verify():
    signer = Signer.from_pem(generate_private_key_pem())

    assert not verify(signer.public_key_b64, b"manifest", b"short")
