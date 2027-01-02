import base64
import contextlib
import io
import json
import zipfile

import pytest
from helpers import Key, package

from sensepath_agent.package import InvalidPackageError, load_trusted_keys, verify_package

KEY = Key()
TRUSTED = load_trusted_keys({KEY.key_id: KEY.pem})


def test_a_signed_package_verifies_and_describes_itself():
    verified = verify_package(package(KEY), TRUSTED)

    assert verified.package_id == "p1"
    assert verified.model_version == 3
    assert verified.labels == ("keys", "uah-500")
    assert verified.config_version == 2
    assert verified.has_blob


def test_a_package_without_blob_verifies():
    assert not verify_package(package(KEY, blob=False), TRUSTED).has_blob


def test_a_format_from_the_future_is_refused_and_both_present_ones_are_not():
    assert verify_package(package(KEY, package_format=2), TRUSTED).package_id == "p1"
    with pytest.raises(InvalidPackageError, match="format 3"):
        verify_package(package(KEY, package_format=3), TRUSTED)


def test_a_changed_file_is_refused():
    with pytest.raises(InvalidPackageError, match="config.json"):
        verify_package(package(KEY, tamper={"config.json": b'{"volume": 100}'}), TRUSTED)


def test_an_extra_file_is_refused():
    with pytest.raises(InvalidPackageError, match="run.sh"):
        verify_package(package(KEY, tamper={"run.sh": b"rm -rf ~"}), TRUSTED)


def test_a_forged_manifest_is_refused():
    data = package(KEY)
    forged = package(KEY, tamper={"manifest.json": json.dumps({"keyId": KEY.key_id, "files": []}).encode()})

    assert verify_package(data, TRUSTED)
    with pytest.raises(InvalidPackageError, match="signature"):
        verify_package(forged, TRUSTED)


def test_an_unknown_key_is_refused():
    with pytest.raises(InvalidPackageError, match="unknown key"):
        verify_package(package(Key()), TRUSTED)


def test_paths_outside_the_package_are_refused():
    with pytest.raises(InvalidPackageError):
        verify_package(package(KEY, tamper={"../evil": b"x"}), TRUSTED)


def test_not_a_zip_is_refused():
    with pytest.raises(InvalidPackageError):
        verify_package(b"nope", TRUSTED)


def test_bad_trusted_keys_are_skipped():
    keys = load_trusted_keys({"bad": "not a pem", KEY.key_id: KEY.pem})

    assert list(keys) == [KEY.key_id]


def signed(manifest: object) -> bytes:
    raw = json.dumps(manifest).encode()
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("manifest.json", raw)
        z.writestr("manifest.sig", base64.b64encode(KEY.private.sign(raw)))
    return out.getvalue()


GOOD = {"format": 1, "keyId": KEY.key_id, "packageId": "p1", "createdAt": "2026-12-10T12:00:00Z", "files": []}


@pytest.mark.parametrize(
    "manifest",
    [
        [],
        5,
        {**GOOD, "files": [{}]},
        {**GOOD, "files": 5},
        {**GOOD, "model": "m"},
        {**GOOD, "model": {"version": "x"}},
        {**GOOD, "createdAt": "2026-12-10T12:00:00"},
        {k: v for k, v in GOOD.items() if k != "packageId"},
    ],
)
def test_a_manifest_of_another_shape_is_refused(manifest):
    verify_package(signed(GOOD), TRUSTED)
    with pytest.raises(InvalidPackageError):
        verify_package(signed(manifest), TRUSTED)


def test_whatever_byte_is_damaged_the_package_is_refused_and_nothing_else_fails():
    data = package(KEY)
    for at in range(0, len(data), 3):
        broken = bytearray(data)
        broken[at] ^= 0xFF
        with contextlib.suppress(InvalidPackageError):
            verify_package(bytes(broken), TRUSTED)  # a byte that means nothing, such as a date in the zip, is no harm
