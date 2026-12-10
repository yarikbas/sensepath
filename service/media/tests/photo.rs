//! Photo cleaning rules, checked on small real files from tests/fixtures.

use image::{GenericImageView, ImageFormat, Rgb};
use sensepath_media::photo::{Limits, Photo, Rect, Rejection, hamming_distance};

fn fixture(name: &str) -> Vec<u8> {
    std::fs::read(format!(
        "{}/tests/fixtures/{name}",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap()
}

fn decode(name: &str) -> Result<Photo, Rejection> {
    Photo::decode(&fixture(name), &Limits::default())
}

#[test]
fn turns_the_photo_upright_as_the_camera_recorded() {
    // Stored 80x40 (red left, blue right) with EXIF "rotate 90° clockwise".
    let photo = decode("gps-rotated.jpg").unwrap();
    assert_eq!((photo.width(), photo.height()), (40, 80));
    let top = photo.image().get_pixel(20, 10);
    let bottom = photo.image().get_pixel(20, 70);
    assert!(
        top[0] > 200 && top[2] < 60,
        "top should be red, got {top:?}"
    );
    assert!(
        bottom[2] > 200 && bottom[0] < 60,
        "bottom should be blue, got {bottom:?}"
    );
}

#[test]
fn the_cleaned_file_has_no_exif_or_gps_and_keeps_its_format() {
    let original = fixture("gps-rotated.jpg");
    assert!(contains(&original, b"Exif"), "fixture must carry EXIF");

    let photo = Photo::decode(&original, &Limits::default()).unwrap();
    let cleaned = photo.encode().unwrap();

    assert_eq!(image::guess_format(&cleaned).unwrap(), ImageFormat::Jpeg);
    assert_eq!(photo.content_type(), "image/jpeg");
    assert!(!contains(&cleaned, b"Exif"));
    assert!(!contains(&cleaned, b"TestCam"));
    // Rotation is baked into the pixels, so the file looks the same without the EXIF flag.
    let again = image::load_from_memory(&cleaned).unwrap();
    assert_eq!(again.dimensions(), (40, 80));
}

#[test]
fn png_stays_png() {
    let limits = Limits {
        min_side: 1,
        ..Limits::default()
    };
    let photo = Photo::decode(&fixture("tiny.png"), &limits).unwrap();
    assert_eq!(photo.content_type(), "image/png");
    assert_eq!(
        image::guess_format(&photo.encode().unwrap()).unwrap(),
        ImageFormat::Png
    );
}

#[test]
fn refuses_files_that_are_not_pictures() {
    assert_eq!(
        decode("not-an-image.jpg").unwrap_err(),
        Rejection::Unreadable
    );
    assert_eq!(
        Photo::decode(&[], &Limits::default()).unwrap_err(),
        Rejection::Unreadable
    );
}

#[test]
fn refuses_damaged_pictures() {
    // Starts like a JPEG, but the rest is noise.
    let mut broken = fixture("astronaut.jpg")[..4].to_vec();
    broken.extend(std::iter::repeat_n(0x5a, 2000));
    assert_eq!(
        Photo::decode(&broken, &Limits::default()).unwrap_err(),
        Rejection::Unreadable
    );
}

#[test]
fn refuses_photos_too_small_to_learn_from() {
    // tiny.png is 8x8; the default minimum side is 32 px.
    assert_eq!(decode("tiny.png").unwrap_err(), Rejection::TooSmall);
}

#[test]
fn refuses_huge_pictures_before_decoding_them() {
    let limits = Limits {
        max_pixels: 512 * 511,
        ..Limits::default()
    };
    let err = Photo::decode(&fixture("astronaut.jpg"), &limits).unwrap_err();
    assert_eq!(err, Rejection::TooLarge);
}

#[test]
fn makes_a_small_jpeg_thumbnail_keeping_the_aspect_ratio() {
    let photo = decode("gps-rotated.jpg").unwrap();
    let thumb = photo.thumbnail(16).unwrap();
    assert_eq!(image::guess_format(&thumb).unwrap(), ImageFormat::Jpeg);
    assert_eq!(
        image::load_from_memory(&thumb).unwrap().dimensions(),
        (8, 16)
    );
}

#[test]
fn thumbnail_never_enlarges() {
    let photo = decode("gps-rotated.jpg").unwrap();
    let thumb = photo.thumbnail(400).unwrap();
    assert_eq!(
        image::load_from_memory(&thumb).unwrap().dimensions(),
        (40, 80)
    );
}

#[test]
fn similar_photos_get_close_hashes_and_different_ones_do_not() {
    let original = decode("astronaut.jpg").unwrap();
    // The same photo, resized and re-compressed, as a duplicate upload often is.
    let resized = image::load_from_memory(&fixture("astronaut.jpg"))
        .unwrap()
        .resize(300, 300, image::imageops::FilterType::Triangle);
    let mut bytes = Vec::new();
    resized
        .write_to(&mut std::io::Cursor::new(&mut bytes), ImageFormat::Jpeg)
        .unwrap();
    let copy = Photo::decode(&bytes, &Limits::default()).unwrap();
    let other = decode("gps-rotated.jpg").unwrap();

    let near = hamming_distance(original.perceptual_hash(), copy.perceptual_hash());
    let far = hamming_distance(original.perceptual_hash(), other.perceptual_hash());
    assert!(near <= 5, "copy differs in {near} bits");
    assert!(far > 15, "different photo differs in only {far} bits");
}

#[test]
fn hides_the_given_regions_beyond_recognition() {
    let mut photo = decode("astronaut.jpg").unwrap();
    let face = Rect {
        x: 178,
        y: 62,
        width: 91,
        height: 112,
    };
    let before = photo.image().clone();

    photo.obscure(&[face]);

    let after = photo.image();
    // Inside: every 2x2 neighbourhood is flat (no detail left)...
    let inside = (face.x + 20, face.y + 20);
    let (a, b) = (
        after.get_pixel(inside.0, inside.1),
        after.get_pixel(inside.0 + 1, inside.1),
    );
    assert_eq!(a, b);
    assert_ne!(before.get_pixel(inside.0, inside.1), a);
    // ...outside nothing changed.
    assert_eq!(before.get_pixel(5, 5), after.get_pixel(5, 5));
    assert_eq!(before.get_pixel(400, 400), after.get_pixel(400, 400));
}

#[test]
fn regions_reaching_past_the_edge_are_clipped() {
    let mut photo = decode("gps-rotated.jpg").unwrap();
    photo.obscure(&[Rect {
        x: 20,
        y: 60,
        width: 500,
        height: 500,
    }]);
    let corner: Rgb<u8> = *photo.image().get_pixel(39, 79);
    assert!(corner[2] > 100);
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|w| w == needle)
}
